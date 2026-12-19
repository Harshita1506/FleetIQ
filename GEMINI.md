# GEMINI.md — Antigravity & Gemini CLI Workspace Instructions

This repository uses progressive-disclosure documentation to keep agent context lean and accurate. Treat [`AGENTS.md`](./AGENTS.md) as the single source of truth for project architecture, commands, invariants, and gotchas — do not duplicate it here.

## Workspace Rules & Progressive Disclosure

1. **Always-on invariants:** [`.agents/rules/fleetiq-invariants.md`](./.agents/rules/fleetiq-invariants.md) — non-negotiable rules for non-clashing ports, 4-schema PostgreSQL isolation, `fleetiq_readonly`, 3-role RBAC, `sqlglot` AST safety, ML 30-day embargo, and data provenance.
2. **Task workflows & checklists:** [`.agents/rules/dev-workflows.md`](./.agents/rules/dev-workflows.md) — loaded on demand when adding or modifying FastAPI endpoints, SQL schemas/queries, ML models, or Next.js pages.
3. **File discovery order:** Open [`docs/file_catalog.md`](./docs/file_catalog.md) first to locate exact paths, then read only the relevant deep-dive doc instead of scanning whole directories:
   - Backend, Auth/RBAC, LangGraph AI & Tests: [`docs/files/backend.md`](./docs/files/backend.md)
   - SQL Schemas, Playbook, Data Pipeline & ML: [`docs/files/data_sql_ml.md`](./docs/files/data_sql_ml.md)
   - Next.js 15 Frontend & Leaflet PostGIS Map: [`docs/files/frontend.md`](./docs/files/frontend.md)
   - Root Configs, Power BI, Terraform/Cloud Run & Docs: [`docs/files/root_bi_infra_docs.md`](./docs/files/root_bi_infra_docs.md)
4. **Machine-readable index:** [`llms.txt`](./llms.txt).

## Runtime & Environment Reminders

- **Non-clashing localhost ports:** PostgreSQL `localhost:55432` (Docker internal `5432`), FastAPI Backend `http://localhost:8410` (Docker/Cloud Run container `8000`), Next.js Frontend `http://localhost:3410` (Docker/Cloud Run container `3000`).
- **Windows PowerShell 5.1:** Never chain commands with `&&` or `||`; use `;` and check `$LASTEXITCODE`.
- **Offline LLM support:** LangGraph Copilot automatically falls back to deterministic grounded synthesis (`effective_llm_provider == "mock"`) when no Gemini/OpenAI API key is set.
- **Sandbox testing gotcha:** Never add Starlette/FastAPI `TestClient` calls in unit tests (hangs in Windows sandbox). Inspect `create_app().openapi()["paths"]` and test guards/tools/graphs directly.

## Mandatory Verification Before Finishing

- **Backend / ML / SQL edits:**
  ```powershell
  .venv\Scripts\pytest.exe -v ; .venv\Scripts\ruff.exe check .
  ```
- **Frontend edits:**
  ```powershell
  npm --prefix frontend run build
  ```
- **Port & config edits:** Confirm host URLs and scripts strictly use `55432` / `8410` / `3410` while preserving Docker internal and Cloud Run container ports (`5432` / `8000` / `3000`).
