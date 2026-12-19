-- ============================================================================
-- FleetIQ Database Initialization — Step 05: Performance Indexes & Security Grants
-- ============================================================================

-- 1. PostGIS Spatial GiST Indexes
CREATE INDEX IF NOT EXISTS idx_zones_boundary_gist
    ON ops.zones USING GIST (boundary_geom);
CREATE INDEX IF NOT EXISTS idx_zones_centroid_gist
    ON ops.zones USING GIST (centroid_geog);
CREATE INDEX IF NOT EXISTS idx_locations_geog_gist
    ON ops.locations USING GIST (geog);
CREATE INDEX IF NOT EXISTS idx_routes_path_gist
    ON ops.routes USING GIST (path_geom);
CREATE INDEX IF NOT EXISTS idx_delivery_events_geog_gist
    ON ops.delivery_events USING GIST (event_geog);

-- 2. Operational B-Tree, Composite & Partial Indexes
CREATE INDEX IF NOT EXISTS idx_deliveries_order_date_status
    ON ops.deliveries (order_date DESC, status);
CREATE INDEX IF NOT EXISTS idx_deliveries_zone_date
    ON ops.deliveries (destination_zone_id, order_date DESC);
CREATE INDEX IF NOT EXISTS idx_deliveries_route_date
    ON ops.deliveries (route_id, order_date DESC);
CREATE INDEX IF NOT EXISTS idx_deliveries_vehicle_date
    ON ops.deliveries (vehicle_id, order_date DESC);
CREATE INDEX IF NOT EXISTS idx_deliveries_driver_date
    ON ops.deliveries (driver_id, order_date DESC);
-- Partial index targeting delayed/failed deliveries for fast root-cause analytics
CREATE INDEX IF NOT EXISTS idx_deliveries_delayed_partial
    ON ops.deliveries (order_date DESC, destination_zone_id, delay_reason)
    WHERE is_on_time IS FALSE OR status = 'failed';

CREATE INDEX IF NOT EXISTS idx_delivery_events_delivery_ts
    ON ops.delivery_events (delivery_id, event_timestamp);
CREATE INDEX IF NOT EXISTS idx_fuel_vehicle_date
    ON ops.fuel_records (vehicle_id, refuel_date DESC);
CREATE INDEX IF NOT EXISTS idx_maintenance_vehicle_date
    ON ops.maintenance_records (vehicle_id, service_date DESC);
CREATE INDEX IF NOT EXISTS idx_operating_costs_month_hub
    ON ops.operating_costs (cost_month DESC, hub_city);

-- 3. Analytics Star Schema Indexes
CREATE INDEX IF NOT EXISTS idx_fact_del_date_hub
    ON analytics.fact_deliveries (date_key, hub_city);
CREATE INDEX IF NOT EXISTS idx_fact_del_route
    ON analytics.fact_deliveries (route_id, order_date DESC);
CREATE INDEX IF NOT EXISTS idx_fact_fuel_vehicle_date
    ON analytics.fact_fuel (vehicle_id, refuel_date DESC);
CREATE INDEX IF NOT EXISTS idx_fact_maint_vehicle_date
    ON analytics.fact_maintenance (vehicle_id, service_date DESC);

-- 4. ML & App Indexes
CREATE INDEX IF NOT EXISTS idx_ml_fuel_anom_vehicle_flag
    ON ml.fuel_anomalies (vehicle_id, is_anomaly, refuel_date DESC);
CREATE INDEX IF NOT EXISTS idx_ml_maint_risk_tier
    ON ml.maintenance_risk (as_of_date DESC, risk_tier, risk_probability DESC);
CREATE INDEX IF NOT EXISTS idx_ai_sessions_user_updated
    ON app.ai_sessions (user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_messages_session_created
    ON app.ai_messages (session_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_ai_audit_created
    ON app.ai_audit_logs (created_at DESC);

-- 5. Least-Privilege Grants for fleetiq_readonly (AI SQL Tool Isolation)
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'fleetiq_readonly') THEN
        REVOKE ALL ON SCHEMA public FROM fleetiq_readonly;
        REVOKE ALL ON SCHEMA app FROM fleetiq_readonly;
        REVOKE ALL ON ALL TABLES IN SCHEMA app FROM fleetiq_readonly;

        GRANT USAGE ON SCHEMA ops, analytics, ml TO fleetiq_readonly;
        GRANT SELECT ON ALL TABLES IN SCHEMA ops, analytics, ml TO fleetiq_readonly;

        ALTER DEFAULT PRIVILEGES IN SCHEMA ops GRANT SELECT ON TABLES TO fleetiq_readonly;
        ALTER DEFAULT PRIVILEGES IN SCHEMA analytics GRANT SELECT ON TABLES TO fleetiq_readonly;
        ALTER DEFAULT PRIVILEGES IN SCHEMA ml GRANT SELECT ON TABLES TO fleetiq_readonly;
    END IF;
EXCEPTION
    WHEN insufficient_privilege THEN
        RAISE NOTICE 'Skipping role grants (configure read-only grants in cloud DB console).';
END $$;
