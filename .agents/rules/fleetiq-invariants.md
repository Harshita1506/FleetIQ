---
trigger: always_on
description: Non-negotiable FleetIQ invariants for localhost ports, PostgreSQL 4-schema isolation, RBAC, sqlglot AI SQL safety, ML zero-leakage embargo, and data provenance.
---

# FleetIQ Core Invariants

Follow these invariants on every code, SQL, ML, infra, or documentation change in `d:\PROJECTS\fleetIQ`.

## 1. Non-Clashing Localhost Ports

- **PostgreSQL 16 + PostGIS:** Host port `55432` (`localhost:55432`, `POSTGRES_PORT=55432`). Keep Docker container internal port `5432` (`postgres:5432`).
- **FastAPI Backend:** Host/dev port `8410` (`http://localhost:8410`, `BACKEND_PORT=8410`). Keep Docker internal (`backend:8000`) and Cloud Run container port `8000`.
- **Next.js Frontend:** Host/dev port `3410` (`http://localhost:3410`, `FRONTEND_PORT=3410`). Keep Docker internal and Cloud Run container port `3000`.
- Never revert host configs, fallbacks, scripts, or docs to default local ports `5432`, `8000`, or `3000`.

## 2. Database 4-Schema Separation & Read-Only AI Isolation

- Maintain strict separation across `ops` (12 3NF operational + PostGIS tables), `analytics` (star schema), `ml` (model runs & predictions), and `app` (users, refresh tokens, AI sessions/messages/audit logs).
- `fleetiq_readonly` (`READONLY_DATABASE_URL`) MUST ONLY have `SELECT` on `ops`, `analytics`, and `ml` — NEVER grant any privilege on `app.*`.
- All AI/copilot SQL execution MUST go through `backend.app.core.db.get_readonly_db()` which enforces `SET LOCAL statement_timeout = '5000ms'`.

## 3. AST-Validated Read-Only SQL Guardrail

- Any ad-hoc or AI-generated SQL MUST pass `backend.app.agents.sql_guardrail.validate_and_rewrite_sql()`:
  - Single PostgreSQL `SELECT` or `UNION` AST via `sqlglot`.
  - No multi-statement queries (`;`), no DDL/DML/procedural keywords, no `app.*` / `pg_catalog` / `information_schema`, no unsafe functions (`pg_sleep`, `pg_read_file`, `pg_ls_dir`, `dblink`, `lo_import`, `lo_export`, `copy`).
  - Enforce `LIMIT <= 100`.

## 4. Three-Role RBAC Enforcement

- Roles: `admin`, `ops_manager`, `analyst` (`backend/app/core/security.py`).
- `analyst` MUST NEVER access `/api/financials/*`, `/api/admin/*`, `/api/ml/rescore`, or the LangGraph `financial_analyst` specialist node.
- `ops_manager` may access `/api/financials/*`, `POST /api/ml/rescore`, and `POST /api/admin/refresh-analytics`, but MUST NEVER access `/api/admin/users` or `/api/admin/audit-logs`.
- Public `/auth/signup` MUST always assign role `'analyst'`.

## 5. ML Zero-Leakage & 30-Day Embargo Discipline

- **Maintenance Risk (`ml/maintenance_risk.py`):** Snapshot features on date `t` may ONLY use history `<= t` to predict unplanned repairs in `(t, t + 30 days]`. Preserve the strict 30-day embargo (`2026-07-01..2026-07-31`) between train (`2025-07-01..2026-06-30`) and test (`2026-08-01..2026-10-31`).
- **Fuel Anomaly (`ml/fuel_anomaly.py`):** `is_injected_anomaly` is strictly an offline evaluation label — NEVER include it as an input feature. Keep temporal train (`2025-06-01..2026-07-31`) strictly before test (`2026-08-01..2026-11-30`).

## 6. Data Provenance Honesty

- Every operational table carries `data_source`:
  - `real_geo_india_v1` for `ops.zones`, `ops.locations`, `ops.routes`.
  - `synthetic_calibrated_v1` (`seed = 42`) for operational delivery, fuel, maintenance, and cost records.
- Never claim synthetic records are proprietary real telemetry.

## 7. Runtime & Windows Safety

- Keep DB pools lazy (`min_size=0` in `backend/app/core/db.py`) so `create_app()` does not require live Postgres at import time.
- Keep `ml.score_and_persist` lazily imported inside `POST /api/ml/rescore` (`backend/app/routers/ml.py`).
- Preserve deterministic grounded synthesis fallback when LLM API keys are absent (`effective_llm_provider == "mock"`).
