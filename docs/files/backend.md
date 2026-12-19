# FleetIQ Backend — File-by-File Reference

Comprehensive, code-grounded reference for every file under `backend/` (23 files across containerization, FastAPI core, LangGraph multi-agent system, REST/SSE routers, and pytest suite).

## Local Port & Runtime Map

| Service | Host Port (Local / Docker Compose) | Docker Internal Port | Notes |
| :--- | :--- | :--- | :--- |
| PostgreSQL 16 + PostGIS 3.4 | `localhost:55432` | `postgres:5432` | Set via `POSTGRES_PORT`, `DATABASE_URL`, `READONLY_DATABASE_URL` |
| FastAPI Backend (`uvicorn`) | `http://localhost:8410` | `backend:8000` | Set via `BACKEND_PORT` (host) and `PORT=8000` (container) |
| Next.js Frontend | `http://localhost:3410` | `frontend:3000` | Allowed via `CORS_ORIGINS=http://localhost:3410` |

> **Port & Env Alignment:** `backend/app/core/config.py` defaults to `localhost:55432` for both PostgreSQL URLs and `http://localhost:3410` for `CORS_ORIGINS`, matching `.env.example` and `docker-compose.yml` (which overrides DB host to `postgres:5432` inside the container network).

## File Inventory (23 Files)

- **Container & App Entrypoint:** `backend/Dockerfile`, `backend/app/__init__.py`, `backend/app/main.py`
- **Core Infrastructure (`backend/app/core/`):** `config.py`, `db.py`, `security.py`
- **LangGraph Multi-Agent System (`backend/app/agents/`):** `__init__.py`, `sql_guardrail.py`, `tools.py`, `graph.py`
- **API Routers (`backend/app/routers/`):** `__init__.py`, `admin.py`, `ai.py`, `auth.py`, `financials.py`, `fleet.py`, `ml.py`, `routes.py`, `vehicles.py`
- **Automated Tests (`backend/tests/`):** `test_agents_eval.py`, `test_ml_leakage_and_metrics.py`, `test_security_and_rbac.py`, `test_sql_guardrail.py`

---

## backend/Dockerfile

- **Path & Layer:** `backend/Dockerfile` — Container build definition (Backend / Runtime Layer).
- **Purpose:** Builds the production Python 3.11 FastAPI container using `uv` for deterministic dependency installation and packages `sql/`, `data_pipeline/`, `ml/`, and `backend/` into `/app` so API endpoints can also trigger ML rescoring and ETL/schema utilities.
- **Key Symbols / Endpoints / Objects:**
  - Base image: `python:3.11-slim`
  - Package manager binary copied from `ghcr.io/astral-sh/uv:latest` (`/uv` -> `/usr/local/bin/uv`)
  - `CMD`: `uvicorn backend.app.main:app --host 0.0.0.0 --port ${PORT:-8000}`
- **Inputs / Outputs / Env Vars:**
  - Build context inputs (repo root `.`): `pyproject.toml`, `sql/`, `data_pipeline/`, `ml/`, `backend/`
  - Container env vars: `PATH="/app/.venv/bin:$PATH"`, `PYTHONPATH="/app"`, `PORT=8000`
  - Exposed internal port: `8000` (mapped to host `8410` in `docker-compose.yml`, i.e., `http://localhost:8410`)
- **Dependencies:** `pyproject.toml`, Astral `uv`, `uvicorn`, `backend.app.main:app`.
- **Invariants & Gotchas:**
  - Must be built with repository root (`.`) as Docker build context (`docker build -f backend/Dockerfile .`), not `./backend`, because it copies sibling directories `sql/`, `data_pipeline/`, and `ml/`.
  - Uses `uv sync --no-dev --no-install-project`, so `pytest` and dev tools are excluded from the runtime image; `PYTHONPATH=/app` ensures `backend.*` and `ml.*` imports resolve without editable install.
  - Honor `${PORT:-8000}` for Cloud Run compatibility while keeping local Docker mapping `${BACKEND_PORT:-8410}:8000`.
- **How to Run / Verify:**
  ```bash
  docker compose build backend
  docker compose up -d backend
  curl http://localhost:8410/health
  ```

---

## backend/app/__init__.py

- **Path & Layer:** `backend/app/__init__.py` — Python package initializer (Backend Application Layer).
- **Purpose:** Marks `backend.app` as an importable Python package with a module docstring (`FleetIQ FastAPI Backend Application.`).
- **Key Symbols / Endpoints / Objects:** Package namespace `backend.app` (no runtime symbols exported).
- **Inputs / Outputs / Env Vars:** None.
- **Dependencies:** None.
- **Invariants & Gotchas:** Keep lightweight with zero side effects (no DB pool initialization or settings loading at package import time).
- **How to Run / Verify:**
  ```bash
  uv run python -c "import backend.app; print(backend.app.__doc__)"
  ```

---

## backend/app/main.py

- **Path & Layer:** `backend/app/main.py` — FastAPI application factory and ASGI entrypoint (Backend Presentation / Wiring Layer).
- **Purpose:** Instantiates and configures the FastAPI application, CORS middleware, lifespan shutdown hook, all 8 API routers, and the public `/health` readiness endpoint.
- **Key Symbols / Endpoints / Objects:**
  - `lifespan(_app: FastAPI)` — async context manager; yields immediately on startup (lazy DB pool init) and calls `close_pools()` on shutdown.
  - `create_app() -> FastAPI` — factory constructing the `FastAPI` instance, registering `CORSMiddleware`, mounting routers (`auth`, `fleet`, `routes`, `vehicles`, `financials`, `ml`, `ai`, `admin`), and binding `GET /health`.
  - `app` — module-level ASGI instance (`create_app()`) targeted by `uvicorn backend.app.main:app`.
  - `GET /health` (Public, tag `System`) — executes `SELECT 1 AS ok;` and returns `{"status": "ok", "database": "connected"|"disconnected", "llm_provider": ..., "version": ...}`.
- **Inputs / Outputs / Env Vars:**
  - Reads via `get_settings()`: `APP_NAME`, `APP_VERSION`, `CORS_ORIGINS` (`cors_origin_list`), `effective_llm_provider`.
  - Outputs: JSON OpenAPI spec (`/openapi.json`), Swagger UI (`/docs`), health payload (`/health`).
- **Dependencies:** `fastapi`, `CORSMiddleware`, `backend.app.core.config.get_settings`, `backend.app.core.db` (`close_pools`, `fetch_one`, `init_pools`), `backend.app.routers.{admin,ai,auth,financials,fleet,ml,routes,vehicles}`.
- **Invariants & Gotchas:**
  - **Lazy Pool Init:** `init_pools` is imported but intentionally *not* called inside `lifespan` startup; pools initialize on first DB request so `create_app()` and unit tests (e.g., `test_fastapi_routes_registered_with_auth`) succeed without a live PostgreSQL server.
  - `GET /health` always returns HTTP 200 with `"status": "ok"` and reports DB connectivity inside `"database"` (`"connected"` vs `"disconnected"`) so container healthchecks do not crash-loop before DB seeding.
  - `CORS_ORIGINS` must include `http://localhost:3410` for the Next.js frontend to send credentialed requests (`allow_credentials=True`).
- **How to Run / Verify:**
  ```bash
  uv run uvicorn backend.app.main:app --host 0.0.0.0 --port 8410 --reload
  curl http://localhost:8410/health
  uv run pytest backend/tests/test_security_and_rbac.py -k test_fastapi_routes_registered_with_auth
  ```

---

## backend/app/core/config.py

- **Path & Layer:** `backend/app/core/config.py` — Centralized typed configuration (Backend Core Layer).
- **Purpose:** Loads, validates, and caches environment configuration from `.env` and process environment variables using `pydantic-settings`, and resolves the effective LLM provider with automatic fallback to `mock`.
- **Key Symbols / Endpoints / Objects:**
  - `ROOT_DIR` — resolved repository root (`Path(__file__).resolve().parent.parent.parent.parent`).
  - `class Settings(BaseSettings)`:
    - Fields: `APP_NAME`, `APP_VERSION`, `DATABASE_URL`, `READONLY_DATABASE_URL`, `JWT_SECRET_KEY`, `JWT_ALGORITHM`, `ACCESS_TOKEN_EXPIRE_MINUTES`, `REFRESH_TOKEN_EXPIRE_DAYS`, `CORS_ORIGINS`, `LLM_PROVIDER`, `LLM_MODEL`, `GEMINI_API_KEY`, `OPENAI_API_KEY`.
    - `@property cors_origin_list -> list[str]` — splits comma-separated `CORS_ORIGINS`.
    - `@property effective_llm_provider -> str` — returns `"gemini"` if `LLM_PROVIDER == "gemini"` and `GEMINI_API_KEY` is non-empty and does not start with `"your-"`; `"openai"` under the same guard; otherwise `"mock"`.
  - `get_settings() -> Settings` — `@lru_cache` singleton accessor.
- **Inputs / Outputs / Env Vars:**
  - Reads `<ROOT_DIR>/.env` (`extra="ignore"`).
  - Defaults & recommended FleetIQ local values (`.env.example`):
    - `DATABASE_URL=postgresql://fleetiq_admin:fleetiq_local_dev_password@localhost:55432/fleetiq`
    - `READONLY_DATABASE_URL=postgresql://fleetiq_readonly:fleetiq_readonly_dev_password@localhost:55432/fleetiq`
    - `CORS_ORIGINS=http://localhost:3410`
    - Auth/LLM defaults: `HS256`, `60` min access / `7` day refresh, `LLM_PROVIDER=gemini`, `LLM_MODEL=gemini-2.5-flash`.
- **Dependencies:** `functools.lru_cache`, `pathlib.Path`, `pydantic_settings` (`BaseSettings`, `SettingsConfigDict`).
- **Invariants & Gotchas:**
  - Placeholder API keys starting with `"your-"` (as in `.env.example`) automatically resolve `effective_llm_provider` to `"mock"`, keeping the LangGraph pipeline functional offline without LLM errors.
  - Because `get_settings()` is `@lru_cache`-memoized, tests mutating env vars must call `get_settings.cache_clear()` or monkeypatch settings directly.
  - In Docker Compose, `DATABASE_URL` and `READONLY_DATABASE_URL` override the host to `postgres:5432` while local host CLI runs connect directly to `localhost:55432`.
- **How to Run / Verify:**
  ```bash
  uv run python -c "from backend.app.core.config import get_settings; s = get_settings(); print(s.DATABASE_URL, s.cors_origin_list, s.effective_llm_provider)"
  ```

---

## backend/app/core/db.py

- **Path & Layer:** `backend/app/core/db.py` — Database connection pooling & query helpers (Backend Core / Persistence Layer).
- **Purpose:** Manages two strictly isolated `psycopg_pool.ConnectionPool` instances—one read/write application pool (`_app_pool`) and one read-only AI pool (`_ro_pool`)—with lazy initialization and dict-row cursors.
- **Key Symbols / Endpoints / Objects:**
  - Module globals: `_app_pool: ConnectionPool | None`, `_ro_pool: ConnectionPool | None`.
  - `init_pools() -> None` — lazily constructs `_app_pool` (`min_size=0, max_size=12, timeout=5.0, connect_timeout=3`) and `_ro_pool` (`min_size=0, max_size=6, timeout=5.0, connect_timeout=3`), both using `row_factory=dict_row`.
  - `close_pools() -> None` — closes both pools cleanly during FastAPI shutdown.
  - `get_db() -> Iterator[psycopg.Connection]` — context manager yielding an application read/write connection.
  - `get_readonly_db() -> Iterator[psycopg.Connection]` — context manager yielding a `fleetiq_readonly` connection after executing `SET LOCAL statement_timeout = '5000ms';`.
  - `fetch_all(sql, params=None) -> list[dict[str, Any]]` — convenience read helper on `_app_pool`.
  - `fetch_one(sql, params=None) -> dict[str, Any] | None` — convenience single-row helper on `_app_pool`.
- **Inputs / Outputs / Env Vars:**
  - Uses `settings.DATABASE_URL` (`_app_pool`, host `localhost:55432` or Docker `postgres:5432`) and `settings.READONLY_DATABASE_URL` (`_ro_pool`).
- **Dependencies:** `psycopg`, `psycopg.rows.dict_row`, `psycopg_pool.ConnectionPool`, `backend.app.core.config.get_settings`.
- **Invariants & Gotchas:**
  - **`fleetiq_readonly` Isolation:** AI agents and the SQL sandbox MUST exclusively use `get_readonly_db()`. Even if an AST check were bypassed, PostgreSQL enforces `default_transaction_read_only = on`, zero privileges on `app.*`, and a 5s `statement_timeout`.
  - **Lazy Pool Init:** Both pools use `min_size=0` and are created on first `get_db()` / `get_readonly_db()` call so importing backend modules never blocks on network/DB sockets.
  - `fetch_all` and `fetch_one` use `_app_pool` and do not call `conn.commit()`, so callers performing `INSERT`/`UPDATE`/`DELETE` must use `with get_db() as conn:` and commit explicitly.
- **How to Run / Verify:**
  ```bash
  uv run python -c "from backend.app.core.db import fetch_one, close_pools; print(fetch_one('SELECT current_user, 1 AS ok;')); close_pools()"
  ```

---

## backend/app/core/security.py

- **Path & Layer:** `backend/app/core/security.py` — Authentication, cryptography, and RBAC dependency guards (Backend Core / Security Layer).
- **Purpose:** Provides `bcrypt` password hashing, SHA-256 refresh token hashing, HS256 JWT issuance/verification, active-user lookup (`get_current_user`), and declarative role-based route protection (`require_roles`).
- **Key Symbols / Endpoints / Objects:**
  - `bearer_scheme = HTTPBearer(auto_error=False)`
  - `hash_password(plain_password: str) -> str` / `verify_password(plain_password: str, password_hash: str) -> bool`
  - `hash_refresh_token(raw_token: str) -> str` (SHA-256 hex digest)
  - `create_access_token(user_id, email, role, full_name) -> str` (claims: `sub`, `email`, `role`, `full_name`, `type="access"`, `exp`)
  - `generate_refresh_token() -> tuple[str, str, datetime]` (`secrets.token_urlsafe(48)`, SHA-256 hash, UTC expiry)
  - `decode_access_token(token: str) -> dict[str, Any]` — validates signature, expiry, `type == "access"`, and non-empty `sub` (raises HTTP 401 on failure).
  - `get_current_user(...) -> dict[str, Any]` — FastAPI dependency decoding Bearer JWT and querying `app.users` to verify user exists and `is_active` is `TRUE`.
  - `require_roles(*allowed_roles: str)` — dependency factory returning `_guard` which enforces `current_user["role"] in allowed_roles` (raises HTTP 403 otherwise).
- **Inputs / Outputs / Env Vars:**
  - Env vars via `get_settings()`: `JWT_SECRET_KEY`, `JWT_ALGORITHM`, `ACCESS_TOKEN_EXPIRE_MINUTES`, `REFRESH_TOKEN_EXPIRE_DAYS`.
  - DB table queried: `app.users`.
- **Dependencies:** `bcrypt`, `hashlib`, `secrets`, `fastapi` (`Depends`, `HTTPException`, `status`, `HTTPBearer`), `python-jose` (`jwt`, `JWTError`), `backend.app.core.config.get_settings`, `backend.app.core.db.fetch_one`.
- **Invariants & Gotchas:**
  - Refresh tokens are never stored in plaintext—only their SHA-256 hash is persisted in `app.refresh_tokens`.
  - Every authenticated request re-checks `app.users.is_active` in PostgreSQL, meaning deactivating a user via `PATCH /api/admin/users/{user_id}/role` immediately revokes active access tokens without waiting for JWT expiry.
  - Three platform roles are recognized: `admin`, `ops_manager`, and `analyst`.
- **How to Run / Verify:**
  ```bash
  uv run pytest backend/tests/test_security_and_rbac.py -v
  ```

---

## backend/app/agents/__init__.py

- **Path & Layer:** `backend/app/agents/__init__.py` — Python package initializer (Backend Multi-Agent Layer).
- **Purpose:** Marks `backend.app.agents` as a package housing the LangGraph multi-agent orchestration graph, curated tools, and AST SQL guardrail.
- **Key Symbols / Endpoints / Objects:** Package namespace `backend.app.agents` (docstring only).
- **Inputs / Outputs / Env Vars:** None.
- **Dependencies:** None.
- **Invariants & Gotchas:** Keep free of top-level graph compilation or LLM client imports so submodule unit tests (e.g., `sql_guardrail.py`) remain fast and isolated.
- **How to Run / Verify:**
  ```bash
  uv run python -c "import backend.app.agents; print(backend.app.agents.__doc__)"
  ```

---

## backend/app/agents/sql_guardrail.py

- **Path & Layer:** `backend/app/agents/sql_guardrail.py` — Defense-in-depth AST SQL validator and executor (Backend Agent Security Layer).
- **Purpose:** Validates, sanitizes, and executes ad-hoc analytical SQL queries strictly as single read-only `SELECT`/`UNION` statements capped at `<= 100` rows over the isolated `fleetiq_readonly` PostgreSQL pool.
- **Key Symbols / Endpoints / Objects:**
  - Constants:
    - `ALLOWED_SCHEMAS = {"ops", "analytics", "ml"}`
    - `FORBIDDEN_IDENTIFIERS` (`app`, `users`, `refresh_tokens`, `ai_audit_logs`, `pg_catalog`, `pg_roles`, `pg_shadow`, `pg_authid`, `pg_stat_activity`, `information_schema`)
    - `FORBIDDEN_FUNCTIONS` (`pg_read_file`, `pg_ls_dir`, `pg_sleep`, `dblink`, `lo_import`, `lo_export`, `copy`)
    - `MAX_ROWS = 100`
  - `class SQLGuardrailError(ValueError)` — raised on any safety/syntax violation.
  - `validate_and_rewrite_sql(raw_sql: str, max_rows: int = 100) -> str` — enforces 5 checks: non-empty & single statement (no internal `;`), regex denylist of DDL/DML/procedural verbs (`insert`, `update`, `delete`, `drop`, `alter`, `truncate`, `create`, `grant`, `revoke`, `copy`, `execute`, `call`, `do`, `vacuum`, `set`), `sqlglot.parse(..., read="postgres")` AST root check (`exp.Select` or `exp.Union`), AST walk blocking forbidden schemas/tables/functions, and AST-level `LIMIT <= max_rows` injection/capping.
  - `execute_safe_readonly_sql(raw_sql: str, max_rows: int = 100) -> dict[str, Any]` — validates/rewrites SQL, executes via `get_readonly_db()`, fetches at most `max_rows`, converts `Decimal`/`date`/`datetime` values to JSON-safe primitives, and returns `{"sql", "columns", "row_count", "rows"}`.
- **Inputs / Outputs / Env Vars:**
  - Inputs: `raw_sql: str`, optional `max_rows: int`.
  - Outputs: Rewritten PostgreSQL SQL string or JSON-serializable query result dict.
  - Uses `READONLY_DATABASE_URL` indirectly via `get_readonly_db()`.
- **Dependencies:** `re`, `sqlglot` (`sqlglot.parse`, `sqlglot.exp`), `backend.app.core.db.get_readonly_db`.
- **Invariants & Gotchas:**
  - **5-Layer Defense-in-Depth:** (1) regex pre-check + semicolon rejection, (2) `sqlglot` PostgreSQL AST root verification, (3) schema allowlist (`ops`, `analytics`, `ml`) + forbidden identifier/function denylist, (4) forced `LIMIT <= 100` in AST + `cur.fetchmany(max_rows)`, (5) `fleetiq_readonly` DB role with 5s `statement_timeout` and zero `app.*` privileges.
  - Notice that regex word-boundary matching blocks `set` (even inside expressions like `OFFSET`? No, `\bset\b` does not match `offset`, but standalone `SET` is blocked; avoid column aliases named `set`, `do`, `call`, or `update`).
  - CTEs (`WITH ... SELECT ...`) parse as `exp.Select` in `sqlglot`, so analytical CTEs pass cleanly.
- **How to Run / Verify:**
  ```bash
  uv run pytest backend/tests/test_sql_guardrail.py -v
  ```

---

## backend/app/agents/tools.py

- **Path & Layer:** `backend/app/agents/tools.py` — Grounded analytical SQL tools for specialist agents (Backend Agent Tooling Layer).
- **Purpose:** Exposes four curated, read-only domain evidence functions plus the guarded ad-hoc SQL tool so LangGraph specialist agents retrieve exact figures directly from PostgreSQL without hallucinating metrics.
- **Key Symbols / Endpoints / Objects:**
  - `_clean(rows)` — converts `Decimal` -> `float` and date/datetime -> ISO string.
  - `_ro_query(sql, params=None)` — executes parameterized SQL via `get_readonly_db()`.
  - `get_delivery_performance_evidence(hub_city: str | None = None)` — queries `analytics.fact_deliveries` + `analytics.dim_date` for recent 6-month OTD & `LAG` MoM deltas, latest-2-month per-hub OTD variance, and latest-month delay reason breakdown.
  - `get_route_intelligence_evidence(hub_city: str | None = None)` — queries `analytics.fact_deliveries`, `analytics.dim_date`, `analytics.dim_zone`, `analytics.dim_route` for worst 8 zones and worst 8 corridors in the latest month.
  - `get_vehicle_health_evidence(hub_city: str | None = None)` — queries `analytics.fact_maintenance`, `analytics.dim_vehicle`, `ml.maintenance_risk`, `ml.fuel_anomalies`, and `ops.vehicles` for 6-month maintenance trend, top 8 high-risk vehicles, and top 8 fuel-anomaly vehicles.
  - `get_financial_impact_evidence(hub_city: str | None = None)` — queries `analytics.fact_deliveries` + `analytics.dim_date` for 6-month revenue/margin/penalty/cost-per-successful-delivery and latest-month failure/delay financial leakage categories.
  - `run_readonly_sql_tool(sql_query: str)` — thin wrapper around `execute_safe_readonly_sql(sql_query, max_rows=100)`.
- **Inputs / Outputs / Env Vars:**
  - Inputs: optional `hub_city` string (`Bengaluru`, `Mumbai`, `Delhi NCR`, `Hyderabad`, `Chennai`, `Pune`) or `sql_query`.
  - Outputs: JSON-serializable dicts keyed by `"tool"`, `"hub_filter"`, and domain tables.
- **Dependencies:** `decimal.Decimal`, `backend.app.core.db.get_readonly_db`, `backend.app.agents.sql_guardrail.execute_safe_readonly_sql`.
- **Invariants & Gotchas:**
  - All curated queries run over `get_readonly_db()` (`fleetiq_readonly`) using parameterized `%s` bindings for `hub_city` (zero SQL injection surface).
  - `get_financial_impact_evidence` must never be dispatched for `analyst` role users—enforced upstream in `graph.py`.
  - Assumes `analytics.*` star schema and `ml.*` tables are populated; if empty, functions return empty lists gracefully.
- **How to Run / Verify:**
  ```bash
  uv run python -c "from backend.app.agents.tools import get_delivery_performance_evidence; print(get_delivery_performance_evidence('Mumbai')['recent_months'][:2])"
  ```

---

## backend/app/agents/graph.py

- **Path & Layer:** `backend/app/agents/graph.py` — LangGraph parallel fan-out multi-agent orchestrator (Backend Agent Orchestration Layer).
- **Purpose:** Implements the Coordinator -> Parallel Domain Specialists (`Send` fan-out) -> Evidence Synthesizer LangGraph workflow with RBAC enforcement, optional Gemini/OpenAI LLM enhancement, deterministic offline synthesis fallback, and real-time SSE streaming.
- **Key Symbols / Endpoints / Objects:**
  - Constants: `KNOWN_HUBS`, `ALL_SPECIALISTS = ["delivery_analyst", "route_analyst", "vehicle_health_analyst", "financial_analyst"]`.
  - TypedDicts: `SpecialistFinding`, `FleetGraphState` (`findings: Annotated[list[SpecialistFinding], operator.add]`), `SpecialistInput`.
  - Helpers: `_get_llm()`, `_detect_hub(question)` (alias map e.g. `bangalore`/`blr` -> `Bengaluru`, `bombay`/`bom` -> `Mumbai`, `gurugram`/`noida`/`ncr` -> `Delhi NCR`), `_rule_based_routing(question, user_role)`, `_deterministic_synthesis(state)`.
  - Graph nodes & edges:
    - `coordinator_node(state)` — resolves hub filter + selects relevant specialists (rule-based baseline optionally refined by LLM JSON response within RBAC-allowed subset).
    - `fan_out_specialists(state) -> list[Send]` — spawns parallel `Send` dispatches for each selected specialist.
    - `delivery_analyst_node`, `route_analyst_node`, `vehicle_health_analyst_node`, `financial_analyst_node`.
    - `synthesizer_node(state)` — builds deterministic grounded report + chart spec, then optionally polishes `executive_summary`, `root_causes`, and `recommendations` via LLM with strict anti-hallucination prompt.
  - `build_fleetiq_graph()` & compiled singleton `FLEETIQ_GRAPH`.
  - Entrypoints:
    - `run_investigation(question, user_role="admin", hub_filter=None, custom_sql=None) -> dict` (synchronous execution + optional guarded `custom_sql`).
    - `stream_investigation(question, user_role="admin", hub_filter=None) -> AsyncIterator[dict]` (yields SSE events: `status`, `plan`, `agent_finding`, `synthesis`, `done`).
- **Inputs / Outputs / Env Vars:**
  - Env vars via `get_settings()`: `LLM_PROVIDER`, `LLM_MODEL`, `GEMINI_API_KEY`, `OPENAI_API_KEY`.
  - Output report schema: `executive_summary`, `root_causes`, `recommendations`, `specialist_findings`, `chart_spec`, `hub_filter`, `plan_rationale`, `grounding_note`, optional `custom_sql_result`.
- **Dependencies:** `langchain_core.messages` (`HumanMessage`, `SystemMessage`), `langgraph.graph` (`START`, `END`, `StateGraph`), `langgraph.types.Send`, lazy imports of `langchain_google_genai.ChatGoogleGenerativeAI` and `langchain_openai.ChatOpenAI`, `backend.app.agents.tools`, `backend.app.agents.sql_guardrail.SQLGuardrailError`, `backend.app.core.config.get_settings`.
- **Invariants & Gotchas:**
  - **RBAC Enforcement in Agent Routing:** Users with `user_role == "analyst"` are stripped of `financial_analyst` in BOTH `_rule_based_routing()` and the LLM coordinator's `allowed` list, preventing confidential margin/P&L exposure via natural-language prompts.
  - **Zero-Failure LLM Fallback:** Any LLM API/JSON-parsing error in `coordinator_node` or `synthesizer_node` silently falls back to deterministic rule routing and `_deterministic_synthesis()`, guaranteeing reliable execution in CI and offline environments.
  - **Parallel Reducer:** `FleetGraphState["findings"]` uses `Annotated[..., operator.add]` so concurrent specialist branches merge cleanly without overwriting each other.
  - Note: `stream_investigation` iterates synchronously over `FLEETIQ_GRAPH.stream(..., stream_mode="updates")` inside an `async def` generator and does not accept `custom_sql` (unlike `run_investigation`).
- **How to Run / Verify:**
  ```bash
  uv run pytest backend/tests/test_agents_eval.py -v
  ```

---

## backend/app/routers/__init__.py

- **Path & Layer:** `backend/app/routers/__init__.py` — Python package initializer (Backend API Router Layer).
- **Purpose:** Marks `backend.app.routers` as a package containing FleetIQ's modular FastAPI route handlers.
- **Key Symbols / Endpoints / Objects:** Package namespace `backend.app.routers` (docstring only).
- **Inputs / Outputs / Env Vars:** None.
- **Dependencies:** None.
- **Invariants & Gotchas:** Routers are explicitly imported and mounted in `backend/app/main.py`; adding a new router module requires registering `app.include_router(...)` in `create_app()`.
- **How to Run / Verify:**
  ```bash
  uv run python -c "import backend.app.routers; print(backend.app.routers.__doc__)"
  ```

---

## backend/app/routers/admin.py

- **Path & Layer:** `backend/app/routers/admin.py` — Governance & operations control-plane API (Backend API Router Layer).
- **Purpose:** Provides administrative endpoints for user listing, role/active-status updates, AI audit log inspection, and atomic `analytics.*` star-schema refresh.
- **Key Symbols / Endpoints / Objects:**
  - Router: `APIRouter(prefix="/api/admin", tags=["Admin & Governance"])`
  - Schema: `UpdateRoleRequest(role: Literal["admin", "ops_manager", "analyst"], is_active: bool = True)`
  - `GET /api/admin/users` — **RBAC: `admin`**; lists all `app.users` (excludes `password_hash`).
  - `PATCH /api/admin/users/{user_id}/role` — **RBAC: `admin`**; updates `role`, `is_active`, and `updated_at` on `app.users`.
  - `GET /api/admin/audit-logs?limit=50` (`5 <= limit <= 200`) — **RBAC: `admin`**; joins `app.ai_audit_logs` with `app.users` ordered newest-first.
  - `POST /api/admin/refresh-analytics` — **RBAC: `admin`, `ops_manager`**; invokes `SELECT table_name, row_count FROM analytics.refresh_star_schema();` and commits.
- **Inputs / Outputs / Env Vars:**
  - DB tables/functions: `app.users`, `app.ai_audit_logs`, `analytics.refresh_star_schema()`.
- **Dependencies:** `fastapi`, `pydantic.BaseModel`, `backend.app.core.db` (`fetch_all`, `get_db`), `backend.app.core.security.require_roles`.
- **Invariants & Gotchas:**
  - Self-lockout protection: `PATCH /api/admin/users/{user_id}/role` raises HTTP 400 if an admin attempts to set `is_active=False` on their own `user_id`.
  - `password_hash` is never selected or returned in `GET /api/admin/users`.
  - `POST /api/admin/refresh-analytics` truncates and rebuilds all `analytics.*` tables atomically inside a transaction (`conn.commit()`).
- **How to Run / Verify:**
  ```bash
  # Requires admin JWT token in $TOKEN against http://localhost:8410
  curl -H "Authorization: Bearer $TOKEN" http://localhost:8410/api/admin/users
  curl -H "Authorization: Bearer $TOKEN" "http://localhost:8410/api/admin/audit-logs?limit=10"
  ```

---

## backend/app/routers/ai.py

- **Path & Layer:** `backend/app/routers/ai.py` — Module E Multi-Agent AI Copilot & SQL Sandbox API (Backend API Router Layer).
- **Purpose:** Exposes per-user persistent AI chat sessions, synchronous and Server-Sent Events (SSE) streaming multi-agent investigations, direct AST-guarded read-only SQL execution, and automatic audit logging to `app.ai_audit_logs`.
- **Key Symbols / Endpoints / Objects:**
  - Router: `APIRouter(prefix="/api/ai", tags=["Module E: Multi-Agent AI Copilot"])`
  - Schemas: `CreateSessionRequest`, `InvestigateRequest` (`question`, `session_id`, `hub_filter`, `custom_sql`), `ReadonlySQLRequest` (`sql`).
  - Helpers: `_ensure_session(user_id, session_id, fallback_title)`, `_save_interaction(user_id, session_id, question, assistant_text, structured_payload, audit)`.
  - Endpoints (all require authenticated user via `Depends(get_current_user)` — any of `admin`, `ops_manager`, `analyst`, with RBAC financial filtering enforced inside `graph.py`):
    - `GET /api/ai/sessions` — lists up to 30 most recently updated sessions owned by `current_user`.
    - `POST /api/ai/sessions` (HTTP 201) — creates a new session.
    - `GET /api/ai/sessions/{session_id}/messages` — fetches ordered message history for an owned session (HTTP 404 if not owned).
    - `DELETE /api/ai/sessions/{session_id}` — deletes an owned session (cascades to `app.ai_messages`).
    - `POST /api/ai/investigate` — synchronous LangGraph investigation + optional `custom_sql`; logs blocked SQL attempts and returns HTTP 400 if guardrail rejects.
    - `POST /api/ai/investigate/stream` — returns `EventSourceResponse` streaming `session`, `status`, `plan`, `agent_finding`, `synthesis`, and `done` SSE frames, persisting messages and audit log upon `done`.
    - `POST /api/ai/sql` — direct read-only SQL sandbox (`execute_safe_readonly_sql(..., max_rows=100)`) with audit logging (`llm_provider='sql_sandbox'`, `llm_model='readonly_ast'`).
- **Inputs / Outputs / Env Vars:**
  - DB tables written/read: `app.ai_sessions`, `app.ai_messages`, `app.ai_audit_logs` (via `_app_pool`); analytical reads execute via `_ro_pool` inside `agents/graph.py` and `agents/sql_guardrail.py`.
- **Dependencies:** `json`, `fastapi`, `pydantic`, `sse_starlette.sse.EventSourceResponse`, `backend.app.agents.graph` (`run_investigation`, `stream_investigation`), `backend.app.agents.sql_guardrail` (`SQLGuardrailError`, `execute_safe_readonly_sql`), `backend.app.core.db`, `backend.app.core.security.get_current_user`.
- **Invariants & Gotchas:**
  - Strict tenant isolation: every session read/write/delete filters on `AND user_id = %s::uuid` so users cannot read or delete another user's AI conversations.
  - Both successful and guardrail-blocked investigations are recorded in `app.ai_audit_logs` for governance traceability.
  - Session auto-creation truncates titles longer than 75 chars (`fallback_title[:72] + "..."`).
- **How to Run / Verify:**
  ```bash
  curl -X POST http://localhost:8410/api/ai/investigate \
    -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
    -d '{"question":"Why did on-time delivery decline in Mumbai this month?"}'
  ```

---

## backend/app/routers/auth.py

- **Path & Layer:** `backend/app/routers/auth.py` — Authentication, token rotation & demo-account API (Backend API Router Layer).
- **Purpose:** Implements user signup, email/password login, stateful refresh-token rotation, logout revocation, current-user profile inspection, and public recruiter demo-account metadata.
- **Key Symbols / Endpoints / Objects:**
  - Router: `APIRouter(prefix="/auth", tags=["Authentication & RBAC"])`
  - Schemas: `SignupRequest` (`email: EmailStr`, `full_name`, `password` min 6 chars, `assigned_hub`), `LoginRequest`, `RefreshRequest`.
  - Helper: `_issue_tokens(user)` — generates JWT access token + opaque refresh token, persists SHA-256 hash in `app.refresh_tokens`, returns `{access_token, refresh_token, token_type: "bearer", user}`.
  - Endpoints:
    - `GET /auth/demo-accounts` (Public) — returns 3 seeded demo accounts (`admin@fleetiq.in`, `ops@fleetiq.in`, `analyst@fleetiq.in`) with hints and permission descriptions for login-page quick-fill buttons.
    - `POST /auth/signup` (Public, HTTP 201) — creates a new user with fixed role `'analyst'`, returns HTTP 409 on duplicate case-insensitive email.
    - `POST /auth/login` (Public) — verifies `bcrypt` hash (HTTP 401 on mismatch) and `is_active` (HTTP 403 if deactivated), then issues tokens.
    - `POST /auth/refresh` (Public with valid refresh token) — validates non-revoked, non-expired token for an active user, revokes old `token_id`, and rotates a fresh token pair.
    - `POST /auth/logout` (Authenticated via `get_current_user`) — marks the submitted refresh token hash `revoked_at = NOW()`.
    - `GET /auth/me` (Authenticated via `get_current_user`) — returns `{"user": current_user}`.
- **Inputs / Outputs / Env Vars:**
  - DB tables: `app.users`, `app.refresh_tokens`.
- **Dependencies:** `datetime`, `fastapi`, `pydantic` (`BaseModel`, `EmailStr`, `Field`), `backend.app.core.db`, `backend.app.core.security`.
- **Invariants & Gotchas:**
  - Self-registration (`/auth/signup`) ALWAYS assigns the lowest-privilege role `'analyst'`—privilege escalation to `ops_manager` or `admin` requires an existing `admin` via `PATCH /api/admin/users/{user_id}/role`.
  - Refresh tokens are single-use (rotated on every `/auth/refresh` call by setting `revoked_at = NOW()`).
  - Emails are matched case-insensitively (`LOWER(email) = LOWER(%s)`) and stored lowercase on signup.
- **How to Run / Verify:**
  ```bash
  curl http://localhost:8410/auth/demo-accounts
  curl -X POST http://localhost:8410/auth/login -H "Content-Type: application/json" \
    -d '{"email":"admin@fleetiq.in","password":"Admin@123"}'
  ```

---

## backend/app/routers/financials.py

- **Path & Layer:** `backend/app/routers/financials.py` — Module D Financial & Operational Analytics API (Backend API Router Layer).
- **Purpose:** Serves restricted financial unit-economics data—monthly revenue/cost/margin trends, cross-fact hub P&L contribution margins, and failure/delay financial impact attribution—strictly gated to `admin` and `ops_manager` roles.
- **Key Symbols / Endpoints / Objects:**
  - Router: `APIRouter(prefix="/api/financials", tags=["Module D: Financial Analytics (Restricted)"])`
  - `GET /api/financials/summary?hub_city=<optional>` — **RBAC: `admin`, `ops_manager`**; returns:
    - `monthly_financials`: monthly deliveries, revenue, direct cost, penalty cost, gross margin, `cost_per_delivery_inr`, and `cost_per_successful_delivery_inr` from `analytics.fact_deliveries` + `analytics.dim_date`.
    - `hub_pnl`: joins `analytics.fact_deliveries`, `analytics.fact_fuel`, and `analytics.fact_maintenance` per hub to compute `fuel_spend_inr`, `maintenance_spend_inr`, `cost_per_successful_delivery_inr`, and `contribution_margin_pct`.
    - `failure_impact`: groups non-pending deliveries into `Failed: <reason>`, `Delayed: <reason>`, and `On-Time Completed` ordered by `penalty_cost_inr DESC`.
- **Inputs / Outputs / Env Vars:**
  - Query param: `hub_city: str | None` (filters `monthly_financials` and `failure_impact`; `hub_pnl` intentionally returns all hubs for side-by-side comparison).
- **Dependencies:** `fastapi` (`APIRouter`, `Depends`, `Query`), `backend.app.core.db.fetch_all`, `backend.app.core.security.require_roles`.
- **Invariants & Gotchas:**
  - `analyst` users receive HTTP 403 Forbidden via `require_roles("admin", "ops_manager")`.
  - Uses `NULLIF(..., 0)` on all division expressions to prevent divide-by-zero errors on sparse/empty hub filters.
  - Note: `hub_pnl` contribution margin deducts `direct_cost_inr + maintenance_spend_inr + penalty_cost_inr` (variable/repair/SLA costs; fixed monthly overhead from `ops.operating_costs` is analyzed in SQL Playbook Q5.1).
- **How to Run / Verify:**
  ```bash
  curl -H "Authorization: Bearer $ADMIN_TOKEN" "http://localhost:8410/api/financials/summary?hub_city=Mumbai"
  ```

---

## backend/app/routers/fleet.py

- **Path & Layer:** `backend/app/routers/fleet.py` — Module A Fleet Performance Intelligence API (Backend API Router Layer).
- **Purpose:** Powers the Fleet Executive Overview dashboard with aggregate delivery KPIs, latest-vs-prior month OTD deltas, per-hub breakdown, full 18-month trendlines, and top driver performance scorecards.
- **Key Symbols / Endpoints / Objects:**
  - Router: `APIRouter(prefix="/api/fleet", tags=["Module A: Fleet Performance"])`
  - Endpoints (all authenticated roles via `Depends(get_current_user)`):
    - `GET /api/fleet/overview?hub_city=<optional>` — returns `kpis` (deliveries, completed/failed/pending, `overall_otd_pct`, `avg_delay_mins`, `avg_duration_mins`, `avg_route_efficiency_pct`, active vehicles/drivers), `latest_vs_prior` (2-row MoM comparison using `LAG`), and `hub_breakdown` (sorted by `latest_month_otd_pct ASC`).
    - `GET /api/fleet/monthly-trends?hub_city=<optional>` — returns chronological 18-month series (`trends`) with `mom_otd_delta_pp` (`LAG`), `avg_delay_mins`, and `route_efficiency_pct`.
    - `GET /api/fleet/drivers?hub_city=<optional>&limit=25` (`5 <= limit <= 120`) — joins `analytics.dim_driver` and `analytics.fact_deliveries`, computing `deliveries_per_day`, `otd_pct`, `avg_delay_mins`, and `failed_deliveries`.
- **Inputs / Outputs / Env Vars:**
  - Queries: `analytics.fact_deliveries`, `analytics.dim_date`, `analytics.dim_driver`.
- **Dependencies:** `fastapi`, `backend.app.core.db` (`fetch_all`, `fetch_one`), `backend.app.core.security.get_current_user`.
- **Invariants & Gotchas:**
  - OTD percentage is consistently computed over **completed** deliveries (`AVG(CASE WHEN fd.is_completed = 1 THEN fd.is_on_time * 100.0 END)`) so `pending` orders never distort OTD.
  - `hub_breakdown` in `/overview` is intentionally unfiltered by `hub_city` so users can compare all 6 hubs while drilling into a single hub's top KPI cards.
- **How to Run / Verify:**
  ```bash
  curl -H "Authorization: Bearer $TOKEN" http://localhost:8410/api/fleet/overview
  curl -H "Authorization: Bearer $TOKEN" "http://localhost:8410/api/fleet/drivers?hub_city=Bengaluru&limit=10"
  ```

---

## backend/app/routers/ml.py

- **Path & Layer:** `backend/app/routers/ml.py` — Machine Learning telemetry & on-demand rescoring API (Backend API Router Layer).
- **Purpose:** Exposes persisted ML model evaluation runs, scored fuel consumption anomalies, 30-day preventive maintenance risk predictions, and a role-gated endpoint to retrain and re-persist both ML pipelines against live PostgreSQL data.
- **Key Symbols / Endpoints / Objects:**
  - Router: `APIRouter(prefix="/api/ml", tags=["Machine Learning Intelligence"])`
  - `GET /api/ml/runs` (`get_current_user`) — lists `ml.model_runs` with train/test date windows, `baseline_metrics`, `model_metrics`, and `feature_importance`.
  - `GET /api/ml/fuel-anomalies?hub_city=<opt>&only_anomalies=true&limit=50` (`5 <= limit <= 200`, `get_current_user`) — joins `ml.fuel_anomalies` with `ops.vehicles` ordered by `isolation_score DESC, refuel_date DESC`.
  - `GET /api/ml/maintenance-risk?hub_city=<opt>&risk_tier=<opt>` (`get_current_user`) — joins `ml.maintenance_risk` with `ops.vehicles` ordered by `risk_probability DESC` (`risk_tier` uppercased to `LOW`/`MEDIUM`/`HIGH`).
  - `POST /api/ml/rescore` (**RBAC: `admin`, `ops_manager`**) — lazily imports `ml.score_and_persist.run_ml_pipeline` and runs full DB training, artifact write, and `ml.*` table refresh synchronously.
- **Inputs / Outputs / Env Vars:**
  - DB tables: `ml.model_runs`, `ml.fuel_anomalies`, `ml.maintenance_risk`, `ops.vehicles`.
  - `POST /api/ml/rescore` passes `settings.DATABASE_URL` to `run_ml_pipeline(from_csv=False, db_url=...)`.
- **Dependencies:** `fastapi`, `backend.app.core.config.get_settings`, `backend.app.core.db.fetch_all`, `backend.app.core.security` (`get_current_user`, `require_roles`), lazy import of `ml.score_and_persist.run_ml_pipeline`.
- **Invariants & Gotchas:**
  - **Lazy ML Import:** `ml.score_and_persist` (which pulls in `scikit-learn`, `pandas`, `numpy`, `joblib`) is imported *inside* `trigger_ml_rescore()` rather than at module top-level, keeping FastAPI cold-start fast and memory lean.
  - `POST /api/ml/rescore` truncates and replaces `ml.fuel_anomalies`, `ml.maintenance_risk`, and `ml.model_runs` atomically, and overwrites `ml/artifacts/*.joblib` and `*.json`.
- **How to Run / Verify:**
  ```bash
  curl -H "Authorization: Bearer $TOKEN" http://localhost:8410/api/ml/runs
  curl -H "Authorization: Bearer $TOKEN" "http://localhost:8410/api/ml/maintenance-risk?risk_tier=HIGH"
  ```

---

## backend/app/routers/routes.py

- **Path & Layer:** `backend/app/routers/routes.py` — Module B Route, Delay & Live PostGIS GeoJSON API (Backend API Router Layer).
- **Purpose:** Delivers route-level efficiency and delay diagnostics, real PostGIS `FeatureCollection` GeoJSON feeds for zone polygons and corridor LineStrings (rendered on the Leaflet map), and lifecycle event stage-transition latency benchmarks.
- **Key Symbols / Endpoints / Objects:**
  - Router: `APIRouter(prefix="/api/routes", tags=["Module B: Route & Geospatial Intelligence"])`
  - Endpoints (all authenticated roles via `Depends(get_current_user)`):
    - `GET /api/routes/performance?hub_city=<opt>` — joins `ops.routes`, `analytics.fact_deliveries`, and `analytics.dim_date`; computes geodesic `postgis_corridor_km` via `ST_Length(r.path_geom::geography) / 1000.0`, `avg_detour_km`, `route_efficiency_pct`, `overall_otd_pct`, `latest_month_otd_pct`, plus `delay_reasons` distribution.
    - `GET /api/routes/zones-geojson?hub_city=<opt>` — returns RFC 7946 GeoJSON `FeatureCollection` using `ST_AsGeoJSON(z.boundary_geom)`, `ST_Y/ST_X(z.centroid_geog::geometry)`, and latest-month zone KPIs (`latest_deliveries`, `latest_otd_pct`, `avg_delay_mins`, `failed_deliveries`).
    - `GET /api/routes/corridors-geojson?hub_city=<opt>` — returns GeoJSON `FeatureCollection` of planned corridor `LineString` geometries via `ST_AsGeoJSON(r.path_geom)`.
    - `GET /api/routes/event-bottlenecks` — uses `LEAD()` over `ops.delivery_events` partitioned by `delivery_id` to compute stage-to-stage transition counts, `avg_mins`, and `p90_mins` (`PERCENTILE_CONT(0.90)`).
- **Inputs / Outputs / Env Vars:**
  - DB tables: `ops.routes`, `ops.zones`, `ops.delivery_events`, `analytics.fact_deliveries`, `analytics.dim_date`.
- **Dependencies:** `json`, `fastapi`, `backend.app.core.db.fetch_all`, `backend.app.core.security.get_current_user`, PostgreSQL PostGIS functions (`ST_Length`, `ST_AsGeoJSON`, `ST_X`, `ST_Y`).
- **Invariants & Gotchas:**
  - `Decimal` values in GeoJSON feature `properties` are explicitly cast to `float` (`hasattr(v, "as_tuple")`) so `json` serialization never fails.
  - `zones-geojson` and `corridors-geojson` emit coordinates in `[longitude, latitude]` order (EPSG:4326 / WGS84) straight from PostGIS.
  - `event-bottlenecks` scans all ~165k rows in `ops.delivery_events` using `idx_delivery_events_delivery_ts (delivery_id, event_timestamp)`.
- **How to Run / Verify:**
  ```bash
  curl -H "Authorization: Bearer $TOKEN" "http://localhost:8410/api/routes/zones-geojson?hub_city=Mumbai"
  curl -H "Authorization: Bearer $TOKEN" http://localhost:8410/api/routes/event-bottlenecks
  ```

---

## backend/app/routers/vehicles.py

- **Path & Layer:** `backend/app/routers/vehicles.py` — Module C Vehicle Health, Fuel & Maintenance API (Backend API Router Layer).
- **Purpose:** Aggregates fleet-wide fuel efficiency, maintenance downtime/repair spend, monthly maintenance trends, and a unified per-vehicle telemetry table combining operational facts with latest ML risk and fuel-anomaly counts.
- **Key Symbols / Endpoints / Objects:**
  - Router: `APIRouter(prefix="/api/vehicles", tags=["Module C: Vehicle Health & Maintenance"])`
  - `GET /api/vehicles/health?hub_city=<opt>` (authenticated via `Depends(get_current_user)`) — returns 4 payloads:
    - `fuel_summary`: total vehicles, `avg_km_per_unit`, `avg_fuel_cost_per_km_inr`, `total_fuel_spend_inr`.
    - `maintenance_summary`: `total_services`, `unplanned_breakdowns`, `total_downtime_hrs`, `total_repair_cost_inr`.
    - `monthly_maintenance`: chronological `year_month` breakdown of services, unplanned breakdowns, downtime, and repair cost.
    - `vehicles`: 80-row (or hub-filtered) unified fleet table joining `ops.vehicles` with CTEs over `analytics.fact_fuel`, `analytics.fact_maintenance`, latest `ml.maintenance_risk` (`DISTINCT ON (vehicle_id) ... ORDER BY vehicle_id, as_of_date DESC`), and `ml.fuel_anomalies` counts, sorted by `risk_probability DESC, unplanned_breakdowns DESC`.
- **Inputs / Outputs / Env Vars:**
  - DB tables: `ops.vehicles`, `analytics.fact_fuel`, `analytics.fact_maintenance`, `analytics.dim_date`, `ml.maintenance_risk`, `ml.fuel_anomalies`.
- **Dependencies:** `fastapi`, `backend.app.core.db` (`fetch_all`, `fetch_one`), `backend.app.core.security.get_current_user`.
- **Invariants & Gotchas:**
  - Uses `LEFT JOIN` and `COALESCE(..., 0)` / `COALESCE(vr.risk_tier, 'LOW')` so vehicles remain visible in the fleet table even before ML scoring has been run.
  - `DISTINCT ON (vehicle_id)` in CTE `vr` guarantees 1-to-1 cardinality even if multiple historical `as_of_date` snapshots are persisted in `ml.maintenance_risk`.
- **How to Run / Verify:**
  ```bash
  curl -H "Authorization: Bearer $TOKEN" "http://localhost:8410/api/vehicles/health?hub_city=Bengaluru"
  ```

---

## backend/tests/test_agents_eval.py

- **Path & Layer:** `backend/tests/test_agents_eval.py` — Unit & evaluation tests for LangGraph multi-agent orchestration (Backend Test Layer).
- **Purpose:** Verifies hub alias extraction, deterministic coordinator routing, RBAC exclusion of `financial_analyst` for `analyst` users, and end-to-end parallel graph execution with mocked tool evidence.
- **Key Symbols / Endpoints / Objects:**
  - `test_hub_detection()` — validates `"Mumbai"`, `"Bangalore"` -> `"Bengaluru"`, `"Delhi NCR"`, and `None`.
  - `test_coordinator_routing_and_rbac()` — verifies cross-cutting query wakes all 4 specialists for `admin`, omits `financial_analyst` with `"RBAC"` rationale for `analyst`, and routes targeted vehicle/fuel questions solely to `["vehicle_health_analyst"]`.
  - `test_parallel_graph_execution_with_mocked_tools()` — patches `_get_llm` (`None`) and all 4 tool functions with grounded Mumbai Nov 2026 fixtures, invokes `run_investigation()`, and asserts 4 agents invoked, `"74.2%"` grounded in `executive_summary`, `>= 4` root causes, `>= 3` recommendations, and `chart_spec["xKey"] == "hub_city"`.
- **Inputs / Outputs / Env Vars:** Runs fully offline with `unittest.mock.patch` (no PostgreSQL or LLM API keys required).
- **Dependencies:** `unittest.mock.patch`, `backend.app.agents.graph` (`_detect_hub`, `_rule_based_routing`, `run_investigation`).
- **Invariants & Gotchas:** Guards against silent regressions in RBAC prompt filtering and ensures deterministic synthesis preserves exact numeric grounding.
- **How to Run / Verify:**
  ```bash
  uv run pytest backend/tests/test_agents_eval.py -v
  ```

---

## backend/tests/test_ml_leakage_and_metrics.py

- **Path & Layer:** `backend/tests/test_ml_leakage_and_metrics.py` — Automated ML temporal-integrity and metric regression tests (Backend Test Layer).
- **Purpose:** Asserts zero temporal leakage (including the strict 30-day embargo gap for maintenance risk) and minimum model performance/baseline lift by inspecting persisted JSON evaluation artifacts.
- **Key Symbols / Endpoints / Objects:**
  - `ARTIFACTS` — path to `ml/artifacts/`.
  - `test_maintenance_risk_strict_embargo_and_baseline_lift()` — asserts `ml/artifacts/maintenance_risk_eval.json` exists, `train_window[1] < embargo_gap[0]` and `embargo_gap[1] < test_window[0]`, and `pr_auc > baseline + 0.10` & `roc_auc > baseline + 0.05`.
  - `test_fuel_anomaly_temporal_split_and_precision()` — asserts `ml/artifacts/fuel_anomaly_eval.json` exists, `train_window[1] < test_window[0]`, `pr_auc >= 0.85`, and `precision_at_50 >= 0.85`.
- **Inputs / Outputs / Env Vars:** Reads `ml/artifacts/maintenance_risk_eval.json` and `ml/artifacts/fuel_anomaly_eval.json` (no DB connection needed).
- **Dependencies:** `json`, `pathlib.Path`.
- **Invariants & Gotchas:** Requires committed or freshly generated `ml/artifacts/*_eval.json`; if artifacts are missing, run `uv run python -m ml.score_and_persist --from-csv` first.
- **How to Run / Verify:**
  ```bash
  uv run pytest backend/tests/test_ml_leakage_and_metrics.py -v
  ```

---

## backend/tests/test_security_and_rbac.py

- **Path & Layer:** `backend/tests/test_security_and_rbac.py` — Authentication, RBAC, and OpenAPI route registration tests (Backend Test Layer).
- **Purpose:** Verifies `bcrypt` hashing/verification, HS256 JWT encode/decode round-trip, 3-role RBAC enforcement (`admin`, `ops_manager`, `analyst`), and that all expected FastAPI routes mount cleanly in `create_app()`.
- **Key Symbols / Endpoints / Objects:**
  - `test_password_hash_and_verify()` — tests `hash_password` and `verify_password`.
  - `test_jwt_roundtrip()` — tests `create_access_token` and `decode_access_token`.
  - `test_rbac_guard_enforces_roles()` — verifies `analyst` gets HTTP 403 on both Financials and Admin guards, `ops_manager` passes Financials and gets HTTP 403 on Admin, and `admin` passes both.
  - `test_fastapi_routes_registered_with_auth()` — inspects `create_app().openapi()["paths"]` for 12 core routes (`/health`, `/auth/login`, `/auth/signup`, `/api/fleet/overview`, `/api/routes/zones-geojson`, `/api/vehicles/health`, `/api/financials/summary`, `/api/ml/maintenance-risk`, `/api/ai/investigate/stream`, `/api/ai/sql`, `/api/admin/users`, `/api/admin/audit-logs`).
- **Inputs / Outputs / Env Vars:** Runs offline without PostgreSQL thanks to lazy DB pool initialization.
- **Dependencies:** `pytest`, `fastapi.HTTPException`, `backend.app.core.security`, `backend.app.main.create_app`.
- **Invariants & Gotchas:** Directly invokes the closure returned by `require_roles(...)` with synthetic user dicts, validating RBAC logic independently of DB state.
- **How to Run / Verify:**
  ```bash
  uv run pytest backend/tests/test_security_and_rbac.py -v
  ```

---

## backend/tests/test_sql_guardrail.py

- **Path & Layer:** `backend/tests/test_sql_guardrail.py` — Security regression tests for the `sqlglot` AST SQL guardrail (Backend Test Layer).
- **Purpose:** Validates that legitimate read-only analytical queries receive automatic `LIMIT 100` injection/capping while DDL/DML, multi-statement injection, `app.*` credential tables, system catalogs, and dangerous PostgreSQL functions are blocked with `SQLGuardrailError`.
- **Key Symbols / Endpoints / Objects:**
  - `test_allows_valid_analytics_select_and_injects_limit()` — verifies missing `LIMIT` becomes `LIMIT 100`.
  - `test_caps_excessive_limit_to_100()` — verifies `LIMIT 9999` is rewritten to `LIMIT 100`.
  - `test_blocks_unsafe_or_restricted_queries(bad_sql)` — `@pytest.mark.parametrize` over 9 attack payloads: `DROP TABLE`, `DELETE`, `UPDATE`, `INSERT`, multi-statement `; DROP`, `app.users`, `pg_catalog.pg_roles`, `pg_sleep(10)`, and `information_schema.tables`.
- **Inputs / Outputs / Env Vars:** Pure unit test (no database required).
- **Dependencies:** `pytest`, `backend.app.agents.sql_guardrail` (`SQLGuardrailError`, `validate_and_rewrite_sql`).
- **Invariants & Gotchas:** Tests AST validation only; live DB-level `fleetiq_readonly` permission enforcement is additionally verified by `data_pipeline/validate_data.py`.
- **How to Run / Verify:**
  ```bash
  uv run pytest backend/tests/test_sql_guardrail.py -v
  ```
