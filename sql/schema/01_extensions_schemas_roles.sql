-- ============================================================================
-- FleetIQ Database Initialization — Step 01: Extensions, Schemas & Roles
-- Target: PostgreSQL 16 + PostGIS 3.4 (Local Docker & Neon PostGIS compatible)
-- ============================================================================

-- 1. Core Extensions
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- 2. Four-Schema Separation of Concerns
--    ops       : 3NF normalized operational tables + PostGIS geometry/geography
--    analytics : Dimensional star schema (dim_* and fact_*) for Power BI & BI APIs
--    ml        : Machine learning model runs, fuel anomalies & maintenance risk scores
--    app       : Application users, RBAC, refresh tokens, AI chat history & audit logs
CREATE SCHEMA IF NOT EXISTS ops;
CREATE SCHEMA IF NOT EXISTS analytics;
CREATE SCHEMA IF NOT EXISTS ml;
CREATE SCHEMA IF NOT EXISTS app;

-- 3. Dedicated Read-Only Role for LangGraph AI SQL Tool
--    Enforces defense-in-depth at the database engine level:
--      - Read-only SELECT access ONLY on ops, analytics, ml (NO access to app.*)
--      - Hard 5-second statement_timeout to prevent runaway analytical queries
--    Wrapped in an exception handler so managed DBs (e.g., Neon) without superuser
--    CREATE ROLE privileges do not fail schema bootstrap.
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'fleetiq_readonly') THEN
        CREATE ROLE fleetiq_readonly LOGIN PASSWORD 'fleetiq_readonly_dev_password';
    END IF;
    ALTER ROLE fleetiq_readonly SET statement_timeout = '5s';
    ALTER ROLE fleetiq_readonly SET default_transaction_read_only = on;
EXCEPTION
    WHEN insufficient_privilege THEN
        RAISE NOTICE 'Skipping role creation (insufficient_privilege — configure read-only role via cloud provider console).';
END $$;
