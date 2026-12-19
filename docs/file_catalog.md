# FleetIQ Master File-by-File Catalog

Complete quick-reference index of **all 142 tracked repository files** in `d:\PROJECTS\fleetIQ`, organized by directory with layer/port tags, one-line purposes, and links to both the **Modular Study Hub (`docs/study/`)** and compact deep-dive documentation.

## Non-Clashing Localhost Port Map

| Service | Host / Local Dev | Docker Internal | Cloud Run Container |
| :--- | :--- | :--- | :--- |
| **PostgreSQL 16 + PostGIS 3.4** | `localhost:55432` | `postgres:5432` | Neon PostGIS |
| **FastAPI Backend** | `http://localhost:8410` | `http://backend:8000` | `8000` |
| **Next.js 15 Frontend** | `http://localhost:3410` | `frontend:3000` | `3000` |

## Documentation & Study Hub Index

- **Modular Study Hub (Start Here — 6 files):** [`docs/study/README.md`](./study/README.md)
  - [`01_sql_and_data_pipeline.md`](./study/01_sql_and_data_pipeline.md) — `sql/` (14) & `data_pipeline/` (5)
  - [`02_ml_models_and_evaluation.md`](./study/02_ml_models_and_evaluation.md) — `ml/` & `ml/artifacts/` (8)
  - [`03_backend_rbac_and_ai.md`](./study/03_backend_rbac_and_ai.md) — `backend/` (28)
  - [`04_frontend_and_geospatial_ui.md`](./study/04_frontend_and_geospatial_ui.md) — `frontend/` (56)
  - [`05_bi_infra_and_config.md`](./study/05_bi_infra_and_config.md) — `bi/` (2), `infra/` (2), Root (10), `.agents/` (2), `docs/` (9)
- **Compact Symbol-Lookup Docs (`docs/files/`):** [`backend.md`](./files/backend.md) | [`data_sql_ml.md`](./files/data_sql_ml.md) | [`frontend.md`](./files/frontend.md) | [`root_bi_infra_docs.md`](./files/root_bi_infra_docs.md)

---

## 1. Root & AI Harness (10 Files)

| File | Layer / Port | Purpose | Study Guide |
| :--- | :--- | :--- | :--- |
| [`AGENTS.md`](../AGENTS.md) | AI Harness (Universal) | Primary coding-agent entry point: architecture, port map (`55432`/`8410`/`3410`), verified PowerShell commands, invariants, and Windows gotchas. | [05_bi_infra_and_config.md](./study/05_bi_infra_and_config.md) |
| [`GEMINI.md`](../GEMINI.md) | AI Harness (Antigravity / Gemini CLI) | Concise workspace instructions referencing `AGENTS.md`, `.agents/rules/`, and progressive-disclosure file docs. | [05_bi_infra_and_config.md](./study/05_bi_infra_and_config.md) |
| [`CLAUDE.md`](../CLAUDE.md) | AI Harness (Claude Code) | Concise Claude Code quick-start pointer referencing `AGENTS.md`, `.agents/rules/`, ports, and guardrails. | [05_bi_infra_and_config.md](./study/05_bi_infra_and_config.md) |
| [`llms.txt`](../llms.txt) | AI Harness (`llmstxt.org`) | Standard machine-readable index of FleetIQ docs, schemas, backend APIs, AI agents, ML pipeline, frontend routes, and infra. | [05_bi_infra_and_config.md](./study/05_bi_infra_and_config.md) |
| [`.env.example`](../.env.example) | Root Config (`55432`/`8410`/`3410`) | Environment template for Postgres, `fleetiq_readonly`, JWT, CORS (`http://localhost:3410`), backend/frontend ports, and LLM keys. | [05_bi_infra_and_config.md](./study/05_bi_infra_and_config.md) |
| [`.gitignore`](../.gitignore) | Root Config | Ignores `.env*`, `.venv/`, `node_modules/`, `.next/`, `__pycache__/`, `generated_raw/`, and local IDE artifacts. | [05_bi_infra_and_config.md](./study/05_bi_infra_and_config.md) |
| [`docker-compose.yml`](../docker-compose.yml) | Orchestration (`55432:5432`, `8410:8000`, `3410:3000`) | Three-service local Docker stack (`postgres` PostGIS 16-3.4, `backend`, `frontend`) with healthchecks and named volume. | [05_bi_infra_and_config.md](./study/05_bi_infra_and_config.md) |
| [`pyproject.toml`](../pyproject.toml) | Python Config (`uv`) | Python 3.11+ package manifest, runtime/dev dependencies (`fastapi`, `langgraph`, `sqlglot`, `scikit-learn`), pytest & Ruff config. | [05_bi_infra_and_config.md](./study/05_bi_infra_and_config.md) |
| [`uv.lock`](../uv.lock) | Python Lockfile | Deterministic `uv` dependency lockfile pinning all Python runtime and test packages. | [05_bi_infra_and_config.md](./study/05_bi_infra_and_config.md) |
| [`README.md`](../README.md) | Project Overview | Top-level portfolio README covering honest provenance, architecture, 4-schema DB, APIs, ML/AI guardrails, setup, deployment, and Study Hub. | [05_bi_infra_and_config.md](./study/05_bi_infra_and_config.md) |

---

## 2. `.agents/rules/` — Antigravity Workspace Rules (2 Files)

| File | Layer / Trigger | Purpose | Study Guide |
| :--- | :--- | :--- | :--- |
| [`.agents/rules/fleetiq-invariants.md`](../.agents/rules/fleetiq-invariants.md) | AI Rule (`always_on`) | Always-enforced guardrails for non-clashing ports, 4-schema isolation, `fleetiq_readonly`, RBAC, `sqlglot` AST, ML 30-day embargo, and provenance. | [05_bi_infra_and_config.md](./study/05_bi_infra_and_config.md) |
| [`.agents/rules/dev-workflows.md`](../.agents/rules/dev-workflows.md) | AI Rule (`model_decision`) | Windows PowerShell 5.1 dev/test/build commands and step-by-step checklists for endpoints, SQL, ML, and Next.js frontend changes. | [05_bi_infra_and_config.md](./study/05_bi_infra_and_config.md) |

---

## 3. `sql/` — PostgreSQL 16 + PostGIS Schemas, ERD & Analytical Playbook (14 Files)

| File | Layer / Port | Purpose | Study Guide |
| :--- | :--- | :--- | :--- |
| [`sql/schema/01_extensions_schemas_roles.sql`](../sql/schema/01_extensions_schemas_roles.sql) | DB DDL (`55432`) | Enables `postgis`, `pgcrypto`, `pg_trgm`; creates `ops`, `analytics`, `ml`, `app` schemas and `fleetiq_readonly` role. | [01_sql_and_data_pipeline.md](./study/01_sql_and_data_pipeline.md) |
| [`sql/schema/02_ops_schema.sql`](../sql/schema/02_ops_schema.sql) | DB DDL (`ops.*`) | Defines 12 normalized 3NF operational tables with PostGIS `EPSG:4326` geometry/geography columns and `data_source` provenance. | [01_sql_and_data_pipeline.md](./study/01_sql_and_data_pipeline.md) |
| [`sql/schema/03_analytics_star_schema.sql`](../sql/schema/03_analytics_star_schema.sql) | DB DDL (`analytics.*`) | Defines 6 dimensions (`dim_*`), 4 facts (`fact_deliveries`, `fact_fuel`, `fact_maintenance`, `fact_daily_fleet_kpis`), and `analytics.refresh_star_schema()`. | [01_sql_and_data_pipeline.md](./study/01_sql_and_data_pipeline.md) |
| [`sql/schema/04_ml_and_app_schema.sql`](../sql/schema/04_ml_and_app_schema.sql) | DB DDL (`ml.*`, `app.*`) | Defines ML tables (`model_runs`, `fuel_anomalies`, `maintenance_risk`) and App RBAC/AI tables (`users`, `refresh_tokens`, `ai_*`). | [01_sql_and_data_pipeline.md](./study/01_sql_and_data_pipeline.md) |
| [`sql/schema/05_indexes_and_grants.sql`](../sql/schema/05_indexes_and_grants.sql) | DB DDL (Indexes & Security) | Creates PostGIS GiST, partial delay, composite B-tree, and trigram indexes; grants `SELECT` on `ops`/`analytics`/`ml` ONLY to `fleetiq_readonly`. | [01_sql_and_data_pipeline.md](./study/01_sql_and_data_pipeline.md) |
| [`sql/erd/erd.md`](../sql/erd/erd.md) | DB Documentation | Mermaid ERD and relationship breakdown across all 4 schemas (`ops`, `analytics`, `ml`, `app`). | [01_sql_and_data_pipeline.md](./study/01_sql_and_data_pipeline.md) |
| [`sql/queries/README.md`](../sql/queries/README.md) | SQL Playbook Docs | Index and technical guide for the 18+ analytical queries and `EXPLAIN ANALYZE` index benchmarks. | [01_sql_and_data_pipeline.md](./study/01_sql_and_data_pipeline.md) |
| [`sql/queries/01_fleet_kpi_and_mom_trends.sql`](../sql/queries/01_fleet_kpi_and_mom_trends.sql) | Analytical SQL (Module A) | Executive fleet KPIs, MoM OTD deltas (`LAG`), rolling averages, and hub-level delivery scorecards. | [01_sql_and_data_pipeline.md](./study/01_sql_and_data_pipeline.md) |
| [`sql/queries/02_route_geospatial_and_delay_diagnostics.sql`](../sql/queries/02_route_geospatial_and_delay_diagnostics.sql) | Analytical SQL (Module B) | PostGIS spatial length/containment checks, route detour efficiency, delay drivers, and `LEAD()` lifecycle bottlenecks. | [01_sql_and_data_pipeline.md](./study/01_sql_and_data_pipeline.md) |
| [`sql/queries/03_vehicle_health_fuel_and_downtime.sql`](../sql/queries/03_vehicle_health_fuel_and_downtime.sql) | Analytical SQL (Module C) | Vehicle fuel efficiency vs. rated benchmarks, unplanned breakdown trends, downtime hours, and repair costs. | [01_sql_and_data_pipeline.md](./study/01_sql_and_data_pipeline.md) |
| [`sql/queries/04_driver_cohorts_and_rankings.sql`](../sql/queries/04_driver_cohorts_and_rankings.sql) | Analytical SQL (Module A) | Driver experience/license cohort performance, `DENSE_RANK()` hub rankings, and productivity metrics. | [01_sql_and_data_pipeline.md](./study/01_sql_and_data_pipeline.md) |
| [`sql/queries/05_financial_profitability_and_failure_impact.sql`](../sql/queries/05_financial_profitability_and_failure_impact.sql) | Analytical SQL (Module D) | Cost per delivery vs. cost per successful delivery, regional P&L margins, and INR failure/delay penalty attribution. | [01_sql_and_data_pipeline.md](./study/01_sql_and_data_pipeline.md) |
| [`sql/queries/06_explain_analyze_index_benchmarks.sql`](../sql/queries/06_explain_analyze_index_benchmarks.sql) | DB Performance SQL | `EXPLAIN (ANALYZE, BUFFERS)` benchmarks verifying PostGIS GiST, partial, and composite B-tree index scan plans. | [01_sql_and_data_pipeline.md](./study/01_sql_and_data_pipeline.md) |
| [`sql/queries/run_playbook.py`](../sql/queries/run_playbook.py) | SQL Runner CLI (`55432`) | Executes all 6 playbook `.sql` files against `DATABASE_URL` (`localhost:55432` default) and reports row counts & timings. | [01_sql_and_data_pipeline.md](./study/01_sql_and_data_pipeline.md) |

---

## 4. `data_pipeline/` — Real-Geo Data Generator, ETL & Validator (5 Files)

| File | Layer / Port | Purpose | Study Guide |
| :--- | :--- | :--- | :--- |
| [`data_pipeline/__init__.py`](../data_pipeline/__init__.py) | Data Pipeline Package | Marks `data_pipeline` as an importable Python package. | [01_sql_and_data_pipeline.md](./study/01_sql_and_data_pipeline.md) |
| [`data_pipeline/geo/india_hubs_zones.json`](../data_pipeline/geo/india_hubs_zones.json) | Real Geo Data (`real_geo_india_v1`) | Real WGS84 coordinates, bounding zone polygons, and corridor nodes for 6 Indian metro hubs (BLR, BOM, DEL, HYD, MAA, PNQ). | [01_sql_and_data_pipeline.md](./study/01_sql_and_data_pipeline.md) |
| [`data_pipeline/generate_data.py`](../data_pipeline/generate_data.py) | Data Generator (`synthetic_calibrated_v1`) | Deterministic (`seed=42`) 18-month dataset generator (~49,249 deliveries, 80 vehicles, 120 drivers) with 3 embedded causal scenarios. | [01_sql_and_data_pipeline.md](./study/01_sql_and_data_pipeline.md) |
| [`data_pipeline/etl_load.py`](../data_pipeline/etl_load.py) | ETL CLI (`55432`) | Idempotently executes `sql/schema/01..05`, bulk-loads 12 `ops.*` tables via `COPY`, refreshes `analytics.*`, and seeds 3 RBAC demo users. | [01_sql_and_data_pipeline.md](./study/01_sql_and_data_pipeline.md) |
| [`data_pipeline/validate_data.py`](../data_pipeline/validate_data.py) | Data QA CLI (`55432`) | Verifies row counts, PostGIS `ST_Contains`, causal signals (Nov 2026 OTD drop, anomalies), and `fleetiq_readonly` isolation. | [01_sql_and_data_pipeline.md](./study/01_sql_and_data_pipeline.md) |

---

## 5. `ml/` — Predictive Maintenance & Fuel Anomaly Models (8 Files)

| File | Layer / Port | Purpose | Study Guide |
| :--- | :--- | :--- | :--- |
| [`ml/__init__.py`](../ml/__init__.py) | ML Package | Marks `ml` as an importable Python package. | [02_ml_models_and_evaluation.md](./study/02_ml_models_and_evaluation.md) |
| [`ml/fuel_anomaly.py`](../ml/fuel_anomaly.py) | ML Pipeline (Unsupervised) | `IsolationForest` + peer residual directionality fuel anomaly detector with temporal holdout and zero `is_injected_anomaly` leakage. | [02_ml_models_and_evaluation.md](./study/02_ml_models_and_evaluation.md) |
| [`ml/maintenance_risk.py`](../ml/maintenance_risk.py) | ML Pipeline (Supervised) | `HistGradientBoostingClassifier` 30-day breakdown risk model with strict 30-day embargo (`2026-07-01..2026-07-31`). | [02_ml_models_and_evaluation.md](./study/02_ml_models_and_evaluation.md) |
| [`ml/score_and_persist.py`](../ml/score_and_persist.py) | ML CLI (`55432`) | Trains, evaluates, exports artifacts, and persists `ml.model_runs`, `ml.fuel_anomalies`, `ml.maintenance_risk` (default DB mode / `--from-csv`). | [02_ml_models_and_evaluation.md](./study/02_ml_models_and_evaluation.md) |
| [`ml/artifacts/fuel_anomaly_eval.json`](../ml/artifacts/fuel_anomaly_eval.json) | ML Eval Artifact | Offline evaluation metrics (PR-AUC `1.0`, precision@50 `1.0`), split dates, and feature importances for fuel anomaly detector. | [02_ml_models_and_evaluation.md](./study/02_ml_models_and_evaluation.md) |
| [`ml/artifacts/fuel_anomaly_model.joblib`](../ml/artifacts/fuel_anomaly_model.joblib) | ML Binary Artifact | Serialized Scikit-learn `IsolationForest` model bundle generated by `ml.fuel_anomaly`. | [02_ml_models_and_evaluation.md](./study/02_ml_models_and_evaluation.md) |
| [`ml/artifacts/maintenance_risk_eval.json`](../ml/artifacts/maintenance_risk_eval.json) | ML Eval Artifact | Verified embargo windows, baseline vs. model PR-AUC (`0.4033` vs `0.1751`) / ROC-AUC (`0.7557`), and risk tier distribution. | [02_ml_models_and_evaluation.md](./study/02_ml_models_and_evaluation.md) |
| [`ml/artifacts/maintenance_risk_model.joblib`](../ml/artifacts/maintenance_risk_model.joblib) | ML Binary Artifact | Serialized Scikit-learn `HistGradientBoostingClassifier` model bundle generated by `ml.maintenance_risk`. | [02_ml_models_and_evaluation.md](./study/02_ml_models_and_evaluation.md) |

---

## 6. `backend/` — FastAPI API, RBAC, LangGraph AI & Tests (28 Files)

| File | Layer / Port | Purpose | Study Guide |
| :--- | :--- | :--- | :--- |
| [`backend/Dockerfile`](../backend/Dockerfile) | Container (`8000` internal / `8410` host) | Python 3.11-slim + `uv` backend container image exposing container port `8000` for Docker Compose and Cloud Run. | [03_backend_rbac_and_ai.md](./study/03_backend_rbac_and_ai.md) |
| [`backend/app/__init__.py`](../backend/app/__init__.py) | Backend Package | Marks `backend.app` as a Python package. | [03_backend_rbac_and_ai.md](./study/03_backend_rbac_and_ai.md) |
| [`backend/app/main.py`](../backend/app/main.py) | FastAPI Entrypoint (`8410`) | `create_app()` factory enforcing production JWT safety, CORS, lifespan pool cleanup, 11 domain routers, and `/health` (`live`/`ready`) probes. | [03_backend_rbac_and_ai.md](./study/03_backend_rbac_and_ai.md) |
| [`backend/app/core/config.py`](../backend/app/core/config.py) | Backend Config | Pydantic `Settings` for `APP_ENV`, `DATABASE_URL`/`READONLY_DATABASE_URL`, JWT production guard, CORS (`http://localhost:3410`), and LLM provider. | [03_backend_rbac_and_ai.md](./study/03_backend_rbac_and_ai.md) |
| [`backend/app/core/db.py`](../backend/app/core/db.py) | DB Connection Pools | Lazy `psycopg_pool` pools (`min_size=0`) separating app DB from `fleetiq_readonly` (enforcing `5000ms` statement timeout). | [03_backend_rbac_and_ai.md](./study/03_backend_rbac_and_ai.md) |
| [`backend/app/core/filters.py`](../backend/app/core/filters.py) | Period & Field Masking | Shared period clause builder (`1m`/`3m`/`6m`/`18m`/`YYYY-MM`), hub validation, and automatic financial-field masking for `analyst` responses. | [03_backend_rbac_and_ai.md](./study/03_backend_rbac_and_ai.md) |
| [`backend/app/core/security.py`](../backend/app/core/security.py) | Auth & RBAC | bcrypt password hashing, HS256 JWT access tokens, SHA-256 refresh tokens, `get_current_user`, `require_roles()`, and `resolve_hub_scope()`. | [03_backend_rbac_and_ai.md](./study/03_backend_rbac_and_ai.md) |
| [`backend/app/agents/__init__.py`](../backend/app/agents/__init__.py) | AI Agents Package | Marks `backend.app.agents` as a Python package. | [03_backend_rbac_and_ai.md](./study/03_backend_rbac_and_ai.md) |
| [`backend/app/agents/sql_guardrail.py`](../backend/app/agents/sql_guardrail.py) | AI SQL Security | 6-layer `sqlglot` PostgreSQL AST validator enforcing single `SELECT`/`UNION`, `ops`/`analytics`/`ml` allowlist, role financial AST block, and `LIMIT <= 100`. | [03_backend_rbac_and_ai.md](./study/03_backend_rbac_and_ai.md) |
| [`backend/app/agents/tools.py`](../backend/app/agents/tools.py) | AI Domain Tools | Grounded SQL evidence fetchers for Delivery, Route, Vehicle Health, and Financial specialists plus `run_readonly_sql_tool`. | [03_backend_rbac_and_ai.md](./study/03_backend_rbac_and_ai.md) |
| [`backend/app/agents/graph.py`](../backend/app/agents/graph.py) | LangGraph Multi-Agent | Parallel `Send` fan-out (Coordinator -> 4 RBAC-aware Specialists -> Synthesizer) with Gemini/OpenAI/mock fallback & SSE streaming. | [03_backend_rbac_and_ai.md](./study/03_backend_rbac_and_ai.md) |
| [`backend/app/routers/__init__.py`](../backend/app/routers/__init__.py) | Routers Package | Marks `backend.app.routers` as a Python package. | [03_backend_rbac_and_ai.md](./study/03_backend_rbac_and_ai.md) |
| [`backend/app/routers/auth.py`](../backend/app/routers/auth.py) | API (`/auth/*`) | Demo accounts helper, signup (`analyst` default), login, rotating refresh token, logout, and `/auth/me`. | [03_backend_rbac_and_ai.md](./study/03_backend_rbac_and_ai.md) |
| [`backend/app/routers/fleet.py`](../backend/app/routers/fleet.py) | API (`/api/fleet/*` & `/api/drivers/*`) | Executive overview, daily KPIs, monthly trends, driver scorecards, workforce cohort analytics, and driver detail profile. | [03_backend_rbac_and_ai.md](./study/03_backend_rbac_and_ai.md) |
| [`backend/app/routers/deliveries.py`](../backend/app/routers/deliveries.py) | API (`/api/deliveries/*`) | Server-side filtered, sorted, paginated deliveries explorer with KPI summary and ordered `ops.delivery_events` timeline detail. | [03_backend_rbac_and_ai.md](./study/03_backend_rbac_and_ai.md) |
| [`backend/app/routers/customers.py`](../backend/app/routers/customers.py) | API (`/api/customers/*`) | Customer SLA compliance by account tier (4h/6h/8h), industry segment, SLA breach watchlists, and individual customer scorecards. | [03_backend_rbac_and_ai.md](./study/03_backend_rbac_and_ai.md) |
| [`backend/app/routers/routes.py`](../backend/app/routers/routes.py) | API (`/api/routes/*`) | Corridor efficiency, PostGIS GeoJSON zones/corridors/map-layers (locations, stops, hotspots), `LEAD()` bottlenecks, and route detail. | [03_backend_rbac_and_ai.md](./study/03_backend_rbac_and_ai.md) |
| [`backend/app/routers/vehicles.py`](../backend/app/routers/vehicles.py) | API (`/api/vehicles/*`) | Fleet fuel/maintenance health summaries, monthly trends, and per-vehicle detail with peer efficiency & ML risk joins. | [03_backend_rbac_and_ai.md](./study/03_backend_rbac_and_ai.md) |
| [`backend/app/routers/financials.py`](../backend/app/routers/financials.py) | API (`/api/financials/*`) | Restricted (`admin`, `ops_manager` only): monthly unit economics, hub P&L margins, operating cost breakdown without double counting. | [03_backend_rbac_and_ai.md](./study/03_backend_rbac_and_ai.md) |
| [`backend/app/routers/ml.py`](../backend/app/routers/ml.py) | API (`/api/ml/*`) | ML model runs, fuel anomalies, maintenance risk predictions, and RBAC-restricted `POST /api/ml/rescore` (lazy ML import). | [03_backend_rbac_and_ai.md](./study/03_backend_rbac_and_ai.md) |
| [`backend/app/routers/ai.py`](../backend/app/routers/ai.py) | API (`/api/ai/*`) | Copilot chat sessions CRUD, sync investigation, SSE streaming (`/investigate/stream`), direct SQL sandbox, and audit logging. | [03_backend_rbac_and_ai.md](./study/03_backend_rbac_and_ai.md) |
| [`backend/app/routers/admin.py`](../backend/app/routers/admin.py) | API (`/api/admin/*`) | User listing & role updates (`admin`), AI audit log viewer (`admin`), and `analytics.refresh_star_schema()` trigger (`admin`/`ops_manager`). | [03_backend_rbac_and_ai.md](./study/03_backend_rbac_and_ai.md) |
| [`backend/tests/test_agents_eval.py`](../backend/tests/test_agents_eval.py) | Pytest (AI Agents) | Verifies hub detection, Coordinator RBAC filtering (`analyst` blocked from `financial_analyst`), and parallel mocked graph synthesis. | [03_backend_rbac_and_ai.md](./study/03_backend_rbac_and_ai.md) |
| [`backend/tests/test_financials_and_hub_scoping.py`](../backend/tests/test_financials_and_hub_scoping.py) | Pytest (Financials & Hub Scope) | Verifies operating cost integration without double counting and server-side `resolve_hub_scope` enforcement across routers. | [03_backend_rbac_and_ai.md](./study/03_backend_rbac_and_ai.md) |
| [`backend/tests/test_ml_leakage_and_metrics.py`](../backend/tests/test_ml_leakage_and_metrics.py) | Pytest (ML Quality) | Verifies maintenance 30-day embargo window, PR-AUC/ROC-AUC lift over baseline, and fuel anomaly temporal split & precision@50. | [03_backend_rbac_and_ai.md](./study/03_backend_rbac_and_ai.md) |
| [`backend/tests/test_security_and_rbac.py`](../backend/tests/test_security_and_rbac.py) | Pytest (Auth & OpenAPI) | Verifies bcrypt, JWT roundtrip, 3-role RBAC guards, and FastAPI OpenAPI route registration (without Windows-hanging `TestClient`). | [03_backend_rbac_and_ai.md](./study/03_backend_rbac_and_ai.md) |
| [`backend/tests/test_slice2b_extensions_and_rbac.py`](../backend/tests/test_slice2b_extensions_and_rbac.py) | Pytest (Phase 2B Extensions) | Comprehensive tests for Deliveries, Drivers, Customers, Route detail/map-layers, period filtering, and analyst financial field masking. | [03_backend_rbac_and_ai.md](./study/03_backend_rbac_and_ai.md) |
| [`backend/tests/test_sql_guardrail.py`](../backend/tests/test_sql_guardrail.py) | Pytest (SQL Security) | Verifies `LIMIT 100` injection/clamping and blocks SQL injection, DML/DDL, `app.users`, `pg_catalog`, `pg_sleep`, and analyst financial queries. | [03_backend_rbac_and_ai.md](./study/03_backend_rbac_and_ai.md) |

---

## 7. `frontend/` — Next.js 15 App Router Web Application (56 Files)

### 7.1 Build, Config & Container (9 Files)
| File | Layer / Port | Purpose | Study Guide |
| :--- | :--- | :--- | :--- |
| [`frontend/Dockerfile`](../frontend/Dockerfile) | Container (`3000` internal / `3410` host) | Multi-stage Node 20 Alpine standalone build (`ARG NEXT_PUBLIC_API_BASE_URL=http://localhost:8410`, container `PORT=3000`). | [04_frontend_and_geospatial_ui.md](./study/04_frontend_and_geospatial_ui.md) |
| [`frontend/.env.example`](../frontend/.env.example) | Frontend Env Template | Documents browser-exposed `NEXT_PUBLIC_API_URL` and `NEXT_PUBLIC_CARTO_API_KEY` with domain-restriction guidance. | [04_frontend_and_geospatial_ui.md](./study/04_frontend_and_geospatial_ui.md) |
| [`frontend/package.json`](../frontend/package.json) | Frontend Manifest (`3410`) | Next.js 15.1.6, React 19, Recharts, Leaflet, Lucide, Tailwind; `dev`/`start` bound to `-p 3410`. | [04_frontend_and_geospatial_ui.md](./study/04_frontend_and_geospatial_ui.md) |
| [`frontend/package-lock.json`](../frontend/package-lock.json) | NPM Lockfile | Deterministic npm dependency lockfile for `frontend/`. | [04_frontend_and_geospatial_ui.md](./study/04_frontend_and_geospatial_ui.md) |
| [`frontend/tsconfig.json`](../frontend/tsconfig.json) | TypeScript Config | Strict Next.js TypeScript compiler configuration and `@/*` path alias. | [04_frontend_and_geospatial_ui.md](./study/04_frontend_and_geospatial_ui.md) |
| [`frontend/next.config.ts`](../frontend/next.config.ts) | Next.js Config | Standalone output and `reactStrictMode: true` configuration. | [04_frontend_and_geospatial_ui.md](./study/04_frontend_and_geospatial_ui.md) |
| [`frontend/next-env.d.ts`](../frontend/next-env.d.ts) | TypeScript Ambient | Auto-generated Next.js TypeScript ambient type definitions. | [04_frontend_and_geospatial_ui.md](./study/04_frontend_and_geospatial_ui.md) |
| [`frontend/tailwind.config.ts`](../frontend/tailwind.config.ts) | Styling Config | Tailwind CSS v3 content paths, custom dark-ember surface tokens, and font variables. | [04_frontend_and_geospatial_ui.md](./study/04_frontend_and_geospatial_ui.md) |
| [`frontend/postcss.config.mjs`](../frontend/postcss.config.mjs) | PostCSS Config | Tailwind CSS and Autoprefixer PostCSS pipeline config. | [04_frontend_and_geospatial_ui.md](./study/04_frontend_and_geospatial_ui.md) |

### 7.2 Shared Libraries & React Contexts (6 Files)
| File | Layer | Purpose | Study Guide |
| :--- | :--- | :--- | :--- |
| [`frontend/src/lib/api.ts`](../frontend/src/lib/api.ts) | API Client (`8410`) | Typed `apiFetch` (`http://localhost:8410` fallback), 401 refresh rotation, INR/Indian number formatters, and `streamInvestigationSSE`. | [04_frontend_and_geospatial_ui.md](./study/04_frontend_and_geospatial_ui.md) |
| [`frontend/src/lib/commandCentre.ts`](../frontend/src/lib/commandCentre.ts) | Command Centre Types | Shared DTO types, query string builder, OTD/risk tone mappers, and daily fleet utilization math. | [04_frontend_and_geospatial_ui.md](./study/04_frontend_and_geospatial_ui.md) |
| [`frontend/src/lib/geospatial.ts`](../frontend/src/lib/geospatial.ts) | Geospatial Utilities | GeoJSON types, real WGS84 hub coordinates, CARTO tile URL builder, SLA zone colors, and XSS-safe `escapeHtml`. | [04_frontend_and_geospatial_ui.md](./study/04_frontend_and_geospatial_ui.md) |
| [`frontend/src/lib/operations.ts`](../frontend/src/lib/operations.ts) | Operations Utilities | IST date/delay/tier/industry formatters, formula-injection-safe `downloadCsv()`, and Deliveries/Drivers/Customers types. | [04_frontend_and_geospatial_ui.md](./study/04_frontend_and_geospatial_ui.md) |
| [`frontend/src/context/AuthContext.tsx`](../frontend/src/context/AuthContext.tsx) | Auth & Filter State | React Context managing JWT hydration, login/signup/logout, RBAC flags, hub-scope pinning, and global `periodFilter`. | [04_frontend_and_geospatial_ui.md](./study/04_frontend_and_geospatial_ui.md) |
| [`frontend/src/context/PageTransitionContext.tsx`](../frontend/src/context/PageTransitionContext.tsx) | Transition Portal | Shared-element button-to-page morph overlay, kinetic section ripples, and reduced-motion-safe smooth scroll. | [04_frontend_and_geospatial_ui.md](./study/04_frontend_and_geospatial_ui.md) |

### 7.3 App Router Layout, Styles & Pages (13 Files)
| File | Route / Layer | Purpose | Study Guide |
| :--- | :--- | :--- | :--- |
| [`frontend/src/app/globals.css`](../frontend/src/app/globals.css) | Global Styles | Tailwind directives, tabular-num rules, Leaflet dark overrides, and reduced-motion-aware landing animations. | [04_frontend_and_geospatial_ui.md](./study/04_frontend_and_geospatial_ui.md) |
| [`frontend/src/app/layout.tsx`](../frontend/src/app/layout.tsx) | Root Layout | Next.js App Router root HTML layout loading Google Fonts, Leaflet CSS, `AuthProvider`, `PageTransitionProvider`, and `AppShell`. | [04_frontend_and_geospatial_ui.md](./study/04_frontend_and_geospatial_ui.md) |
| [`frontend/src/app/page.tsx`](../frontend/src/app/page.tsx) | Route `/` | Dual-mode root: renders `LandingPage` for guests and `FleetCommandCentre` for authenticated users. | [04_frontend_and_geospatial_ui.md](./study/04_frontend_and_geospatial_ui.md) |
| [`frontend/src/app/login/page.tsx`](../frontend/src/app/login/page.tsx) | Route `/login` | Sign-in / sign-up screen with 1-click Demo Role Presets (`Admin`, `Ops Manager`, `Analyst`) and auth-success morph. | [04_frontend_and_geospatial_ui.md](./study/04_frontend_and_geospatial_ui.md) |
| [`frontend/src/app/routes/page.tsx`](../frontend/src/app/routes/page.tsx) | Route `/routes` (Module B) | SSR-safe dynamic `PostGISMap`, corridor efficiency table, delay reasons chart, `LEAD()` bottlenecks, and `MapInspectorDrawer`. | [04_frontend_and_geospatial_ui.md](./study/04_frontend_and_geospatial_ui.md) |
| [`frontend/src/app/deliveries/page.tsx`](../frontend/src/app/deliveries/page.tsx) | Route `/deliveries` (Module B) | Debounced server-paginated Deliveries & SLA Explorer with multi-facet filters, CSV export, and `DeliveryDetailDrawer`. | [04_frontend_and_geospatial_ui.md](./study/04_frontend_and_geospatial_ui.md) |
| [`frontend/src/app/vehicles/page.tsx`](../frontend/src/app/vehicles/page.tsx) | Route `/vehicles` (Module C) | Vehicle health KPIs, ML baseline-vs-model eval cards, 30-day maintenance risk queue, and fuel anomaly alerts. | [04_frontend_and_geospatial_ui.md](./study/04_frontend_and_geospatial_ui.md) |
| [`frontend/src/app/drivers/page.tsx`](../frontend/src/app/drivers/page.tsx) | Route `/drivers` (Module A/B) | Driver workforce KPIs, tenure/license cohort charts, sortable paginated roster, CSV export, and `DriverDetailDrawer`. | [04_frontend_and_geospatial_ui.md](./study/04_frontend_and_geospatial_ui.md) |
| [`frontend/src/app/customers/page.tsx`](../frontend/src/app/customers/page.tsx) | Route `/customers` (Module B) | Customer SLA tier (4h/6h/8h) & industry analytics, breach exposure filter, CSV export, and `CustomerDetailDrawer`. | [04_frontend_and_geospatial_ui.md](./study/04_frontend_and_geospatial_ui.md) |
| [`frontend/src/app/financials/page.tsx`](../frontend/src/app/financials/page.tsx) | Route `/financials` (Module D) | RBAC-restricted (`admin`/`ops_manager`) unit economics, monthly revenue/margin chart, and 6-hub P&L table. | [04_frontend_and_geospatial_ui.md](./study/04_frontend_and_geospatial_ui.md) |
| [`frontend/src/app/copilot/page.tsx`](../frontend/src/app/copilot/page.tsx) | Route `/copilot` (Module E) | LangGraph Multi-Agent AI Copilot with persistent sessions, live SSE specialist trace stream, charts, and read-only SQL sandbox. | [04_frontend_and_geospatial_ui.md](./study/04_frontend_and_geospatial_ui.md) |
| [`frontend/src/app/bi/page.tsx`](../frontend/src/app/bi/page.tsx) | Route `/bi` (Module F) | Power BI Desktop star-schema connection panel (`localhost:55432`), 4-page blueprint, and optional iframe embed view. | [04_frontend_and_geospatial_ui.md](./study/04_frontend_and_geospatial_ui.md) |
| [`frontend/src/app/admin/page.tsx`](../frontend/src/app/admin/page.tsx) | Route `/admin` (Module F) | Admin-only control plane: user RBAC editor, AI audit log viewer, star-schema refresh, and ML rescore triggers. | [04_frontend_and_geospatial_ui.md](./study/04_frontend_and_geospatial_ui.md) |

### 7.4 Core Shell, Command Centre, Geospatial & Operations Components (13 Files)
| File | Layer | Purpose | Study Guide |
| :--- | :--- | :--- | :--- |
| [`frontend/src/components/AppShell.tsx`](../frontend/src/components/AppShell.tsx) | Layout Chrome | Authenticated sidebar (RBAC-filtered), responsive mobile drawer, and sticky Period + Hub context bar. | [04_frontend_and_geospatial_ui.md](./study/04_frontend_and_geospatial_ui.md) |
| [`frontend/src/components/FleetCommandCentre.tsx`](../frontend/src/components/FleetCommandCentre.tsx) | Command Centre | Executive dashboard orchestrating 10–11 parallel API fetches, month drill-down, and unified drawer state. | [04_frontend_and_geospatial_ui.md](./study/04_frontend_and_geospatial_ui.md) |
| [`frontend/src/components/PostGISMap.tsx`](../frontend/src/components/PostGISMap.tsx) | Geospatial Map | Client-only Leaflet `L.canvas` map with 9 persistent `L.LayerGroup`s, CARTO dark/voyager basemaps, and click inspection. | [04_frontend_and_geospatial_ui.md](./study/04_frontend_and_geospatial_ui.md) |
| [`frontend/src/components/command-centre/ExecutiveKpiGrid.tsx`](../frontend/src/components/command-centre/ExecutiveKpiGrid.tsx) | Command Centre | 6-card executive KPI strip with daily fleet utilization math and role-aware 6th card (Financials vs. Customer SLA). | [04_frontend_and_geospatial_ui.md](./study/04_frontend_and_geospatial_ui.md) |
| [`frontend/src/components/command-centre/OperationalAlertsPanel.tsx`](../frontend/src/components/command-centre/OperationalAlertsPanel.tsx) | Command Centre | Prioritized live alert cards merging backend anomalies & worst corridors with 1-click AI Copilot deep links. | [04_frontend_and_geospatial_ui.md](./study/04_frontend_and_geospatial_ui.md) |
| [`frontend/src/components/command-centre/DeliveryPerformanceChart.tsx`](../frontend/src/components/command-centre/DeliveryPerformanceChart.tsx) | Command Centre | Dual-axis Recharts `ComposedChart` (Monthly/Daily toggle) with click-to-focus month cross-filtering. | [04_frontend_and_geospatial_ui.md](./study/04_frontend_and_geospatial_ui.md) |
| [`frontend/src/components/command-centre/IndiaHubMatrix.tsx`](../frontend/src/components/command-centre/IndiaHubMatrix.tsx) | Command Centre | 6-hub interactive matrix with Admin click-to-filter and locked unauthorized hub badges for hub-scoped roles. | [04_frontend_and_geospatial_ui.md](./study/04_frontend_and_geospatial_ui.md) |
| [`frontend/src/components/command-centre/OperationalWatchlists.tsx`](../frontend/src/components/command-centre/OperationalWatchlists.tsx) | Command Centre | Dual tabbed watchlists for at-risk routes/zones, high-risk vehicles, fuel anomalies, and driver rankings. | [04_frontend_and_geospatial_ui.md](./study/04_frontend_and_geospatial_ui.md) |
| [`frontend/src/components/command-centre/CommandCentreDrawer.tsx`](../frontend/src/components/command-centre/CommandCentreDrawer.tsx) | Command Centre | Unified slide-over drill-down drawer for delayed orders, vehicles, drivers, and routes. | [04_frontend_and_geospatial_ui.md](./study/04_frontend_and_geospatial_ui.md) |
| [`frontend/src/components/geospatial/MapInspectorDrawer.tsx`](../frontend/src/components/geospatial/MapInspectorDrawer.tsx) | Geospatial | Slide-over inspector for clicked hubs, PostGIS zones, corridors (lazy-fetched), and incident hotspots. | [04_frontend_and_geospatial_ui.md](./study/04_frontend_and_geospatial_ui.md) |
| [`frontend/src/components/operations/DeliveryDetailDrawer.tsx`](../frontend/src/components/operations/DeliveryDetailDrawer.tsx) | Operations | Slide-over delivery inspector with SLA status, optional INR financials, and ordered lifecycle event timeline. | [04_frontend_and_geospatial_ui.md](./study/04_frontend_and_geospatial_ui.md) |
| [`frontend/src/components/operations/DriverDetailDrawer.tsx`](../frontend/src/components/operations/DriverDetailDrawer.tsx) | Operations | Slide-over driver scorecard with monthly OTD line chart, assigned vehicles, fuel summary, and recent trips. | [04_frontend_and_geospatial_ui.md](./study/04_frontend_and_geospatial_ui.md) |
| [`frontend/src/components/operations/CustomerDetailDrawer.tsx`](../frontend/src/components/operations/CustomerDetailDrawer.tsx) | Operations | Slide-over customer SLA scorecard with tier window, monthly OTD chart, delay attribution, and recent orders. | [04_frontend_and_geospatial_ui.md](./study/04_frontend_and_geospatial_ui.md) |

### 7.5 Reusable UI Primitives & Public Landing Components (15 Files)
| File | Layer | Purpose | Study Guide |
| :--- | :--- | :--- | :--- |
| [`frontend/src/components/ui/DataTable.tsx`](../frontend/src/components/ui/DataTable.tsx) | UI Primitive | Generic `DataTable<T>` with search, sorting, skeletons, retry banner, empty state, and clickable rows. | [04_frontend_and_geospatial_ui.md](./study/04_frontend_and_geospatial_ui.md) |
| [`frontend/src/components/ui/DetailDrawer.tsx`](../frontend/src/components/ui/DetailDrawer.tsx) | UI Primitive | Accessible slide-over modal dialog with backdrop blur, sticky header/footer, and `Escape` dismissal. | [04_frontend_and_geospatial_ui.md](./study/04_frontend_and_geospatial_ui.md) |
| [`frontend/src/components/ui/KpiCard.tsx`](../frontend/src/components/ui/KpiCard.tsx) | UI Primitive | Executive KPI card with semantic top accent bar, tabular monospace value, delta pill, and optional click mode. | [04_frontend_and_geospatial_ui.md](./study/04_frontend_and_geospatial_ui.md) |
| [`frontend/src/components/ui/StatusBadge.tsx`](../frontend/src/components/ui/StatusBadge.tsx) | UI Primitive | Compact semantic status badge (`orange`/`emerald`/`cyan`/`amber`/`rose`/`slate`) with optional dot. | [04_frontend_and_geospatial_ui.md](./study/04_frontend_and_geospatial_ui.md) |
| [`frontend/src/components/ui/SkeletonCard.tsx`](../frontend/src/components/ui/SkeletonCard.tsx) | UI Primitive | Animated pulse loading placeholder matching `KpiCard` geometry. | [04_frontend_and_geospatial_ui.md](./study/04_frontend_and_geospatial_ui.md) |
| [`frontend/src/components/ui/SkeletonTable.tsx`](../frontend/src/components/ui/SkeletonTable.tsx) | UI Primitive | Animated pulse table loading placeholder preventing layout shift. | [04_frontend_and_geospatial_ui.md](./study/04_frontend_and_geospatial_ui.md) |
| [`frontend/src/components/ui/index.ts`](../frontend/src/components/ui/index.ts) | UI Primitive | Barrel re-export of all UI primitives and TypeScript prop interfaces. | [04_frontend_and_geospatial_ui.md](./study/04_frontend_and_geospatial_ui.md) |
| [`frontend/src/components/landing/LandingPage.tsx`](../frontend/src/components/landing/LandingPage.tsx) | Public Landing | Public FleetIQ showcase page with scroll-reveal sections, capability cards, India network map, and login CTAs. | [04_frontend_and_geospatial_ui.md](./study/04_frontend_and_geospatial_ui.md) |
| [`frontend/src/components/landing/FleetIQLogo.tsx`](../frontend/src/components/landing/FleetIQLogo.tsx) | Public Landing | Reusable SVG corridor-node FleetIQ brand emblem and wordmark (`sm`/`md`/`lg`). | [04_frontend_and_geospatial_ui.md](./study/04_frontend_and_geospatial_ui.md) |
| [`frontend/src/components/landing/indiaNetworkData.ts`](../frontend/src/components/landing/indiaNetworkData.ts) | Public Landing | Static WGS84 6-hub/24-zone cartographic data and SVG projection helpers. | [04_frontend_and_geospatial_ui.md](./study/04_frontend_and_geospatial_ui.md) |
| [`frontend/src/components/landing/HeroNetworkVisual.tsx`](../frontend/src/components/landing/HeroNetworkVisual.tsx) | Public Landing | Interactive dark hero network horizon projecting the 6 metro hubs with animated corridor telemetry flows. | [04_frontend_and_geospatial_ui.md](./study/04_frontend_and_geospatial_ui.md) |
| [`frontend/src/components/landing/IndiaNetworkSection.tsx`](../frontend/src/components/landing/IndiaNetworkSection.tsx) | Public Landing | Interactive India silhouette SVG map with cursor spotlight and clickable hub zone breakdown. | [04_frontend_and_geospatial_ui.md](./study/04_frontend_and_geospatial_ui.md) |
| [`frontend/src/components/landing/InteractiveBackground.tsx`](../frontend/src/components/landing/InteractiveBackground.tsx) | Public Landing | Full-viewport HTML5 `<canvas>` ambient particle field and Bezier energy streams for Landing & Login. | [04_frontend_and_geospatial_ui.md](./study/04_frontend_and_geospatial_ui.md) |
| [`frontend/src/components/landing/MagneticButton.tsx`](../frontend/src/components/landing/MagneticButton.tsx) | Public Landing | Tactile magnetic CTA button/link integrated with `PageTransitionContext` morph navigation. | [04_frontend_and_geospatial_ui.md](./study/04_frontend_and_geospatial_ui.md) |
| [`frontend/src/components/landing/SpotlightCard.tsx`](../frontend/src/components/landing/SpotlightCard.tsx) | Public Landing | Zero-re-render CSS-variable cursor spotlight card for Landing capabilities and Login role presets. | [04_frontend_and_geospatial_ui.md](./study/04_frontend_and_geospatial_ui.md) |

---

## 8. `bi/` — Power BI Semantic Model & DAX (2 Files)

| File | Layer / Port | Purpose | Study Guide |
| :--- | :--- | :--- | :--- |
| [`bi/dax_measures.md`](../bi/dax_measures.md) | BI / DAX | Ready-to-use Power BI DAX measures for OTD %, MoM deltas, unit economics, fuel burn, and ML risk tiers. | [05_bi_infra_and_config.md](./study/05_bi_infra_and_config.md) |
| [`bi/powerbi_setup_guide.md`](../bi/powerbi_setup_guide.md) | BI Setup (`55432`) | Step-by-step Power BI Desktop connection guide to PostgreSQL `localhost:55432` (or Neon) `analytics.*` star schema. | [05_bi_infra_and_config.md](./study/05_bi_infra_and_config.md) |

---

## 9. `infra/` — Google Cloud Run & Terraform (2 Files)

| File | Layer / Port | Purpose | Study Guide |
| :--- | :--- | :--- | :--- |
| [`infra/cloudrun/deploy_gcp.ps1`](../infra/cloudrun/deploy_gcp.ps1) | Cloud Deploy (PowerShell) | End-to-end Cloud Build + Cloud Run (`asia-south1`, scale-to-zero) + Neon PostGIS deployment script. | [05_bi_infra_and_config.md](./study/05_bi_infra_and_config.md) |
| [`infra/terraform/main.tf`](../infra/terraform/main.tf) | IaC (`8000`/`3000` Cloud Run) | Terraform reference provisioning Artifact Registry, Secret Manager, and Cloud Run v2 backend (`8000`) & frontend (`3000`) services. | [05_bi_infra_and_config.md](./study/05_bi_infra_and_config.md) |

---

## 10. `docs/` — Modular Study Hub, Narrative & Deep-Dive Documentation (15 Files)

| File | Layer | Purpose | Link |
| :--- | :--- | :--- | :--- |
| [`docs/study/README.md`](./study/README.md) | Modular Study Hub | Master architecture guide with 5 Mermaid diagrams (system, 4-schema, request lifecycle, LangGraph, ML embargo) and curriculum index. | [study/README.md](./study/README.md) |
| [`docs/study/01_sql_and_data_pipeline.md`](./study/01_sql_and_data_pipeline.md) | Study Guide 01 | Complete file-by-file concept & code walkthrough for `sql/` (14) and `data_pipeline/` (5). | [01_sql_and_data_pipeline.md](./study/01_sql_and_data_pipeline.md) |
| [`docs/study/02_ml_models_and_evaluation.md`](./study/02_ml_models_and_evaluation.md) | Study Guide 02 | Complete file-by-file concept & code walkthrough for `ml/` and `ml/artifacts/` (8). | [02_ml_models_and_evaluation.md](./study/02_ml_models_and_evaluation.md) |
| [`docs/study/03_backend_rbac_and_ai.md`](./study/03_backend_rbac_and_ai.md) | Study Guide 03 | Complete file-by-file concept & code walkthrough for `backend/` (28). | [03_backend_rbac_and_ai.md](./study/03_backend_rbac_and_ai.md) |
| [`docs/study/04_frontend_and_geospatial_ui.md`](./study/04_frontend_and_geospatial_ui.md) | Study Guide 04 | Complete file-by-file concept & code walkthrough for `frontend/` (56). | [04_frontend_and_geospatial_ui.md](./study/04_frontend_and_geospatial_ui.md) |
| [`docs/study/05_bi_infra_and_config.md`](./study/05_bi_infra_and_config.md) | Study Guide 05 | Complete file-by-file concept & code walkthrough for `bi/`, `infra/`, root configs, `.agents/rules/`, and `docs/`. | [05_bi_infra_and_config.md](./study/05_bi_infra_and_config.md) |
| [`docs/case_study.md`](./case_study.md) | Business Case Study | Executive diagnostic case study quantifying the November 2026 OTD decline, root causes, and INR financial impact. | [05_bi_infra_and_config.md](./study/05_bi_infra_and_config.md) |
| [`docs/data_provenance.md`](./data_provenance.md) | Data Governance | Explicit provenance specification distinguishing `real_geo_india_v1` from `synthetic_calibrated_v1` and causal assumptions. | [05_bi_infra_and_config.md](./study/05_bi_infra_and_config.md) |
| [`docs/interview_prep.md`](./interview_prep.md) | Architecture Walkthrough | Deep-dive technical Q&A covering 4-schema PostGIS design, ML embargo validation, RBAC, and LangGraph guardrails. | [05_bi_infra_and_config.md](./study/05_bi_infra_and_config.md) |
| [`docs/progress_log.md`](./progress_log.md) | Delivery Ledger | Milestone verification status across the build sprint, non-clashing port migration, and live-DB checklist. | [05_bi_infra_and_config.md](./study/05_bi_infra_and_config.md) |
| [`docs/file_catalog.md`](./file_catalog.md) | Master Index | This file — complete 142-file quick-reference catalog linking every tracked file to the Modular Study Hub. | Self |
| [`docs/files/backend.md`](./files/backend.md) | Compact Lookup (Backend) | Symbol-level quick lookup for `backend/` files. | [files/backend.md](./files/backend.md) |
| [`docs/files/data_sql_ml.md`](./files/data_sql_ml.md) | Compact Lookup (Data/SQL/ML) | Symbol-level quick lookup for `sql/`, `data_pipeline/`, and `ml/` files. | [files/data_sql_ml.md](./files/data_sql_ml.md) |
| [`docs/files/frontend.md`](./files/frontend.md) | Compact Lookup (Frontend) | Compact component/route lookup for `frontend/` files. | [files/frontend.md](./files/frontend.md) |
| [`docs/files/root_bi_infra_docs.md`](./files/root_bi_infra_docs.md) | Compact Lookup (Root/BI/Infra) | Compact lookup for root config, Power BI, Terraform/Cloud Run, and narrative documentation files. | [files/root_bi_infra_docs.md](./files/root_bi_infra_docs.md) |
