# Study Guide 03 — FastAPI Backend, RBAC Security, SQL Guardrail & LangGraph AI

> **Navigation:** [Study Hub Home](./README.md) | [01 SQL & Data Pipeline](./01_sql_and_data_pipeline.md) | [02 ML Models](./02_ml_models_and_evaluation.md) | **03 Backend & AI** | [04 Frontend UI](./04_frontend_and_geospatial_ui.md) | [05 BI, Infra & Config](./05_bi_infra_and_config.md)

This study guide covers **all 30 files** under `backend/` (29 files verified directly on disk, including `backend/app/routers/bi.py`, plus `backend/tests/test_phase2f_ai_bi_security.py` documented by its exact Phase 2F contract). Together, they implement FleetIQ's FastAPI application factory, lazy dual-pool PostgreSQL persistence, 3-role RBAC + server-side hub isolation, 6-layer `sqlglot` AST SQL guardrail, LangGraph parallel `Send` multi-agent system with non-blocking SSE streaming, and offline pytest verification suite.

---

## Backend Layer & Defense-in-Depth Architecture

```mermaid
flowchart TD
    REQ["HTTP / SSE Request (Bearer JWT)"] --> MAIN["backend/app/main.py (CORS + Security Headers + Router Wiring)"]
    MAIN --> SEC["core/security.py (HS256 JWT + app.users is_active + require_roles + resolve_hub_scope)"]
    SEC --> FILT["core/filters.py (Period Clause Builder + Analyst Financial Masking)"]

    FILT --> OPS_R["Operational & BI Routers (fleet, drivers, deliveries, customers, routes, vehicles, financials, ml, bi, admin)"]
    FILT --> AI_R["routers/ai.py (Sessions, Sync, SSE Stream, Direct SQL Sandbox)"]

    OPS_R --> DB_APP["core/db.py _app_pool (fleetiq_admin + Decimal->float normalization)"]
    AI_R --> GRAPH["agents/graph.py (Coordinator -> Parallel Send -> Synthesizer)"]
    AI_R --> GUARD["agents/sql_guardrail.py (6-Layer AST Validator + Analyst Isolation)"]

    GRAPH --> TOOLS["agents/tools.py (4 Curated Evidence Tools + Guarded SQL Tool)"]
    TOOLS --> DB_RO["core/db.py _ro_pool (fleetiq_readonly + 5s statement_timeout)"]
    GUARD --> DB_RO
```

---

## Part A — Container & Application Entrypoint

### 1. `backend/Dockerfile`

- **Basic Functionality (What it does):** Builds the production Python 3.11 FastAPI container using Astral `uv` and packages `pyproject.toml`, `sql/`, `data_pipeline/`, `ml/`, and `backend/` into `/app`.
- **Key Concepts to Study:**
  - **Repo-Root Docker Build Context:** Must be built from repo root (`docker build -f backend/Dockerfile .`) because FastAPI endpoints (`POST /api/ml/rescore`) and container utilities import sibling packages (`ml.*`, `data_pipeline.*`).
  - **Cloud Run `${PORT:-8000}` Compatibility:** Listens on `0.0.0.0:${PORT:-8000}` inside the container, allowing local Docker Compose to map host `8410 -> 8000` while GCP Cloud Run injects `PORT`.
- **What Is Done in the Code:** Uses `python:3.11-slim`, copies `/uv` from `ghcr.io/astral-sh/uv:latest`, runs `uv sync --no-dev --no-install-project`, sets `PYTHONPATH=/app`, and launches `uvicorn backend.app.main:app`.
- **How It Connects to the Rest of FleetIQ:** Referenced by `docker-compose.yml` and `infra/deploy_cloudrun.ps1`.

---

### 2. `backend/app/__init__.py`

- **Basic Functionality (What it does):** Marks `backend.app` as an importable Python package with a lightweight docstring.
- **Key Concepts to Study:** Zero side effects at package import time ensure `backend.app.*` submodules can be imported in unit tests without opening database sockets.
- **What Is Done in the Code:** Docstring only.
- **How It Connects to the Rest of FleetIQ:** Namespace root for `core`, `agents`, and `routers`.

---

### 3. `backend/app/main.py`

- **Basic Functionality (What it does):** FastAPI application factory (`create_app()`) and ASGI entrypoint (`app`) wiring CORS middleware, lifespan pool shutdown, production secret checks, all domain routers, and `/health`, `/health/live`, `/health/ready` probes.
- **Key Concepts to Study:**
  - **Application Factory Pattern + Lazy Lifespan:** Calling `create_app()` validates production safety and registers routers without opening PostgreSQL connections; `lifespan()` yields immediately on startup and calls `close_pools()` cleanly on shutdown.
  - **Kubernetes / Cloud Run Health Probes:** Separates `/health` (always HTTP 200 with `"database": "connected"|"disconnected"` for lenient container checks), `/health/live` (process liveness), and `/health/ready` (returns HTTP 503 if `SELECT 1` fails).
  - **Phase 2F Security Hardening:** Adds lightweight security headers middleware (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`) and mounts `bi.router`.
- **What Is Done in the Code:** Calls `settings.validate_production_safety()`, adds `CORSMiddleware(allow_origins=settings.cors_origin_list, allow_credentials=True)`, includes routers (`auth`, `fleet.router`, `fleet.drivers_router`, `deliveries`, `customers`, `routes`, `vehicles`, `financials`, `ml`, `ai`, `admin`, plus `bi` in Phase 2F), and binds the 3 health endpoints.
- **How It Connects to the Rest of FleetIQ:** Entrypoint for `uvicorn backend.app.main:app --port 8410` and inspected via `create_app().openapi()["paths"]` in pytest suites.

---

## Part B — Core Infrastructure (`backend/app/core/`)

### 4. `backend/app/core/config.py`

- **Basic Functionality (What it does):** Centralized, typed environment configuration using `pydantic-settings` (`BaseSettings`), cached via `@lru_cache`, with production secret validation and automatic offline LLM fallback.
- **Key Concepts to Study:**
  - **Fail-Fast Production Safety (`validate_production_safety`):** When `APP_ENV` is `production`/`prod`, rejects default, placeholder (`your-*`, `change-this`), or `< 32`-character `JWT_SECRET_KEY` values (and Phase 2F `validate_production_security()` additionally flags wildcard CORS `*`).
  - **Zero-Key Deterministic LLM Fallback (`effective_llm_provider`):** Resolves to `"gemini"` or `"openai"` only when the corresponding API key is non-empty and does not start with `"your-"`; otherwise cleanly returns `"mock"`.
- **What Is Done in the Code:** Defines `Settings` reading `<ROOT_DIR>/.env`, defaulting to non-clashing local ports (`localhost:55432` for both DB URLs, `http://localhost:3410` for `CORS_ORIGINS`), `HS256`, `60m` access / `7d` refresh tokens, and `gemini-2.5-flash`.
- **How It Connects to the Rest of FleetIQ:** Imported across `db.py`, `security.py`, `main.py`, `graph.py`, and `routers/ml.py`.

---

### 5. `backend/app/core/db.py`

- **Basic Functionality (What it does):** Manages two strictly separated `psycopg_pool.ConnectionPool` instances—`_app_pool` (`DATABASE_URL`, max 12) and `_ro_pool` (`READONLY_DATABASE_URL`, max 6)—plus Decimal-to-float row normalization helpers.
- **Key Concepts to Study:**
  - **Dual-Pool Isolation:** Application CRUD runs on `_app_pool` (`fleetiq_admin`), whereas every AI tool and SQL sandbox query runs on `_ro_pool` (`fleetiq_readonly`) with `SET LOCAL statement_timeout = '5000ms';`.
  - **Lazy Pool Initialization (`min_size=0`):** Neither pool opens connections at import time; pools initialize on the first `get_db()` or `get_readonly_db()` call so unit tests and OpenAPI generation work completely offline.
  - **Pydantic v2 `Decimal` Serialization Fix (`_normalize_row`):** PostgreSQL `NUMERIC` columns arrive as Python `decimal.Decimal`, which Pydantic v2 serializes as JSON strings inside `dict[str, Any]`. Converting `Decimal -> float` at the DB read boundary guarantees true JSON numbers for Recharts and TypeScript consumers while preserving `None`.
- **What Is Done in the Code:** Implements `init_pools()`, `close_pools()`, `get_db()`, `get_readonly_db()`, `_normalize_row()`, `fetch_all()`, and `fetch_one()` with `row_factory=dict_row`.
- **How It Connects to the Rest of FleetIQ:** Single database gateway for all FastAPI routers (`get_db`, `fetch_all`, `fetch_one`) and AI agent modules (`get_readonly_db`).

---

### 6. `backend/app/core/filters.py`

- **Basic Functionality (What it does):** Shared validation, parameterized period-clause construction, hub canonicalization, and role-based financial field masking across all analytical routers.
- **Key Concepts to Study:**
  - **Anchored Relative Period Filtering (`build_period_clause`):** Supports presets `1m`, `3m`, `6m`, `18m`, and exact calendar months `YYYY-MM`, anchored to `MAX(full_date)` in `analytics.dim_date` rather than `CURRENT_DATE` so historical 18-month snapshots (`2025-06..2026-11`) always return meaningful windows.
  - **Defense-in-Depth Financial Masking (`mask_financial_row` / `mask_financial_rows`):** Even when routers omit financial columns from SQL `SELECT` lists for `analyst` users, passing results through `mask_financial_rows()` strips all 13 `ANALYST_FINANCIAL_FIELDS` (`revenue_inr`, `direct_cost_inr`, `penalty_cost_inr`, `gross_margin_inr`, `monthly_salary_inr`, `purchase_cost_inr`, etc.) as a secondary safety net.
  - **Direct-Call Test Compatibility (`unwrap_param`):** Unwraps FastAPI `Query(...)` `Param` objects when router functions are called directly in pytest without HTTP/TestClient.
- **What Is Done in the Code:** Exports `VALID_HUBS`, `VALID_PERIOD_PRESETS`, `ANALYST_FINANCIAL_FIELDS`, `validate_hub_name()`, `parse_period()`, `build_period_clause()`, `can_view_financials()`, `mask_financial_row()`, and `mask_financial_rows()`.
- **How It Connects to the Rest of FleetIQ:** Used by `fleet.py`, `deliveries.py`, `customers.py`, `routes.py`, `vehicles.py`, `financials.py`, `admin.py`, and Phase 2F `tools.py` / `bi.py`.

---

### 7. `backend/app/core/security.py`

- **Basic Functionality (What it does):** Implements `bcrypt` password hashing, SHA-256 refresh token hashing, HS256 JWT creation/decoding, live active-user lookup (`get_current_user`), role guards (`require_roles`), and server-side hub isolation (`resolve_hub_scope`).
- **Key Concepts to Study:**
  - **Stateless JWT + Stateful Revocation Hybrid:** Access tokens are fast HS256 JWTs (`sub`, `email`, `role`, `full_name`, `type="access"`, `exp`), yet `get_current_user` re-verifies `app.users.is_active` on every request so deactivating an account immediately blocks active tokens.
  - **Server-Side Hub Scoping (`resolve_hub_scope`):** `admin` retains All-India access (`None` or any hub); non-admin users with an `assigned_hub` are automatically pinned to their hub when `hub_city` is omitted and receive **HTTP 403 Forbidden** if they request any other hub.
- **What Is Done in the Code:** Defines `hash_password()`, `verify_password()`, `hash_refresh_token()`, `create_access_token()`, `generate_refresh_token()` (`secrets.token_urlsafe(48)`), `decode_access_token()`, `get_current_user()`, `require_roles(*allowed_roles)`, and `resolve_hub_scope()`.
- **How It Connects to the Rest of FleetIQ:** Injected via `Depends(...)` into every protected FastAPI endpoint.

---

## Part C — LangGraph Multi-Agent System & SQL Guardrail (`backend/app/agents/`)

### 8. `backend/app/agents/__init__.py`

- **Basic Functionality (What it does):** Lightweight package initializer for `backend.app.agents`.
- **Key Concepts to Study:** Avoids importing LangGraph or LLM SDKs at package import time so `test_sql_guardrail.py` runs instantaneously.
- **What Is Done in the Code:** Docstring only.
- **How It Connects to the Rest of FleetIQ:** Namespace for `sql_guardrail.py`, `tools.py`, and `graph.py`.

---

### 9. `backend/app/agents/sql_guardrail.py`

- **Basic Functionality (What it does):** Enforces a **6-layer defense-in-depth AST SQL guardrail** that validates, rewrites (`LIMIT <= 100`), and executes ad-hoc analytical queries strictly over `fleetiq_readonly` while enforcing role-aware financial isolation for `analyst` users.
- **Key Concepts to Study:**
  - **AST Validation vs. Naive Regex:** Regex alone is easily bypassed by SQL comments, CTEs, subqueries, aliases, or `row_to_json()`. Parsing with `sqlglot.parse(sql, read="postgres")` walks the full Abstract Syntax Tree to verify the root is strictly `exp.Select` or `exp.Union` and no nested `Insert`/`Update`/`Delete`/`Drop`/`Into`/`Set` nodes exist.
  - **Fail-Closed Analyst Financial Isolation (`_enforce_analyst_financial_isolation`):** For any role outside `{"admin", "ops_manager"}` (including unknown/empty roles):
    1. Blocks `ops.operating_costs` anywhere in `FROM`/`JOIN`/CTEs/subqueries.
    2. Blocks all 11 `ANALYST_FORBIDDEN_COLUMNS` (`revenue_inr`, `direct_cost_inr`, `penalty_cost_inr`, `gross_margin_inr`, `monthly_salary_inr`, `purchase_cost_inr`, `amount_inr`, etc.) in `SELECT`, `WHERE`, `ORDER BY`, `HAVING`, CTEs, or composite `(d).revenue_inr` accesses.
    3. Blocks row-serialization bypasses (`row_to_json`, `to_json`, `to_jsonb`, `hstore`).
    4. Blocks `SELECT *` / `SELECT alias.*` on any table outside `ANALYST_SAFE_STAR_TABLES` (while still permitting `COUNT(*)`).
  - **Comment/Literal Stripping (`_strip_sql_literals_and_comments`):** Prevents false positives when a safe string literal contains a keyword (e.g., `WHERE delay_reason = 'set'`).
- **What Is Done in the Code:** Implements `validate_and_rewrite_sql(raw_sql, max_rows=100, user_role="admin")` and `execute_safe_readonly_sql(...)`, converting `Decimal`/`date`/`datetime` values to JSON-safe primitives.
- **How It Connects to the Rest of FleetIQ:** Called by `POST /api/ai/sql` and `backend/app/agents/tools.py` (`run_readonly_sql_tool`), and exhaustively tested by `backend/tests/test_sql_guardrail.py`.

---

### 10. `backend/app/agents/tools.py`

- **Basic Functionality (What it does):** Exposes 4 curated, parameterized read-only analytical evidence tools plus the guarded ad-hoc SQL wrapper so LangGraph specialist agents ground every claim in live PostgreSQL metrics.
- **Key Concepts to Study:**
  - **Tool Grounding (Zero Hallucination):** Instead of asking an LLM to guess numbers or write fragile SQL for common executive questions, curated tools run vetted parameterized SQL over `get_readonly_db()` and return structured JSON tables.
  - **Phase 2F Tool Upgrades:** Adds optional `period` filtering across tools, adds a strictly non-financial `customer_sla_breaches` query to `get_delivery_performance_evidence`, adds itemized `operating_cost_breakdown` from `ops.operating_costs` to `get_financial_impact_evidence`, and returns `sql_queries: list[str]` for transparent audit trails.
- **What Is Done in the Code:**
  - `_clean(rows)` & `_ro_query(sql, params)`: Executes over `fleetiq_readonly` and cleans `Decimal`/date types.
  - `get_delivery_performance_evidence(hub_city)`: 6-month OTD + `LAG` deltas, latest-2-month per-hub variance, latest-month delay reasons (+ Phase 2F `customer_sla_breaches`).
  - `get_route_intelligence_evidence(hub_city)`: Worst 8 PostGIS zones and worst 8 corridors in the latest month.
  - `get_vehicle_health_evidence(hub_city)`: 6-month maintenance trend, top 8 ML `maintenance_risk` vehicles, top 8 ML `fuel_anomalies` vehicles.
  - `get_financial_impact_evidence(hub_city)`: Multi-grain 6-month P&L (deliveries + maintenance + `ops.operating_costs` excluding `sla_penalties`) and latest-month failure/delay leakage (+ Phase 2F `operating_cost_breakdown`).
  - `run_readonly_sql_tool(sql_query, user_role="admin")`: Delegates to `execute_safe_readonly_sql()`.
- **How It Connects to the Rest of FleetIQ:** Invoked by the 4 specialist nodes in `backend/app/agents/graph.py`.

---

### 11. `backend/app/agents/graph.py`

- **Basic Functionality (What it does):** Implements FleetIQ's compiled LangGraph `StateGraph` (`FLEETIQ_GRAPH`) orchestrating `coordinator_node -> fan_out_specialists (Send) -> 4 parallel specialist nodes -> synthesizer_node`, with synchronous (`run_investigation`) and non-blocking SSE streaming (`stream_investigation`) entrypoints.
- **Key Concepts to Study:**
  - **LangGraph `Send` Parallel Fan-Out & `operator.add` Reducer:** `fan_out_specialists()` emits a list of `Send(agent_name, payload)` commands so selected specialists execute concurrently; `FleetGraphState["findings"]: Annotated[list[SpecialistFinding], operator.add]` merges parallel outputs without race conditions.
  - **Non-Blocking SSE Streaming Bridge:** Because `FLEETIQ_GRAPH.stream()` is synchronous, `stream_investigation()` runs it in a daemon `threading.Thread` and pushes chunks into an `asyncio.Queue` via `loop.call_soon_threadsafe(...)` so FastAPI's asyncio event loop never stalls for other concurrent requests.
  - **RBAC in Agent Routing:** `_rule_based_routing()` and `coordinator_node()` both strip `financial_analyst` whenever `user_role == "analyst"`, preventing prompt-based privilege escalation.
  - **Null-Safe Formatting & Deterministic Fallback:** Helpers `_num`, `_int`, `_opt_num`, `_fmt_signed`, `_fmt_pct` guard against `None`/`NaN` DB metrics, and `_deterministic_synthesis()` guarantees complete executive reports even when `_get_llm()` is `None` (`mock`) or an LLM call fails.
  - **Phase 2F Upgrades:** Supports `conversation_history` (last 4 turns) and `period`, populates `sql_executed` per specialist finding, routes customer SLA breach and cost-driver queries accurately, and builds dynamic evidence-only recommendations (never emitting financial recommendations if `financial_analyst` did not run).
- **What Is Done in the Code:** Defines `FleetGraphState`, `_detect_hub()` (handling aliases like `bangalore`/`blr`, `bombay`/`bom`, `gurugram`/`noida`), all 6 graph nodes, `build_fleetiq_graph()`, `run_investigation()`, and `stream_investigation()`.
- **How It Connects to the Rest of FleetIQ:** Called by `backend/app/routers/ai.py` and verified by `backend/tests/test_agents_eval.py`.

---

## Part D — FastAPI Routers (`backend/app/routers/`)

### 12. `backend/app/routers/__init__.py`

- **Basic Functionality (What it does):** Package initializer for `backend.app.routers`.
- **Key Concepts to Study:** Modular router separation keeps each business domain self-contained and explicitly registered in `backend/app/main.py`.
- **What Is Done in the Code:** Docstring only.
- **How It Connects to the Rest of FleetIQ:** Imported by `backend/app/main.py`.

---

### 13. `backend/app/routers/auth.py`

- **Basic Functionality (What it does):** Provides public and authenticated auth endpoints (`/auth/demo-accounts`, `/auth/signup`, `/auth/login`, `/auth/refresh`, `/auth/logout`, `/auth/me`) with stateful single-use refresh token rotation.
- **Key Concepts to Study:**
  - **Refresh Token Rotation:** On `POST /auth/refresh`, the submitted token's SHA-256 hash is validated against `app.refresh_tokens` (`revoked_at IS NULL`, not expired, user active), immediately marked `revoked_at = NOW()`, and replaced with a fresh access + refresh pair.
  - **Least-Privilege Self-Registration:** `POST /auth/signup` hardcodes `role = 'analyst'` in SQL so self-registered users can never escalate privileges.
- **What Is Done in the Code:** Implements `_issue_tokens(user)` and all 6 `/auth/*` endpoints with case-insensitive email lookups (`LOWER(email) = LOWER(%s)`).
- **How It Connects to the Rest of FleetIQ:** Consumed by `frontend/src/context/AuthContext.tsx` and `frontend/src/app/login/page.tsx`.

---

### 14. `backend/app/routers/fleet.py`

- **Basic Functionality (What it does):** Hosts two routers—`router` (`/api/fleet`: `/overview`, `/daily-kpis`, `/monthly-trends`, `/drivers`) and `drivers_router` (`/api/drivers`: `/analytics`, `/{driver_id}`)—powering the Command Centre and Driver Workforce pages.
- **Key Concepts to Study:**
  - **Operational Alert Synthesis (`_build_operational_alerts`):** Computes structured `warning`/`critical` alerts (MoM OTD drop, HIGH-risk ML vehicles, critical fuel anomalies, trailing hub OTD) with deep-link `action_route` URLs for the frontend.
  - **True Daily Fleet Utilization:** Computes `AVG(daily_active_vehicles) / fleet_size * 100` from `analytics.fact_daily_fleet_kpis` rather than naive distinct-vehicle counts over 18 months.
  - **Workforce Quartiles & Objective Classification:** `/api/drivers/analytics` executes `ROW_NUMBER()`, `RANK()`, and `NTILE(4)` window functions plus license/tenure cohorts, classifying drivers deterministically (`Top Performer`, `On Target`, `Requires Attention`) while masking `monthly_salary_inr` and financial columns for `analyst` users.
- **What Is Done in the Code:** All endpoints enforce `resolve_hub_scope`, `build_period_clause`, and `mask_financial_rows`.
- **How It Connects to the Rest of FleetIQ:** Consumed by `/dashboard` and `/drivers` in the Next.js frontend.

---

### 15. `backend/app/routers/deliveries.py`

- **Basic Functionality (What it does):** Provides the paginated, multi-facet **Deliveries Explorer** (`GET /api/deliveries`) and single-delivery **Lifecycle Event Timeline** (`GET /api/deliveries/{delivery_id}`).
- **Key Concepts to Study:**
  - **Allowlisted Dynamic Sorting:** Maps `sort_by` strictly through `_DELIVERY_SORT_COLUMNS` dictionary lookup and validates `sort_dir in {"asc", "desc"}`, preventing SQL injection in `ORDER BY` clauses (since column names cannot be parameterized with `%s`).
  - **Bounded Pagination + Filtered KPI Summary:** Caps `limit <= 100`, returns `total_count` and `has_more`, and computes filtered `summary` KPIs (OTD %, SLA breach count/rate, avg delay) alongside each page.
- **What Is Done in the Code:** Supports 15+ filters (`search`, `status`, `is_on_time`, `zone_code`, `route_id`, `vehicle_id`, `driver_id`, `customer_id`, `delay_reason`, `weather_condition`, `date_from`, `date_to`, `period`, `hub_city`), enforces hub scoping on both list and detail, masks INR fields for `analyst`, and extracts PostGIS lat/lon for every event in `ops.delivery_events`.
- **How It Connects to the Rest of FleetIQ:** Consumed by `/deliveries` page and delivery detail drawers across the frontend.

---

### 16. `backend/app/routers/customers.py`

- **Basic Functionality (What it does):** Exposes Customer & SLA Performance Analytics (`GET /api/customers/analytics`) and individual customer SLA scorecards (`GET /api/customers/{customer_id}`).
- **Key Concepts to Study:**
  - **Tiered SLA Breach Analytics:** Segments customers by `account_tier` (`enterprise` 4h / `mid_market` 6h / `smb` 8h) and `industry_segment` (`ecommerce`, `pharma`, `fmcg`, `automotive`, `electronics`, `industrial`), surfacing an `sla_breach_watchlist` (top 15 lowest-OTD accounts) and at-risk counts (`< 82%` and `< 85%`).
  - **Role-Aware SQL Projection:** Conditionally omits `revenue_inr`, `penalty_cost_inr`, and `gross_margin_inr` from SQL queries when `can_view_financials(current_user)` is `False`, backed by `mask_financial_rows()`.
- **What Is Done in the Code:** Validates enum filters, enforces `resolve_hub_scope`, and returns summary KPIs, tier/industry breakdowns, monthly trend, delay/failure reasons, and 25 recent deliveries.
- **How It Connects to the Rest of FleetIQ:** Consumed by `/customers` in the Next.js frontend.

---

### 17. `backend/app/routers/routes.py`

- **Basic Functionality (What it does):** Serves Route Efficiency & Delay Diagnostics (`/performance`), live PostGIS RFC 7946 GeoJSON feeds (`/zones-geojson`, `/corridors-geojson`, `/map-layers`), lifecycle event bottlenecks (`/event-bottlenecks`), and single-route deep dives (`/{route_id}/detail`).
- **Key Concepts to Study:**
  - **Live PostGIS GeoJSON Streaming:** Calls `ST_AsGeoJSON(boundary_geom)`, `ST_AsGeoJSON(path_geom)`, `ST_Area(...::geography)`, and `ST_Length(...::geography)` directly in SQL and parses geometries into RFC 7946 `FeatureCollection` payloads.
  - **Spatial Grid Clustering (`ST_SnapToGrid`):** `/map-layers` clusters `traffic_hold`, `breakdown_alert`, and `failed` events using `ST_SnapToGrid(e.event_geog::geometry, 0.015)` (~1.6 km cells) with `PERCENTILE_CONT(0.90)` and `MODE()`, keeping map hotspot markers fast and legible.
- **What Is Done in the Code:** Implements 6 geospatial/route endpoints, all enforcing `resolve_hub_scope` and `build_period_clause`.
- **How It Connects to the Rest of FleetIQ:** Feeds `frontend/src/components/PostGISMap.tsx` and `/routes`.

---

### 18. `backend/app/routers/vehicles.py`

- **Basic Functionality (What it does):** Powers the Vehicle Health, Fuel & Maintenance module (`GET /api/vehicles/health`) and single-vehicle telemetry/ML drill-down (`GET /api/vehicles/{vehicle_id}`).
- **Key Concepts to Study:**
  - **`DISTINCT ON (vehicle_id)` Deduplication:** Joins `ops.vehicles` with the single most recent `ml.maintenance_risk` snapshot per vehicle (`ORDER BY vehicle_id, as_of_date DESC`), preventing duplicate vehicle rows even when multiple historical ML runs exist.
  - **Peer-Class Fuel Benchmarking:** `/{vehicle_id}` compares a vehicle's `avg_km_per_unit` and `avg_cost_per_km_inr` against all peers sharing its `(vehicle_type, fuel_type)`, while masking `purchase_cost_inr` for `analyst` users.
- **What Is Done in the Code:** Combines `ops.vehicles`, `analytics.fact_fuel`, `analytics.fact_maintenance`, `ml.maintenance_risk`, and `ml.fuel_anomalies` with `LEFT JOIN` + `COALESCE` so vehicles remain visible even before ML rescoring.
- **How It Connects to the Rest of FleetIQ:** Consumed by `/vehicles` and vehicle detail drawers in the frontend.

---

### 19. `backend/app/routers/financials.py`

- **Basic Functionality (What it does):** Restricted Module D Financial Analytics API (`GET /api/financials/summary`), strictly gated to `admin` and `ops_manager` via `Depends(require_roles("admin", "ops_manager"))`.
- **Key Concepts to Study:**
  - **Reconciled Multi-Grain P&L:** Pre-aggregates `analytics.fact_deliveries`, `analytics.fact_fuel`, `analytics.fact_maintenance`, and `ops.operating_costs` (`driver_wages`, `vehicle_lease_depreciation`, `insurance_permits`, `hub_warehouse_overhead`) in separate CTEs before joining, computing both `contribution_margin_pct` and `net_operating_margin_pct`.
  - **Explicit Double-Counting Methodology:** Excludes `ops.operating_costs.sla_penalties` (already summed per delivery) and keeps `fuel_spend_inr` as a separate benchmark (trip fuel is embedded in `direct_cost_inr`), returning a self-documenting `cost_methodology` object in the JSON response.
- **What Is Done in the Code:** Runs 4 parameterized queries (`monthly_financials`, `hub_pnl`, `operating_cost_breakdown`, `failure_impact`) respecting `resolve_hub_scope` and `period`.
- **How It Connects to the Rest of FleetIQ:** Consumed by `/financials` (blocked with HTTP 403 for `analyst`).

---

### 20. `backend/app/routers/ml.py`

- **Basic Functionality (What it does):** Exposes ML model run metadata (`GET /api/ml/runs`), scored fuel anomalies (`GET /api/ml/fuel-anomalies`), 30-day maintenance risk predictions (`GET /api/ml/maintenance-risk`), and role-gated live rescoring (`POST /api/ml/rescore`).
- **Key Concepts to Study:**
  - **Lazy ML Pipeline Import:** Imports `from ml.score_and_persist import run_ml_pipeline` *inside* `trigger_ml_rescore()` so FastAPI avoids loading `scikit-learn`/`pandas` on routine API cold starts.
- **What Is Done in the Code:** Enforces `resolve_hub_scope` on anomaly/risk reads, returns `total_flagged_count` alongside bounded `limit` rows, and restricts `/rescore` to `admin` and `ops_manager`.
- **How It Connects to the Rest of FleetIQ:** Consumed by `/vehicles`, `/dashboard`, and `/admin`.

---

### 21. `backend/app/routers/ai.py`

- **Basic Functionality (What it does):** Exposes Module E Multi-Agent AI Copilot endpoints: per-user chat session CRUD (`/sessions`, `/sessions/{id}/messages`, `DELETE /sessions/{id}`), synchronous investigation (`/investigate`), real-time SSE streaming (`/investigate/stream`), and the direct SQL sandbox (`/sql`).
- **Key Concepts to Study:**
  - **Tenant-Isolated Session Ownership:** Every session query filters `AND user_id = %s::uuid` so users can never view or delete another user's conversations.
  - **Async Offloading (`asyncio.to_thread`):** Offloads blocking `psycopg` session/audit writes inside `async def investigate_stream` to worker threads via `asyncio.to_thread`, keeping SSE streaming responsive.
  - **Comprehensive Governance Auditing:** Persists both successful, blocked (`SQLGuardrailError`), and failed investigations into `app.ai_audit_logs`.
  - **Phase 2F Upgrades:** Adds optional `period` to `InvestigateRequest`, loads up to 4 recent session messages as `conversation_history`, and applies lightweight per-user sliding-window rate limiting (HTTP 429) on `/investigate`, `/investigate/stream`, and `/sql`.
- **What Is Done in the Code:** Wires `EventSourceResponse` streaming `session`, `sql_result`, `status`, `plan`, `agent_finding`, `synthesis`, `error`, and `done` events, and passes `user_role=current_user["role"]` into `execute_safe_readonly_sql()`.
- **How It Connects to the Rest of FleetIQ:** Consumed by `/copilot` and audited via `/admin`.

---

### 22. `backend/app/routers/admin.py`

- **Basic Functionality (What it does):** Governance and operations control plane: user listing (`GET /api/admin/users`), role/hub/active updates (`PATCH /api/admin/users/{user_id}/role`), AI audit log viewer (`GET /api/admin/audit-logs`), and atomic star-schema refresh (`POST /api/admin/refresh-analytics`).
- **Key Concepts to Study:**
  - **Self-Lockout & Privilege Integrity Guards:** Prevents admins from deactivating or demoting their own account (HTTP 400), rejects assigning a single hub to an `admin` role (admins retain All-India scope), and uses Pydantic's `body.model_fields_set` to distinguish "omitted `assigned_hub`" from "explicitly cleared `assigned_hub: null`".
- **What Is Done in the Code:** Gates `/users` and `/audit-logs` to `admin` only, gates `/refresh-analytics` to `admin` and `ops_manager`, and never selects `password_hash`.
- **How It Connects to the Rest of FleetIQ:** Consumed by `/admin` in the frontend.

---

### 23. `backend/app/routers/bi.py`

- **Basic Functionality (What it does):** Module G Read-Only Business Intelligence, Star Schema & Power BI Metadata API (`GET /api/bi/summary`) delivering live `analytics.*` & `ml.*` table row counts and freshness, curated KPI definitions, parsed SQL playbook queries, parsed DAX measures, Power BI connection details, and report page blueprints—strictly filtered by user role.
- **Key Concepts to Study:**
  - **Cached File-Backed Catalogs (`@lru_cache(maxsize=1)`):** `_load_sql_playbook()` parses `sql/queries/01..05_*.sql` by `-- Qx.y:` comment headers, and `_load_dax_measures()` parses fenced ```` ```dax ```` blocks from `bi/dax_measures.md` once per process so disk I/O never slows down requests.
  - **Read-Only Live Schema Introspection:** `_inspect_star_schema_live()` iterates over the 13 tables in `_STAR_SCHEMA_TABLES` (6 dims, 3 facts, `fact_daily_fleet_kpis`, 3 `ml.*` tables) using `get_readonly_db()` (`fleetiq_readonly`), returning live row counts, `dim_date` min/max range, and latest `ml.model_runs.created_at` timestamp (degrading cleanly to `connected: False` if the DB is unreachable).
  - **Consistent Role-Based Filtering:** Uses `can_view_financials(current_user)` to strip financial KPIs, `05_financial_profitability_and_failure_impact.sql`, financial DAX measures (matched by section or `_FINANCIAL_DAX_TOKENS`), and Page 4 (`Financial & Unit Economics`) for `analyst` users.
- **What Is Done in the Code:**
  - `router = APIRouter(prefix="/api/bi", tags=["Module G: Business Intelligence & Star Schema"])`
  - `_build_powerbi_connection_info(connected)`: Parses `settings.READONLY_DATABASE_URL` via `urllib.parse.urlparse` (defaulting to `localhost:55432`, DB `fleetiq`, schema `analytics`, user `fleetiq_readonly`) and reports `embed_configured: settings.powerbi_embed_configured`.
  - `GET /api/bi/summary`: Requires `Depends(get_current_user)`, enforces `resolve_hub_scope(current_user, hub_city)`, and returns `star_schema_status`, `powerbi_connection`, `kpi_definitions`, `sql_playbook`, `dax_measures`, and `report_pages`.
- **How It Connects to the Rest of FleetIQ:** Registered in `backend/app/main.py` and consumed by `/bi` (`frontend/src/app/bi/page.tsx`).

---

## Part E — Automated Test Suite (`backend/tests/`)

> **Windows Sandbox Testing Invariant:** Starlette/FastAPI `TestClient` hangs in the Windows sandbox environment. All FleetIQ backend tests run **100% offline without `TestClient`**, combining OpenAPI path inspection (`create_app().openapi()["paths"]`), direct endpoint/guard invocation with `unittest.mock.patch`, and a custom socketless asyncio loop (`_NoSocketLoop`) for async SSE generator verification.

### 24. `backend/tests/test_security_and_rbac.py`

- **Basic Functionality (What it does):** Tests `bcrypt` hashing, HS256 JWT round-trips, 3-role RBAC guards, OpenAPI route registration, `resolve_hub_scope` hub isolation, production `JWT_SECRET_KEY` enforcement, `/health/ready` 200/503 behavior, and `_normalize_row` Decimal serialization.
- **Key Concepts to Study:** Testing FastAPI dependencies and OpenAPI specs directly without spinning up an HTTP server makes security regression suites fast (<1s) and deterministic.
- **What Is Done in the Code:** 8 test functions covering auth, RBAC, hub scoping, production config safety, readiness probes, and JSON numeric fidelity.
- **How It Connects to the Rest of FleetIQ:** Guards `core/security.py`, `core/config.py`, `core/db.py`, and `main.py`.

---

### 25. `backend/tests/test_sql_guardrail.py`

- **Basic Functionality (What it does):** Security regression suite verifying `LIMIT 100` injection/capping, blocking of 15 DDL/DML/catalog/unsafe-function attacks, blocking of 30+ `analyst` financial bypass attempts (aliases, JOINs, CTEs, subqueries, `UNION`, `WHERE`/`ORDER BY` side-channels, `SELECT *`, `row_to_json`, `(d).revenue_inr`), fail-closed unknown roles, and valid operational/privileged queries.
- **Key Concepts to Study:** Adversarial negative testing (`@pytest.mark.parametrize`) is essential for proving AST SQL guardrails cannot be bypassed by clever SQL rewrites.
- **What Is Done in the Code:** Parametrized unit tests directly calling `validate_and_rewrite_sql()`.
- **How It Connects to the Rest of FleetIQ:** Guards `backend/app/agents/sql_guardrail.py`.

---

### 26. `backend/tests/test_agents_eval.py`

- **Basic Functionality (What it does):** Tests hub alias detection, RBAC coordinator routing (`analyst` never invokes `financial_analyst`), full parallel `FLEETIQ_GRAPH` execution with mocked tool evidence, `None`-metric formatting resilience, custom/blocked SQL SSE streaming via `_NoSocketLoop`, failed-investigation audit logging, and hub filter propagation in `tools.py`.
- **Key Concepts to Study:** `_NoSocketLoop` drives Python async generators cleanly without Windows socketpairs, enabling full SSE stream verification in offline CI.
- **What Is Done in the Code:** 7 test functions patching `_get_llm` (`None`) and DB tool functions.
- **How It Connects to the Rest of FleetIQ:** Guards `agents/graph.py`, `agents/tools.py`, and `routers/ai.py`.

---

### 27. `backend/tests/test_ml_leakage_and_metrics.py`

- **Basic Functionality (What it does):** Verifies ML temporal split integrity (including the strict 30-day embargo), minimum holdout lift over baselines, PostgreSQL `Decimal` / `None` feature resilience, and `_coerce_decimal_columns`.
- **Key Concepts to Study:** Encoding ML leakage invariants (`train_window[1] < embargo_gap[0] < embargo_gap[1] < test_window[0]`) as automated unit tests prevents accidental temporal leakage during future refactors.
- **What Is Done in the Code:** Reads `ml/artifacts/*_eval.json` and exercises `build_fuel_features`, `build_vehicle_snapshots`, and `_coerce_decimal_columns` with `Decimal` and `None` inputs.
- **How It Connects to the Rest of FleetIQ:** Guards `ml/fuel_anomaly.py`, `ml/maintenance_risk.py`, `ml/score_and_persist.py`, and `ml/artifacts/*.json`.

---

### 28. `backend/tests/test_financials_and_hub_scoping.py`

- **Basic Functionality (What it does):** Verifies `ops.operating_costs` integration without `sla_penalties` double-counting in `financials.py` and proves cross-hub HTTP 403 blocking + automatic `assigned_hub` pinning across all 13 domain router endpoints.
- **Key Concepts to Study:** Inspecting captured SQL strings and bound parameter tuples via `patch(..., side_effect=...)` verifies both SQL correctness and parameterization without needing a live database.
- **What Is Done in the Code:** 2 comprehensive test functions spanning `fleet`, `routes`, `vehicles`, `ml`, `financials`, and `ai` routers.
- **How It Connects to the Rest of FleetIQ:** Guards cross-hub isolation and financial reconciliation invariants.

---

### 29. `backend/tests/test_slice2b_extensions_and_rbac.py`

- **Basic Functionality (What it does):** Comprehensive 15+ test suite covering Phase 2B–2E backend extensions: OpenAPI registration of all 14+ new routes, `filters.py` period parsing, extended `fleet/overview` KPIs & alerts, `daily-kpis` masking, `deliveries` pagination/sorting/summary/timeline, `drivers` quartiles/classification/detail, `customers` SLA analytics/detail, `vehicles/{id}` peer comparison, `routes/map-layers` & `/{id}/detail`, `admin` hub validation, and `ai/sql` role forwarding.
- **Key Concepts to Study:** End-to-end contract testing of every query filter, sort allowlist, and financial masking boundary across all 3 roles (`admin`, `ops_manager`, `analyst`).
- **What Is Done in the Code:** 870 lines of offline unit tests validating exact SQL clauses, parameter order, HTTP 400/403/404 status codes, and response shapes.
- **How It Connects to the Rest of FleetIQ:** Guards `core/filters.py` and all operational/analytics routers.

---

### 30. `backend/tests/test_phase2f_ai_bi_security.py` *(Phase 2F Contract — In Progress by `ai-bi-backend`)*

- **Basic Functionality (What it does):** Offline pytest suite (no `TestClient`) verifying all Phase 2F upgrades across AI Copilot, BI metadata, and production security hardening.
- **Key Concepts to Study:** Regression coverage for multi-turn agent context, dynamic RBAC-safe recommendation synthesis, BI catalog filtering, and production config guardrails.
- **What Is Done in the Code (Phase 2F Contract):**
  - Verifies customer SLA breach & operating cost routing/synthesis in `graph.py` / `tools.py`.
  - Verifies dynamic evidence-grounded recommendations emit zero financial guidance when `financial_analyst` did not run.
  - Verifies `sql_executed` population and multi-turn `conversation_history` plumbing.
  - Verifies `GET /api/bi/summary` OpenAPI registration and strict filtering of financial KPIs/SQL/DAX for `analyst`.
  - Verifies production security config validation (`APP_ENV=production` default secret & wildcard CORS checks).
  - *Note:* Verify exact test names on disk once `ai-bi-backend` completes Phase 2F.
- **How It Connects to the Rest of FleetIQ:** Guards Phase 2F changes in `tools.py`, `graph.py`, `routers/ai.py`, `routers/bi.py`, `main.py`, and `core/config.py`.
