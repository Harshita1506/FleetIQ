# FleetIQ — AI-Powered Fleet Operations & Logistics Intelligence Platform

[![Python 3.11](https://img.shields.io/badge/Python-3.11-blue.svg)](https://www.python.org/)
[![PostgreSQL 16 + PostGIS](https://img.shields.io/badge/PostgreSQL_16-PostGIS_3.4-336791.svg)](https://postgis.net/)
[![FastAPI](https://img.shields.io/badge/FastAPI-Backend-009688.svg)](https://fastapi.tiangolo.com/)
[![Next.js 15](https://img.shields.io/badge/Next.js-15_App_Router-black.svg)](https://nextjs.org/)
[![LangGraph](https://img.shields.io/badge/LangGraph-Multi--Agent_AI-10b981.svg)](https://langchain-ai.github.io/langgraph/)

**FleetIQ** is an end-to-end commercial fleet operations, geospatial analytics, business intelligence, predictive machine learning, and multi-agent AI decision-support platform modeling an **18-month India multi-region logistics network** (`2025-06-01` to `2026-11-30`) across **6 metro hubs** (Bengaluru, Mumbai, Delhi NCR, Hyderabad, Chennai, Pune) in **INR (₹)**.

> **New — Modular Study Hub:** Want a file-by-file, concept-first engineering walkthrough of the entire codebase (SQL, PostGIS, ML embargo design, FastAPI RBAC, LangGraph AI, Next.js 15, Leaflet, Power BI, Docker & Cloud Run)? Start at **[`docs/study/README.md`](./docs/study/README.md)**.

---

## Honest Dataset & Provenance Disclosure

Transparency is a first-class invariant in FleetIQ. **Synthetic operational records are never represented as real-time or proprietary corporate telemetry.** Every operational table carries an explicit `data_source` provenance tag:

| `data_source` Tag | Tables | Description & Scale |
| :--- | :--- | :--- |
| **`real_geo_india_v1`** | `ops.zones`, `ops.locations`, `ops.routes` | Real WGS84 (`EPSG:4326`) coordinates, 24 closed metro zone polygons, hub/warehouse/customer locations, and 48 Haversine-calibrated road corridor `LineString` geometries across 6 Indian metro hubs. |
| **`synthetic_calibrated_v1`** | `ops.vehicles`, `ops.drivers`, `ops.customers`, `ops.deliveries`, `ops.delivery_events`, `ops.fuel_records`, `ops.maintenance_records`, `ops.operating_costs` | Deterministically generated (`seed = 42`), forward-simulated 18-month operational dataset calibrated to Indian commercial logistics economics: **~49,249 deliveries**, **~147,734 lifecycle events**, **80 vehicles**, **120 drivers**, **96 customers**, **9,877 fuel logs**, **522 maintenance records**, and **540 monthly operating cost rows**. |

See [docs/data_provenance.md](./docs/data_provenance.md) for full calibration assumptions and embedded causal scenarios (including the flagship November 2026 `-10.98 pp` OTD drop).

---

## Architecture Overview

```mermaid
flowchart TD
    subgraph Client["Presentation Layer (localhost:3410 / :3000)"]
        WEB["Next.js 15 App Router (Command Centre, Explorers, Copilot, Admin)"]
        MAP["Leaflet + CARTO PostGIS Map (Zones, Corridors, Stops, Hotspots)"]
        PBI["Power BI Desktop (Direct Connect to analytics.* & ml.*)"]
    end

    subgraph Backend["FastAPI Backend (localhost:8410 / :8000)"]
        AUTH["JWT + bcrypt + Refresh Rotation + 3-Role RBAC & Hub Scoping"]
        API["Domain Routers (fleet, drivers, deliveries, customers, routes, vehicles, financials, ml, admin)"]
        AI["LangGraph Multi-Agent Copilot (/api/ai/investigate, /stream SSE, /sql)"]
        GUARD["sqlglot AST Guardrail (SELECT-only, Schema Allowlist, LIMIT <= 100)"]
    end

    subgraph Batch["Batch Data & ML Pipelines"]
        ETL["data_pipeline (generate_data -> etl_load COPY -> validate_data)"]
        ML["ml (IsolationForest Fuel Anomaly + HistGB 30d Maintenance Risk)"]
    end

    subgraph DB["PostgreSQL 16 + PostGIS 3.4 (localhost:55432 / :5432)"]
        OPS["ops.* (12 3NF Tables + PostGIS GiST)"]
        ANA["analytics.* (6 Dims + 4 Facts Star Schema)"]
        MLS["ml.* (model_runs, fuel_anomalies, maintenance_risk)"]
        APP["app.* (users, refresh_tokens, ai_sessions, ai_messages, ai_audit_logs)"]
    end

    WEB --> AUTH
    MAP --> API
    WEB --> API
    WEB --> AI
    PBI --> ANA

    AUTH --> APP
    API --> OPS
    API --> ANA
    API --> MLS
    AI --> GUARD
    GUARD -->|"fleetiq_readonly (5s timeout, NO app.*)"| OPS
    GUARD -->|"fleetiq_readonly"| ANA
    GUARD -->|"fleetiq_readonly"| MLS

    ETL --> OPS
    ETL --> ANA
    ETL --> APP
    OPS --> ML
    ML --> MLS
```

---

## Database 4-Schema Design (`PostgreSQL 16 + PostGIS 3.4`)

FleetIQ isolates workloads across four schemas and two separate lazy `psycopg_pool` connection pools (`DATABASE_URL` vs. `READONLY_DATABASE_URL`):

1. **`ops.*` (OLTP + PostGIS):** 12 normalized 3NF tables with `EPSG:4326` `geometry`/`geography` columns, spatial GiST indexes, and partial delay indexes (`idx_deliveries_delayed_partial`).
2. **`analytics.*` (Kimball Star Schema):** 6 conformed dimensions (`dim_date`, `dim_zone`, `dim_vehicle`, `dim_driver`, `dim_route`, `dim_customer`) and 4 facts (`fact_deliveries`, `fact_fuel`, `fact_maintenance`, `fact_daily_fleet_kpis`) atomically refreshed via `analytics.refresh_star_schema()`. Powers both REST analytics and Power BI Desktop.
3. **`ml.*` (Versioned ML Serving):** `model_runs`, `fuel_anomalies`, and `maintenance_risk` so FastAPI, LangGraph agents, and Power BI consume identical versioned predictions.
4. **`app.*` (Auth & AI Governance):** `users`, `refresh_tokens` (SHA-256 hashed), `ai_sessions`, `ai_messages`, and `ai_audit_logs`. The AI database role `fleetiq_readonly` has **zero privileges on `app.*`**.

---

## API Overview (FastAPI `http://localhost:8410/docs`)

All authenticated routes enforce JWT verification, 3-role RBAC (`admin`, `ops_manager`, `analyst`), server-side hub scoping (`assigned_hub` pinning for non-admins), and automatic financial-field masking for `analyst` users.

| Router Prefix | Key Endpoints | Access / Notes |
| :--- | :--- | :--- |
| **System** | `GET /health`, `GET /health/live`, `GET /health/ready` | Public health & DB readiness probes |
| **`/auth`** | `GET /demo-accounts`, `POST /signup`, `POST /login`, `POST /refresh`, `POST /logout`, `GET /me` | Public signup always assigns `analyst`; rotating refresh tokens |
| **`/api/fleet`** | `GET /overview`, `GET /daily-kpis`, `GET /monthly-trends`, `GET /drivers` | Authenticated; period (`1m`/`3m`/`6m`/`18m`/`YYYY-MM`) & hub scoped |
| **`/api/drivers`** | `GET /analytics`, `GET /{driver_id}` | Workforce KPIs, quartile/tenure/license cohorts, monthly scorecards |
| **`/api/deliveries`** | `GET ""`, `GET /{delivery_id}` | Server-side search, multi-facet filters, sorting, pagination, ordered event timeline |
| **`/api/customers`** | `GET /analytics`, `GET /{customer_id}` | SLA tier compliance (4h/6h/8h), industry breakdown, breach watchlists |
| **`/api/routes`** | `GET /performance`, `GET /zones-geojson`, `GET /corridors-geojson`, `GET /map-layers`, `GET /event-bottlenecks`, `GET /{route_id}` | Live PostGIS GeoJSON polygons, LineStrings, hotspots, `LEAD()` bottlenecks |
| **`/api/vehicles`** | `GET /health`, `GET /{vehicle_id}` | Fuel efficiency vs. peer class, maintenance history, ML risk & anomalies |
| **`/api/financials`** | `GET /summary` | **`admin` & `ops_manager` ONLY**; full unit economics & hub P&L (no double counting) |
| **`/api/ml`** | `GET /runs`, `GET /fuel-anomalies`, `GET /maintenance-risk`, `POST /rescore` | Read for all authenticated roles; `POST /rescore` restricted to `admin`/`ops_manager` |
| **`/api/ai`** | `GET /sessions`, `GET /sessions/{id}/messages`, `DELETE /sessions/{id}`, `POST /investigate`, `POST /investigate/stream` (SSE), `POST /sql` | Parallel LangGraph Copilot, live SSE trace streaming, AST-guarded read-only SQL sandbox |
| **`/api/admin`** | `GET /users`, `PATCH /users/{id}/role`, `GET /audit-logs`, `POST /refresh-analytics` | Users & audit logs strictly **`admin` ONLY**; star-schema refresh for `admin`/`ops_manager` |

---

## ML Methodology & Honest Limitations

FleetIQ ships two leakage-audited Scikit-learn models persisted to `ml.*` and `ml/artifacts/`:

1. **Preventive Maintenance Risk (`ml/maintenance_risk.py` — `HistGradientBoostingClassifier`):**
   - **Zero-Leakage Point-in-Time Features:** Snapshot features on date `t` use strictly history `<= t` (including reconstructed historical odometer) to predict unplanned breakdowns in `(t, t + 30 days]`.
   - **Strict 30-Day Embargo:** Train `2025-07-01..2026-06-30` → **Embargo `2026-07-01..2026-07-31`** → Holdout Test `2026-08-01..2026-10-31`, eliminating target-window overlap.
   - **Holdout Results:** **PR-AUC `0.4033`** vs. `0.1751` baseline (+130% lift), **ROC-AUC `0.7557`** vs. `0.6194` baseline, **Brier Score `0.119`**.
2. **Fuel Consumption Anomaly Detection (`ml/fuel_anomaly.py` — `IsolationForest` + Peer Residual Directionality):**
   - Unsupervised anomaly detector trained strictly on `2025-06-01..2026-07-31` and evaluated on `2026-08-01..2026-11-30`.
   - Adds a directional excess-burn gate so operations are alerted only to fuel waste/pilferage/degradation (not abnormally efficient highway coasting). `is_injected_anomaly` is strictly evaluation-only and **never** a model feature.
- **Honest Limitations:** Because operational telemetry is synthetically generated (`synthetic_calibrated_v1`), holdout metrics — especially the fuel anomaly detector's `1.0` PR-AUC on cleanly injected spikes — reflect controlled benchmark separability rather than noisy real-world CAN-bus/fuel-card telemetry. Real fleet deployments require sensor calibration, drift monitoring, and human-in-the-loop audit feedback.

---

## LangGraph Multi-Agent AI & 6-Layer SQL Guardrail

- **Parallel `Send` Fan-Out (`backend/app/agents/graph.py`):** The Coordinator analyzes the user's question and dispatches relevant domain specialists concurrently (`delivery_analyst`, `route_analyst`, `vehicle_health_analyst`, and RBAC-gated `financial_analyst`) before merging evidence into `synthesizer_node`.
- **RBAC Inside the Agent Graph:** `analyst` users are automatically stripped of `financial_analyst` before fan-out and blocked from querying financial columns via AST inspection.
- **Deterministic Offline Fallback:** When `GEMINI_API_KEY` and `OPENAI_API_KEY` are unset or placeholders, `effective_llm_provider` resolves to `"mock"` and synthesizes grounded reports directly from live PostgreSQL tool evidence with zero hallucinated metrics.
- **Read-Only SQL Guardrail (`backend/app/agents/sql_guardrail.py` + `fleetiq_readonly`):** Enforces PostgreSQL `sqlglot` AST parsing (single `SELECT`/`UNION`), blocks DDL/DML/procedural keywords, blocks `app.*`/`pg_catalog`/`information_schema` and unsafe functions (`pg_sleep`, `pg_read_file`, `dblink`, etc.), rewrites/clamps `LIMIT <= 100`, and executes inside `get_readonly_db()` with `SET LOCAL statement_timeout = '5000ms'`.

---

## Local Setup (Windows PowerShell 5.1)

> **Shell Note:** On Windows PowerShell 5.1, chain commands with `;` (never `&&` or `||`).

### Non-Clashing Localhost Port Map
| Service | Host / Local Dev URL | Docker Internal | Cloud Run Container | Env Var |
| :--- | :--- | :--- | :--- | :--- |
| **Next.js 15 Frontend** | `http://localhost:3410` | `frontend:3000` | `3000` | `FRONTEND_PORT=3410` |
| **FastAPI Backend** | `http://localhost:8410` (Docs: `/docs`) | `http://backend:8000` | `8000` | `BACKEND_PORT=8410` |
| **PostgreSQL 16 + PostGIS** | `localhost:55432` | `postgres:5432` | Neon PostGIS | `POSTGRES_PORT=55432` |

### Step-by-Step Quick Start

```powershell
# 1. Copy environment templates & install Python dependencies (requires Python 3.11+ and uv)
Copy-Item .env.example .env ; Copy-Item frontend\.env.example frontend\.env.local ; uv sync --extra dev

# 2. Start PostgreSQL 16 + PostGIS on localhost:55432
docker compose up -d postgres

# 3. Bootstrap 4 schemas, bulk-load 12 ops tables, refresh analytics.*, seed 3 RBAC demo users
.venv\Scripts\python.exe -m data_pipeline.etl_load

# 4. Train, evaluate & persist ML models (add --from-csv for offline CSV evaluation)
.venv\Scripts\python.exe -m ml.score_and_persist

# 5. Validate data integrity, PostGIS ST_Contains, causal signals & fleetiq_readonly isolation
.venv\Scripts\python.exe -m data_pipeline.validate_data

# 6. Run analytical SQL playbook (18+ queries + EXPLAIN ANALYZE), pytest & Ruff lint
.venv\Scripts\python.exe sql\queries\run_playbook.py ; .venv\Scripts\pytest.exe -v ; .venv\Scripts\ruff.exe check .
```

### Launch Full Stack

```powershell
# Option A: Full Docker Compose (postgres + backend + frontend)
docker compose up -d --build

# Option B: Local Dev Servers
# Terminal 1 (Backend on http://localhost:8410):
.venv\Scripts\uvicorn.exe backend.app.main:app --reload --port 8410

# Terminal 2 (Frontend on http://localhost:3410):
npm --prefix frontend install ; npm --prefix frontend run dev
```

Open **`http://localhost:3410`** -> click **Sign In** and use any of the **3 Demo Role Presets** (`Admin` / All India, `Ops Manager` / Mumbai Hub, `Analyst` / Bengaluru Hub) to explore RBAC and hub scoping immediately.

---

## Environment Variables Reference

| Variable | Location | Default / Example | Purpose |
| :--- | :--- | :--- | :--- |
| `POSTGRES_PORT` / `DATABASE_URL` | `.env` | `55432` / `postgresql://fleetiq_admin:...@localhost:55432/fleetiq` | Primary PostgreSQL + PostGIS app connection |
| `READONLY_DATABASE_URL` | `.env` | `postgresql://fleetiq_readonly:...@localhost:55432/fleetiq` | Dedicated read-only pool for LangGraph & AI SQL sandbox |
| `APP_ENV` | `.env` | `development` (`development` \| `staging` \| `production`) | Enforces strict `JWT_SECRET_KEY` safety checks when `production` |
| `JWT_SECRET_KEY` | `.env` | Dev fallback (must be >= 32 random chars in prod) | HS256 JWT signing secret |
| `CORS_ORIGINS` | `.env` | `http://localhost:3410` | Comma-separated allowed frontend origins |
| `BACKEND_PORT` / `FRONTEND_PORT` | `.env` | `8410` / `3410` | Non-clashing host port bindings |
| `LLM_PROVIDER` / `LLM_MODEL` | `.env` | `gemini` / `gemini-2.5-flash` | AI synthesis provider (`gemini` \| `openai` \| `mock`) |
| `GEMINI_API_KEY` / `OPENAI_API_KEY` | `.env` | Optional (falls back to grounded `mock` mode if unset) | External LLM API credentials |
| `NEXT_PUBLIC_API_BASE_URL` | `.env` / Docker build arg | `http://localhost:8410` | Backend base URL baked into Next.js client bundle |
| `NEXT_PUBLIC_CARTO_API_KEY` | `frontend/.env.local` | Optional (restrict to domain before deploy) | Authenticated CARTO raster basemap tiles (`Dark Matter` / `Voyager`) |
| `NEXT_PUBLIC_POWERBI_EMBED_URL` | `.env` | Optional | Published Power BI Service iframe embed URL for `/bi` |

---

## Deployment

### 1. Local / Self-Hosted Docker Compose
```powershell
docker compose up -d --build
```
Preserves container internal ports (`5432`, `8000`, `3000`) and maps host ports (`55432`, `8410`, `3410`) with healthcheck-ordered startup.

### 2. Google Cloud Run (Scale-to-Zero) + Neon PostGIS
1. Provision a Neon PostgreSQL + PostGIS database and run `data_pipeline.etl_load` + `ml.score_and_persist` against its `DATABASE_URL`.
2. Deploy both services to Cloud Run (`asia-south1`, Mumbai, `min_instances = 0`) using the PowerShell automation script:
   ```powershell
   .\infra\cloudrun\deploy_gcp.ps1 `
     -ProjectId "<your-gcp-project>" `
     -NeonDatabaseUrl "<neon-admin-url>" `
     -NeonReadonlyUrl "<neon-readonly-url>" `
     -JwtSecretKey "<strong-32+-char-secret>" `
     -GeminiApiKey "<optional-gemini-key>"
   ```
3. For declarative Infrastructure-as-Code (Artifact Registry, Secret Manager, Cloud Run v2), see [`infra/terraform/main.tf`](./infra/terraform/main.tf).

---

## Documentation & Modular Study Hub

- **Modular Study Hub (Start Here):** [`docs/study/README.md`](./docs/study/README.md)
  - [01 — SQL Schemas, PostGIS & Data Pipeline](./docs/study/01_sql_and_data_pipeline.md)
  - [02 — ML Models, Temporal Embargo & Evaluation](./docs/study/02_ml_models_and_evaluation.md)
  - [03 — FastAPI Backend, RBAC & LangGraph Multi-Agent AI](./docs/study/03_backend_rbac_and_ai.md)
  - [04 — Next.js 15 Frontend, Command Centre & Geospatial UI](./docs/study/04_frontend_and_geospatial_ui.md)
  - [05 — Power BI, Cloud Infrastructure, Root Configs & Docs](./docs/study/05_bi_infra_and_config.md)
- **Master File-by-File Catalog:** [`docs/file_catalog.md`](./docs/file_catalog.md)
- **AI Agent Harness & Rules:** [`AGENTS.md`](./AGENTS.md), [`GEMINI.md`](./GEMINI.md), [`CLAUDE.md`](./CLAUDE.md), [`llms.txt`](./llms.txt)
- **Database ERD & Analytical SQL Playbook:** [`sql/erd/erd.md`](./sql/erd/erd.md) & [`sql/queries/README.md`](./sql/queries/README.md)
- **Executive Case Study, Provenance & Interview Prep:** [`docs/case_study.md`](./docs/case_study.md), [`docs/data_provenance.md`](./docs/data_provenance.md), [`docs/interview_prep.md`](./docs/interview_prep.md)
- **Power BI Setup & DAX Measures:** [`bi/powerbi_setup_guide.md`](./bi/powerbi_setup_guide.md) & [`bi/dax_measures.md`](./bi/dax_measures.md)
