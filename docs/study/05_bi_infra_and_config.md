# Study Guide 05 — Power BI, Cloud Infrastructure, Root Configs & Documentation (`bi/`, `infra/`, Root, `.agents/`, `docs/`)

This study guide documents **all 25 tracked files** across FleetIQ's Power BI semantic layer (`bi/`), Google Cloud Run & Terraform infrastructure (`infra/`), root configuration & AI coding harness files, Antigravity workspace rules (`.agents/rules/`), and portfolio narrative/catalog documentation (`docs/`).

Every file entry follows the 4-part study format:
- **Basic Functionality** — What the file accomplishes.
- **Key Concepts to Study** — BI modeling, Docker, Cloud Run, Terraform IaC, dependency management, and AI-harness engineering patterns.
- **What Is Done in the Code** — Concrete configurations, DAX formulas, Terraform resources, and rules.
- **How It Connects** — How the file wires into the rest of FleetIQ.

---

## 1. Power BI Kimball Star Schema Architecture

Power BI Desktop connects directly to PostgreSQL's `analytics.*` star schema and `ml.*` prediction tables using the least-privilege `fleetiq_readonly` account on `localhost:55432` (or Neon PostGIS in cloud deployments).

```mermaid
flowchart TD
    subgraph Dims["Conformed Dimensions (analytics.dim_*)"]
        DD["dim_date (Marked as Date Table)"]
        DZ["dim_zone (6 Hubs, 24 Zones)"]
        DV["dim_vehicle (80 Vehicles)"]
        DR["dim_driver (120 Drivers)"]
        DRT["dim_route (48 Corridors)"]
        DC["dim_customer (96 Accounts)"]
    end

    subgraph Facts["Fact & ML Tables (1-to-Many Single-Direction)"]
        FD["analytics.fact_deliveries (~49,249 rows)"]
        FF["analytics.fact_fuel (~9,877 rows)"]
        FM["analytics.fact_maintenance (~522 rows)"]
        MR["ml.maintenance_risk (80 Fleet Risk Scores)"]
        FA["ml.fuel_anomalies (Flagged Excess Fuel Events)"]
    end

    DD --> FD
    DD --> FF
    DD --> FM
    DZ --> FD
    DZ --> FF
    DV --> FD
    DV --> FF
    DV --> FM
    DV --> MR
    DV --> FA
    DR --> FD
    DR --> FF
    DRT --> FD
    DC --> FD
```

---

## 2. Power BI Semantic Layer (`bi/` — 2 Files)

### `bi/powerbi_setup_guide.md`
- **Basic Functionality:** Step-by-step runbook for connecting Power BI Desktop (Windows) to FleetIQ's PostgreSQL star schema and assembling the 4 flagship executive report pages.
- **Key Concepts to Study:** Import mode vs. DirectQuery trade-offs, least-privilege BI database credentials (`fleetiq_readonly`), 1-to-many single-direction star-schema relationship hygiene (avoiding bi-directional ambiguity), marking a dedicated Date Table (`dim_date[full_date]`) for DAX Time Intelligence, and creating a dedicated `_Measures` display table.
- **What Is Done in the Code:** Walks through 5 steps: (1) bootstrapping Postgres + ETL + ML, (2) connecting to `localhost:55432` / database `fleetiq` as `fleetiq_readonly` in `Import` mode and selecting 6 `dim_*`, 3 `fact_*`, and 2 `ml.*` tables, (3) verifying all 1-to-many relationships and marking `dim_date[full_date]`, (4) creating `_Measures` from `dax_measures.md`, and (5) building 4 report pages (*Executive Fleet Command*, *Route & Zone Bottlenecks*, *Vehicle Health & Predictive ML*, *Financial & Unit Economics*) and exporting `.pbix`/PDF/PNG artifacts.
- **How It Connects:** Paired with `bi/dax_measures.md`, `sql/schema/03_analytics_star_schema.sql`, and `frontend/src/app/bi/page.tsx`.

### `bi/dax_measures.md`
- **Basic Functionality:** Production-ready Power BI DAX measure library covering Fleet OTD, Route Efficiency, Vehicle Health & ML Risk, and Financial Unit Economics (INR ₹).
- **Key Concepts to Study:** Safe division (`DIVIDE(num, den, 0)`), filter-context modification (`CALCULATE`), Time Intelligence (`DATEADD('analytics dim_date'[full_date], -1, MONTH)`), percentage-point MoM deltas, and separating Cost per Delivery from Cost per Successful Delivery.
- **What Is Done in the Code:** Defines 25+ DAX measures grouped into 4 sections:
  1. *Fleet & Delivery Performance:* `Total Deliveries`, `Completed Deliveries`, `Failed Deliveries`, `On-Time Deliveries`, `OTD Rate %`, `OTD Rate Prior Month %`, `MoM OTD Delta (pp)`, `Delivery Failure Rate %`, `Avg Delay (Mins)`.
  2. *Route & Efficiency:* `Planned Distance (km)`, `Actual Distance (km)`, `Route Efficiency %`, `Excess Detour Distance (km)`.
  3. *Vehicle Health & ML:* `Total Fuel Spend (INR)`, `Avg Fuel Cost per km (INR)`, `Total Repair Spend (INR)`, `Total Downtime Hours`, `Unplanned Breakdowns`, `Unplanned Repair Cost Share %`, `High-Risk Maintenance Vehicles`, `Flagged Fuel Anomalies`.
  4. *Financial & Unit Economics:* `Total Revenue (INR)`, `Direct Delivery Cost (INR)`, `SLA & Failure Penalties (INR)`, `Total Operating Delivery Cost (INR)`, unit cost & margin measures.
- **How It Connects:** Pasted directly into Power BI Desktop's `_Measures` table; aligns semantically with `sql/queries/01..05` and FastAPI KPIs.

---

## 3. Local Docker & Cloud Run Deployment Architecture

```mermaid
flowchart LR
    subgraph Local["Local Docker Compose (Non-Clashing Host Ports)"]
        L_FE["frontend container (:3000) <- Host :3410"]
        L_BE["backend container (:8000) <- Host :8410"]
        L_PG["postgis/postgis:16-3.4-alpine (:5432) <- Host :55432"]
        L_FE -->|"Browser: localhost:8410 / Internal: backend:8000"| L_BE
        L_BE -->|"postgres:5432 (app + readonly pools)"| L_PG
    end

    subgraph Cloud["GCP Cloud Run (asia-south1, Scale-to-Zero) + Neon PostGIS"]
        C_AR["Artifact Registry (Docker Images)"]
        C_FE["Cloud Run: fleetiq-frontend (min=0, max=2, 512Mi, :3000)"]
        C_BE["Cloud Run: fleetiq-backend (min=0, max=3, 1Gi, :8000)"]
        C_SM["Secret Manager (DATABASE_URL)"]
        C_NEON["Neon Serverless PostgreSQL 16 + PostGIS"]
        C_AR --> C_FE
        C_AR --> C_BE
        C_FE -->|"HTTPS NEXT_PUBLIC_API_BASE_URL"| C_BE
        C_SM --> C_BE
        C_BE -->|"TLS Connection"| C_NEON
    end
```

---

## 4. Google Cloud Run & Terraform Infrastructure (`infra/` — 2 Files)

### `infra/cloudrun/deploy_gcp.ps1`
- **Basic Functionality:** End-to-end Windows PowerShell deployment script publishing FleetIQ Backend and Frontend to Google Cloud Run (`asia-south1`, Mumbai) connected to Neon PostGIS.
- **Key Concepts to Study:** Scale-to-zero serverless containers (`--min-instances 0`), build-time `NEXT_PUBLIC_API_BASE_URL` injection (deploying backend first to capture its HTTPS URL before building the frontend image), two-phase CORS lockdown (deploying backend, then tightening `CORS_ORIGINS=$FrontendUrl` once the frontend URL is known), and automatic `gemini` vs. `mock` LLM provider selection.
- **What Is Done in the Code:** Accepts mandatory parameters `$ProjectId`, `$NeonDatabaseUrl`, `$NeonReadonlyUrl`, `$JwtSecretKey`, plus optional `$Region = "asia-south1"` and `$GeminiApiKey = ""`. Executes 6 steps: enables GCP APIs (`run`, `artifactregistry`, `cloudbuild`, `secretmanager`), creates the `fleetiq` Docker repository, builds/pushes `backend/Dockerfile`, deploys `fleetiq-backend` (`1Gi`, `max-instances 3`), builds/pushes `frontend/Dockerfile` with `--build-arg NEXT_PUBLIC_API_BASE_URL=$BackendUrl`, deploys `fleetiq-frontend` (`512Mi`, `max-instances 2`), and updates `CORS_ORIGINS` on the backend.
- **How It Connects:** Uses `backend/Dockerfile`, `frontend/Dockerfile`, and expects Neon PostGIS pre-loaded by `data_pipeline.etl_load` and `ml.score_and_persist`.

### `infra/terraform/main.tf`
- **Basic Functionality:** Declarative Terraform Infrastructure-as-Code (IaC) reference provisioning GCP Artifact Registry and Cloud Run v2 services (`fleetiq-backend` and `fleetiq-frontend`).
- **Key Concepts to Study:** HashiCorp Google Provider `~> 6.0`, `google_cloud_run_v2_service` declarative scaling blocks, GCP Secret Manager `secret_key_ref` (keeping `DATABASE_URL` out of Terraform state/env plaintext), and implicit resource dependency graphs (`google_cloud_run_v2_service.backend.uri` wired into frontend env).
- **What Is Done in the Code:** Declares `terraform` (`>= 1.6.0`), variables (`project_id`, `region = "asia-south1"`, `backend_image`, `frontend_image`, `database_url_secret_id`), `google_artifact_registry_repository.fleetiq`, `google_cloud_run_v2_service.backend` (`container_port = 8000`, `1 CPU / 1Gi`, `min_instance_count = 0`, `max_instance_count = 3`), `google_cloud_run_v2_service.frontend` (`container_port = 3000`, `min_instance_count = 0`, `max_instance_count = 2`), and outputs `backend_url` and `frontend_url`.
- **How It Connects:** IaC counterpart to `infra/cloudrun/deploy_gcp.ps1`; preserves container ports `8000` and `3000`.

---

## 5. Root Configuration & AI Harness Files (10 Files)

### `docker-compose.yml`
- **Basic Functionality:** Local 3-service Docker Compose orchestration (`postgres`, `backend`, `frontend`) with healthcheck-ordered startup and persistent PostgreSQL storage.
- **Key Concepts to Study:** Non-clashing host-to-container port mapping (`55432:5432`, `8410:8000`, `3410:3000`), Docker service DNS (`postgres:5432`, `backend:8000`), `depends_on: condition: service_healthy`, read-only DDL bind mount (`./sql/schema:/docker-entrypoint-initdb.d:ro`), and named data volumes (`fleetiq_pgdata`).
- **What Is Done in the Code:**
  - `postgres`: `postgis/postgis:16-3.4-alpine` with `pg_isready` healthcheck and initdb SQL mount.
  - `backend`: builds `backend/Dockerfile`, injects `DATABASE_URL` and `READONLY_DATABASE_URL` pointing to `postgres:5432`, and checks `http://localhost:8000/health`.
  - `frontend`: builds `./frontend/Dockerfile` with `NEXT_PUBLIC_API_BASE_URL` build arg, waits for healthy backend, and binds `${FRONTEND_PORT:-3410}:3000`.
- **How It Connects:** Primary local runtime entry point used in `README.md` and `AGENTS.md`.

### `.env.example`
- **Basic Functionality:** Master environment configuration template for PostgreSQL, `fleetiq_readonly`, JWT auth, CORS, LLM providers, and frontend ports/URLs.
- **Key Concepts to Study:** Twelve-Factor App configuration separation, dual DB URLs for least-privilege AI execution, and placeholder secret hygiene.
- **What Is Done in the Code:** Sets defaults for `POSTGRES_PORT=55432`, `BACKEND_PORT=8410`, `FRONTEND_PORT=3410`, `CORS_ORIGINS=http://localhost:3410`, `DATABASE_URL`, `READONLY_DATABASE_URL`, `JWT_SECRET_KEY`, `JWT_ALGORITHM=HS256`, `ACCESS_TOKEN_EXPIRE_MINUTES=60`, `REFRESH_TOKEN_EXPIRE_DAYS=7`, `LLM_PROVIDER=gemini`, `LLM_MODEL=gemini-2.5-flash`, `GEMINI_API_KEY`, `OPENAI_API_KEY`, `NEXT_PUBLIC_API_BASE_URL`, and `NEXT_PUBLIC_POWERBI_EMBED_URL`.
- **How It Connects:** Copied to `.env` (gitignored) and loaded by `backend/app/core/config.py` and `docker-compose.yml`.

### `.gitignore`
- **Basic Functionality:** Git ignore policy preventing secrets, virtual environments, build caches, and large generated raw CSVs from being committed.
- **Key Concepts to Study:** Negation patterns (`!data_pipeline/geo/*.json`) that ignore generated `*.csv` artifacts while keeping small tracked real-geo reference files under version control.
- **What Is Done in the Code:** Ignores `.env*`, `*.pem`/`*.key`, `.venv/`, `__pycache__/`, `.pytest_cache/`, `node_modules/`, `frontend/.next/`, `data_pipeline/generated_raw/`, `*.csv`/`*.parquet`, Power BI temp files, and IDE folders.
- **How It Connects:** Keeps the repository clean, secure, and lightweight.

### `pyproject.toml`
- **Basic Functionality:** PEP 621 Python project manifest managed by `uv`, configuring runtime dependencies, dev tools (`pytest`, `ruff`), and tool settings.
- **Key Concepts to Study:** Modern Python packaging with `uv`, separating runtime vs. `[project.optional-dependencies] dev`, `pytest` `pythonpath = ["."]` + `asyncio_mode = "auto"`, and `ruff` linting rules (`line-length = 100`, `target-version = "py311"`).
- **What Is Done in the Code:** Declares `requires-python = ">=3.11"` and 20 runtime libraries (`fastapi`, `uvicorn`, `pydantic-settings`, `psycopg[binary,pool]`, `pandas`, `numpy`, `scikit-learn`, `joblib`, `python-jose`, `bcrypt`, `langgraph`, `langchain-google-genai`, `langchain-openai`, `sqlglot`, `sse-starlette`, `httpx`, etc.).
- **How It Connects:** Drives `uv sync --extra dev`, `backend/Dockerfile`, `pytest`, and `ruff`.

### `uv.lock`
- **Basic Functionality:** Cross-platform deterministic Python dependency lockfile generated by `uv`.
- **Key Concepts to Study:** Cryptographic wheel hashing and reproducible CI/container installs (`uv sync --frozen`).
- **What Is Done in the Code:** Pins exact resolved versions of all Python dependencies and transitive packages (e.g., FastAPI, LangGraph, Scikit-learn, psycopg).
- **How It Connects:** Consumed by `uv sync` locally and during Docker backend builds.

### `README.md`
- **Basic Functionality:** Top-level portfolio and developer onboarding guide summarizing FleetIQ's capabilities, architecture, honest data provenance, APIs, ML/AI guardrails, local setup, environment variables, deployment, and Modular Study Hub links.
- **Key Concepts to Study:** Technical storytelling, honest dataset provenance disclosure, and frictionless local quick-start documentation.
- **What Is Done in the Code:** Provides Mermaid architecture diagram, 4-schema summary, complete router overview, ML embargo & limitation disclosure, PowerShell 5.1 `;`-chained commands, env var table, Docker/Cloud Run guides, and direct links into `docs/study/README.md`.
- **How It Connects:** First entry point for developers, reviewers, and recruiters.

### `AGENTS.md`
- **Basic Functionality:** Universal AI coding-agent harness guide serving as the single source of truth for architecture, non-clashing ports, verified Windows PowerShell 5.1 commands, 6 core invariants, and Windows sandbox gotchas.
- **Key Concepts to Study:** Progressive-disclosure AI context engineering — giving coding agents exact invariants and index links so they never scan the whole repo blindly or break security boundaries.
- **What Is Done in the Code:** Documents port maps (`55432`/`8410`/`3410`), exact `.venv\Scripts\...` commands, 4-schema separation, `fleetiq_readonly`, `sqlglot` AST guard, 3-role RBAC, ML 30-day embargo, lazy pool/ML imports, and the Windows `TestClient` hang gotcha.
- **How It Connects:** Referenced by `GEMINI.md`, `CLAUDE.md`, and `llms.txt`.

### `GEMINI.md`
- **Basic Functionality:** Concise Antigravity & Gemini CLI workspace instruction file pointing to `AGENTS.md`, `.agents/rules/`, and progressive-disclosure file docs.
- **Key Concepts to Study:** DRY agent instructions (pointing to a single source of truth rather than duplicating rules across agent files).
- **What Is Done in the Code:** Lists discovery order (`docs/file_catalog.md` -> subsystem docs), runtime reminders, and mandatory pre-finish verification commands (`pytest`, `ruff`, `npm --prefix frontend run build`).
- **How It Connects:** Automatically loaded by Antigravity / Gemini CLI sessions in `d:\PROJECTS\fleetIQ`.

### `CLAUDE.md`
- **Basic Functionality:** Concise Claude Code workspace entry file referencing `AGENTS.md`, `.agents/rules/`, ports, PowerShell commands, and core guardrails.
- **Key Concepts to Study:** Multi-agent tool interoperability (supporting Antigravity, Gemini CLI, and Claude Code from one repo).
- **What Is Done in the Code:** Summarizes non-clashing ports, essential PowerShell commands, and critical security/ML/testing invariants.
- **How It Connects:** Automatically loaded by Claude Code sessions.

### `llms.txt`
- **Basic Functionality:** Machine-readable `llmstxt.org`-formatted repository index summarizing every FleetIQ subsystem with direct file links.
- **Key Concepts to Study:** The `llms.txt` specification for structured LLM/agent site & repo discovery.
- **What Is Done in the Code:** Categorizes AI harness files, catalog/deep-dive docs, SQL schemas/playbook, backend routers/agents, data pipeline/ML, frontend routes, and BI/infra files.
- **How It Connects:** Provides instant structured context for external LLM tools and retrieval pipelines.

---

## 6. Antigravity Workspace Rules (`.agents/rules/` — 2 Files)

### `.agents/rules/fleetiq-invariants.md`
- **Basic Functionality:** Always-on workspace rule file enforcing FleetIQ's 7 non-negotiable engineering, security, and scientific invariants.
- **Key Concepts to Study:** Policy-as-code for AI coding assistants (`always_on` rule injection).
- **What Is Done in the Code:** Codifies (1) non-clashing ports, (2) 4-schema + `fleetiq_readonly` isolation, (3) `sqlglot` AST SQL guardrail, (4) 3-role RBAC enforcement, (5) ML zero-leakage & 30-day embargo, (6) honest data provenance, and (7) lazy pool/ML imports & deterministic offline fallback.
- **How It Connects:** Loaded automatically on every agent turn in this workspace.

### `.agents/rules/dev-workflows.md`
- **Basic Functionality:** Conditional (`model_decision`) task workflow and verification checklist guide for Windows PowerShell 5.1 development.
- **Key Concepts to Study:** Task-scoped operational checklists reducing regressions across backend, SQL, ML, and frontend changes.
- **What Is Done in the Code:** Provides step-by-step checklists for adding/modifying FastAPI endpoints, SQL schemas/playbook queries, ML models, and Next.js 15 pages, plus Windows sandbox testing gotchas (`TestClient` hang, `next build` transient `EPERM`).
- **How It Connects:** Loaded on demand whenever making code changes in any layer.

---

## 7. Portfolio Narrative & Deep-Dive Documentation (`docs/` — 9 Existing Files)

### `docs/case_study.md`
- **Basic Functionality:** Executive business case study analyzing FleetIQ's flagship diagnostic scenario: the November 2026 `-10.98 pp` On-Time Delivery drop (`91.79% -> 80.81%`).
- **Key Concepts to Study:** Bridging descriptive BI, diagnostic PostGIS/SQL root-cause analysis, predictive ML risk scoring, and prescriptive INR-quantified operational recommendations.
- **What Is Done in the Code:** Walks through how the 4 LangGraph specialists isolate 5 congested PostGIS zones (`BOM-SUB`, `BOM-CORE`, `MAA-IND`, `MAA-SUB`, `BLR-EAST`), 15 HIGH-risk aging trucks, fuel anomalies, and enterprise SLA penalty impact, ending with a 4-point action plan.
- **How It Connects:** Mirrors the causal scenarios embedded in `data_pipeline/generate_data.py` and verified by `data_pipeline/validate_data.py`.

### `docs/data_provenance.md`
- **Basic Functionality:** Data governance and transparency specification separating real geographic data from calibrated synthetic operational data.
- **Key Concepts to Study:** Explicit row-level provenance (`data_source` column) and realistic domain calibration (India commercial truck fleet, INR fuel rates, 1.28x urban road circuity, monsoon/festive/fog seasonality).
- **What Is Done in the Code:** Documents `real_geo_india_v1` (`ops.zones`, `ops.locations`, `ops.routes`), `synthetic_calibrated_v1` (`seed = 42`, 8 operational tables), and the 3 forward-simulated causal mechanisms (Nov 2026 OTD drop, ~3% fuel anomalies, wear-driven maintenance risk).
- **How It Connects:** Governs data-honesty assertions across `README.md`, `AGENTS.md`, and `data_pipeline/generate_data.py`.

### `docs/interview_prep.md`
- **Basic Functionality:** Technical architecture and system-design walkthrough covering engineering trade-offs across DB, ML, LangGraph AI, and Cloud Run.
- **Key Concepts to Study:** Articulating *why* architectural choices were made: 4-schema separation, `GEOMETRY` vs `GEOGRAPHY`, partial indexes (`idx_deliveries_delayed_partial`), 30-day ML embargo vs. accuracy traps, `Send` parallel fan-out, and 4-layer SQL defense-in-depth.
- **What Is Done in the Code:** Organizes Q&A-ready explanations into 4 sections (Database/PostGIS, ML Anti-Leakage, LangGraph & Guardrails, Full-Stack & Cloud Cost Optimization).
- **How It Connects:** Complements the deeper file-level study guides in `docs/study/`.

### `docs/progress_log.md`
- **Basic Functionality:** Chronological delivery ledger tracking milestone completion, verification metrics, and live-DB startup steps.
- **Key Concepts to Study:** Engineering milestone tracking and reproducible verification checklists.
- **What Is Done in the Code:** Records sprint milestones 1–8 (schema DDL, data generation, SQL playbook, ML embargo benchmarks, pytest verification, Next.js build, Cloud Run/Terraform, non-clashing port migration) and the 6-step live Docker verification checklist.
- **How It Connects:** Provides historical delivery context alongside `docs/file_catalog.md`.

### `docs/file_catalog.md`
- **Basic Functionality:** Master quick-reference index of every tracked file in the repository, organized by directory with layer/port tags and links to deep-dive docs and the Modular Study Hub.
- **Key Concepts to Study:** Progressive-disclosure repository indexing for both humans and AI agents.
- **What Is Done in the Code:** Lists all tracked files across Root/AI Harness, `.agents/rules/`, `sql/`, `data_pipeline/`, `ml/`, `backend/`, `frontend/`, `bi/`, `infra/`, and `docs/` (including `docs/study/`).
- **How It Connects:** Primary file-discovery entry point linked from `AGENTS.md`, `GEMINI.md`, and `README.md`.

### `docs/files/backend.md`, `docs/files/data_sql_ml.md`, `docs/files/frontend.md`, `docs/files/root_bi_infra_docs.md`
- **Basic Functionality:** Legacy quick-reference subsystem deep-dive docs providing symbol-level summaries for rapid agent lookup.
- **Key Concepts to Study:** Layered documentation — compact agent-lookup references (`docs/files/*.md`) paired with comprehensive teaching-oriented study guides (`docs/study/01..05`).
- **What Is Done in the Code:** Each file catalogs key symbols, routes, SQL queries, or config keys for its respective subsystem.
- **How It Connects:** Linked from `docs/file_catalog.md` and `AGENTS.md`; complemented by the richer Phase 2F Modular Study Hub in `docs/study/`.
