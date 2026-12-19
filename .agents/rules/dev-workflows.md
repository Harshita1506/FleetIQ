---
trigger: model_decision
description: Windows PowerShell 5.1 dev/test/build commands and step-by-step checklists when adding or modifying FleetIQ FastAPI endpoints, SQL schemas/queries, ML models, or Next.js 15 frontend pages.
---

# FleetIQ Development Workflows & Checklists

## Windows PowerShell 5.1 Command Reference

> Always use `;` instead of `&&` or `||` in Windows PowerShell 5.1.

```powershell
# Backend tests (20 tests) & lint
.venv\Scripts\pytest.exe -v
.venv\Scripts\ruff.exe check .

# Local servers (non-clashing ports)
.venv\Scripts\uvicorn.exe backend.app.main:app --reload --port 8410
npm --prefix frontend run dev

# Frontend production TypeScript + Next.js build
npm --prefix frontend run build

# Database, ETL, ML & SQL playbook
docker compose up -d postgres
.venv\Scripts\python.exe -m data_pipeline.etl_load
.venv\Scripts\python.exe -m ml.score_and_persist
.venv\Scripts\python.exe -m data_pipeline.validate_data
.venv\Scripts\python.exe sql\queries\run_playbook.py
```

## Testing Gotchas on Windows

- **Never use `TestClient` in pytest** inside the Windows sandbox — it hangs on ASGI lifespan/thread cleanup. Follow `backend/tests/test_security_and_rbac.py`: inspect `create_app().openapi()["paths"]` (FastAPI `0.168.3`) and invoke dependencies/guards/graph functions directly.
- **`next build` transient `EPERM`:** On Windows sandbox, `npm --prefix frontend run build` can occasionally hit `EPERM: operation not permitted, mkdir`. Retry up to twice before treating it as a real failure.

---

## Checklist: Adding or Modifying a FastAPI Endpoint

1. Place route in the matching domain router under `backend/app/routers/` (register any new router in `backend/app/main.py`).
2. Attach explicit auth dependency: `Depends(get_current_user)` for general authenticated routes, `Depends(require_roles("admin", "ops_manager"))` for financial/operational mutations, or `Depends(require_roles("admin"))` for user/audit governance.
3. Parameterize all SQL queries with `%s` tuples via `fetch_all` / `fetch_one` / `get_db()` — never interpolate user input into SQL strings.
4. Keep heavy ML imports lazy inside the endpoint handler (`backend/app/routers/ml.py` pattern).
5. Add OpenAPI path & RBAC test coverage in `backend/tests/test_security_and_rbac.py` and run `.venv\Scripts\pytest.exe -v`.

## Checklist: Adding or Modifying SQL Schemas or Playbook Queries

1. Preserve DDL ordering `sql/schema/01_*` through `05_*` so Docker `docker-entrypoint-initdb.d` and `data_pipeline/etl_load.py` remain idempotent (`IF NOT EXISTS`, `CREATE OR REPLACE`).
2. Update `sql/schema/05_indexes_and_grants.sql` whenever adding tables/columns that need GiST/B-tree indexes or `fleetiq_readonly` grants (NEVER grant `app.*` to `fleetiq_readonly`).
3. If changing `ops.*` fields consumed by BI, update `analytics.refresh_star_schema()` in `sql/schema/03_analytics_star_schema.sql` and `sql/erd/erd.md`.
4. Verify with `.venv\Scripts\python.exe -m data_pipeline.validate_data` and `.venv\Scripts\python.exe sql\queries\run_playbook.py`.

## Checklist: Modifying or Retraining an ML Model

1. Verify every feature at date `t` uses strictly historical data `<= t` and never references `is_injected_anomaly` or future targets.
2. Preserve temporal train/embargo/test boundaries and evaluate against heuristic baselines.
3. Re-generate artifacts via `.venv\Scripts\python.exe -m ml.score_and_persist --from-csv` (or live DB mode without `--from-csv`).
4. Confirm `.venv\Scripts\pytest.exe backend/tests/test_ml_leakage_and_metrics.py -v` passes all embargo and baseline-lift assertions.

## Checklist: Adding or Modifying a Next.js 15 Frontend Page

1. Add page under `frontend/src/app/<route>/page.tsx` wrapped in `<AppShell>` (except public `/login`).
2. Route all backend requests through `apiFetch()` in `frontend/src/lib/api.ts` (fallback `http://localhost:8410`, never default port `8000`).
3. If the route is role-restricted, gate navigation in `frontend/src/components/AppShell.tsx` AND render a clean access-denied fallback if visited directly by an unauthorized role.
4. For Leaflet / browser-only maps, dynamically import with `ssr: false` (following `PostGISMap.tsx`).
5. Run `npm --prefix frontend run build` and verify 0 TypeScript/lint/build errors.
