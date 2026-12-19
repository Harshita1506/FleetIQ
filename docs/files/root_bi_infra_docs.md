# FleetIQ File-by-File Reference — Root Config, BI, Infra & Existing Docs

Comprehensive, code-grounded documentation for all **14 tracked files** spanning root project configuration (`.env.example`, `.gitignore`, `docker-compose.yml`, `pyproject.toml`, `uv.lock`, `README.md`), Power BI (`bi/`), cloud infrastructure (`infra/`), and portfolio documentation (`docs/`).

> **Port Map:** Localhost ports are non-clashing across FleetIQ: PostgreSQL `localhost:55432`, FastAPI Backend `http://localhost:8410`, Next.js Frontend `http://localhost:3410`. Inside Docker Compose service networking, containers communicate over internal ports (`postgres:5432`, `backend:8000`, frontend container `3000`). Cloud Run Terraform containers listen on `8000` (backend) and `3000` (frontend).

## File Index

| File | Layer | Summary |
| :--- | :--- | :--- |
| [`.env.example`](#envexample) | Root Config | Environment template for PostGIS, read-only DB role, JWT/CORS, LLM keys, and frontend URLs |
| [`.gitignore`](#gitignore) | VCS Hygiene | Ignores secrets, Python/Node build caches, raw generated data, and Power BI temp files |
| [`docker-compose.yml`](#docker-composeyml) | Local Orchestration | 3-service local stack (`postgis:16-3.4-alpine`, FastAPI backend, Next.js frontend) with healthchecks |
| [`pyproject.toml`](#pyprojecttoml) | Python Manifest | Python `>=3.11` dependencies (FastAPI, psycopg3, LangGraph, scikit-learn, sqlglot), pytest & ruff config |
| [`uv.lock`](#uvlock) | Python Lockfile | Deterministic `uv` lockfile pinning exact Python wheels/hashes across platforms |
| [`README.md`](#readmemd) | Project Overview | Top-level architecture, 6-module feature map, PowerShell quick-start, and deliverable links |
| [`bi/dax_measures.md`](#bidax_measuresmd) | BI Semantic Layer | 25+ copy-paste DAX KPI measures across Fleet, Route, ML/Vehicle Health, and Financial domains |
| [`bi/powerbi_setup_guide.md`](#bipowerbi_setup_guidemd) | BI Setup Playbook | Step-by-step Power BI Desktop connection (`fleetiq_readonly`), star-schema relationships, and 4 report pages |
| [`infra/cloudrun/deploy_gcp.ps1`](#infracloudrundeploy_gcpps1) | Cloud Deploy Script | End-to-end Windows PowerShell GCP Cloud Run (scale-to-zero) + Artifact Registry + Neon PostGIS deploy |
| [`infra/terraform/main.tf`](#infraterraformmaintf) | Infrastructure as Code | Terraform (`>=1.6`) Google Cloud provisioning for Artifact Registry and Cloud Run v2 backend/frontend |
| [`docs/case_study.md`](#docscase_studymd) | Business Case Study | Quantified root-cause analysis of the Nov 2026 `-10.98 pp` OTD drop and prescriptive action plan |
| [`docs/data_provenance.md`](#docsdata_provenancemd) | Data Governance | Documents `real_geo_india_v1` vs `synthetic_calibrated_v1` labels, INR calibration, and causal scenarios |
| [`docs/interview_prep.md`](#docsinterview_prepmd) | Architecture Guide | Deep-dive engineering rationale across 4-schema PostGIS, anti-leakage ML, LangGraph guardrails, and GCP |
| [`docs/progress_log.md`](#docsprogress_logmd) | Sprint Log | 14-day build milestone tracker, verification results, and live-DB bootstrap checklist |

---

## .env.example

- **Path & Layer**: `.env.example` — Root Environment Configuration Template.
- **Purpose**: Documents all environment variables required for local development (Docker Compose or native Python/Node) and serves as the template copied to `.env`.
- **Key Components / Exports / Sections / Resources**:
  - **PostgreSQL + PostGIS**: `POSTGRES_DB=fleetiq`, `POSTGRES_USER=fleetiq_admin`, `POSTGRES_PASSWORD`, `POSTGRES_HOST=localhost`, `POSTGRES_PORT=55432`.
  - **AI Read-Only Role**: `POSTGRES_READONLY_USER=fleetiq_readonly`, `POSTGRES_READONLY_PASSWORD`.
  - **Connection URLs**: `DATABASE_URL` (`postgresql://fleetiq_admin:...@localhost:55432/fleetiq`) and `READONLY_DATABASE_URL` (`postgresql://fleetiq_readonly:...@localhost:55432/fleetiq`).
  - **Backend Auth & Security**: `BACKEND_PORT=8410`, `JWT_SECRET_KEY`, `JWT_ALGORITHM=HS256`, `ACCESS_TOKEN_EXPIRE_MINUTES=60`, `REFRESH_TOKEN_EXPIRE_DAYS=7`, `CORS_ORIGINS=http://localhost:3410`.
  - **LLM / LangGraph AI**: `LLM_PROVIDER=gemini` (supports `gemini | openai | mock`), `LLM_MODEL=gemini-2.5-flash`, `GEMINI_API_KEY`, `OPENAI_API_KEY`.
  - **Frontend**: `FRONTEND_PORT=3410`, `NEXT_PUBLIC_API_BASE_URL=http://localhost:8410`, `NEXT_PUBLIC_POWERBI_EMBED_URL=` (optional).
- **Inputs / API Calls / Env Vars / Outputs**: Copied to `.env` and loaded by `pydantic-settings` (`backend/app/core/config.py`), `python-dotenv` (`data_pipeline/`, `ml/`), `docker-compose.yml`, and Next.js.
- **Dependencies**: None (plain dotenv file).
- **Invariants & Gotchas**:
  - Never commit `.env` with real secrets or API keys (enforced by `.gitignore`).
  - `DATABASE_URL` and `READONLY_DATABASE_URL` MUST use distinct Postgres users (`fleetiq_admin` vs `fleetiq_readonly`) so the AI SQL sandbox cannot read `app.*` or write to any table.
  - Leaving `GEMINI_API_KEY` empty or placeholder still allows the platform to run end-to-end using deterministic grounded synthesis fallback.
- **How to Run / Verify**:
  ```powershell
  Copy-Item .env.example .env
  ```

---

## .gitignore

- **Path & Layer**: `.gitignore` — Git Repository Ignore Rules.
- **Purpose**: Prevents secrets, local virtual environments, compiled artifacts, raw synthetic exports, and temporary BI/IDE files from being committed to Git.
- **Key Components / Exports / Sections / Resources**:
  - **Secrets**: `.env`, `.env.local`, `.env.*.local`, `*.pem`, `*.key`.
  - **Python**: `__pycache__/`, `*.py[cod]`, `.venv/`, `venv/`, `.pytest_cache/`, `.ruff_cache/`, `.mypy_cache/`, `*.egg-info/`, `dist/`, `build/`.
  - **Node / Next.js**: `node_modules/`, `frontend/.next/`, `frontend/out/`, `frontend/build/`, npm/yarn debug logs.
  - **Data & ML**: `data_pipeline/generated_raw/`, `*.parquet`, `*.csv`, with explicit negation exceptions `!data_pipeline/geo/*.json` and `!data_pipeline/geo/*.geojson`.
  - **Power BI & IDE/OS**: `bi/**/*.pbit.bak`, `*.pbix.tmp`, `.vscode/`, `.idea/`, `.DS_Store`, `Thumbs.db`.
- **Inputs / API Calls / Env Vars / Outputs**: Evaluated automatically by Git on `status`, `add`, and `commit`.
- **Dependencies**: Git CLI.
- **Invariants & Gotchas**:
  - Notice `*.joblib` is **not** ignored (allowing trained small Scikit-learn artifacts under `ml/artifacts/` to be tracked if desired), while `*.parquet` and `*.csv` are ignored globally — always verify `git status` before staging generated outputs.
  - Negation rules keep `data_pipeline/geo/*.json` and `*.geojson` tracked as authoritative India geography inputs.
- **How to Run / Verify**:
  ```powershell
  git status --ignored
  ```

---

## docker-compose.yml

- **Path & Layer**: `docker-compose.yml` — Local Multi-Container Orchestration.
- **Purpose**: Spins up the complete local 3-tier FleetIQ stack (PostgreSQL 16 + PostGIS 3.4, FastAPI backend, Next.js 15 frontend) with dependency healthchecks and persistent Postgres volume storage.
- **Key Components / Exports / Sections / Resources**:
  - **`postgres` (`fleetiq-postgres`)**: Image `postgis/postgis:16-3.4-alpine`; maps host `${POSTGRES_PORT:-55432}` -> container `5432`; mounts named volume `fleetiq_pgdata` and `./sql/schema:/docker-entrypoint-initdb.d:ro`; healthcheck via `pg_isready`.
  - **`backend` (`fleetiq-backend`)**: Builds `backend/Dockerfile` from repo root context `.`; waits on `postgres` (`service_healthy`); connects internally to `postgres:5432` for both `DATABASE_URL` and `READONLY_DATABASE_URL`; sets `CORS_ORIGINS` (default `http://localhost:3410`); maps host `${BACKEND_PORT:-8410}` -> container `8000`; healthcheck probes internal container port `8000` (`/health`) via Python `urllib.request`.
  - **`frontend` (`fleetiq-frontend`)**: Builds `frontend/Dockerfile` with context `./frontend` and build args `NEXT_PUBLIC_API_BASE_URL` (default `http://localhost:8410`) and `NEXT_PUBLIC_POWERBI_EMBED_URL`; waits on `backend` (`service_healthy`); sets `INTERNAL_API_BASE_URL=http://backend:8000`; maps host `${FRONTEND_PORT:-3410}` -> container `3000`.
  - **Volumes**: Persistent named volume `fleetiq_pgdata`.
- **Inputs / API Calls / Env Vars / Outputs**: Reads optional overrides from `.env`. Exposes local host endpoints `localhost:55432`, `http://localhost:8410`, and `http://localhost:3410`.
- **Dependencies**: Docker Desktop / Docker Compose v2, `backend/Dockerfile`, `frontend/Dockerfile`, `sql/schema/*.sql`.
- **Invariants & Gotchas**:
  - `./sql/schema:/docker-entrypoint-initdb.d:ro` runs ONLY when `fleetiq_pgdata` is initialized for the first time; schema changes on an existing volume require `docker compose down -v` or running `python -m data_pipeline.etl_load`.
  - Keep container-to-container URLs on Docker internal ports (`postgres:5432`, `backend:8000`) and host port mappings on non-clashing ports (`55432:5432`, `8410:8000`, `3410:3000`).
- **How to Run / Verify**:
  ```powershell
  docker compose config -q
  docker compose up -d postgres
  docker compose up --build
  ```

---

## pyproject.toml

- **Path & Layer**: `pyproject.toml` — Python Project Manifest & Tool Configuration.
- **Purpose**: Declares the `fleetiq` Python (`>=3.11`) package dependencies for backend APIs, data engineering, ML, and LangGraph multi-agent AI, plus `pytest` and `ruff` configuration.
- **Key Components / Exports / Sections / Resources**:
  - **Core `dependencies` (20 packages)**:
    - Web/API: `fastapi>=0.115.0`, `uvicorn[standard]>=0.32.0`, `pydantic>=2.9.0`, `pydantic-settings>=2.6.0`, `email-validator>=2.2.0`, `sse-starlette>=2.1.3`, `httpx>=0.27.2`.
    - Database: `psycopg[binary,pool]>=3.2.0`, `python-dotenv>=1.0.1`.
    - Data & ML: `pandas>=2.2.0`, `numpy>=2.1.0`, `scikit-learn>=1.5.0`, `joblib>=1.4.0`.
    - Security: `python-jose[cryptography]>=3.3.0`, `bcrypt>=4.2.0`.
    - Multi-Agent AI & SQL Guardrails: `langgraph>=0.2.50`, `langchain-core>=0.3.15`, `langchain-google-genai>=2.0.4`, `langchain-openai>=0.2.6`, `sqlglot>=25.24.0`.
  - **`[project.optional-dependencies].dev`**: `pytest>=8.3.0`, `pytest-asyncio>=0.24.0`, `ruff>=0.7.0`.
  - **`[tool.pytest.ini_options]`**: `testpaths = ["backend/tests"]`, `pythonpath = ["."]`, `asyncio_mode = "auto"`.
  - **`[tool.ruff]`**: `line-length = 100`, `target-version = "py311"`.
- **Inputs / API Calls / Env Vars / Outputs**: Consumed by `uv sync --extra dev`, `backend/Dockerfile`, `pytest`, and `ruff`.
- **Dependencies**: Python `>=3.11`, `uv` (or PEP 621 compatible installer).
- **Invariants & Gotchas**:
  - `pythonpath = ["."]` allows `backend/tests` to import `backend.*`, `ml.*`, and `data_pipeline.*` cleanly without editable install hacks.
  - Uses `psycopg` v3 (`psycopg[binary,pool]`), **not** `psycopg2`.
- **How to Run / Verify**:
  ```powershell
  uv sync --extra dev
  .venv\Scripts\pytest.exe -v
  .venv\Scripts\ruff.exe check backend data_pipeline ml
  ```

---

## uv.lock

- **Path & Layer**: `uv.lock` — Deterministic Python Dependency Lockfile.
- **Purpose**: Locks exact resolved PyPI versions, sdist/wheel URLs, SHA-256 hashes, and platform resolution markers (Windows, Linux, Emscripten across Python 3.11+) for reproducible Python environments.
- **Key Components / Exports / Sections / Resources**:
  - Lockfile format `version = 1`, `revision = 3`, `requires-python = ">=3.11"`, 3,230 lines covering all direct and transitive Python packages.
- **Inputs / API Calls / Env Vars / Outputs**: Auto-generated by `uv lock` / `uv sync`; read during environment creation to guarantee identical library versions across local dev and Docker.
- **Dependencies**: Derived from `pyproject.toml`.
- **Invariants & Gotchas**:
  - Never manually edit `uv.lock`; run `uv lock` or `uv sync --extra dev` after modifying `pyproject.toml`.
  - Do not read the entire file into AI context windows.
- **How to Run / Verify**:
  ```powershell
  uv lock --check
  ```

---

## README.md

- **Path & Layer**: `README.md` — Repository Landing Page & Quick-Start Guide.
- **Purpose**: Introduces FleetIQ's 6 integrated modules, ASCII system architecture diagram, Windows PowerShell local bootstrap commands, and links to all core technical and portfolio deliverables.
- **Key Components / Exports / Sections / Resources**:
  - Tech stack badges (`Python 3.11`, `PostgreSQL 16 + PostGIS 3.4`, `FastAPI`, `Next.js 15`, `LangGraph`).
  - **6 Integrated Modules** summary (Modules A–F) citing verified dataset scale (~49,250 deliveries, 80 vehicles, 120 drivers, 6 hubs) and ML benchmarks (Maintenance PR-AUC `0.403` vs `0.175` baseline, ROC-AUC `0.756`).
  - **Architecture Diagram**: Shows Next.js 15 + Power BI Desktop -> FastAPI -> LangGraph AI (`fleetiq_readonly`) -> PostgreSQL 16 + PostGIS 4-schema warehouse (`ops.*`, `analytics.*`, `ml.*`, `app.*`).
  - **Quick Start (PowerShell)** & **Local Port Map**: Env setup, `docker compose up -d postgres`, `uv sync --extra dev`, ETL load, ML scoring, data validation, SQL playbook, pytest, and full-stack launch (`localhost:55432` Postgres, `http://localhost:8410` backend, `http://localhost:3410` frontend).
  - **Documentation & Deliverables Map**: Links to `AGENTS.md`, `GEMINI.md`, `docs/file_catalog.md`, `sql/erd/erd.md`, `sql/queries/README.md`, `docs/*.md`, `bi/*.md`, and `infra/*`.
- **Inputs / API Calls / Env Vars / Outputs**: Rendered automatically on GitHub and referenced by `pyproject.toml` (`readme = "README.md"`).
- **Dependencies**: Links to repository documentation files and PowerShell workflows.
- **Invariants & Gotchas**:
  - Local dev URLs and ports must reflect FleetIQ's non-clashing defaults (`55432`, `8410`, `3410`) and PowerShell 5.1 command syntax (`;` instead of `&&`).
- **How to Run / Verify**: Verify all relative markdown links resolve to existing files and quick-start commands execute cleanly in PowerShell 5.1.

---

## bi/dax_measures.md

- **Path & Layer**: `bi/dax_measures.md` — Power BI DAX Semantic Measure Library.
- **Purpose**: Provides a production-ready catalog of 25+ DAX measures built atop FleetIQ's `analytics.*` Kimball star schema and `ml.*` scoring tables for direct paste into Power BI Desktop.
- **Key Components / Exports / Sections / Resources**:
  - **1. Fleet & Delivery Performance (9 measures)**: `Total Deliveries`, `Completed Deliveries`, `Failed Deliveries`, `On-Time Deliveries`, `OTD Rate %`, `OTD Rate Prior Month %` (using `DATEADD('analytics dim_date'[full_date], -1, MONTH)`), `MoM OTD Delta (pp)`, `Delivery Failure Rate %`, `Avg Delay (Mins)`.
  - **2. Route & Efficiency (4 measures)**: `Planned Distance (km)`, `Actual Distance (km)`, `Route Efficiency %`, `Excess Detour Distance (km)`.
  - **3. Vehicle Health & Predictive ML (8 measures)**: `Total Fuel Spend (INR)`, `Avg Fuel Cost per km (INR)`, `Total Repair Spend (INR)`, `Total Downtime Hours`, `Unplanned Breakdowns`, `Unplanned Repair Cost Share %`, `High-Risk Maintenance Vehicles` (`DISTINCTCOUNT` where `risk_tier = "HIGH"`), `Flagged Fuel Anomalies` (`is_anomaly = TRUE()`).
  - **4. Financial & Unit Economics (9 measures)**: `Total Revenue (INR)`, `Direct Delivery Cost (INR)`, `SLA & Failure Penalties (INR)`, `Total Operating Delivery Cost (INR)`, `Cost per Delivery (INR)`, `Cost per Successful Delivery (INR)`, `Gross Contribution Margin (INR)`, `Contribution Margin %`, `Penalty % of Revenue`.
- **Inputs / API Calls / Env Vars / Outputs**: Consumes PostgreSQL tables imported into Power BI Desktop: `analytics dim_date`, `analytics fact_deliveries`, `analytics fact_fuel`, `analytics fact_maintenance`, `ml maintenance_risk`, `ml fuel_anomalies`.
- **Dependencies**: `sql/schema/02_analytics_star_schema.sql`, `sql/schema/03_ml_tables.sql`, `bi/powerbi_setup_guide.md`.
- **Invariants & Gotchas**:
  - `analytics dim_date[full_date]` MUST be marked as the official Power BI **Date Table** before adding Time Intelligence measures (`OTD Rate Prior Month %`, `MoM OTD Delta (pp)`), otherwise `DATEADD` returns blank/incorrect results.
  - All ratios use `DIVIDE(..., ..., 0)` for zero-denominator safety.
  - Measure definitions assume default PostgreSQL connector naming in Power BI (`'analytics fact_deliveries'`, `'ml maintenance_risk'`).
- **How to Run / Verify**: Paste measures into a `_Measures` table in Power BI Desktop per `bi/powerbi_setup_guide.md` and cross-check `OTD Rate %` and `MoM OTD Delta (pp)` for `2026-11` (`80.81%`, `-10.98 pp`) against the web dashboard.

---

## bi/powerbi_setup_guide.md

- **Path & Layer**: `bi/powerbi_setup_guide.md` — Power BI Desktop Integration Playbook.
- **Purpose**: Walks analysts step-by-step through connecting Power BI Desktop to FleetIQ's PostgreSQL star schema using the least-privilege `fleetiq_readonly` account, configuring star-schema relationships, and building the 4 flagship executive report pages.
- **Key Components / Exports / Sections / Resources**:
  - **Step 1**: Populate Postgres (`docker compose up -d postgres`, `etl_load`, `score_and_persist`).
  - **Step 2**: Connect Power BI Desktop (`localhost:55432` or Neon host, database `fleetiq`, `Import` mode, user `fleetiq_readonly` / `fleetiq_readonly_dev_password`) and select 6 `analytics.dim_*`, 3 `analytics.fact_*`, and 2 `ml.*` tables.
  - **Step 3**: Verify 1-to-Many single-direction relationships from `dim_date`, `dim_zone`, `dim_vehicle`, `dim_driver`, `dim_route`, and `dim_customer` to facts/ML tables, and mark `dim_date[full_date]` as Date Table.
  - **Step 4**: Create dedicated `_Measures` table and load formulas from `bi/dax_measures.md`.
  - **Step 5**: Blueprint for 4 report pages (`Executive Fleet Command`, `Route & Zone Bottlenecks`, `Vehicle Health & Predictive ML`, `Financial & Unit Economics`) and export path `bi/exports/FleetIQ_Executive_Dashboard.pbix`.
- **Inputs / API Calls / Env Vars / Outputs**: Direct PostgreSQL read connection on `localhost:55432` (local) or Neon PostGIS host (cloud).
- **Dependencies**: Power BI Desktop (Windows), PostgreSQL + PostGIS database populated via `data_pipeline.etl_load` and `ml.score_and_persist`, `bi/dax_measures.md`.
- **Invariants & Gotchas**:
  - Uses `fleetiq_readonly` rather than `fleetiq_admin` to uphold least-privilege separation (`app.*` tables are completely invisible to BI users).
  - Recommends `Import` mode over `DirectQuery` so `.pbix` exports stay fast and portable offline.
- **How to Run / Verify**: Follow Steps 1–3 in Power BI Desktop against live Postgres on `localhost:55432` and verify zero many-to-many or ambiguous relationships in Model View.

---

## infra/cloudrun/deploy_gcp.ps1

- **Path & Layer**: `infra/cloudrun/deploy_gcp.ps1` — Google Cloud Run Deployment Automation (PowerShell).
- **Purpose**: Automates building, pushing, and deploying FleetIQ's FastAPI backend and Next.js frontend as scale-to-zero Cloud Run services connected to an external Neon Free-Tier PostgreSQL + PostGIS database.
- **Key Components / Exports / Sections / Resources**:
  - **Parameters**: Mandatory `-ProjectId`, `-NeonDatabaseUrl`, `-NeonReadonlyUrl`, `-JwtSecretKey`; optional `-Region` (default `asia-south1`, Mumbai) and `-GeminiApiKey` (empty defaults `LLM_PROVIDER=mock`).
  - **6-Stage Deployment Workflow**:
    1. Configures `gcloud` project and enables APIs (`run`, `artifactregistry`, `cloudbuild`, `secretmanager`).
    2. Creates Docker Artifact Registry repo `fleetiq` in `$Region`.
    3. Builds and pushes `fleetiq-backend:latest` via `gcloud builds submit --file backend/Dockerfile .`.
    4. Deploys `fleetiq-backend` to Cloud Run (`min-instances 0`, `max-instances 3`, `1Gi` RAM, `--allow-unauthenticated`) initially with `CORS_ORIGINS=*` and captures `$BackendUrl`.
    5. Builds and pushes `fleetiq-frontend:latest` with `--build-arg NEXT_PUBLIC_API_BASE_URL=$BackendUrl`.
    6. Deploys `fleetiq-frontend` to Cloud Run (`min-instances 0`, `max-instances 2`, `512Mi` RAM), captures `$FrontendUrl`, and executes `gcloud run services update fleetiq-backend --update-env-vars "CORS_ORIGINS=$FrontendUrl"` to lock down CORS.
- **Inputs / API Calls / Env Vars / Outputs**:
  - Inputs: PowerShell named parameters; Neon DB must already have schema, data, and ML scores loaded.
  - Outputs: Prints deployed `$FrontendUrl` and `$BackendUrl/docs`.
- **Dependencies**: `gcloud` CLI (authenticated), Docker Desktop (used in step 5 fallback), `backend/Dockerfile`, `frontend/Dockerfile`, external Neon PostGIS DB.
- **Invariants & Gotchas**:
  - Step 5 invokes `gcloud builds submit --config /dev/stdin ... 2>$null` followed immediately by local `docker build` + `docker push` (on Windows, `/dev/stdin` is suppressed and the local Docker build performs the actual frontend image push).
  - Secrets (`DATABASE_URL`, `JWT_SECRET_KEY`, `GEMINI_API_KEY`) are passed via `--set-env-vars` in this quick-deploy script; for hardened enterprise setups, migrate to Secret Manager references as modeled in `infra/terraform/main.tf`.
  - Sets `$ErrorActionPreference = "Stop"` so deployment halts immediately on CLI failures.
- **How to Run / Verify**:
  ```powershell
  Get-Help .\infra\cloudrun\deploy_gcp.ps1 -Detailed
  ```

---

## infra/terraform/main.tf

- **Path & Layer**: `infra/terraform/main.tf` — Infrastructure as Code (Terraform for GCP).
- **Purpose**: Declaratively provisions FleetIQ's Google Cloud Artifact Registry repository and Cloud Run v2 backend/frontend services with Secret Manager integration and scale-to-zero defaults.
- **Key Components / Exports / Sections / Resources**:
  - **`terraform` & `provider "google"`**: Requires Terraform `>= 1.6.0` and `hashicorp/google ~> 6.0`.
  - **Variables**: `project_id` (required), `region` (default `asia-south1`), `backend_image` (required), `frontend_image` (required), `database_url_secret_id` (default `"fleetiq-database-url"`).
  - **`google_artifact_registry_repository.fleetiq`**: Docker repo `fleetiq` in `var.region`.
  - **`google_cloud_run_v2_service.backend`**: `fleetiq-backend`, scaling `0..3`, `container_port = 8000`, `cpu = "1"`, `memory = "1Gi"`, injects `DATABASE_URL` from Google Secret Manager (`secret_key_ref`, `version = "latest"`).
  - **`google_cloud_run_v2_service.frontend`**: `fleetiq-frontend`, scaling `0..2`, `container_port = 3000`, sets `NEXT_PUBLIC_API_BASE_URL = google_cloud_run_v2_service.backend.uri`.
  - **Outputs**: `backend_url`, `frontend_url`.
- **Inputs / API Calls / Env Vars / Outputs**: Consumes Terraform variables (`-var` or `.tfvars`); outputs live Cloud Run service URIs.
- **Dependencies**: Terraform CLI `>= 1.6.0`, GCP credentials, pre-created Secret Manager secret `var.database_url_secret_id`, and pushed container images.
- **Invariants & Gotchas**:
  - Cloud Run container ports MUST remain `8000` (backend) and `3000` (frontend) to match `backend/Dockerfile` and `frontend/Dockerfile` (`ENV PORT`).
  - Setting `NEXT_PUBLIC_API_BASE_URL` at runtime on Cloud Run frontend is informational only unless the frontend image was built with that exact backend URL (Next.js inlines `NEXT_PUBLIC_*` at build time).
  - Does not currently declare IAM invoker bindings (`roles/run.invoker` for `allUsers`) or additional backend env vars (`READONLY_DATABASE_URL`, `JWT_SECRET_KEY`, `CORS_ORIGINS`); add those before applying to production.
- **How to Run / Verify**:
  ```powershell
  terraform -chdir=infra/terraform fmt -check
  terraform -chdir=infra/terraform validate
  ```

---

## docs/case_study.md

- **Path & Layer**: `docs/case_study.md` — Executive Business Case Study Documentation.
- **Purpose**: Presents the flagship business narrative demonstrating how FleetIQ's SQL star schema, PostGIS, Scikit-learn ML models, and LangGraph multi-agent copilot diagnose and prescribe remediation for the November 2026 `-10.98 pp` OTD drop.
- **Key Components / Exports / Sections / Resources**:
  - **1. Executive Summary**: Frames the 18-month dataset (`2025-06` to `2026-11`, `49,249` deliveries, `80` vehicles, `120` drivers, `6` hubs) and the drop from `91.79%` (Oct 2026) to `80.81%` (Nov 2026).
  - **2. Multi-Domain Root-Cause Diagnosis**: Details findings from all 4 parallel specialist agents:
    - Delivery Performance Analyst: Mumbai/Chennai/Bengaluru drops during +14% festive surge; top causes `monsoon_weather`, `traffic_congestion`, `vehicle_breakdown`.
    - Route Intelligence Analyst: 5 PostGIS hotspot zones (`BOM-SUB`, `BOM-CORE`, `MAA-IND`, `MAA-SUB`, `BLR-EAST`) and `LEAD()` transit-hold P90 latency.
    - Vehicle Health & ML Analyst: Aging `2018–2019` truck breakdowns, 15 `HIGH`-risk vehicles (`PR-AUC 0.403` vs `0.175` baseline, `ROC-AUC 0.756`), and Isolation Forest fuel anomalies.
    - Financial Analyst: SLA penalties and unrecovered direct costs widening Cost per Successful Delivery.
  - **3. Recommended Operational Action Plan**: 4 quantified interventions (corridor dispatch buffering, preventive maintenance blitz on 15 HIGH-risk vehicles, fuel anti-pilferage audits, veteran driver allocation on enterprise SLA routes).
- **Inputs / API Calls / Env Vars / Outputs**: Grounded directly in outputs from `data_pipeline/validate_data.py`, `ml/score_and_persist.py`, and the `/copilot` flagship prompt.
- **Dependencies**: `docs/data_provenance.md`, `backend/app/agents/graph.py`.
- **Invariants & Gotchas**:
  - Cited metrics (`49,249` deliveries, `91.79%` -> `80.81%`, `-10.98 pp`, `PR-AUC 0.403`) come from deterministic `seed = 42` generation; if simulation seed or parameters change, update numbers here and in `README.md` / `docs/progress_log.md`.
- **How to Run / Verify**: Re-run `.venv\Scripts\python.exe -m data_pipeline.validate_data` and confirm Oct->Nov OTD delta matches `-10.98 pp`.

---

## docs/data_provenance.md

- **Path & Layer**: `docs/data_provenance.md` — Data Provenance & Simulation Governance Documentation.
- **Purpose**: Explicitly distinguishes real Indian geographic reference structures from deterministically simulated operational telemetry and documents all domain calibration assumptions and embedded causal scenarios.
- **Key Components / Exports / Sections / Resources**:
  - **1. Provenance Labels (`data_source` column)**:
    - `real_geo_india_v1`: `ops.zones`, `ops.locations`, `ops.routes` (real WGS84 `EPSG:4326` India metro coordinates, polygons, Haversine road corridors across 6 hubs).
    - `synthetic_calibrated_v1`: `ops.vehicles`, `ops.drivers`, `ops.customers`, `ops.deliveries`, `ops.delivery_events`, `ops.fuel_records`, `ops.maintenance_records`, `ops.operating_costs` (`seed = 42`, `2025-06-01` to `2026-11-30`).
  - **2. India Fleet Economics Calibration**: 80 vehicles (`Tata Ace Gold`, `Mahindra Supro CNG`, `Tata Ace EV`, `Ashok Leyland Dost+`, `Eicher Pro 2059XP`, `BharatBenz 1617R`), INR fuel pricing (Diesel ~₹91.5/L, CNG ~₹78.0/kg, EV ~₹11.5/kWh), `1.28x` urban circuity factor with `ST_Contains` validation, and monsoon/festive (+14%)/winter-fog seasonality.
  - **3. Three Documented Causal Scenarios**: Nov 2026 OTD decline, ~3% injected fuel anomalies (`is_injected_anomaly` reserved strictly for offline evaluation, never as a feature), and forward-only zero-leakage preventive maintenance wear signals.
- **Inputs / API Calls / Env Vars / Outputs**: Specification document governing `data_pipeline/generate_data.py`, `data_pipeline/validate_data.py`, and `ml/feature_engineering.py`.
- **Dependencies**: `data_pipeline/geo/` reference JSON files, `data_pipeline/generate_data.py`.
- **Invariants & Gotchas**:
  - **Strict Anti-Leakage Rule**: `is_injected_anomaly` must NEVER be included in any ML training feature vector; maintenance features at snapshot `t` must only read history `<= t` to predict `(t, t+30]`.
  - Every `ops.*` table must preserve its `data_source` value for auditability.
- **How to Run / Verify**: Run `.venv\Scripts\python.exe -m data_pipeline.validate_data` to verify spatial containment (`ST_Contains`), provenance tags, and causal signals.

---

## docs/interview_prep.md

- **Path & Layer**: `docs/interview_prep.md` — Technical Architecture & Design Rationale Guide.
- **Purpose**: Explains FleetIQ's core engineering decisions and trade-offs across database design, ML validation rigor, LangGraph multi-agent guardrails, and cloud deployment for technical reviews and interviews.
- **Key Components / Exports / Sections / Resources**:
  - **1. Database & PostGIS**: 4-schema separation (`ops`, `analytics`, `ml`, `app`), `GEOMETRY(..., 4326)` vs `::geography` casts for metric length/area, GiST spatial indexing, and the partial index `idx_deliveries_delayed_partial` (`WHERE is_on_time IS FALSE OR status = 'failed'`).
  - **2. ML Rigor & Anti-Leakage**: Why 2 deeply validated models beat 4 shallow ones; 30-day temporal embargo (`train <= 2026-06-30`, embargo `2026-07-01..2026-07-31`, test `2026-08-01..2026-10-31`), imbalanced metrics (`PR-AUC 0.403` vs `0.175`, `Precision@Top15% 0.333` vs `0.154`, `Brier 0.119`), and Isolation Forest excess-burn directional gating.
  - **3. LangGraph Multi-Agent AI & 4-Layer SQL Guardrail**: Parallel fan-out via `langgraph.types.Send`, RBAC stripping of `financial_analyst` for `analyst` users, and 4-layer SQL security (regex + `sqlglot` AST `SELECT`-only, schema allowlist `ops`/`analytics`/`ml`, automatic `LIMIT 100` rewrite, `fleetiq_readonly` DB role with `5s` `statement_timeout`).
  - **4. Full-Stack, Security & Cloud**: bcrypt + JWT + SHA-256 rotated refresh tokens, FastAPI `require_roles(...)`, and scale-to-zero Cloud Run (`asia-south1`) + Neon Free-Tier PostGIS.
- **Inputs / API Calls / Env Vars / Outputs**: Reference guide synthesizing architecture across `sql/`, `ml/`, `backend/`, and `infra/`.
- **Dependencies**: References `sql/queries/06_explain_analyze_index_benchmarks.sql`, `backend/app/agents/sql_guardrail.py`, and `infra/terraform/main.tf`.
- **Invariants & Gotchas**:
  - Keep numbers and guardrail descriptions synchronized whenever ML retraining parameters or SQL allowlists change.
- **How to Run / Verify**: Cross-check guardrail claims by running `.venv\Scripts\pytest.exe -v` (verifies RBAC, JWT, 11 SQL AST attack blocks, and LangGraph routing).

---

## docs/progress_log.md

- **Path & Layer**: `docs/progress_log.md` — Development Milestone & Verification Log.
- **Purpose**: Tracks completion and verification status across all 7 milestones of the 14-day build sprint plus the live-database bootstrap checklist.
- **Key Components / Exports / Sections / Resources**:
  - **Milestone Status Table (8 rows)**:
    1. Days 1–2: Monorepo, Docker PostGIS & 4-Schema DDL (`5` modular DDL files, `docker-compose.yml`, ERD).
    2. Days 3–4: India Real-Geo Data Pipeline & Star Schema (`49,249` deliveries, `147,734` events, `9,877` fuel logs, `522` maint logs; `-10.98 pp` verified).
    3. Days 5–6: Analytical SQL Playbook (`6` domain SQL files, 18+ queries + `run_playbook.py`).
    4. Days 7–8: ML Models (Maint PR-AUC `0.403` vs `0.175`, ROC-AUC `0.756`; Fuel PR-AUC `1.0`).
    5. Days 9–10: FastAPI Backend, RBAC & LangGraph AI (`20/20` pytest passing).
    6. Days 11–12: Next.js 15 Frontend, PostGIS Map & Power BI Layer (`next build` passing with 0 errors across 8 routes).
    7. Days 13–14: GCP Cloud Run + Neon Deploy & Portfolio Docs.
    8. Port Migration, Complete File Catalog & AI Harness (`55432`/`8410`/`3410`, `AGENTS.md`/`GEMINI.md`/`CLAUDE.md`/`llms.txt`, `.agents/rules/`, `docs/file_catalog.md`, `docs/files/*.md`).
  - **Remaining Live-DB Verification Steps (6-step checklist)**: Docker Desktop boot -> `docker compose up -d postgres` -> `etl_load` -> `score_and_persist` -> `validate_data` & `run_playbook.py` -> full-stack launch.
- **Inputs / API Calls / Env Vars / Outputs**: Living operational status tracker for developers and reviewers.
- **Dependencies**: Reflects outputs of `pytest`, `next build`, `etl_load`, `score_and_persist`, and `validate_data`.
- **Invariants & Gotchas**:
  - Historical build log; update milestone statuses after running live Docker/Postgres verification rather than deleting prior entries.
- **How to Run / Verify**: Execute `.venv\Scripts\pytest.exe -v` and `npm --prefix frontend run build` to re-confirm logged test/build verification metrics.
