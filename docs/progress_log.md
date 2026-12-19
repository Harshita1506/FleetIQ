# FleetIQ Development Progress Log

Tracks completed milestones, verification status, pending items, and open issues across the 14-day build sprint.

## Milestone Status

| # | Milestone | Status | Verification |
| :-: | :--- | :--- | :--- |
| 1 | **Days 1–2:** Monorepo, Docker PostGIS & 4-Schema DDL | ✅ Code Complete (Pending live Docker boot) | 5 modular PostgreSQL 16 + PostGIS 3.4 DDL files, `docker-compose.yml`, ERD |
| 2 | **Days 3–4:** India Real-Geo Data Pipeline & Star Schema | ✅ Verified | Generated 49,249 deliveries, 147,734 events, 9,877 fuel logs, 522 maint logs; Oct->Nov OTD -10.98 pp verified |
| 3 | **Days 5–6:** Analytical SQL Playbook & `EXPLAIN ANALYZE` | ✅ Code Complete | 6 domain SQL files (18+ queries incl. recursive CTE, PostGIS, `LAG`/`LEAD`, `EXPLAIN ANALYZE`) + runner |
| 4 | **Days 7–8:** ML Models (Fuel Anomaly & Maintenance Risk) | ✅ Verified | Trained & evaluated with strict temporal embargo: Maint PR-AUC `0.403` vs `0.175` baseline (`ROC-AUC 0.756`); Fuel PR-AUC `1.0` |
| 5 | **Days 9–10:** FastAPI Backend, RBAC & LangGraph Multi-Agent AI | ✅ Verified | **20/20 pytest passing** (RBAC guards, JWT, 11 SQL AST guardrail attacks blocked, parallel LangGraph routing & synthesis) |
| 6 | **Days 11–12:** Next.js 15 Frontend, PostGIS Map & Power BI Layer | ✅ Verified | `next build` passed with 0 TS/lint errors across all 8 routes + Power BI DAX catalog & setup guide |
| 7 | **Days 13–14:** Tests, GCP Cloud Run + Neon Deploy & Portfolio Docs | ✅ Code Complete | `deploy_gcp.ps1`, `infra/terraform/main.tf`, `README.md`, `case_study.md`, `interview_prep.md`, `data_provenance.md` |
| 8 | **Post-Sprint:** Non-Clashing Local Ports, File Catalog & AI Harness | ✅ Complete | Migrated localhost host ports to `55432` (PostgreSQL), `8410` (FastAPI), `3410` (Next.js) while preserving container internal ports (`5432`/`8000`/`3000`); added file-by-file documentation (`docs/file_catalog.md`, `docs/files/*.md`) and AI-harness guides (`AGENTS.md`, `GEMINI.md`, `CLAUDE.md`, `llms.txt`, `.agents/`) |

## Remaining Live-DB Verification Steps (Once Docker Desktop is Started)
1. Start Docker Desktop on Windows.
2. Run `docker compose up -d postgres`.
3. Run `.venv\Scripts\python.exe -m data_pipeline.etl_load` (bootstraps 4 schemas, bulk loads all 12 tables, refreshes star schema, seeds 3 RBAC demo users).
4. Run `.venv\Scripts\python.exe -m ml.score_and_persist` (persists model runs & scored predictions into `ml.*`).
5. Run `.venv\Scripts\python.exe -m data_pipeline.validate_data` & `.venv\Scripts\python.exe sql\queries\run_playbook.py`.
6. Start full stack with `docker compose up --build` (or local `uvicorn --port 8410` + `npm run dev` on `http://localhost:3410`).
