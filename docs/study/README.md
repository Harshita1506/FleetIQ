# FleetIQ Modular Study Hub — Architecture Master Guide

Welcome to the **FleetIQ Modular Study Hub** — a code-grounded engineering, data, ML, and AI study curriculum covering every file in the FleetIQ repository. Whether you are preparing for a system-design walkthrough, studying PostGIS + Kimball star schemas, reviewing zero-leakage ML pipelines, or inspecting AST-guarded LangGraph multi-agent orchestration, this guide connects the high-level architecture to the exact code on disk.

---

## Navigation — The 5 Domain Study Guides

| # | Study Guide | Scope | Core Engineering & Data Concepts Covered |
| :--- | :--- | :--- | :--- |
| **01** | [01_sql_and_data_pipeline.md](./01_sql_and_data_pipeline.md) | `sql/` & `data_pipeline/` | PostGIS SRID 4326 (`GEOMETRY` vs `GEOGRAPHY`), GiST spatial indexes, 3NF OLTP vs Kimball star schema, PL/pgSQL atomic refresh, window functions (`LAG`/`LEAD`/`DENSE_RANK`/`NTILE`), recursive CTEs, `EXPLAIN (ANALYZE, BUFFERS)`, deterministic forward simulation, PostgreSQL `COPY FROM STDIN`. |
| **02** | [02_ml_models_and_evaluation.md](./02_ml_models_and_evaluation.md) | `ml/` & `ml/artifacts/` | Unsupervised `IsolationForest` + peer-residual MAD directionality, supervised `HistGradientBoostingClassifier`, point-in-time feature reconstruction, 30-day temporal embargo, PR-AUC / ROC-AUC / Brier Score / Precision@K, permutation importance, joblib artifact bundling. |
| **03** | [03_backend_rbac_and_ai.md](./03_backend_rbac_and_ai.md) | `backend/` | FastAPI app factory & lazy `psycopg_pool`, `bcrypt` + HS256 JWT + SHA-256 single-use refresh rotation, 3-role RBAC + server-side hub scoping + analyst financial field masking, 6-layer `sqlglot` AST SQL guardrail, LangGraph parallel `Send` fan-out & non-blocking SSE streaming, offline unit testing. |
| **04** | [04_frontend_and_geospatial_ui.md](./04_frontend_and_geospatial_ui.md) | `frontend/` | Next.js 15 App Router & `'use client'` boundaries, React Context JWT hydration & refresh, SSR-safe dynamic Leaflet + PostGIS GeoJSON + CARTO basemaps, debounced server pagination, formula-injection-safe CSV export, SSE streaming Copilot UI, Power BI embedded BI hub. |
| **05** | [05_bi_infra_and_config.md](./05_bi_infra_and_config.md) | `bi/`, `infra/`, root configs, `.agents/`, `docs/` | Power BI Desktop star-schema modeling & DAX measures, Docker Compose non-clashing port mapping, multi-stage container builds, GCP Cloud Run scale-to-zero + Neon PostGIS, Terraform v2 IaC, AI harness rules & progressive disclosure. |

---

## 1. Full System Architecture

FleetIQ spans **6 Indian metro hubs** (Bengaluru, Mumbai, Delhi NCR, Hyderabad, Chennai, Pune) in **INR (₹)** and metric units (`km`, `L`/`kWh`), running on non-clashing local ports (`55432` Postgres, `8410` FastAPI, `3410` Next.js) while preserving standard container-internal ports (`5432`, `8000`, `3000`).

```mermaid
flowchart TD
    subgraph ClientLayer["Presentation Layer (Next.js 15 + Power BI)"]
        UI["Next.js 15 App Router (localhost:3410 / :3000)"]
        MAP["Leaflet + CARTO PostGIS Map (GeoJSON Polygons, Corridors, Hotspots)"]
        PBI["Power BI Desktop (Direct Connect to analytics.* Star Schema)"]
    end

    subgraph APILayer["FastAPI Backend (localhost:8410 / :8000)"]
        AUTH["Auth & RBAC Core (bcrypt, HS256 JWT, Refresh Rotation, Hub Scope)"]
        ROUTERS["Domain Routers (fleet, drivers, deliveries, customers, routes, vehicles, financials, ml, bi, admin)"]
        AI_API["AI Copilot Router (/api/ai/investigate, /stream SSE, /sql)"]
        GRAPH["LangGraph Multi-Agent Graph (Coordinator -> Parallel Send -> Synthesizer)"]
        GUARD["sqlglot AST Guardrail (6-Layer Read-Only + Role Financial Isolation)"]
    end

    subgraph DataMLLayer["Batch Data Engineering & ML Pipelines"]
        GEN["data_pipeline/generate_data.py (Seed=42, 18-Month Causal Sim)"]
        ETL["data_pipeline/etl_load.py (DDL Bootstrap + COPY FROM STDIN)"]
        ML["ml/score_and_persist.py (IsolationForest + HistGradientBoosting)"]
    end

    subgraph DBLayer["PostgreSQL 16 + PostGIS 3.4 (localhost:55432 / :5432)"]
        OPS["ops.* (12 3NF Tables + PostGIS GiST)"]
        ANA["analytics.* (6 Dims + 4 Facts Star Schema)"]
        MLS["ml.* (model_runs, fuel_anomalies, maintenance_risk)"]
        APP["app.* (users, refresh_tokens, ai_sessions, ai_messages, ai_audit_logs)"]
    end

    UI --> AUTH
    MAP --> ROUTERS
    UI --> ROUTERS
    UI --> AI_API
    PBI --> ANA

    AUTH --> APP
    ROUTERS --> OPS
    ROUTERS --> ANA
    ROUTERS --> MLS

    AI_API --> GRAPH
    AI_API --> GUARD
    GRAPH --> GUARD
    GUARD --> OPS
    GUARD --> ANA
    GUARD --> MLS

    GEN --> ETL
    ETL --> OPS
    ETL --> ANA
    ETL --> APP
    OPS --> ML
    ML --> MLS
```

---

## 2. Four-Schema PostgreSQL Separation & `fleetiq_readonly` Isolation

Instead of placing every table in `public`, FleetIQ separates concerns across **4 schemas** and enforces **two distinct `psycopg_pool.ConnectionPool` instances** in `backend/app/core/db.py`:

1. **`_app_pool` (`DATABASE_URL`, role `fleetiq_admin`)**: Used by FastAPI business routers, auth, admin refresh, ETL, and ML persistence.
2. **`_ro_pool` (`READONLY_DATABASE_URL`, role `fleetiq_readonly`)**: Exclusively used by LangGraph tools and the AI SQL sandbox. Enforces `default_transaction_read_only = on`, `SET LOCAL statement_timeout = '5000ms'`, `SELECT` on `ops`/`analytics`/`ml` ONLY, and **zero privileges on `app.*`**.

```mermaid
flowchart LR
    subgraph AppPool["Application Pool (_app_pool / fleetiq_admin)"]
        API["FastAPI Auth, Domain & Admin Routers"]
        PIPE["ETL & ML Persistence Scripts"]
    end

    subgraph RoPool["AI Read-Only Pool (_ro_pool / fleetiq_readonly)"]
        AGENTS["LangGraph Specialist Tools"]
        SANDBOX["AST-Guarded SQL Sandbox (/api/ai/sql)"]
    end

    subgraph Postgres["PostgreSQL 16 + PostGIS 3.4"]
        OPS["ops.* (12 OLTP + PostGIS Tables)"]
        ANA["analytics.* (Star Schema: 6 Dims, 4 Facts)"]
        MLS["ml.* (3 ML Prediction & Run Tables)"]
        APP["app.* (5 Auth, Chat & Audit Tables)"]
    end

    API -->|"Read / Write"| OPS
    API -->|"Read / Refresh"| ANA
    API -->|"Read / Rescore"| MLS
    API -->|"Read / Write"| APP
    PIPE -->|"COPY / TRUNCATE"| OPS
    PIPE -->|"Refresh / Persist"| ANA
    PIPE -->|"Persist"| MLS

    AGENTS -->|"SELECT Only (5s timeout)"| OPS
    AGENTS -->|"SELECT Only (5s timeout)"| ANA
    AGENTS -->|"SELECT Only (5s timeout)"| MLS
    SANDBOX -->|"SELECT Only (LIMIT <= 100)"| OPS
    SANDBOX -->|"SELECT Only (LIMIT <= 100)"| ANA
    SANDBOX -->|"SELECT Only (LIMIT <= 100)"| MLS
    SANDBOX -.->|"BLOCKED: InsufficientPrivilege + AST Guard"| APP
```

---

## 3. End-to-End Request Lifecycle (JWT + RBAC + Hub Scoping + Guardrail)

Every authenticated request passes through a strict chain of server-side checks — never trusting client-side UI hiding alone.

```mermaid
sequenceDiagram
    participant Client as Next.js Client
    participant Sec as security.py (JWT & RBAC)
    participant Filt as filters.py (Period & Masking)
    participant Router as FastAPI Router
    participant Guard as sql_guardrail.py (AST)
    participant DB as PostgreSQL (App / RO Pool)

    Client->>Sec: HTTP Request + Authorization Bearer JWT
    Sec->>Sec: decode_access_token (HS256 + exp + type=access)
    Sec->>DB: SELECT user_id, role, assigned_hub, is_active FROM app.users
    DB-->>Sec: Active User Record (401 if deactivated)
    Sec->>Sec: require_roles check (403 if analyst hits /financials or /admin)
    Sec->>Router: Inject current_user

    Router->>Sec: resolve_hub_scope(current_user, requested_hub)
    Note over Sec: Admin = All-India; Non-admin with assigned_hub = pinned (403 on cross-hub)
    Router->>Filt: build_period_clause(period) -> parameterized SQL bounds

    alt Standard Domain Endpoint
        Router->>DB: Parameterized SQL via _app_pool
        DB-->>Router: Result Rows
        Router->>Filt: mask_financial_rows(rows, current_user)
        Filt-->>Client: JSON Response (Financial fields stripped for analyst)
    else AI SQL Sandbox (/api/ai/sql)
        Router->>Guard: validate_and_rewrite_sql(sql, max_rows=100, user_role)
        Note over Guard: Single SELECT/UNION, no DDL/DML, no app.*, analyst financial AST block, LIMIT <= 100
        Guard->>DB: Execute via _ro_pool (fleetiq_readonly + 5s timeout)
        DB-->>Guard: Bounded Rows (<= 100)
        Router->>DB: INSERT audit record into app.ai_audit_logs
        Guard-->>Client: JSON Query Result
    end
```

---

## 4. LangGraph Parallel `Send` Fan-Out Multi-Agent Flow

FleetIQ's AI Copilot (`backend/app/agents/graph.py`) uses LangGraph's `Send` primitive to dispatch only the relevant domain specialists in parallel, merging their findings via an `Annotated[list[SpecialistFinding], operator.add]` reducer. When no LLM API key is configured (`effective_llm_provider == "mock"`), the graph runs deterministically using rule-based routing and grounded synthesis with zero hallucinated numbers.

```mermaid
flowchart TD
    Q["User Question + user_role + effective_hub"] --> COORD["coordinator_node (Hub Detection + RBAC-Aware Specialist Selection)"]

    COORD -->|"Send (parallel)"| D["delivery_analyst_node (MoM OTD, Hub Deltas, Delay Reasons)"]
    COORD -->|"Send (parallel)"| R["route_analyst_node (Worst PostGIS Zones & Corridors)"]
    COORD -->|"Send (parallel)"| V["vehicle_health_analyst_node (Breakdowns, ML Risk, ML Fuel Anomalies)"]
    COORD -->|"Send (admin & ops_manager ONLY)"| F["financial_analyst_node (Full Unit Economics & SLA Penalties)"]

    D -->|"operator.add reducer"| SYNTH["synthesizer_node (Grounded Deterministic Report + Optional LLM Polish)"]
    R -->|"operator.add reducer"| SYNTH
    V -->|"operator.add reducer"| SYNTH
    F -->|"operator.add reducer"| SYNTH

    SYNTH --> OUT["Structured Report (executive_summary, root_causes, recommendations, chart_spec, SSE done + ai_audit_logs)"]
```

---

## 5. ML 30-Day Temporal Embargo & Zero-Leakage Timeline

Both ML models enforce strict chronological splits so future outcomes never leak into training features, scalers, peer medians, or decision thresholds.

- **Model 1 — Fuel Anomaly Detector (`ml/fuel_anomaly.py`)**: `IsolationForest` + peer-class MAD directionality. `is_injected_anomaly` is **never** a model feature (evaluation-only). Rolling 5-refuel baselines use `.shift(1)` to exclude the current refuel.
- **Model 2 — 30-Day Maintenance Risk (`ml/maintenance_risk.py`)**: `HistGradientBoostingClassifier` predicting unplanned breakdown in `(t, t + 30 days]` using point-in-time features strictly `<= t` (including reconstructed historical odometer). A **mandatory 30-day embargo (`2026-07-01..2026-07-31`)** prevents label-horizon overlap between train (`<= 2026-06-30`, labels observing through `2026-07-30`) and test (`>= 2026-08-01`).

```mermaid
flowchart LR
    subgraph M1["Model 1: Fuel Anomaly Detector (IsolationForest)"]
        F_TR["Train Fit: 2025-06-01 to 2026-07-31 (Scaler, Peer MAD, IForest, 97.8th Pct Threshold)"] --> F_TE["Holdout Test: 2026-08-01 to 2026-11-30 (PR-AUC 1.00, F1 0.9718 vs 0.8903 Baseline)"]
    end

    subgraph M2["Model 2: Preventive Maintenance Risk (HistGradientBoosting)"]
        M_TR["Train Snapshots: 2025-07-01 to 2026-06-30 (Labels observe through 2026-07-30)"] --> M_EM["30-Day Embargo Quarantine: 2026-07-01 to 2026-07-31 (Zero Horizon Overlap)"]
        M_EM --> M_TE["Holdout Test: 2026-08-01 to 2026-10-31 (PR-AUC 0.4033 vs 0.1751 Baseline, ROC-AUC 0.7557)"]
        M_TE --> M_SC["Latest Fleet Scoring: 2026-11-30 (80 Vehicles -> 45 LOW, 20 MEDIUM, 15 HIGH)"]
    end
```

---

## 6. Honest Data Provenance & Scale

FleetIQ tracks explicit provenance on every operational table via the `data_source` column and **never misrepresents synthetic operational data as proprietary real-time telemetry**:

| Provenance Tag | Tables | Description |
| :--- | :--- | :--- |
| **`real_geo_india_v1`** | `ops.zones`, `ops.locations`, `ops.routes` | Real WGS84 (`EPSG:4326`) coordinates, closed zone polygons, and corridor `LineString` geometries across Bengaluru, Mumbai, Delhi NCR, Hyderabad, Chennai, and Pune. |
| **`synthetic_calibrated_v1`** | `ops.vehicles`, `ops.drivers`, `ops.customers`, `ops.deliveries`, `ops.delivery_events`, `ops.fuel_records`, `ops.maintenance_records`, `ops.operating_costs` | Deterministic (`seed = 42`), forward-simulated 18-month dataset (`2025-06-01` to `2026-11-30`): ~49,249 deliveries, ~147,734 lifecycle events, 80 vehicles, 120 drivers, 96 customers, 9,877 fuel logs, 522 maintenance records, and 540 monthly operating cost rows. |

---

## 7. Recommended Study Path

1. Start with **[01_sql_and_data_pipeline.md](./01_sql_and_data_pipeline.md)** to understand how real India geography and causal operational data flow into `ops.*` and `analytics.*`.
2. Continue to **[02_ml_models_and_evaluation.md](./02_ml_models_and_evaluation.md)** to see how zero-leakage ML models score `ops.*` data and persist predictions to `ml.*`.
3. Study **[03_backend_rbac_and_ai.md](./03_backend_rbac_and_ai.md)** to trace how FastAPI, RBAC, hub scoping, `sqlglot`, and LangGraph expose all 4 schemas safely.
4. Explore **[04_frontend_and_geospatial_ui.md](./04_frontend_and_geospatial_ui.md)** to learn how Next.js 15, Leaflet, Recharts, and SSE bring the platform to life.
5. Finish with **[05_bi_infra_and_config.md](./05_bi_infra_and_config.md)** to master Power BI DAX modeling, Docker Compose, Cloud Run deployment, and Terraform IaC.
