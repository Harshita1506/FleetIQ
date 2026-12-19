# Study Guide 01 — SQL Schemas, Analytical Playbook & Data Pipeline

> **Navigation:** [Study Hub Home](./README.md) | **01 SQL & Data Pipeline** | [02 ML Models](./02_ml_models_and_evaluation.md) | [03 Backend & AI](./03_backend_rbac_and_ai.md) | [04 Frontend UI](./04_frontend_and_geospatial_ui.md) | [05 BI, Infra & Config](./05_bi_infra_and_config.md)

This study guide covers **every file** in `data_pipeline/` and `sql/` (19 core files + the 12 deterministic CSV snapshots in `data_pipeline/generated_raw/`). Together, they form the geospatial foundation, synthetic forward-causal simulator, bulk PostgreSQL `COPY` ETL loader, 4-schema PostGIS database design, Kimball star schema warehouse, and 17-statement analytical SQL playbook.

---

## End-to-End Data & Schema Pipeline

```mermaid
flowchart LR
    GEO["data_pipeline/geo/india_hubs_zones.json (real_geo_india_v1)"] --> GEN["data_pipeline/generate_data.py (seed=42, 18-Month Causal Sim)"]
    GEN -->|"Optional CSV Snapshot"| CSV["data_pipeline/generated_raw/*.csv (12 Tables)"]
    GEN -->|"In-Memory DataFrames"| ETL["data_pipeline/etl_load.py"]

    DDL["sql/schema/01..05_*.sql (DDL Bootstrap)"] --> ETL
    ETL -->|"COPY FROM STDIN (64 KiB chunks)"| OPS["ops.* (12 3NF Tables + PostGIS GiST)"]
    ETL -->|"CALL analytics.refresh_star_schema()"| ANA["analytics.* (6 Dims + 4 Facts)"]
    ETL -->|"bcrypt ON CONFLICT DO NOTHING"| APP["app.users (3 Seeded RBAC Demo Accounts)"]

    OPS --> VAL["data_pipeline/validate_data.py (Row Floors, ST_Contains, Scenario & RO Isolation)"]
    ANA --> VAL
    ANA --> PB["sql/queries/01..06_*.sql + run_playbook.py (17 Queries + EXPLAIN ANALYZE)"]
```

---

## Part A — Data Pipeline (`data_pipeline/`)

### 1. `data_pipeline/__init__.py`

- **Basic Functionality (What it does):** Marks `data_pipeline/` as an importable Python package with a single module docstring (`"FleetIQ Real-Geo Hybrid Synthetic Data Pipeline."`).
- **Key Concepts to Study:**
  - **Side-Effect-Free Package Initializers:** Keeping `__init__.py` free of database connections, file I/O, or heavy `pandas`/`numpy` imports ensures that importing any submodule (`python -m data_pipeline.etl_load`) stays fast, predictable, and safe during Docker image builds or test collection.
- **What Is Done in the Code:** Contains only the package docstring; exports no runtime symbols.
- **How It Connects to the Rest of FleetIQ:** Enables module-style CLI invocations (`python -m data_pipeline.generate_data`, `python -m data_pipeline.etl_load`, `python -m data_pipeline.validate_data`) and clean imports inside `backend/Dockerfile`.

---

### 2. `data_pipeline/geo/india_hubs_zones.json`

- **Basic Functionality (What it does):** Provides real-world WGS84 (`EPSG:4326`) geographic coordinates, RTO registration prefixes, congestion indices, zone centroids, and closed polygon boundaries for **24 operational zones across 6 Indian metro hubs** (Bengaluru, Mumbai, Delhi NCR, Hyderabad, Chennai, Pune).
- **Key Concepts to Study:**
  - **WGS84 / SRID 4326 (`[longitude, latitude]`):** Standard GPS coordinate reference system used by PostGIS and GeoJSON (RFC 7946). Note that GeoJSON and WKT `POINT(lon lat)` put **longitude first**, whereas human speech and Leaflet often think `(lat, lon)`.
  - **Closed Linear Rings (OGC Simple Features):** A valid GIS polygon must close explicitly (`first_vertex == last_vertex`, so a rectangle has 5 coordinate pairs). Unclosed rings fail PostGIS `ST_IsValid()`.
  - **Data Provenance Separation:** All geographic records seeded from this file are tagged `data_source = "real_geo_india_v1"`, separating real Indian geography from synthetic operational transactions (`synthetic_calibrated_v1`).
- **What Is Done in the Code:**
  - `metadata`: Declares `source = "real_geo_india_v1"` and `crs = "EPSG:4326"`.
  - `hubs`: Array of 6 metro hubs (`Bengaluru/KA01`, `Mumbai/MH01`, `Delhi NCR/DL01`, `Hyderabad/TS09`, `Chennai/TN01`, `Pune/MH12`), each containing 4 typed zones (`urban_core`, `suburban`, `industrial`, `airport_corridor`) with `base_congestion_idx` (`1.15`–`2.05`), `center`, and 5-vertex `polygon`.
- **How It Connects to the Rest of FleetIQ:** Read exclusively by `data_pipeline/generate_data.py` via `GEO_FILE`. Ultimately powers PostGIS `ops.zones` polygons, `ops.locations` points, `ops.routes` corridors, and the Leaflet choropleth map on `/routes`.

---

### 3. `data_pipeline/generate_data.py`

- **Basic Functionality (What it does):** Deterministically (`SEED = 42`) simulates **18 complete calendar months** (`2025-06-01` to `2026-11-30`, 548 days) of Indian commercial fleet operations forward in time, generating 12 linked relational `pandas.DataFrame` tables (and optional CSV snapshots) with zero ML leakage.
- **Key Concepts to Study:**
  - **Forward-Causal Time Simulation (Zero Leakage):** Vehicle `degradation_factor` evolves strictly day-by-day forward in time. Efficiency drops precede unplanned breakdowns, so downstream ML models learn true physical precursors rather than synthetic look-ahead artifacts.
  - **Haversine Distance vs. PostGIS Ellipsoidal Distance:** Uses spherical `haversine_km()` during simulation to estimate inter-stop route lengths, while PostgreSQL later computes exact WGS84 ellipsoidal lengths via `ST_Length(path_geom::geography)`.
  - **Spatial Containment Invariant:** `sample_point_in_box()` insets sampled facility coordinates by 12% of bounding-box width/height so every point falls strictly inside its parent zone polygon (`ST_Contains = TRUE` for 100% of locations).
  - **Embedded Diagnostic Scenarios:** Intentionally injects realistic, reproducible business events—most notably the **November 2026 monsoon + congestion + aging-fleet shock** in Mumbai (`BOM-SUB`, `BOM-CORE`), Chennai (`MAA-IND`, `MAA-SUB`), and Bengaluru (`BLR-EAST`), plus periodic `fuel_pilferage` events on 5 vehicles (`vehicles_df.iloc[::16]`).
- **What Is Done in the Code:**
  - Geometry helpers: `haversine_km()`, `polygon_wkt()`, `point_wkt()`, `linestring_wkt()`, and `sample_point_in_box()`.
  - `@dataclass GeneratedDataset`: Typed container holding all 12 DataFrames (`zones`, `locations`, `vehicles`, `drivers`, `customers`, `routes`, `route_stops`, `deliveries`, `delivery_events`, `fuel_records`, `maintenance_records`, `operating_costs`).
  - `generate_all(seed=42)`: Builds master entities (24 zones, 126 locations, 80 vehicles including EV vans, 120 drivers, 96 customers, 36 routes, 108 route stops), then loops day-by-day over 548 days generating ~49,249 deliveries, ~147,734 lifecycle events, 9,877 fuel logs, 522 maintenance records, and 540 monthly operating cost rows.
  - `save_csv_snapshot(ds, out_dir)`: Writes all 12 DataFrames to `data_pipeline/generated_raw/`.
- **How It Connects to the Rest of FleetIQ:** Imported by `data_pipeline/etl_load.py` to populate PostgreSQL `ops.*`, and optionally run standalone (`python -m data_pipeline.generate_data`) to refresh CSVs for offline ML benchmarking (`python -m ml.score_and_persist --from-csv`).

---

### 4. `data_pipeline/etl_load.py`

- **Basic Functionality (What it does):** Bootstraps all 4 PostgreSQL schemas from `sql/schema/*.sql`, idempotently truncates and bulk-loads all 12 `ops.*` tables via `COPY FROM STDIN`, resets serial sequences, refreshes `analytics.*`, and seeds the 3 RBAC demo users into `app.users`.
- **Key Concepts to Study:**
  - **PostgreSQL `COPY FROM STDIN` Streaming:** Row-by-row `INSERT` of ~200,000+ rows is slow due to per-row round-trips and WAL overhead. Streaming CSV buffers in 64 KiB chunks through `psycopg`'s `cur.copy()` loads the entire 18-month warehouse in seconds.
  - **FK-Ordered Loading & Sequence Synchronization:** Tables must be loaded in parent-before-child order (`LOAD_ORDER`: `zones -> locations -> vehicles/drivers/customers -> routes -> route_stops -> deliveries -> delivery_events/fuel_records/maintenance_records/operating_costs`). After loading explicit IDs, `setval(pg_get_serial_sequence(...), MAX(pk))` ensures future auto-generated IDs never collide.
  - **Pandas Nullable Integer Trap:** When a DataFrame column contains both integers and `NaN` (e.g., `actual_duration_mins` for failed/pending deliveries), pandas upcasts it to `float64` (`"12.0"`), which causes PostgreSQL `COPY` into an `INTEGER` column to fail. Casting to pandas nullable `Int64` fixes this cleanly.
  - **Idempotent Ops Reload vs. Non-Destructive Auth Seeding:** `ops.*` is truncated (`RESTART IDENTITY CASCADE`) on every run for clean reproducibility, while `app.users` uses `ON CONFLICT (email) DO NOTHING` so custom accounts survive ETL reruns.
- **What Is Done in the Code:**
  - `apply_schema(conn)`: Executes `sorted(SCHEMA_DIR.glob("*.sql"))` in order (`01_` through `05_`).
  - `copy_dataframe(conn, table, columns, df)`: Converts nullable int columns (`actual_duration_mins`, `vehicle_id`, `zone_id`) to `Int64`, serializes CSV (`na_rep=""`), and streams 64 KiB chunks into `COPY {table} ({cols}) FROM STDIN WITH (FORMAT CSV)`. Notice generated columns (`km_per_unit`, `cost_per_km_inr` on `ops.fuel_records`) are deliberately omitted from `LOAD_ORDER`.
  - `reset_sequences(conn)` & `seed_demo_users(conn)` (hashing `Admin@123`, `Ops@123`, `Analyst@123` with `bcrypt`).
  - `run_etl(db_url=None, dataset=None)`: Orchestrates all 5 steps and calls `SELECT * FROM analytics.refresh_star_schema()`.
- **How It Connects to the Rest of FleetIQ:** The primary database initialization entrypoint for local dev (`localhost:55432`), Docker Compose, and cloud Neon PostGIS deployments.

---

### 5. `data_pipeline/validate_data.py`

- **Basic Functionality (What it does):** Runs an automated 5-suite data quality, PostGIS geometry, causal scenario, provenance, and security isolation check against a live PostgreSQL database, exiting with status code `1` on any failure.
- **Key Concepts to Study:**
  - **Data Quality Gates (Row Floors & Spatial Assertions):** Verifies not just that tables exist, but that PostGIS polygons are topologically valid (`ST_IsValid`) and 100% of facilities lie inside their assigned zone (`ST_Contains`).
  - **Security Isolation Verification (Negative Testing):** Explicitly connects as `fleetiq_readonly` (`READONLY_DATABASE_URL`) and asserts that `SELECT COUNT(*) FROM app.users` raises `psycopg.errors.InsufficientPrivilege`, proving DB-level isolation independent of Python code.
- **What Is Done in the Code:**
  - `validate_database()` checks:
    1. Row-count floors across 14 tables (`ops.zones >= 24`, `ops.deliveries >= 45,000`, `ops.delivery_events >= 130,000`, `analytics.fact_deliveries >= 45,000`, `analytics.fact_daily_fleet_kpis >= 3,000`, `app.users >= 3`).
    2. Zero invalid PostGIS polygons and zero out-of-polygon locations.
    3. Embedded scenarios: Nov 2026 vs Oct 2026 OTD delta `<= -3.0 pp`; fuel anomaly injection rate between `1.5%` and `8.0%`.
    4. Zero null/empty `data_source` rows in `ops.deliveries`.
    5. `fleetiq_readonly` reads `analytics.fact_deliveries` successfully and is denied `app.users`.
- **How It Connects to the Rest of FleetIQ:** Run immediately after `data_pipeline.etl_load` as the QA gate before ML training, SQL playbook execution, or backend verification.

---

### 6. `data_pipeline/generated_raw/*.csv` (12 Snapshot Files)

- **Basic Functionality (What it does):** Persisted deterministic CSV snapshots (`zones.csv`, `locations.csv`, `vehicles.csv`, `drivers.csv`, `customers.csv`, `routes.csv`, `route_stops.csv`, `deliveries.csv`, `delivery_events.csv`, `fuel_records.csv`, `maintenance_records.csv`, `operating_costs.csv`) mirroring the 12 `ops.*` tables.
- **Key Concepts to Study:**
  - **Decoupled Offline ML Reproducibility:** Having deterministic CSV snapshots lets `ml/score_and_persist.py --from-csv` train and evaluate both ML models without requiring a live PostgreSQL instance (ideal for CI pipelines and rapid model experimentation).
- **What Is Done in the Code:** Written by `save_csv_snapshot()` in `generate_data.py` with UTF-8 encoding and WKT geometry strings (`SRID=4326;POINT(...)`, `POLYGON(...)`, `LINESTRING(...)`).
- **How It Connects to the Rest of FleetIQ:** Consumed by `ml/score_and_persist.py --from-csv` (`vehicles.csv`, `deliveries.csv`, `fuel_records.csv`, `maintenance_records.csv`).

---

## Part B — PostgreSQL / PostGIS Schemas & ERD (`sql/schema/`, `sql/erd/`)

```mermaid
flowchart TD
    S1["01_extensions_schemas_roles.sql (postgis, pgcrypto, pg_trgm, 4 schemas, fleetiq_readonly)"] --> S2["02_ops_schema.sql (12 3NF OLTP + PostGIS Tables)"]
    S2 --> S3["03_analytics_star_schema.sql (6 Dims, 4 Facts, refresh_star_schema)"]
    S2 --> S4["04_ml_and_app_schema.sql (3 ml.* Tables + 5 app.* Tables)"]
    S3 --> S5["05_indexes_and_grants.sql (24 Indexes + Least-Privilege Grants)"]
    S4 --> S5
```

### 7. `sql/schema/01_extensions_schemas_roles.sql`

- **Basic Functionality (What it does):** Enables PostgreSQL extensions (`postgis`, `pgcrypto`, `pg_trgm`), creates the 4 schemas (`ops`, `analytics`, `ml`, `app`), and provisions the hardened `fleetiq_readonly` database role.
- **Key Concepts to Study:**
  - **PostgreSQL Extensions:** `postgis` adds spatial types/functions (`GEOMETRY`, `GEOGRAPHY`, `ST_Contains`, `ST_Length`, `ST_Area`, `ST_AsGeoJSON`); `pgcrypto` provides `gen_random_uuid()`; `pg_trgm` accelerates `ILIKE` trigram search.
  - **Defense-in-Depth DB Roles:** Configuring `ALTER ROLE fleetiq_readonly SET default_transaction_read_only = on` and `SET statement_timeout = '5s'` enforces read-only safety and DoS protection at the PostgreSQL engine level, even if application code were bypassed.
  - **Managed Cloud Compatibility:** Wrapping `CREATE ROLE` / `ALTER ROLE` in a `DO $$ ... EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE ... END $$;` block allows the exact same DDL file to run on local Docker Postgres and non-superuser cloud databases (Neon).
- **What Is Done in the Code:** Executes `CREATE EXTENSION IF NOT EXISTS`, `CREATE SCHEMA IF NOT EXISTS` for all 4 schemas, and idempotently creates/configures `fleetiq_readonly`.
- **How It Connects to the Rest of FleetIQ:** Mounted into `/docker-entrypoint-initdb.d:ro` by `docker-compose.yml` and applied first by `data_pipeline/etl_load.py`.

---

### 8. `sql/schema/02_ops_schema.sql`

- **Basic Functionality (What it does):** Defines FleetIQ's 12 normalized 3NF operational tables in `ops.*` with foreign keys, domain `CHECK` constraints, PostGIS spatial columns (`SRID 4326`), stored generated columns, and `data_source` provenance tags.
- **Key Concepts to Study:**
  - **3NF Normalization vs. Star Schema:** `ops.*` eliminates update anomalies by normalizing `zones`, `locations`, `vehicles`, `drivers`, `customers`, `routes`, and `route_stops` separately from high-volume transaction tables (`deliveries`, `delivery_events`, `fuel_records`, `maintenance_records`, `operating_costs`).
  - **`GEOMETRY` vs. `GEOGRAPHY` in PostGIS:** `GEOMETRY(Polygon, 4326)` and `GEOMETRY(LineString, 4326)` are fast for planar indexing and `ST_AsGeoJSON()`, while `GEOGRAPHY(Point, 4326)` computes true meters on the WGS84 ellipsoid natively.
  - **Stored Generated Columns (`GENERATED ALWAYS AS (...) STORED`):** `ops.fuel_records.km_per_unit` and `cost_per_km_inr` are computed and persisted automatically by PostgreSQL on insert, guaranteeing mathematical consistency across every consumer.
  - **Cross-Column Data Integrity:** `CHECK (promised_delivery_at >= dispatched_at)` and `CHECK (status <> 'completed' OR actual_delivery_at IS NOT NULL)` enforce business invariants inside the database engine.
- **What Is Done in the Code:** Creates all 12 tables with India geographic bounding checks (`latitude BETWEEN 6 AND 38`, `longitude BETWEEN 68 AND 98`), enum `CHECK` constraints (e.g., `license_tier IN ('LMV', 'HMV', 'EV_CERT')`), and `ON DELETE CASCADE` on child tables (`ops.route_stops`, `ops.delivery_events`).
- **How It Connects to the Rest of FleetIQ:** Loaded by `data_pipeline/etl_load.py`, read by `analytics.refresh_star_schema()`, queried by `ml/score_and_persist.py`, and joined by FastAPI operational routers (`/api/deliveries`, `/api/routes`, `/api/vehicles`, `/api/customers`).

---

### 9. `sql/schema/03_analytics_star_schema.sql`

- **Basic Functionality (What it does):** Creates a Kimball-style dimensional star schema (`6 dimensions` + `4 fact tables`) in `analytics.*` along with the atomic PL/pgSQL refresh function `analytics.refresh_star_schema()`.
- **Key Concepts to Study:**
  - **Kimball Star Schema Design:** Denormalizes frequently joined attributes (like `hub_city`, `is_completed`, `is_failed`, `is_on_time`, `distance_variance_km`, `gross_margin_inr`) onto fact tables so Power BI DAX measures, FastAPI KPIs, and AI tools run fast with minimal joins.
  - **Conformed Date Dimension (`dim_date`):** Uses integer surrogate keys (`YYYYMMDD`), `year_month`, and India-specific seasons (`Winter`, `Summer`, `Monsoon`, `Festive`) to unify delivery, fuel, and maintenance facts along a single calendar axis.
  - **Pre-Aggregated Grain (`fact_daily_fleet_kpis`):** Composite PK `(kpi_date, hub_city)` pre-joins daily deliveries, fuel spend, maintenance downtime, and active vehicle counts—powering sub-10ms daily utilization charts without scanning 50k+ rows.
  - **Transactional Atomic Refresh:** `TRUNCATE ... CASCADE` + `INSERT` inside a single PostgreSQL transaction means concurrent readers never observe half-loaded tables (MVCC snapshot isolation).
- **What Is Done in the Code:**
  - Dimensions: `dim_date`, `dim_zone`, `dim_vehicle`, `dim_driver`, `dim_route`, `dim_customer`.
  - Facts: `fact_deliveries`, `fact_fuel`, `fact_maintenance`, `fact_daily_fleet_kpis`.
  - Function `analytics.refresh_star_schema() RETURNS TABLE(table_name TEXT, row_count BIGINT)` dynamically builds `dim_date` from `LEAST`/`GREATEST` operational dates, reloads all 10 tables, and returns row-count telemetry.
- **How It Connects to the Rest of FleetIQ:** Refreshed by `data_pipeline/etl_load.py` and `POST /api/admin/refresh-analytics`. Primary data source for Power BI Desktop (`bi/`), FastAPI analytics routers, SQL Playbook, and LangGraph tools.

---

### 10. `sql/schema/04_ml_and_app_schema.sql`

- **Basic Functionality (What it does):** Creates 3 versioned ML persistence tables in `ml.*` (`model_runs`, `fuel_anomalies`, `maintenance_risk`) and 5 security, chat, and governance tables in `app.*` (`users`, `refresh_tokens`, `ai_sessions`, `ai_messages`, `ai_audit_logs`).
- **Key Concepts to Study:**
  - **SQL-Persisted ML Predictions:** Writing scored predictions (`ml.fuel_anomalies`, `ml.maintenance_risk`) and JSONB evaluation metadata (`ml.model_runs`) into PostgreSQL lets REST APIs, Power BI, and AI agents join ML outputs with operational tables in a single SQL query—no real-time inference latency on page load.
  - **Audit Trail Preservation (`ON DELETE SET NULL`):** `app.ai_audit_logs` uses `ON DELETE SET NULL` for `user_id` and `session_id` so deleting a user or chat thread never destroys compliance audit logs, whereas `app.ai_messages` uses `ON DELETE CASCADE` for clean session deletion.
  - **Hashed Refresh Token Storage:** `app.refresh_tokens` stores only `token_hash` (SHA-256 hex), `expires_at`, and `revoked_at` to support single-use token rotation and instant logout revocation.
- **What Is Done in the Code:** Defines UUID primary keys via `gen_random_uuid()`, JSONB columns for `baseline_metrics`, `model_metrics`, `feature_importance`, `top_risk_factors`, `structured_payload`, and `tools_called`, plus `TEXT[]` arrays for `agents_invoked` and `sql_executed`.
- **How It Connects to the Rest of FleetIQ:** `ml.*` is populated by `ml/score_and_persist.py` and read by `backend/app/routers/ml.py`, `vehicles.py`, `fleet.py`, and `agents/tools.py`. `app.*` is accessed exclusively via `_app_pool` by `auth.py`, `ai.py`, `admin.py`, and `security.py`.

---

### 11. `sql/schema/05_indexes_and_grants.sql`

- **Basic Functionality (What it does):** Creates **24 production indexes** (5 PostGIS GiST spatial indexes, 10 `ops.*` B-tree/composite/partial indexes, 4 `analytics.*` indexes, 5 `ml.*`/`app.*` indexes) and applies least-privilege `fleetiq_readonly` grants.
- **Key Concepts to Study:**
  - **PostGIS GiST (Generalized Search Tree) Indexes:** Standard B-trees cannot index 2D spatial bounding boxes. GiST indexes on `boundary_geom`, `centroid_geog`, `geog`, `path_geom`, and `event_geog` accelerate `ST_Contains` and `ST_DWithin` queries.
  - **Partial Indexes:** `idx_deliveries_delayed_partial ON ops.deliveries (order_date, destination_zone_id) WHERE is_on_time IS FALSE OR status = 'failed'` indexes only the ~10–15% non-on-time rows, keeping root-cause scans tiny and fast.
  - **Composite Index Column Order:** `idx_delivery_events_delivery_ts (delivery_id, event_timestamp)` matches `PARTITION BY delivery_id ORDER BY event_timestamp` in `LEAD()` bottleneck queries, avoiding expensive sort operations.
  - **Default Privileges for Future Tables:** `ALTER DEFAULT PRIVILEGES IN SCHEMA ops, analytics, ml GRANT SELECT TO fleetiq_readonly` ensures future schema migrations stay readable by AI tools while `REVOKE ALL ON SCHEMA app` keeps credentials unreachable.
- **What Is Done in the Code:** Uses `CREATE INDEX IF NOT EXISTS` for idempotency and wraps `REVOKE`/`GRANT` statements in a `DO $$ ... EXCEPTION WHEN insufficient_privilege` block.
- **How It Connects to the Rest of FleetIQ:** Directly benchmarked by `sql/queries/06_explain_analyze_index_benchmarks.sql` and verified by `data_pipeline/validate_data.py`.

---

### 12. `sql/erd/erd.md`

- **Basic Functionality (What it does):** Documents the architectural rationale behind FleetIQ's 4-schema design and renders two Mermaid `erDiagram` charts covering the 12-table `ops.*` OLTP schema and the 10-table `analytics.*` star schema.
- **Key Concepts to Study:**
  - **OLTP vs. OLAP Modeling Trade-Offs:** Explains why transactional integrity belongs in 3NF (`ops.*`) while BI slicing belongs in a star schema (`analytics.*`), why ML outputs live in `ml.*`, and why `app.*` is isolated from AI SQL execution.
- **What Is Done in the Code:** Contains Section 1 ("Why 4 Schemas?") and two full Mermaid `erDiagram` definitions showing PK/FK/UK keys, cardinalities, and PostGIS spatial columns.
- **How It Connects to the Rest of FleetIQ:** Mirrors `02_ops_schema.sql` and `03_analytics_star_schema.sql` as a visual reference for developers and interviewers.

---

## Part C — Analytical SQL Playbook (`sql/queries/`)

### 13. `sql/queries/README.md`

- **Basic Functionality (What it does):** Serves as the quick-reference index for the 6 analytical SQL playbook files (`01_` through `06_`), mapping each file to its business questions, PostgreSQL/PostGIS techniques, and execution runner.
- **Key Concepts to Study:** Organizing SQL analytics into domain-scoped, runnable playbook scripts with automated verification (`run_playbook.py`) ensures queries never bit-rot as schemas evolve.
- **What Is Done in the Code:** Markdown catalog table and CLI instructions for `run_playbook.py`.
- **How It Connects to the Rest of FleetIQ:** Indexes all sibling `.sql` files in `sql/queries/`.

---

### 14. `sql/queries/01_fleet_kpi_and_mom_trends.sql`

- **Basic Functionality (What it does):** Contains 3 executive KPI queries: monthly fleet scorecard with MoM deltas and cumulative revenue (`Q1.1`), 7-day rolling moving average OTD & delay per hub (`Q1.2`), and latest-vs-prior month hub OTD variance (`Q1.3`).
- **Key Concepts to Study:**
  - **Window Functions & Frame Clauses:** Uses `LAG()` for Month-over-Month percentage-point (pp) deltas, `ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW` for cumulative revenue, and `ROWS BETWEEN 6 PRECEDING AND CURRENT ROW` for 7-day rolling averages.
  - **Conditional Aggregation (`COUNT(*) FILTER (WHERE ...)`):** Cleaner and more idiomatic PostgreSQL syntax than `SUM(CASE WHEN ... THEN 1 ELSE 0 END)`.
  - **Safe Division (`NULLIF(..., 0)`):** Prevents divide-by-zero errors on sparse periods.
- **What Is Done in the Code:** Queries `analytics.fact_deliveries`, `analytics.dim_date`, and `analytics.fact_daily_fleet_kpis`; `Q1.3` surfaces the flagship November 2026 OTD drop across Mumbai, Chennai, and Bengaluru.
- **How It Connects to the Rest of FleetIQ:** Forms the SQL blueprint behind `backend/app/routers/fleet.py` (`/overview`, `/monthly-trends`) and `backend/app/agents/tools.py` (`get_delivery_performance_evidence`).

---

### 15. `sql/queries/02_route_geospatial_and_delay_diagnostics.sql`

- **Basic Functionality (What it does):** Runs 3 geospatial and lifecycle queries: planned-vs-actual route detour efficiency using PostGIS geodesic lengths (`Q2.1`), delayed-delivery density per square kilometer of zone polygon area (`Q2.2`), and lifecycle event transition latency (`Q2.3`).
- **Key Concepts to Study:**
  - **Ellipsoidal PostGIS Measurements:** Casting `GEOMETRY` to `::geography` (`ST_Length(r.path_geom::geography) / 1000.0` and `ST_Area(z.boundary_geom::geography) / 1000000.0`) computes true kilometers and square kilometers instead of planar degrees.
  - **Ordered-Set Aggregates (`MODE()`, `PERCENTILE_CONT`):** `MODE() WITHIN GROUP (ORDER BY delay_reason)` finds the single most frequent delay driver per zone; `PERCENTILE_CONT(0.90)` computes P90 stage-transition latency.
  - **Event-Sequence Analysis (`LEAD()`):** Partitions `ops.delivery_events` by `delivery_id` ordered by timestamp to measure exact minutes elapsed between consecutive lifecycle stages (`dispatched -> in_transit -> traffic_hold -> delivered`).
- **What Is Done in the Code:** Queries `ops.routes`, `ops.deliveries`, `ops.zones`, and `ops.delivery_events`, ranking worst corridors with `DENSE_RANK()`.
- **How It Connects to the Rest of FleetIQ:** Directly mirrored in `backend/app/routers/routes.py` (`/performance`, `/zones-geojson`, `/event-bottlenecks`) and `agents/tools.py` (`get_route_intelligence_evidence`).

---

### 16. `sql/queries/03_vehicle_health_fuel_and_downtime.sql`

- **Basic Functionality (What it does):** Provides 3 fleet-health queries: correlated peer-class fuel cost outlier detection (`Q3.1`), a gap-free 30-day fleet utilization/downtime calendar via recursive CTE (`Q3.2`), and an unplanned maintenance cost & downtime leaderboard (`Q3.3`).
- **Key Concepts to Study:**
  - **Correlated Subqueries for Peer Benchmarking:** `Q3.1` flags vehicles whose `avg_cost_per_km_inr` exceeds `1.12x` the average of peers sharing the exact same `vehicle_type` and `fuel_type`.
  - **Recursive CTE Date Spines (`WITH RECURSIVE`):** `Q3.2` generates a continuous 30-day calendar spine so zero-activity days are never silently dropped when computing daily utilization %.
- **What Is Done in the Code:** Reads `ops.vehicles`, `ops.fuel_records`, `ops.deliveries`, and `ops.maintenance_records`, excluding `'retired'` assets from active fleet capacity.
- **How It Connects to the Rest of FleetIQ:** Powers the peer-benchmark logic in `backend/app/routers/vehicles.py` (`/{vehicle_id}`) and daily utilization math in `fleet.py`.

---

### 17. `sql/queries/04_driver_cohorts_and_rankings.sql`

- **Basic Functionality (What it does):** Ranks Top-3 and Bottom-3 drivers per hub with fleet-wide quartiles (`Q4.1`) and analyzes delivery quality, failure rates, and SLA penalty exposure across 4 experience tenure cohorts (`Q4.2`).
- **Key Concepts to Study:**
  - **Ranking Window Functions (`ROW_NUMBER`, `RANK`, `NTILE(4)`):** Contrasts tie-breaking `ROW_NUMBER()` (for strict Top-3/Bottom-3 per hub), tie-preserving `RANK()` (fleet-wide rank), and equal-bucket `NTILE(4)` performance quartiles.
  - **Statistical Sample-Size Guard (`HAVING COUNT(...) >= 50`):** Prevents low-volume drivers from skewing Top-3/Bottom-3 leaderboards.
- **What Is Done in the Code:** Joins `analytics.dim_driver` and `analytics.fact_deliveries`, bucketing tenure into `<3 yrs`, `3-7 yrs`, `7-11 yrs`, and `11+ yrs`.
- **How It Connects to the Rest of FleetIQ:** Directly implemented in `backend/app/routers/fleet.py` (`GET /api/drivers/analytics`).

---

### 18. `sql/queries/05_financial_profitability_and_failure_impact.sql`

- **Basic Functionality (What it does):** Reconciles multi-grain hub P&L (`Q5.1`), attributes INR financial losses by failure/delay root cause (`Q5.2`), and measures customer account tier (`enterprise`/`mid_market`/`smb`) & industry SLA exposure (`Q5.3`).
- **Key Concepts to Study:**
  - **Preventing the Multi-Grain Fan-Out Trap:** Joining `fact_deliveries`, `fact_fuel`, `fact_maintenance`, and `ops.operating_costs` directly on `hub_city` would create a Cartesian product multiplying sums by thousands. Pre-aggregating each grain in its own CTE before joining eliminates fan-out completely.
  - **Double-Counting Prevention:** `fixed_fin` explicitly excludes `WHERE cost_category <> 'sla_penalties'` because delivery-level `penalty_cost_inr` is already summed from `fact_deliveries`, and `fuel_spend_inr` is reported as a benchmark rather than added onto `direct_cost_inr` (which already includes estimated trip fuel).
- **What Is Done in the Code:** Computes `full_cost_per_delivery_inr`, `cost_per_successful_delivery_inr`, `contribution_margin_pct`, and `penalty_pct_of_revenue`.
- **How It Connects to the Rest of FleetIQ:** Blueprint for `backend/app/routers/financials.py` (`/summary`), `customers.py` (`/analytics`), and `agents/tools.py` (`get_financial_impact_evidence`).

---

### 19. `sql/queries/06_explain_analyze_index_benchmarks.sql`

- **Basic Functionality (What it does):** Executes `EXPLAIN (ANALYZE, BUFFERS)` on 3 representative queries to verify PostgreSQL query plans and index usage for partial, composite B-tree, and PostGIS GiST indexes.
- **Key Concepts to Study:**
  - **Reading `EXPLAIN (ANALYZE, BUFFERS)`:** Distinguishes `Seq Scan` vs `Index Scan` / `Bitmap Index Scan`, inspects shared buffer hits/reads, and demonstrates why the PostgreSQL cost-based planner may validly choose a `Seq Scan` on tiny tables (like 24-row `ops.zones`) while leveraging indexes on large tables (`ops.deliveries`, `ops.delivery_events`).
- **What Is Done in the Code:** Benchmarks (1) `idx_deliveries_delayed_partial` on Nov 2026 delayed/failed orders, (2) `idx_delivery_events_delivery_ts` on a delivery slice, and (3) `ST_DWithin(z.centroid_geog, l.geog, 5000)` spatial proximity join in Mumbai.
- **How It Connects to the Rest of FleetIQ:** Validates the index design from `sql/schema/05_indexes_and_grants.sql` and is executed automatically by `run_playbook.py`.

---

### 20. `sql/queries/run_playbook.py`

- **Basic Functionality (What it does):** Automated Python runner that discovers all `sql/queries/*.sql` files, splits them into individual statements, executes all 17 statements against PostgreSQL, and prints row counts, execution latency in milliseconds, and top `EXPLAIN` plan lines.
- **Key Concepts to Study:** Treating analytical SQL as executable, testable code guarantees that schema changes never silently break documented business queries.
- **What Is Done in the Code:**
  - `split_statements(sql_text)`: Splits on `;` and strips comment-only blocks.
  - `main()`: Connects via `.env` `DATABASE_URL` (default `localhost:55432`), runs every statement in `sorted(QUERIES_DIR.glob("*.sql"))`, times each query with `time.perf_counter()`, and prints a summary report.
- **How It Connects to the Rest of FleetIQ:** Run via `.venv\Scripts\python.exe sql\queries\run_playbook.py` during verification workflows.
