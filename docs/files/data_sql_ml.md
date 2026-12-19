# FleetIQ Data Pipeline, PostgreSQL/PostGIS SQL & ML — File-by-File Reference

Comprehensive, code-grounded reference for every file under `data_pipeline/`, `sql/`, and `ml/` (27 files across 25 logical units covering real-geo synthetic data generation, bulk ETL, PostGIS schema & star-schema warehouse, analytical SQL playbook, and zero-leakage ML pipelines + persisted artifacts).

## Local Port & Database Connection Map

| Service | Host Port (Local / Docker Compose) | Docker Internal Port | Connection Details |
| :--- | :--- | :--- | :--- |
| PostgreSQL 16 + PostGIS 3.4 | `localhost:55432` | `postgres:5432` | DB `fleetiq`, Admin `fleetiq_admin`, Read-only `fleetiq_readonly` |
| FastAPI Backend | `http://localhost:8410` | `backend:8000` | Triggers `analytics.refresh_star_schema()` & `ml.score_and_persist` |
| Next.js Frontend | `http://localhost:3410` | `frontend:3000` | Visualizes PostGIS GeoJSON, star-schema KPIs, and ML predictions |

> **Port & Env Alignment:** All Python CLI scripts (`data_pipeline/etl_load.py`, `data_pipeline/validate_data.py`, `sql/queries/run_playbook.py`, `ml/score_and_persist.py`) default to `localhost:55432` when `.env` / `DATABASE_URL` is unset, matching `.env.example` and `docker-compose.yml` (`${POSTGRES_PORT:-55432}:5432`).

## File Inventory (27 Files / 25 Inventory Entries)

- **Data Pipeline (`data_pipeline/`):** `__init__.py`, `geo/india_hubs_zones.json`, `generate_data.py`, `etl_load.py`, `validate_data.py`
- **SQL Schemas & ERD (`sql/schema/`, `sql/erd/`):** `01_extensions_schemas_roles.sql`, `02_ops_schema.sql`, `03_analytics_star_schema.sql`, `04_ml_and_app_schema.sql`, `05_indexes_and_grants.sql`, `sql/erd/erd.md`
- **Analytical SQL Playbook (`sql/queries/`):** `README.md`, `01_fleet_kpi_and_mom_trends.sql`, `02_route_geospatial_and_delay_diagnostics.sql`, `03_vehicle_health_fuel_and_downtime.sql`, `04_driver_cohorts_and_rankings.sql`, `05_financial_profitability_and_failure_impact.sql`, `06_explain_analyze_index_benchmarks.sql`, `run_playbook.py`
- **Machine Learning (`ml/` & `ml/artifacts/`):** `__init__.py`, `fuel_anomaly.py`, `maintenance_risk.py`, `score_and_persist.py`, `artifacts/fuel_anomaly_eval.json`, `artifacts/fuel_anomaly_model.joblib`, `artifacts/maintenance_risk_eval.json`, `artifacts/maintenance_risk_model.joblib`

---

## data_pipeline/__init__.py

- **Path & Layer:** `data_pipeline/__init__.py` — Python package initializer (Data Engineering Layer).
- **Purpose:** Marks `data_pipeline` as an importable Python package (`FleetIQ Real-Geo Hybrid Synthetic Data Pipeline.`).
- **Key Symbols / Endpoints / Objects:** Package namespace `data_pipeline` (docstring only).
- **Inputs / Outputs / Env Vars:** None.
- **Dependencies:** None.
- **Invariants & Gotchas:** Keep free of side effects so `data_pipeline.generate_data` and `data_pipeline.etl_load` can be imported cleanly by CLI commands and Docker builds.
- **How to Run / Verify:**
  ```bash
  uv run python -c "import data_pipeline; print(data_pipeline.__doc__)"
  ```

---

## data_pipeline/geo/india_hubs_zones.json

- **Path & Layer:** `data_pipeline/geo/india_hubs_zones.json` — Real-world geospatial reference dataset (Data Engineering / Geospatial Seed Layer).
- **Purpose:** Defines real WGS84 (`EPSG:4326`) coordinates, registration prefixes, congestion indices, centroids, and closed polygon rings for 24 operational delivery zones across 6 Indian metro hubs.
- **Key Symbols / Endpoints / Objects:**
  - `metadata`: `source = "real_geo_india_v1"`, `crs = "EPSG:4326"`.
  - `hubs` (6 hubs x 4 zones = 24 zones):
    - **Bengaluru** (`Karnataka`, South, `KA01`): `BLR-CORE`, `BLR-EAST`, `BLR-SOUTH`, `BLR-NORTH`
    - **Mumbai** (`Maharashtra`, West, `MH01`): `BOM-CORE`, `BOM-SUB`, `BOM-IND`, `BOM-AIR`
    - **Delhi NCR** (`Delhi`, North, `DL01`): `DEL-CORE`, `DEL-GUR`, `DEL-NOI`, `DEL-AIR`
    - **Hyderabad** (`Telangana`, South, `TS09`): `HYD-CORE`, `HYD-SUB`, `HYD-IND`, `HYD-AIR`
    - **Chennai** (`Tamil Nadu`, South, `TN01`): `MAA-CORE`, `MAA-SUB`, `MAA-IND`, `MAA-AIR`
    - **Pune** (`Maharashtra`, West, `MH12`): `PNQ-CORE`, `PNQ-SUB`, `PNQ-IND`, `PNQ-AIR`
  - Zone attributes: `zone_code`, `zone_name`, `zone_type` (`urban_core`, `suburban`, `industrial`, `airport_corridor`), `base_congestion_idx` (`1.15`–`2.05`), `center` (`[lon, lat]`), `polygon` (5-vertex closed ring `[lon, lat]`).
- **Inputs / Outputs / Env Vars:** Consumed by `data_pipeline/generate_data.py` via `GEO_FILE`.
- **Dependencies:** Standard JSON; coordinates conform to PostGIS SRID 4326 (`[longitude, latitude]`).
- **Invariants & Gotchas:**
  - Every polygon ring MUST close explicitly (first vertex == last vertex) so PostGIS `ST_IsValid(boundary_geom)` passes 100%.
  - Coordinates are ordered `[lon, lat]` (matching GeoJSON and WKT `POINT(lon lat)`), while hub headers store separate `hub_lat` and `hub_lon` keys.
  - Provenance tag for all derived geometries is `real_geo_india_v1`.
- **How to Run / Verify:**
  ```bash
  uv run python -c "import json; g=json.load(open('data_pipeline/geo/india_hubs_zones.json')); print(len(g['hubs']), 'hubs,', sum(len(h['zones']) for h in g['hubs']), 'zones')"
  ```

---

## data_pipeline/generate_data.py

- **Path & Layer:** `data_pipeline/generate_data.py` — Deterministic real-geo hybrid synthetic dataset generator (Data Engineering Layer).
- **Purpose:** Simulates 18 complete calendar months (`2025-06-01` to `2026-11-30`, 548 days) of Indian fleet operations forward in time with zero ML leakage, producing 12 linked relational DataFrames and optional CSV snapshots.
- **Key Symbols / Endpoints / Objects:**
  - Constants: `SEED = 42`, `START_DATE = date(2025, 6, 1)`, `END_DATE = date(2026, 11, 30)`, `IST = UTC+05:30`, `GEO_FILE`, `DEFAULT_OUT_DIR` (`data_pipeline/generated_raw`).
  - Geometry helpers: `haversine_km()`, `polygon_wkt()`, `point_wkt()`, `linestring_wkt()`, `sample_point_in_box()` (12% inset padding inside zone polygon bounding boxes).
  - `@dataclass GeneratedDataset`: holds all 12 `pd.DataFrame` tables (`zones`, `locations`, `vehicles`, `drivers`, `customers`, `routes`, `route_stops`, `deliveries`, `delivery_events`, `fuel_records`, `maintenance_records`, `operating_costs`).
  - `generate_all(seed: int = 42) -> GeneratedDataset` — runs deterministic entity creation and chronological day-by-day simulation.
  - `save_csv_snapshot(ds, out_dir=DEFAULT_OUT_DIR)` — exports all 12 tables as CSVs to `data_pipeline/generated_raw/`.
- **Inputs / Outputs / Env Vars:**
  - Input: `data_pipeline/geo/india_hubs_zones.json`.
  - Output: In-memory `GeneratedDataset` and (when run as `__main__`) 12 CSV files in `data_pipeline/generated_raw/` plus console summary of row counts and embedded Nov 2026 scenario verification.
  - Entity scale: 24 zones, 126 locations (6 hubs + 24 warehouses + 96 customer drop sites), 80 vehicles (`16/16/16/12/10/10` per hub across 6 specs including EV vans), 120 drivers, 96 customers, 36 routes, 108 route stops, ~50,000+ deliveries, ~160,000+ lifecycle events, ~9,877 fuel logs, ~600+ maintenance logs, 540 monthly operating-cost rows (`18 months * 6 hubs * 5 categories`).
- **Dependencies:** `json`, `math`, `dataclasses`, `datetime`, `pathlib`, `numpy`, `pandas`.
- **Invariants & Gotchas:**
  - **Provenance Tags:** `zones`, `locations`, and `routes` carry `data_source = "real_geo_india_v1"`; all operational/synthetic tables carry `data_source = "synthetic_calibrated_v1"`.
  - **100% Spatial Containment:** `sample_point_in_box` insets sampled coordinates by 12% of width/height so every location strictly satisfies PostGIS `ST_Contains(zone.boundary_geom, location.geog::geometry)`.
  - **Zero-Leakage Causal Physics:** Per-vehicle `degradation_factor` evolves strictly forward in time; fuel efficiency drops precede unplanned breakdowns, and 5 vehicles (`vehicles_df.iloc[::16]`) experience periodic `fuel_pilferage` events. `is_injected_anomaly` is generated strictly for offline ML evaluation.
  - **Flagship Nov 2026 Scenario:** Zones `{"BOM-SUB", "BOM-CORE", "MAA-IND", "MAA-SUB", "BLR-EAST"}` and aging trucks (`model_year <= 2019`) experience combined monsoon/congestion/wear shocks in `2026-11`, creating a reproducible MoM OTD drop (>3 pp) and SLA penalty spike.
- **How to Run / Verify:**
  ```bash
  uv run python -m data_pipeline.generate_data
  ```

---

## data_pipeline/etl_load.py

- **Path & Layer:** `data_pipeline/etl_load.py` — Idempotent schema bootstrap, bulk `COPY` ETL loader, and RBAC seeder (Data Engineering / Ingestion Layer).
- **Purpose:** Generates the deterministic dataset, applies all 5 SQL schema files (`sql/schema/*.sql`), truncates and bulk-loads all 12 `ops.*` tables via PostgreSQL `COPY FROM STDIN`, resets sequences, refreshes `analytics.*`, and seeds the 3 demo RBAC users into `app.users`.
- **Key Symbols / Endpoints / Objects:**
  - Constants: `ROOT_DIR`, `SCHEMA_DIR`, `DEFAULT_DB_URL`, `LOAD_ORDER` (12 FK-ordered `(table, columns, pk_col)` tuples), `DEMO_USERS` (`admin@fleetiq.in`, `ops@fleetiq.in`, `analyst@fleetiq.in`).
  - `apply_schema(conn)` — executes `sorted(SCHEMA_DIR.glob("*.sql"))` sequentially.
  - `copy_dataframe(conn, table, columns, df)` — converts nullable integer columns (`actual_duration_mins`, `vehicle_id`, `zone_id`) to pandas `Int64`, serializes CSV with `na_rep=""`, and streams 64 KiB chunks via `cur.copy(...)`.
  - `reset_sequences(conn)` — syncs every `SERIAL`/`BIGSERIAL` sequence via `setval(pg_get_serial_sequence(...), MAX(pk))`.
  - `seed_demo_users(conn)` — hashes passwords with `bcrypt` and inserts into `app.users` with `ON CONFLICT (email) DO NOTHING`.
  - `run_etl(db_url=None, dataset=None)` — orchestrates the 5-step pipeline end-to-end.
- **Inputs / Outputs / Env Vars:**
  - Reads `.env` (`DATABASE_URL`); defaults to `postgresql://fleetiq_admin:fleetiq_local_dev_password@localhost:55432/fleetiq`.
  - Writes to PostgreSQL schemas `ops.*`, `analytics.*`, and `app.users`.
- **Dependencies:** `bcrypt`, `pandas`, `psycopg`, `python-dotenv`, `data_pipeline.generate_data` (`GeneratedDataset`, `generate_all`).
- **Invariants & Gotchas:**
  - **Idempotent Ops Reload, Non-Destructive App Users:** `TRUNCATE ... RESTART IDENTITY CASCADE` wipes `ops.*` cleanly on re-runs, while `app.users` uses `ON CONFLICT (email) DO NOTHING` so existing demo/custom users are preserved.
  - **Nullable Integer Casting:** Explicitly casting float-promoted columns (`actual_duration_mins`, `vehicle_id`, `zone_id`) to `Int64` prevents PostgreSQL `COPY` integer parse errors on strings like `"12.0"`.
  - Compatible with both local Docker PostGIS (`localhost:55432`) and managed Neon PostGIS.
- **How to Run / Verify:**
  ```bash
  uv run python -m data_pipeline.etl_load
  ```

---

## data_pipeline/validate_data.py

- **Path & Layer:** `data_pipeline/validate_data.py` — Automated database quality, PostGIS geometry, scenario, and security verification suite (Data Engineering / QA Layer).
- **Purpose:** Runs automated assertions against a live PostgreSQL instance covering row-count floors across 14 tables, PostGIS polygon validity & spatial containment, embedded Nov 2026 & fuel anomaly scenarios, provenance completeness, and `fleetiq_readonly` isolation from `app.users`.
- **Key Symbols / Endpoints / Objects:**
  - Constants: `ROOT_DIR`, `DEFAULT_DB_URL`, `DEFAULT_RO_URL`.
  - `validate_database() -> None` — executes 5 validation suites, prints `[PASS]` / `[FAIL]` per check, and calls `sys.exit(1)` if any check fails:
    1. Minimum row counts on 11 `ops.*` tables (`ops.zones >= 24`, `ops.deliveries >= 45,000`, `ops.delivery_events >= 130,000`, `ops.fuel_records >= 9,000`, etc.), `analytics.fact_deliveries >= 45,000`, `analytics.fact_daily_fleet_kpis >= 3,000`, and `app.users >= 3`.
    2. PostGIS `NOT ST_IsValid(boundary_geom)` == 0 and `NOT ST_Contains(z.boundary_geom, l.geog::geometry)` == 0.
    3. Nov 2026 vs Oct 2026 OTD delta `<= -3.0 pp`, and `ops.fuel_records` injected anomaly rate between `1.5%` and `8.0%`.
    4. Zero null/empty `data_source` rows in `ops.deliveries`.
    5. When `READONLY_DATABASE_URL != DATABASE_URL`: verifies `fleetiq_readonly` reads `>= 45,000` rows from `analytics.fact_deliveries` and raises `psycopg.errors.InsufficientPrivilege` when querying `app.users`.
- **Inputs / Outputs / Env Vars:**
  - Reads `.env` (`DATABASE_URL`, `READONLY_DATABASE_URL`; both default to `localhost:55432`).
  - Exit code `0` on full pass, `1` on any failure.
- **Dependencies:** `os`, `sys`, `pathlib`, `psycopg`, `python-dotenv`.
- **Invariants & Gotchas:**
  - Skips the `fleetiq_readonly` test cleanly if `READONLY_DATABASE_URL == DATABASE_URL` (e.g., single-role cloud dev setups).
  - Runs strictly read-only queries (`rollback()` called immediately after expected `InsufficientPrivilege` error).
- **How to Run / Verify:**
  ```bash
  uv run python -m data_pipeline.validate_data
  ```

---

## sql/schema/01_extensions_schemas_roles.sql

- **Path & Layer:** `sql/schema/01_extensions_schemas_roles.sql` — Database bootstrap DDL step 1 (Database Infrastructure Layer).
- **Purpose:** Installs required PostgreSQL extensions, creates the 4-schema separation of concerns (`ops`, `analytics`, `ml`, `app`), and provisions the hardened `fleetiq_readonly` role for AI SQL execution.
- **Key Symbols / Endpoints / Objects:**
  - Extensions: `postgis`, `pgcrypto`, `pg_trgm`.
  - Schemas: `ops`, `analytics`, `ml`, `app`.
  - Role: `fleetiq_readonly` (`LOGIN`, password `fleetiq_readonly_dev_password`, `statement_timeout = '5s'`, `default_transaction_read_only = on`).
- **Inputs / Outputs / Env Vars:** Auto-mounted into `/docker-entrypoint-initdb.d:ro` in `docker-compose.yml` and also re-applied idempotently by `data_pipeline/etl_load.py`.
- **Dependencies:** PostgreSQL 16 + PostGIS 3.4 (`postgis/postgis:16-3.4-alpine` or Neon PostGIS).
- **Invariants & Gotchas:**
  - `CREATE ROLE` / `ALTER ROLE` is wrapped in a `DO $$ ... EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE ... END $$;` block so managed cloud databases (like Neon) without superuser privileges do not abort schema bootstrap.
  - `fleetiq_readonly` timeout (`5s`) and `default_transaction_read_only = on` act as DB-engine-level guardrails independent of Python code.
- **How to Run / Verify:**
  ```bash
  psql "postgresql://fleetiq_admin:fleetiq_local_dev_password@localhost:55432/fleetiq" -f sql/schema/01_extensions_schemas_roles.sql
  ```

---

## sql/schema/02_ops_schema.sql

- **Path & Layer:** `sql/schema/02_ops_schema.sql` — Normalized 3NF operational schema DDL step 2 (Database OLTP Layer).
- **Purpose:** Defines all 12 core fleet operational entities in `ops.*` with foreign keys, domain `CHECK` constraints, PostGIS spatial geometry/geography columns (`SRID 4326`), stored generated fuel-efficiency columns, and `data_source` provenance columns.
- **Key Symbols / Endpoints / Objects:**
  - 12 Tables:
    1. `ops.zones` (`zone_id`, `zone_code UK`, `hub_city`, `region`, `zone_type`, `base_congestion_idx`, `GEOMETRY(Polygon, 4326) boundary_geom`, `GEOGRAPHY(Point, 4326) centroid_geog`)
    2. `ops.locations` (`location_id`, `location_code UK`, `location_type`, `zone_id FK`, India lat/lon `CHECK` bounds `6..38`/`68..98`, `GEOGRAPHY(Point, 4326) geog`)
    3. `ops.vehicles` (`vehicle_id`, `registration_no UK`, `home_zone_id FK`, `vehicle_type`, `fuel_type`, `rated_km_per_unit`, `odometer_km`, `purchase_cost_inr`, `status`)
    4. `ops.drivers` (`driver_id`, `employee_code UK`, `home_zone_id FK`, `license_tier` in `LMV/HMV/EV_CERT`, `experience_years`, `safety_rating` `1..5`)
    5. `ops.customers` (`customer_id`, `customer_code UK`, `industry_segment`, `account_tier`, `sla_window_hours`, `primary_location_id FK`)
    6. `ops.routes` (`route_id`, `route_code UK`, `origin_location_id FK`, `destination_zone_id FK`, `route_category`, `planned_distance_km`, `planned_duration_mins`, `toll_cost_inr`, `GEOMETRY(LineString, 4326) path_geom`)
    7. `ops.route_stops` (`route_stop_id`, `route_id FK ON DELETE CASCADE`, `stop_sequence`, `location_id FK`, `UNIQUE(route_id, stop_sequence)`)
    8. `ops.deliveries` (`delivery_id BIGSERIAL`, `tracking_no UK`, 7 FKs, timestamps, `status`, `is_on_time`, `delay_minutes`, planned/actual distance & duration, INR financials, `delay_reason`, `failure_reason`, `weather_condition`, cross-column `CHECK (promised_delivery_at >= dispatched_at)` and `CHECK (status <> 'completed' OR actual_delivery_at IS NOT NULL)`)
    9. `ops.delivery_events` (`event_id BIGSERIAL`, `delivery_id FK ON DELETE CASCADE`, `event_type`, `event_timestamp`, `GEOGRAPHY(Point, 4326) event_geog`, `delay_delta_mins`)
    10. `ops.fuel_records` (`fuel_record_id BIGSERIAL`, `km_per_unit` & `cost_per_km_inr` `GENERATED ALWAYS AS (...) STORED`, eval-only `is_injected_anomaly`, `anomaly_pattern`)
    11. `ops.maintenance_records` (`maintenance_id BIGSERIAL`, `vehicle_id FK`, `maintenance_type`, `issue_category`, `severity`, `downtime_hours`, `repair_cost_inr`)
    12. `ops.operating_costs` (`cost_id BIGSERIAL`, `cost_month`, `hub_city`, nullable `zone_id`/`vehicle_id` FKs, `cost_category`, `amount_inr`)
- **Inputs / Outputs / Env Vars:** Executed after `01_extensions_schemas_roles.sql`.
- **Dependencies:** `ops` schema and `postgis` extension from `01_extensions_schemas_roles.sql`.
- **Invariants & Gotchas:**
  - `ops.fuel_records.km_per_unit` and `cost_per_km_inr` are `GENERATED ALWAYS AS ... STORED`—ETL `COPY` must NEVER include them in its column list.
  - `ops.fuel_records.is_injected_anomaly` is strictly a ground-truth label for offline ML benchmarking and must NEVER be used as an ML feature.
  - All 11 primary entity/fact tables include `data_source` (`real_geo_india_v1` or `synthetic_calibrated_v1`); only the child join table `ops.route_stops` omits `data_source`.
- **How to Run / Verify:**
  ```bash
  psql "postgresql://fleetiq_admin:fleetiq_local_dev_password@localhost:55432/fleetiq" -c "\dt ops.*"
  ```

---

## sql/schema/03_analytics_star_schema.sql

- **Path & Layer:** `sql/schema/03_analytics_star_schema.sql` — Dimensional star schema & atomic refresh procedure DDL step 3 (Database OLAP / BI Layer).
- **Purpose:** Creates 6 dimension tables, 4 fact tables (including pre-aggregated daily hub KPIs), and the idempotent PL/pgSQL function `analytics.refresh_star_schema()` consumed by Power BI, FastAPI BI routers, and LangGraph tools.
- **Key Symbols / Endpoints / Objects:**
  - 6 Dimensions: `analytics.dim_date` (`date_key YYYYMMDD`, `year_month`, `season_india` in `Winter`/`Summer`/`Monsoon`/`Festive`), `analytics.dim_zone`, `analytics.dim_vehicle`, `analytics.dim_driver`, `analytics.dim_route`, `analytics.dim_customer`.
  - 4 Facts:
    - `analytics.fact_deliveries` — adds integer flags (`is_completed`, `is_failed`, `is_on_time`), `distance_variance_km`, `distance_efficiency_pct`, `total_cost_inr`, `gross_margin_inr`.
    - `analytics.fact_fuel` — adds `rated_km_per_unit` and `efficiency_vs_rated_pct`.
    - `analytics.fact_maintenance` — adds `is_unplanned` (`1` when `maintenance_type = 'unplanned_repair'`).
    - `analytics.fact_daily_fleet_kpis` — composite PK `(kpi_date, hub_city)` unifying daily delivery, fuel, and maintenance aggregates.
  - Function: `analytics.refresh_star_schema() RETURNS TABLE(table_name TEXT, row_count BIGINT)` — truncates all 10 `analytics.*` tables, rebuilds `dim_date` dynamically across `LEAST`/`GREATEST` operational dates, reloads all 6 dims and 4 facts, and returns row counts for `dim_date` + the 4 fact tables.
- **Inputs / Outputs / Env Vars:** Reads `ops.*`; callable from `data_pipeline/etl_load.py` or `POST /api/admin/refresh-analytics`.
- **Dependencies:** `analytics` schema (`01_...`) and populated `ops.*` tables (`02_...`).
- **Invariants & Gotchas:**
  - `analytics.refresh_star_schema()` runs a full `TRUNCATE ... CASCADE` + `INSERT` inside the caller's transaction, so readers see consistent atomic snapshots.
  - `fact_deliveries.total_cost_inr = direct_cost_inr + penalty_cost_inr` and `gross_margin_inr = revenue_inr - total_cost_inr` (does not subtract fixed hub overhead from `ops.operating_costs`).
  - `fact_daily_fleet_kpis.otd_rate_pct` uses `NULLIF(SUM(is_completed), 0)` to guard against zero-completed days.
- **How to Run / Verify:**
  ```bash
  psql "postgresql://fleetiq_admin:fleetiq_local_dev_password@localhost:55432/fleetiq" -c "SELECT * FROM analytics.refresh_star_schema();"
  ```

---

## sql/schema/04_ml_and_app_schema.sql

- **Path & Layer:** `sql/schema/04_ml_and_app_schema.sql` — ML predictions & Application RBAC/AI-audit DDL step 4 (Database ML & Security Layer).
- **Purpose:** Defines 3 versioned ML persistence tables in `ml.*` (readable by APIs, Power BI, and AI agents) and 5 application security/chat/audit tables in `app.*` (strictly isolated from `fleetiq_readonly`).
- **Key Symbols / Endpoints / Objects:**
  - `ml.*` (3 tables):
    - `ml.model_runs` (`run_id UUID PK`, `model_name` in `fuel_anomaly_detector`/`maintenance_risk_classifier`, train/test dates, JSONB `baseline_metrics`, `model_metrics`, `feature_importance`)
    - `ml.fuel_anomalies` (`anomaly_id`, `run_id FK CASCADE`, `fuel_record_id FK CASCADE`, `vehicle_id FK`, `km_per_unit`, `expected_km_per_unit`, `residual_zscore`, `isolation_score`, `is_anomaly`, `severity` in `normal/warning/critical`, `explanation`, `UNIQUE(run_id, fuel_record_id)`)
    - `ml.maintenance_risk` (`risk_id`, `run_id FK CASCADE`, `vehicle_id FK`, `as_of_date`, `risk_probability` `0..1`, `risk_tier` in `LOW/MEDIUM/HIGH`, `days_since_service`, `km_since_service`, `recent_fuel_drop_pct`, JSONB `top_risk_factors`, `recommended_action`, `UNIQUE(run_id, vehicle_id, as_of_date)`)
  - `app.*` (5 tables):
    - `app.users` (`user_id UUID PK`, `email UK`, `password_hash`, `role` in `admin/ops_manager/analyst`, `assigned_hub`, `is_active`)
    - `app.refresh_tokens` (`token_id UUID PK`, `user_id FK CASCADE`, `token_hash UK`, `expires_at`, `revoked_at`)
    - `app.ai_sessions` (`session_id UUID PK`, `user_id FK CASCADE`, `title`)
    - `app.ai_messages` (`message_id UUID PK`, `session_id FK CASCADE`, `user_id FK CASCADE`, `sender` in `user/assistant`, `content`, JSONB `structured_payload`)
    - `app.ai_audit_logs` (`audit_id BIGSERIAL`, nullable `user_id`/`session_id` `ON DELETE SET NULL`, `prompt`, `agents_invoked TEXT[]`, `tools_called JSONB`, `sql_executed TEXT[]`, `llm_provider`, `llm_model`, `latency_ms`, `status` in `success/partial/blocked/error`, `error_message`)
- **Inputs / Outputs / Env Vars:** Applied after `02_ops_schema.sql` (due to FKs to `ops.vehicles` and `ops.fuel_records`).
- **Dependencies:** `pgcrypto` (`gen_random_uuid()`), `ml` & `app` schemas (`01_...`), `ops.vehicles` & `ops.fuel_records` (`02_...`).
- **Invariants & Gotchas:**
  - `app.ai_audit_logs` uses `ON DELETE SET NULL` on `user_id` and `session_id` so deleting a user or chat session never erases governance audit trails.
  - `ml.model_runs` -> `ml.fuel_anomalies` / `ml.maintenance_risk` use `ON DELETE CASCADE` for clean run replacement.
  - `fleetiq_readonly` has ZERO privileges on `app.*`.
- **How to Run / Verify:**
  ```bash
  psql "postgresql://fleetiq_admin:fleetiq_local_dev_password@localhost:55432/fleetiq" -c "\dt ml.*" -c "\dt app.*"
  ```

---

## sql/schema/05_indexes_and_grants.sql

- **Path & Layer:** `sql/schema/05_indexes_and_grants.sql` — Performance indexing & least-privilege RBAC grants DDL step 5 (Database Performance & Security Layer).
- **Purpose:** Creates 24 production indexes (5 PostGIS GiST spatial indexes, 10 `ops.*` B-tree/composite/partial indexes, 4 `analytics.*` indexes, and 5 `ml.*`/`app.*` indexes) and enforces least-privilege `fleetiq_readonly` grants.
- **Key Symbols / Endpoints / Objects:**
  - **PostGIS GiST Indexes (5):** `idx_zones_boundary_gist`, `idx_zones_centroid_gist`, `idx_locations_geog_gist`, `idx_routes_path_gist`, `idx_delivery_events_geog_gist`.
  - **Operational B-Tree / Composite / Partial Indexes (10):** `idx_deliveries_order_date_status`, `idx_deliveries_zone_date`, `idx_deliveries_route_date`, `idx_deliveries_vehicle_date`, `idx_deliveries_driver_date`, partial index `idx_deliveries_delayed_partial` (`WHERE is_on_time IS FALSE OR status = 'failed'`), `idx_delivery_events_delivery_ts`, `idx_fuel_vehicle_date`, `idx_maintenance_vehicle_date`, `idx_operating_costs_month_hub`.
  - **Analytics Indexes (4):** `idx_fact_del_date_hub`, `idx_fact_del_route`, `idx_fact_fuel_vehicle_date`, `idx_fact_maint_vehicle_date`.
  - **ML & App Indexes (5):** `idx_ml_fuel_anom_vehicle_flag`, `idx_ml_maint_risk_tier`, `idx_ai_sessions_user_updated`, `idx_ai_messages_session_created`, `idx_ai_audit_created`.
  - **Security Grants Block:** Revokes all on `public` and `app` from `fleetiq_readonly`, grants `USAGE` and `SELECT` (including `ALTER DEFAULT PRIVILEGES`) solely on `ops`, `analytics`, and `ml`.
- **Inputs / Outputs / Env Vars:** Final step of `sql/schema/*.sql` bootstrap.
- **Dependencies:** All tables from `02_...`, `03_...`, `04_...` and `fleetiq_readonly` from `01_...`.
- **Invariants & Gotchas:**
  - `idx_deliveries_delayed_partial` keeps root-cause scans over delayed/failed deliveries compact by indexing only the non-on-time/failed subset (benchmarked in `sql/queries/06_explain_analyze_index_benchmarks.sql`).
  - Grants block catches `insufficient_privilege` so managed cloud deployments succeed without superuser permissions.
- **How to Run / Verify:**
  ```bash
  psql "postgresql://fleetiq_admin:fleetiq_local_dev_password@localhost:55432/fleetiq" -c "\di ops.*" -c "\di analytics.*"
  ```

---

## sql/erd/erd.md

- **Path & Layer:** `sql/erd/erd.md` — Database architecture & Entity-Relationship documentation (Database Documentation Layer).
- **Purpose:** Explains the 4-schema architectural rationale (`ops`, `analytics`, `ml`, `app`) and provides Mermaid `erDiagram` visualizations for both the 12-table `ops.*` 3NF OLTP model and the `analytics.*` dimensional star schema.
- **Key Symbols / Endpoints / Objects:**
  - Section 1: "Why 4 Schemas?" (trade-offs covering 3NF OLTP + PostGIS, Power BI star schema, SQL-persisted ML outputs, and `fleetiq_readonly` prompt-injection isolation).
  - Diagram 1: `ops` Core Operational Schema (all 12 entities, cardinalities, PK/FK/UK attributes, spatial columns).
  - Diagram 2: `analytics` Reporting Layer Star Schema (6 dimensions linked to `fact_deliveries`, `fact_fuel`, `fact_maintenance`, and `fact_daily_fleet_kpis`).
- **Inputs / Outputs / Env Vars:** Static Markdown reference rendered by GitHub/IDEs supporting Mermaid.
- **Dependencies:** Mirrors `sql/schema/02_ops_schema.sql` and `sql/schema/03_analytics_star_schema.sql`.
- **Invariants & Gotchas:** Note minor prose naming shorthand in Section 1 (`ml_model_runs`, `ml_fuel_anomalies`, `ml_maintenance_risk`)—the actual SQL table names in `04_ml_and_app_schema.sql` are schema-qualified as `ml.model_runs`, `ml.fuel_anomalies`, and `ml.maintenance_risk`.
- **How to Run / Verify:** Open in any Markdown/Mermaid viewer and cross-check table definitions against `sql/schema/*.sql`.

---

## sql/queries/README.md

- **Path & Layer:** `sql/queries/README.md` — Analytical SQL Playbook index (SQL Analytics Documentation Layer).
- **Purpose:** Catalogs the 6 analytical SQL files (`01_` through `06_`), mapping each file to its business questions, advanced PostgreSQL/PostGIS techniques, and execution runner (`run_playbook.py`).
- **Key Symbols / Endpoints / Objects:** Markdown index table referencing `01_fleet_kpi_and_mom_trends.sql` through `06_explain_analyze_index_benchmarks.sql` and `sql/queries/run_playbook.py`.
- **Inputs / Outputs / Env Vars:** Static documentation file.
- **Dependencies:** Links to sibling `.sql` files and `run_playbook.py`.
- **Invariants & Gotchas:** Keep synchronized whenever new numbered SQL query files are added to `sql/queries/`.
- **How to Run / Verify:** Run `uv run python sql/queries/run_playbook.py` to verify all documented queries against `localhost:55432`.

---

## sql/queries/01_fleet_kpi_and_mom_trends.sql

- **Path & Layer:** `sql/queries/01_fleet_kpi_and_mom_trends.sql` — Fleet KPI & MoM trend analytical SQL queries (SQL Analytics Playbook Layer).
- **Purpose:** Provides 3 production analytical queries diagnosing monthly fleet scorecards, 7-day rolling moving averages per hub, and latest-vs-prior month hub OTD variance.
- **Key Symbols / Endpoints / Objects:**
  - **Q1.1:** Executive Monthly Fleet Scorecard (`COUNT(*) FILTER`, `LAG()` MoM OTD delta in pp & MoM revenue growth %, cumulative revenue window frame `ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW`).
  - **Q1.2:** 7-Day Rolling Moving Average of OTD & Delay Minutes by Hub over last 90 days (`analytics.fact_daily_fleet_kpis`, `ROWS BETWEEN 6 PRECEDING AND CURRENT ROW`, MTD cumulative deliveries via `DATE_TRUNC('month', kpi_date)`, `LIMIT 60`).
  - **Q1.3:** Month-over-Month Hub OTD Variance Diagnosis (latest 2 `year_month` values from `analytics.dim_date`, `LAG` deltas for OTD, avg delay, and INR penalties, ordered by steepest OTD drop `otd_delta_pp ASC`).
- **Inputs / Outputs / Env Vars:** Reads `analytics.fact_deliveries`, `analytics.dim_date`, `analytics.fact_daily_fleet_kpis`.
- **Dependencies:** Populated `analytics.*` star schema (`analytics.refresh_star_schema()`).
- **Invariants & Gotchas:** Uses `NULLIF(..., 0)` for safe division; Q1.3 surfaces the flagship Nov 2026 OTD decline across Mumbai, Chennai, and Bengaluru.
- **How to Run / Verify:**
  ```bash
  psql "postgresql://fleetiq_admin:fleetiq_local_dev_password@localhost:55432/fleetiq" -f sql/queries/01_fleet_kpi_and_mom_trends.sql
  ```

---

## sql/queries/02_route_geospatial_and_delay_diagnostics.sql

- **Path & Layer:** `sql/queries/02_route_geospatial_and_delay_diagnostics.sql` — Route efficiency, PostGIS spatial hotspot & event latency SQL queries (SQL Analytics Playbook Layer).
- **Purpose:** Diagnoses planned-vs-actual route detours using PostGIS geodesic lengths, computes latest-month delayed delivery density per square kilometer of zone polygon area, and profiles delivery lifecycle stage transition latencies.
- **Key Symbols / Endpoints / Objects:**
  - **Q2.1:** Route Efficiency Comparison (`ST_Length(r.path_geom::geography) / 1000.0`, `avg_detour_km`, `route_efficiency_pct`, `DENSE_RANK()` overall worst delay & per-hub inefficiency, `LIMIT 15`).
  - **Q2.2:** PostGIS Spatial Zone Hotspot Analysis (`ST_Area(z.boundary_geom::geography) / 1000000.0` for `zone_area_sq_km`, `delayed_per_sq_km`, `MODE() WITHIN GROUP (ORDER BY d.delay_reason)` for top delay driver in latest month).
  - **Q2.3:** Delivery Lifecycle Event Transition Latency (`LEAD()` over `ops.delivery_events` partitioned by `delivery_id`, `EXTRACT(EPOCH FROM ...)/60.0`, `PERCENTILE_CONT(0.90)` P90 stage minutes).
- **Inputs / Outputs / Env Vars:** Reads `ops.routes`, `ops.deliveries`, `ops.zones`, `ops.delivery_events`.
- **Dependencies:** PostGIS extension (`ST_Length`, `ST_Area`) and populated `ops.*` tables.
- **Invariants & Gotchas:** Casts `GEOMETRY` columns (`path_geom`, `boundary_geom`) to `::geography` so PostGIS computes true ellipsoidal meters/square-meters instead of degrees.
- **How to Run / Verify:**
  ```bash
  psql "postgresql://fleetiq_admin:fleetiq_local_dev_password@localhost:55432/fleetiq" -f sql/queries/02_route_geospatial_and_delay_diagnostics.sql
  ```

---

## sql/queries/03_vehicle_health_fuel_and_downtime.sql

- **Path & Layer:** `sql/queries/03_vehicle_health_fuel_and_downtime.sql` — Vehicle fuel anomaly, recursive calendar utilization & maintenance SQL queries (SQL Analytics Playbook Layer).
- **Purpose:** Identifies vehicles whose average fuel cost/km exceeds their vehicle-class peer average by >12%, generates a gap-free 30-day fleet utilization/downtime calendar via recursive CTE, and ranks vehicles by unplanned breakdowns and repair cost share.
- **Key Symbols / Endpoints / Objects:**
  - **Q3.1:** Correlated Subquery flagging vehicles where `avg_cost_per_km_inr > 1.12 * peer_class_avg_cost_per_km` (matched on `vehicle_type` + `fuel_type`).
  - **Q3.2:** `WITH RECURSIVE date_spine(cal_date)` building a continuous 30-day spine up to `MAX(order_date)` joined to active vehicles and maintenance downtime for zero-gap daily utilization %.
  - **Q3.3:** Maintenance Cost & Unplanned Downtime Leaderboard (`COUNT(*) FILTER`, `unplanned_cost_share_pct`, top 15 vehicles).
- **Inputs / Outputs / Env Vars:** Reads `ops.vehicles`, `ops.fuel_records`, `ops.deliveries`, `ops.maintenance_records`.
- **Dependencies:** Populated `ops.*` tables including generated `ops.fuel_records.cost_per_km_inr`.
- **Invariants & Gotchas:** Q3.2 intentionally includes zero-activity dates via `LEFT JOIN` + `COALESCE(..., 0)` against `date_spine`; excludes `'retired'` vehicles from `total_fleet`.
- **How to Run / Verify:**
  ```bash
  psql "postgresql://fleetiq_admin:fleetiq_local_dev_password@localhost:55432/fleetiq" -f sql/queries/03_vehicle_health_fuel_and_downtime.sql
  ```

---

## sql/queries/04_driver_cohorts_and_rankings.sql

- **Path & Layer:** `sql/queries/04_driver_cohorts_and_rankings.sql` — Driver leaderboard & tenure cohort SQL queries (SQL Analytics Playbook Layer).
- **Purpose:** Ranks top-3 and bottom-3 drivers per hub using window functions (`ROW_NUMBER`, `RANK`, `NTILE(4)`) and compares delivery quality, failure rates, and SLA penalty exposure across 4 experience tenure cohorts.
- **Key Symbols / Endpoints / Objects:**
  - **Q4.1:** Top-3 & Bottom-3 Drivers Per Hub (`HAVING COUNT(fd.delivery_id) >= 50`, dual `ROW_NUMBER()` partitions for `TOP_3`/`BOTTOM_3`, fleet-wide `RANK()`, and `NTILE(4)` performance quartiles).
  - **Q4.2:** Driver Experience Tenure Cohort Analysis (`<3 yrs`, `3-7 yrs`, `7-11 yrs`, `11+ yrs`) aggregating safety rating, OTD %, failure rate %, avg delay, and avg INR penalty per delivery.
- **Inputs / Outputs / Env Vars:** Reads `analytics.dim_driver` and `analytics.fact_deliveries`.
- **Dependencies:** Populated `analytics.*` star schema.
- **Invariants & Gotchas:** `HAVING COUNT(fd.delivery_id) >= 50` prevents small-sample outliers from distorting hub Top-3/Bottom-3 rankings.
- **How to Run / Verify:**
  ```bash
  psql "postgresql://fleetiq_admin:fleetiq_local_dev_password@localhost:55432/fleetiq" -f sql/queries/04_driver_cohorts_and_rankings.sql
  ```

---

## sql/queries/05_financial_profitability_and_failure_impact.sql

- **Path & Layer:** `sql/queries/05_financial_profitability_and_failure_impact.sql` — Multi-grain hub P&L, failure cost attribution & customer SLA SQL queries (SQL Analytics Playbook Layer).
- **Purpose:** Reconciles delivery, fuel, maintenance, and monthly fixed operating costs to compute true full cost per delivery vs. cost per successful delivery, attributes INR penalties by failure/delay root cause, and measures SLA exposure by customer tier and industry.
- **Key Symbols / Endpoints / Objects:**
  - **Q5.1:** Hub-Level P&L & Unit Economics — pre-aggregates 4 grains (`analytics.fact_deliveries`, `analytics.fact_fuel`, `analytics.fact_maintenance`, `ops.operating_costs` excluding `'sla_penalties'` to avoid double-counting) before joining by `hub_city`, computing `full_cost_per_delivery_inr`, `cost_per_successful_delivery_inr`, and `contribution_margin_pct`.
  - **Q5.2:** Financial Impact of Failed & Delayed Deliveries by Root Cause (`Failed: <reason>`, `Delayed: <reason>`, `On-Time Completed`).
  - **Q5.3:** Customer Account Tier (`enterprise`, `mid_market`, `smb`) & Industry Segment SLA Exposure (`penalty_pct_of_revenue`, `gross_margin_inr`).
- **Inputs / Outputs / Env Vars:** Reads `analytics.fact_deliveries`, `analytics.fact_fuel`, `analytics.fact_maintenance`, `analytics.dim_customer`, `ops.operating_costs`.
- **Dependencies:** Populated `analytics.*` and `ops.operating_costs`.
- **Invariants & Gotchas:**
  - **No Fan-Out Trap:** Each fact/cost table is aggregated in its own CTE by `hub_city` prior to joining, preventing multiplicative row fan-out across disparate grains.
  - **No Double-Counting Penalties:** `fixed_fin` filters `WHERE cost_category <> 'sla_penalties'` because SLA penalties are already summed directly from `analytics.fact_deliveries.penalty_cost_inr`.
- **How to Run / Verify:**
  ```bash
  psql "postgresql://fleetiq_admin:fleetiq_local_dev_password@localhost:55432/fleetiq" -f sql/queries/05_financial_profitability_and_failure_impact.sql
  ```

---

## sql/queries/06_explain_analyze_index_benchmarks.sql

- **Path & Layer:** `sql/queries/06_explain_analyze_index_benchmarks.sql` — Query plan & index verification benchmarks (SQL Performance Layer).
- **Purpose:** Runs `EXPLAIN (ANALYZE, BUFFERS)` against 3 representative workloads to prove index utilization for FleetIQ's partial index, composite B-tree index, and PostGIS GiST spatial index.
- **Key Symbols / Endpoints / Objects:**
  - **Benchmark 1:** Delayed/failed deliveries since `2026-11-01` targeting partial index `idx_deliveries_delayed_partial`.
  - **Benchmark 2:** Delivery lifecycle slice (`delivery_id BETWEEN 45000 AND 45200`) targeting composite index `idx_delivery_events_delivery_ts`.
  - **Benchmark 3:** Spatial proximity join `ST_DWithin(z.centroid_geog, l.geog, 5000)` in Mumbai targeting PostGIS GiST indexes (`idx_zones_centroid_gist` / `idx_locations_geog_gist`).
- **Inputs / Outputs / Env Vars:** Reads `ops.deliveries`, `ops.delivery_events`, `ops.zones`, `ops.locations`; outputs PostgreSQL query plans with buffer counts and execution timings.
- **Dependencies:** Indexes from `sql/schema/05_indexes_and_grants.sql` and populated `ops.*` data.
- **Invariants & Gotchas:** All 3 statements are read-only `EXPLAIN (ANALYZE, BUFFERS) SELECT ...` statements; safe to run repeatedly via `run_playbook.py`. On very small tables (like 24-row `ops.zones`), PostgreSQL's planner may validly choose a Sequential Scan over GiST for the small side while using GiST/Index Scan on larger relations.
- **How to Run / Verify:**
  ```bash
  psql "postgresql://fleetiq_admin:fleetiq_local_dev_password@localhost:55432/fleetiq" -f sql/queries/06_explain_analyze_index_benchmarks.sql
  ```

---

## sql/queries/run_playbook.py

- **Path & Layer:** `sql/queries/run_playbook.py` — Automated SQL playbook runner & verifier (SQL QA / Tooling Layer).
- **Purpose:** Discovers and executes every SQL statement across `sql/queries/*.sql` against PostgreSQL, printing row counts, per-query execution latencies in milliseconds, and top `EXPLAIN (ANALYZE, BUFFERS)` plan lines for `06_*`.
- **Key Symbols / Endpoints / Objects:**
  - Constants: `ROOT_DIR`, `QUERIES_DIR`, `DEFAULT_DB_URL`.
  - `split_statements(sql_text: str) -> list[str]` — splits on `;` and strips blank/comment-only lines.
  - `main() -> None` — iterates over `sorted(QUERIES_DIR.glob("*.sql"))`, runs all 17 statements (across the 6 files), and prints verification summary.
- **Inputs / Outputs / Env Vars:** Reads `.env` (`DATABASE_URL`; defaults to `localhost:55432`).
- **Dependencies:** `os`, `time`, `pathlib`, `psycopg`, `python-dotenv`.
- **Invariants & Gotchas:** Simple `;`-splitting assumes analytical `.sql` files do not contain PL/pgSQL `$$` blocks with embedded semicolons (all `sql/queries/*.sql` files are pure `SELECT`/`EXPLAIN` queries).
- **How to Run / Verify:**
  ```bash
  uv run python sql/queries/run_playbook.py
  ```

---

## ml/__init__.py

- **Path & Layer:** `ml/__init__.py` — Python package initializer (Machine Learning Layer).
- **Purpose:** Marks `ml` as an importable Python package (`FleetIQ Machine Learning — Fuel Anomaly Detection & Preventive Maintenance Risk.`).
- **Key Symbols / Endpoints / Objects:** Package namespace `ml` (docstring only).
- **Inputs / Outputs / Env Vars:** None.
- **Dependencies:** None.
- **Invariants & Gotchas:** Must remain empty of heavy imports (`scikit-learn`, `pandas`, `joblib`) so lazy imports in `backend/app/routers/ml.py` preserve fast API startup.
- **How to Run / Verify:**
  ```bash
  uv run python -c "import ml; print(ml.__doc__)"
  ```

---

## ml/fuel_anomaly.py

- **Path & Layer:** `ml/fuel_anomaly.py` — Unsupervised + peer-residual fuel anomaly detection pipeline (Machine Learning Model 1).
- **Purpose:** Trains a `StandardScaler` + `IsolationForest` anomaly detector with a directional excess-fuel-burn gate strictly on historical refuels (`<= 2026-07-31`), benchmarks it against a robust MAD residual z-score baseline on the future holdout (`>= 2026-08-01`), generates severity/explanations, and saves model + evaluation artifacts.
- **Key Symbols / Endpoints / Objects:**
  - Constants: `ARTIFACTS_DIR`, `TRAIN_END = date(2026, 7, 31)`, `TEST_START = date(2026, 8, 1)`, `FEATURE_COLS` (6 features: `eff_ratio_to_rated`, `eff_vs_veh_rolling5`, `cost_per_km_vs_peer`, `fuel_per_100km_ratio`, `distance_since_last_km`, `vehicle_age_yrs`).
  - `@dataclass FuelAnomalyResult` — holds `model_metrics`, `baseline_metrics`, `feature_importance`, `scored_df`, and train/test date bounds.
  - `build_fuel_features(fuel_df, vehicles_df)` — sorts chronologically per vehicle and computes strictly causal trailing 5-refuel median (`s.shift(1).rolling(5, min_periods=1).median()`) plus efficiency ratios.
  - `_eval_binary(y_true, scores, preds)` — computes `pr_auc`, `roc_auc`, `precision`, `recall`, `f1`, and `precision_at_50`.
  - `train_and_score_fuel_anomalies(fuel_df, vehicles_df, save_artifacts=True) -> FuelAnomalyResult` — fits peer MAD medians, `StandardScaler`, and `IsolationForest(n_estimators=200, contamination=0.04, max_samples=2048, random_state=42)` strictly on `train_mask`, calibrates `train_threshold` at the 97.8th percentile of train directional score, flags anomalies (`directional_score >= train_threshold` AND `eff_ratio_to_rated < 0.80`), classifies severity (`critical` if `>= 30%` below rated or `>= 28%` drop vs rolling-5; else `warning` or `normal`), and writes `fuel_anomaly_model.joblib` & `fuel_anomaly_eval.json`.
- **Inputs / Outputs / Env Vars:**
  - Inputs: `fuel_df`, `vehicles_df` DataFrames.
  - Outputs: `FuelAnomalyResult`, `ml/artifacts/fuel_anomaly_model.joblib`, `ml/artifacts/fuel_anomaly_eval.json`.
- **Dependencies:** `json`, `dataclasses`, `datetime`, `pathlib`, `joblib`, `numpy`, `pandas`, `scikit-learn` (`IsolationForest`, `StandardScaler`, metrics).
- **Invariants & Gotchas:**
  - **Zero Feature/Distribution Leakage:** `is_injected_anomaly` is NEVER included in `FEATURE_COLS` (used only for `y_test` evaluation); peer-class medians/MAD, `StandardScaler`, `IsolationForest`, and the 97.8th-percentile decision threshold are all fitted exclusively on `refuel_date <= 2026-07-31`; rolling vehicle baselines use `.shift(1)`.
  - **Directional Excess-Burn Gate:** Prevents abnormally *efficient* trips from triggering false-positive fuel waste alerts (`eff_ratio_to_rated < 0.86` boost and `< 0.80` anomaly gate).
- **How to Run / Verify:**
  ```bash
  uv run python -m ml.score_and_persist --from-csv
  uv run pytest backend/tests/test_ml_leakage_and_metrics.py -k test_fuel_anomaly -v
  ```

---

## ml/maintenance_risk.py

- **Path & Layer:** `ml/maintenance_risk.py` — 30-day preventive maintenance risk classifier (Machine Learning Model 2).
- **Purpose:** Builds point-in-time weekly vehicle snapshots, trains a `HistGradientBoostingClassifier` to predict unplanned repairs within `(t, t + 30 days]` using a strict 30-day embargo temporal split, benchmarks against a mileage/days heuristic baseline, computes holdout permutation importance, and scores all 80 vehicles as of `2026-11-30`.
- **Key Symbols / Endpoints / Objects:**
  - Constants: `ARTIFACTS_DIR`, `TRAIN_START = date(2025, 7, 1)`, `TRAIN_END = date(2026, 6, 30)`, Embargo `2026-07-01..2026-07-31`, `TEST_START = date(2026, 8, 1)`, `TEST_END = date(2026, 10, 31)`, `LATEST_SCORE_DATE = date(2026, 11, 30)`.
  - `FEATURE_COLS` (11 features): `vehicle_age_yrs`, `odometer_at_snapshot_km`, `days_since_service`, `km_since_service`, `prior_unplanned_180d`, `prior_downtime_hrs_180d`, `recent_30d_km`, `recent_30d_deliveries`, `recent_30d_fuel_drop_pct`, `recent_30d_breakdown_alerts`, `is_heavy_or_medium`.
  - `@dataclass MaintenanceRiskResult` — holds `model_metrics`, `baseline_metrics`, `feature_importance`, `latest_scores_df`, and date windows.
  - `build_vehicle_snapshots(...)` — generates strictly causal point-in-time features (`<= as_of`) and forward 30-day target `target_unplanned_30d` (`(as_of, as_of + 30d]`).
  - `_eval_classifier(y_true, probs, threshold)` — computes `pr_auc`, `roc_auc`, `precision`, `recall`, `f1`, `precision_at_top15pct`, and `brier_score`.
  - `_explain_vehicle_risk(row, prob)` — maps probability to `HIGH` (`>= 0.50`), `MEDIUM` (`>= 0.25`), or `LOW` (`< 0.25`), top 3 factor explanations, and actionable workshop guidance.
  - `train_and_score_maintenance_risk(...) -> MaintenanceRiskResult` — evaluates heuristic baseline (`(km_since/15000)*0.6 + (days_since/100)*0.4`, `threshold=0.60`), fits `HistGradientBoostingClassifier(max_iter=180, learning_rate=0.045, max_depth=4, min_samples_leaf=25, l2_regularization=1.5, random_state=42)` with gentle class weight `min(4.0, (1 - pos_rate) / pos_rate * 0.5)`, evaluates at `threshold=0.42`, runs 10-repeat `permutation_importance` (`average_precision`), scores `LATEST_SCORE_DATE`, and writes `maintenance_risk_model.joblib` & `maintenance_risk_eval.json`.
- **Inputs / Outputs / Env Vars:**
  - Inputs: `vehicles_df`, `deliveries_df`, `fuel_df`, `maint_df`.
  - Outputs: `MaintenanceRiskResult`, `ml/artifacts/maintenance_risk_model.joblib`, `ml/artifacts/maintenance_risk_eval.json`.
- **Dependencies:** `json`, `dataclasses`, `datetime`, `pathlib`, `joblib`, `numpy`, `pandas`, `scikit-learn` (`HistGradientBoostingClassifier`, `permutation_importance`, classification & calibration metrics).
- **Invariants & Gotchas:**
  - **Strict 30-Day Embargo Gap:** Because the target peeks 30 days ahead (`(t, t + 30d]`), training ends `2026-06-30` (labels observe through `2026-07-30`), `2026-07-01..2026-07-31` is quarantined as an embargo, and testing begins `2026-08-01` (observing through `2026-11-30`), eliminating label horizon overlap leakage.
  - **Point-in-Time Odometer Reconstruction:** Reconstructs historical `odometer_at_snapshot_km` from `base_odo + cum_km` (`order_date <= as_of`) rather than using final `vehicles.odometer_km` (which would leak future mileage).
- **How to Run / Verify:**
  ```bash
  uv run python -m ml.score_and_persist --from-csv
  uv run pytest backend/tests/test_ml_leakage_and_metrics.py -k test_maintenance_risk -v
  ```

---

## ml/score_and_persist.py

- **Path & Layer:** `ml/score_and_persist.py` — Unified ML training, evaluation & PostgreSQL persistence runner (Machine Learning Orchestration Layer).
- **Purpose:** Orchestrates end-to-end execution of both ML models in either live PostgreSQL mode (reads `ops.*`, writes `ml/artifacts/*`, atomically refreshes `ml.*` tables) or offline CSV mode (`--from-csv`).
- **Key Symbols / Endpoints / Objects:**
  - Constants: `ROOT_DIR`, `CSV_DIR` (`data_pipeline/generated_raw`), `DEFAULT_DB_URL`.
  - `load_frames_from_csv()` — reads `vehicles.csv`, `deliveries.csv`, `fuel_records.csv`, `maintenance_records.csv`.
  - `load_frames_from_db(conn)` — queries `ops.vehicles`, `ops.deliveries`, `ops.fuel_records`, `ops.maintenance_records`.
  - `persist_to_db(conn, fuel_res, maint_res) -> dict[str, str]` — executes `TRUNCATE TABLE ml.fuel_anomalies, ml.maintenance_risk, ml.model_runs CASCADE;`, inserts `v1.0.0` metadata rows into `ml.model_runs`, bulk-inserts scored records via `cur.executemany()`, commits, and returns `{"fuel_run_id", "maintenance_run_id"}`.
  - `run_ml_pipeline(from_csv: bool = False, db_url: str | None = None) -> dict` — callable programmatically (used by `POST /api/ml/rescore` in `backend/app/routers/ml.py`).
  - `main()` — CLI parser accepting `--from-csv` and printing JSON summary metrics.
- **Inputs / Outputs / Env Vars:**
  - CLI flags: `--from-csv` (optional; defaults to live DB mode).
  - Env vars: `DATABASE_URL` from `.env` (defaults to `localhost:55432`).
  - Writes: `ml.model_runs`, `ml.fuel_anomalies`, `ml.maintenance_risk` (in DB mode) + `ml/artifacts/*` (in both modes).
- **Dependencies:** `argparse`, `json`, `os`, `pathlib`, `pandas`, `psycopg`, `python-dotenv`, `ml.fuel_anomaly.train_and_score_fuel_anomalies`, `ml.maintenance_risk.train_and_score_maintenance_risk`.
- **Invariants & Gotchas:**
  - `persist_to_db` truncates prior `ml.*` rows before inserting the new run so dashboards and AI tools always read a clean single latest run without duplicate alerts.
  - Invoked lazily by `POST /api/ml/rescore` (`admin` / `ops_manager` only) via `http://localhost:8410/api/ml/rescore`.
- **How to Run / Verify:**
  ```bash
  # Live DB mode (persists to localhost:55432 ml.* and writes ml/artifacts/*)
  uv run python -m ml.score_and_persist
  # Offline CSV mode (requires data_pipeline/generated_raw/*.csv)
  uv run python -m ml.score_and_persist --from-csv
  ```

---

## ml/artifacts/fuel_anomaly_eval.json

- **Path & Layer:** `ml/artifacts/fuel_anomaly_eval.json` — Persisted offline evaluation report for Model 1 (Machine Learning Artifact Layer).
- **Purpose:** Stores the exact temporal split windows, baseline vs. Isolation Forest holdout metrics, normalized feature importance, and scored/flagged counts generated by `ml/fuel_anomaly.py` (870 bytes).
- **Key Symbols / Endpoints / Objects:**
  - `model_name`: `"fuel_anomaly_detector"`
  - `algorithm`: `"IsolationForest + Peer Residual Directionality"`
  - `train_window`: `["2025-06-01", "2026-07-31"]` | `test_window`: `["2026-08-01", "2026-11-30"]`
  - `baseline_metrics`: `pr_auc=1.0`, `roc_auc=1.0`, `precision=0.8023`, `recall=1.0`, `f1=0.8903`, `precision_at_50=1.0`
  - `model_metrics`: `pr_auc=1.0`, `roc_auc=1.0`, `precision=0.9452`, `recall=1.0`, `f1=0.9718`, `precision_at_50=1.0`
  - `feature_importance`: `fuel_per_100km_ratio (0.2485)`, `cost_per_km_vs_peer (0.2440)`, `eff_ratio_to_rated (0.2428)`, `eff_vs_veh_rolling5 (0.1679)`, `vehicle_age_yrs (0.0847)`, `distance_since_last_km (0.0120)`
  - Volume: `total_scored = 9877`, `total_flagged_anomalies = 235`
- **Inputs / Outputs / Env Vars:** Written by `train_and_score_fuel_anomalies(..., save_artifacts=True)`; read by `backend/tests/test_ml_leakage_and_metrics.py`.
- **Dependencies:** Generated alongside `ml/artifacts/fuel_anomaly_model.joblib`.
- **Invariants & Gotchas:** Must satisfy `train_window[1] < test_window[0]`, `pr_auc >= 0.85`, and `precision_at_50 >= 0.85` to pass CI.
- **How to Run / Verify:**
  ```bash
  uv run pytest backend/tests/test_ml_leakage_and_metrics.py -k test_fuel_anomaly -v
  ```

---

## ml/artifacts/fuel_anomaly_model.joblib

- **Path & Layer:** `ml/artifacts/fuel_anomaly_model.joblib` — Serialized Fuel Anomaly model bundle (Machine Learning Artifact Layer).
- **Purpose:** Persists the fitted scikit-learn `StandardScaler`, `IsolationForest` (200 trees), training-split `peer_stats` DataFrame, calibrated decision `threshold`, and `feature_cols` list for reproducible scoring (~9.50 MB binary joblib file).
- **Key Symbols / Endpoints / Objects:**
  - Serialized Python `dict` keys: `"scaler"`, `"model"`, `"peer_stats"`, `"threshold"`, `"feature_cols"`.
- **Inputs / Outputs / Env Vars:** Produced by `ml/fuel_anomaly.py` (`joblib.dump`); overwritten whenever `ml/score_and_persist.py` or `POST /api/ml/rescore` executes.
- **Dependencies:** `joblib`, `scikit-learn`, `pandas`, `numpy` (version-matched to `pyproject.toml`).
- **Invariants & Gotchas:** Binary artifact tied to the installed `scikit-learn` minor version; always regenerate via `uv run python -m ml.score_and_persist` after upgrading `scikit-learn`.
- **How to Run / Verify:**
  ```bash
  uv run python -c "import joblib; b=joblib.load('ml/artifacts/fuel_anomaly_model.joblib'); print(sorted(b.keys()), round(b['threshold'], 4), b['feature_cols'])"
  ```

---

## ml/artifacts/maintenance_risk_eval.json

- **Path & Layer:** `ml/artifacts/maintenance_risk_eval.json` — Persisted offline evaluation report for Model 2 (Machine Learning Artifact Layer).
- **Purpose:** Records the 30-day embargo split windows, train/test positive rates, heuristic baseline vs. `HistGradientBoostingClassifier` holdout metrics, permutation feature importance, and latest fleet risk-tier counts (1,326 bytes).
- **Key Symbols / Endpoints / Objects:**
  - `model_name`: `"maintenance_risk_classifier"`
  - `algorithm`: `"HistGradientBoostingClassifier (30-Day Embargo Temporal Split)"`
  - Windows: `train_window = ["2025-07-01", "2026-06-30"]`, `embargo_gap = ["2026-07-01", "2026-07-31"]`, `test_window = ["2026-08-01", "2026-10-31"]`
  - Positive rates: `train_positive_rate = 0.1156`, `test_positive_rate = 0.1212`
  - `baseline_metrics`: `pr_auc=0.1751`, `roc_auc=0.6193`, `precision=0.1429`, `recall=0.0079`, `f1=0.015`, `precision_at_top15pct=0.1538`, `brier_score=0.1308`
  - `model_metrics`: `pr_auc=0.4033` (+0.2282 lift), `roc_auc=0.7557` (+0.1364 lift), `precision=0.3`, `recall=0.5238`, `f1=0.3815`, `precision_at_top15pct=0.3333`, `brier_score=0.119`
  - Top `feature_importance`: `vehicle_age_yrs (0.3329)`, `odometer_at_snapshot_km (0.2789)`, `days_since_service (0.1759)`, `recent_30d_fuel_drop_pct (0.0685)`, `prior_unplanned_180d (0.0624)`
  - `latest_risk_distribution` (80 vehicles as of `2026-11-30`): `LOW: 45`, `MEDIUM: 20`, `HIGH: 15`
- **Inputs / Outputs / Env Vars:** Written by `train_and_score_maintenance_risk(..., save_artifacts=True)`; validated by `backend/tests/test_ml_leakage_and_metrics.py`.
- **Dependencies:** Generated alongside `ml/artifacts/maintenance_risk_model.joblib`.
- **Invariants & Gotchas:** CI asserts strict embargo ordering (`train_window[1] < embargo_gap[0]` and `embargo_gap[1] < test_window[0]`) plus `pr_auc > baseline + 0.10` and `roc_auc > baseline + 0.05`.
- **How to Run / Verify:**
  ```bash
  uv run pytest backend/tests/test_ml_leakage_and_metrics.py -k test_maintenance_risk -v
  ```

---

## ml/artifacts/maintenance_risk_model.joblib

- **Path & Layer:** `ml/artifacts/maintenance_risk_model.joblib` — Serialized Preventive Maintenance Risk model bundle (Machine Learning Artifact Layer).
- **Purpose:** Persists the trained `HistGradientBoostingClassifier` and its ordered 11-feature list for reproducible 30-day breakdown probability scoring (~257 KB binary joblib file).
- **Key Symbols / Endpoints / Objects:**
  - Serialized Python `dict` keys: `"model"` (`HistGradientBoostingClassifier`), `"feature_cols"` (11 ordered feature names).
- **Inputs / Outputs / Env Vars:** Produced by `ml/maintenance_risk.py` (`joblib.dump`); overwritten on each `ml/score_and_persist.py` or `POST /api/ml/rescore` execution.
- **Dependencies:** `joblib`, `scikit-learn` (version-matched to `pyproject.toml`).
- **Invariants & Gotchas:** Input feature matrices passed to `bundle["model"].predict_proba(...)` must preserve the exact column ordering in `bundle["feature_cols"]`; regenerate after `scikit-learn` upgrades.
- **How to Run / Verify:**
  ```bash
  uv run python -c "import joblib; b=joblib.load('ml/artifacts/maintenance_risk_model.joblib'); print(type(b['model']).__name__, len(b['feature_cols']), b['feature_cols'])"
  ```
