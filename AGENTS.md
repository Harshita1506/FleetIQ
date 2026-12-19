# AGENTS.md — FleetIQ AI Coding Harness Guide

FleetIQ is an end-to-end India multi-region commercial fleet analytics, BI, predictive ML, and multi-agent AI platform covering **6 metro hubs** (Bengaluru, Mumbai, Delhi NCR, Hyderabad, Chennai, Pune) in **INR (₹)**.

- **Stack:** PostgreSQL 16 + PostGIS 3.4 | Python 3.11 + FastAPI + LangGraph + Scikit-learn (`uv`) | Next.js 15 App Router + TypeScript + Tailwind + Recharts + Leaflet | Power BI Desktop (`analytics.*` star schema) | Docker Compose + GCP Cloud Run / Neon PostGIS.
- **Scale:** 18-month dataset (`2025-06-01` to `2026-11-30`), ~49,249 deliveries, 147,734 lifecycle events, 80 vehicles, 120 drivers, 9,877 fuel logs, 522 maintenance records.

---

## Localhost Port Map (Non-Clashing)

Never revert host ports to `5432`, `8000`, or `3000`. Keep Docker/Cloud Run container-internal ports intact.

| Service | Host / Local Dev URL | Docker Internal | Cloud Run Container Port | Env Var |
| :--- | :--- | :--- | :--- | :--- |
| **PostgreSQL 16 + PostGIS** | `localhost:55432` | `postgres:5432` | N/A (Neon PostGIS) | `POSTGRES_PORT=55432` |
| **FastAPI Backend** | `http://localhost:8410` | `http://backend:8000` | `8000` | `BACKEND_PORT=8410` |
| **Next.js 15 Frontend** | `http://localhost:3410` | `frontend:3000` | `3000` | `FRONTEND_PORT=3410` |

---

## Architecture & Progressive Disclosure Map

Read only the index or subsystem doc you need instead of scanning the entire repo:

- **Master File Index (every tracked file):** [`docs/file_catalog.md`](./docs/file_catalog.md)
- **Backend, Auth, LangGraph AI & Tests:** [`docs/files/backend.md`](./docs/files/backend.md)
- **SQL Schemas, Playbook, ETL & ML:** [`docs/files/data_sql_ml.md`](./docs/files/data_sql_ml.md)
- **Next.js 15 Frontend & PostGIS Map:** [`docs/files/frontend.md`](./docs/files/frontend.md)
- **Root Configs, Power BI, Infra & Docs:** [`docs/files/root_bi_infra_docs.md`](./docs/files/root_bi_infra_docs.md)
- **Workspace Rules:** [`.agents/rules/fleetiq-invariants.md`](./.agents/rules/fleetiq-invariants.md) & [`.agents/rules/dev-workflows.md`](./.agents/rules/dev-workflows.md)
- **Machine Index:** [`llms.txt`](./llms.txt)

```text
sql/            -> 4-schema PostGIS DDL (01..05), ERD, 6-file analytical SQL playbook + runner
data_pipeline/  -> Real India geo JSON, synthetic generator (seed=42), idempotent ETL, DB validator
ml/             -> Fuel anomaly (IsolationForest), maintenance risk (HistGB), scorer + joblib/eval JSON
backend/        -> FastAPI app, lazy psycopg pools, JWT/RBAC, LangGraph parallel fan-out, sqlglot guard, pytest
frontend/       -> Next.js 15 App Router (8 routes), AuthContext, AppShell, Leaflet PostGISMap
bi/             -> Power BI Desktop connection guide & DAX measures catalog
infra/          -> GCP Cloud Run deploy script (PowerShell) & Terraform v2 reference
docs/           -> Case study, data provenance, interview prep, progress log, file catalog + files/*
```

---

## Exact Verified Commands (Windows PowerShell 5.1)

> **Shell rule:** On Windows PowerShell 5.1, **never use `&&` or `||`** — chain commands with `;`.

```powershell
# 1. Environment & Python dependencies
Copy-Item .env.example .env ; uv sync --extra dev

# 2. Start PostgreSQL 16 + PostGIS on host port 55432 (or full stack)
docker compose up -d postgres
docker compose up -d --build

# 3. Bootstrap 4 schemas, load 12 ops tables, refresh analytics.*, seed 3 RBAC demo users
.venv\Scripts\python.exe -m data_pipeline.etl_load

# 4. Train, evaluate & persist ML models (add --from-csv for offline CSV evaluation)
.venv\Scripts\python.exe -m ml.score_and_persist

# 5. Validate data integrity, PostGIS ST_Contains, causal scenarios & fleetiq_readonly isolation
.venv\Scripts\python.exe -m data_pipeline.validate_data

# 6. Execute 18+ analytical SQL queries + EXPLAIN ANALYZE benchmarks
.venv\Scripts\python.exe sql\queries\run_playbook.py

# 7. Run automated test suite (20 tests: RBAC, JWT, SQL AST guard, ML embargo, LangGraph)
.venv\Scripts\pytest.exe -v

# 8. Python lint (Ruff)
.venv\Scripts\ruff.exe check .

# 9. Local FastAPI backend (http://localhost:8410)
.venv\Scripts\uvicorn.exe backend.app.main:app --reload --port 8410

# 10. Local Next.js frontend (http://localhost:3410) & production build check
npm --prefix frontend run dev
npm --prefix frontend run build
```

---

## Core Invariants (Must Never Be Violated)

1. **4-Schema PostgreSQL Separation:**
   - `ops.*` — 12 3NF operational tables + PostGIS `geometry`/`geography` (`EPSG:4326`) with GiST indexes.
   - `analytics.*` — Star schema (`dim_date`, `dim_zone`, `dim_vehicle`, `dim_driver`, `dim_route`, `dim_customer`, `fact_deliveries`, `fact_fuel`, `fact_maintenance`, `fact_daily_fleet_kpis`) refreshed via `analytics.refresh_star_schema()`.
   - `ml.*` — `model_runs`, `fuel_anomalies`, `maintenance_risk`.
   - `app.*` — `users`, `refresh_tokens`, `ai_sessions`, `ai_messages`, `ai_audit_logs`.
2. **Read-Only AI DB Isolation (`fleetiq_readonly`):**
   - `backend/app/core/db.py` maintains two separate `psycopg_pool.ConnectionPool` instances (`DATABASE_URL` vs `READONLY_DATABASE_URL`).
   - AI SQL execution uses `get_readonly_db()` (`fleetiq_readonly` role + `SET LOCAL statement_timeout = '5000ms'`). `fleetiq_readonly` has `SELECT` on `ops`, `analytics`, `ml` ONLY and **zero privileges on `app.*`**.
3. **AST-Validated SQL Guardrail (`backend/app/agents/sql_guardrail.py`):**
   - `validate_and_rewrite_sql()` parses PostgreSQL AST via `sqlglot`, allowing strictly a single `SELECT` or `UNION`, blocking DDL/DML/procedural keywords, blocking `app.*`/`pg_catalog`/`information_schema`/dangerous functions (`pg_sleep`, `pg_read_file`, `dblink`, etc.), and clamping `LIMIT <= 100`.
4. **3-Role RBAC & Demo Credentials (`backend/app/core/security.py`, `backend/app/routers/auth.py`):**
   - `admin` (`admin@fleetiq.in` / `Admin@123`): Full platform, Financials, ML/analytics refresh, User Management, AI Audit Logs.
   - `ops_manager` (`ops@fleetiq.in` / `Ops@123`): Ops, ML, AI Copilot, Financials, ML/analytics refresh; **blocked** from `/api/admin/users` & `/api/admin/audit-logs`.
   - `analyst` (`analyst@fleetiq.in` / `Analyst@123`): Fleet, Routes/Map, Vehicles, ML, AI Copilot; **blocked** from `/api/financials/*`, `/api/admin/*`, `/api/ml/rescore`, and LangGraph `financial_analyst`.
   - New signups (`/auth/signup`) always default to role `analyst`.
5. **ML Zero-Leakage & 30-Day Embargo (`ml/maintenance_risk.py`, `ml/fuel_anomaly.py`):**
   - Maintenance Risk (`HistGradientBoostingClassifier`): features strictly `<= t`, target in `(t, t+30]`; Train `2025-07-01..2026-06-30`, **Embargo `2026-07-01..2026-07-31`**, Test `2026-08-01..2026-10-31`. Never collapse the embargo.
   - Fuel Anomaly (`IsolationForest` + peer residual directionality): `is_injected_anomaly` is evaluation-only and **never** a model feature; Train `2025-06-01..2026-07-31`, Test `2026-08-01..2026-11-30`.
6. **Data Provenance (`data_source` column):**
   - `real_geo_india_v1`: `ops.zones`, `ops.locations`, `ops.routes` (real WGS84 coordinates & road corridors).
   - `synthetic_calibrated_v1`: deterministic (`seed = 42`) 18-month operational records. Never mislabel synthetic telemetry as proprietary real telemetry.

---

## Known Windows & Runtime Gotchas

- **Lazy DB Pool Init (`backend/app/core/db.py`):** Pools use `min_size=0` and open lazily on first query (not during `create_app()`), so tests and OpenAPI schema generation run without a live Postgres instance.
- **Lazy ML Router Import (`backend/app/routers/ml.py`):** `ml.score_and_persist.run_ml_pipeline` is imported lazily inside `POST /api/ml/rescore` to keep FastAPI cold starts light.
- **`TestClient` Hangs in Windows Sandbox:** Do not use Starlette/FastAPI `TestClient` in unit tests. Follow `backend/tests/test_security_and_rbac.py`, which uses **FastAPI 0.168 OpenAPI path inspection** (`create_app().openapi()["paths"]`) and direct function/guard calls.
- **Deterministic Offline AI Fallback:** When `GEMINI_API_KEY` and `OPENAI_API_KEY` are unset or placeholder (`your-...`), `Settings.effective_llm_provider` resolves to `"mock"` and LangGraph executes deterministic grounded synthesis with live DB tools (no hallucinated numbers).
- **Windows Sandbox `next build` EPERM:** If `npm --prefix frontend run build` transiently fails with `EPERM: operation not permitted, mkdir`, retry the same command up to twice.
