# CLAUDE.md — Claude Code Instructions for FleetIQ

Read [`AGENTS.md`](./AGENTS.md) first for the complete architecture, invariants, and gotchas. Additional rules live in [`.agents/rules/fleetiq-invariants.md`](./.agents/rules/fleetiq-invariants.md) and [`.agents/rules/dev-workflows.md`](./.agents/rules/dev-workflows.md), and every file in the repository is indexed in [`docs/file_catalog.md`](./docs/file_catalog.md).

## Localhost Ports (Non-Clashing)

- **PostgreSQL 16 + PostGIS:** `localhost:55432` (Docker internal `postgres:5432`)
- **FastAPI Backend:** `http://localhost:8410` (Docker/Cloud Run container `8000`)
- **Next.js 15 Frontend:** `http://localhost:3410` (Docker/Cloud Run container `3000`)

## Essential Commands (Windows PowerShell 5.1 — use `;`, not `&&`)

```powershell
.venv\Scripts\pytest.exe -v
.venv\Scripts\ruff.exe check .
.venv\Scripts\uvicorn.exe backend.app.main:app --reload --port 8410
npm --prefix frontend run dev
npm --prefix frontend run build
docker compose up -d postgres
.venv\Scripts\python.exe -m data_pipeline.etl_load
.venv\Scripts\python.exe -m ml.score_and_persist
```

## Critical Guardrails

- Keep `fleetiq_readonly` strictly isolated to `ops.*`, `analytics.*`, `ml.*` (never `app.*`) and preserve `sqlglot` AST `SELECT`-only + `LIMIT <= 100` enforcement.
- Preserve 3-role RBAC (`admin`, `ops_manager`, `analyst`) across FastAPI routes and LangGraph specialist fan-out.
- Preserve the ML 30-day temporal embargo (`2026-07-01..2026-07-31`) and `is_injected_anomaly` feature exclusion.
- Do not introduce Starlette `TestClient` into unit tests (hangs in Windows sandbox; inspect `create_app().openapi()["paths"]` instead).
