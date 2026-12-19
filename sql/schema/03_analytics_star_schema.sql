-- ============================================================================
-- FleetIQ Database Initialization — Step 03: Analytical Star Schema (analytics.*)
-- Designed for Power BI Desktop DirectQuery/Import & FastAPI BI Endpoints
-- ============================================================================

-- Dimensions
CREATE TABLE IF NOT EXISTS analytics.dim_date (
    date_key        INTEGER PRIMARY KEY, -- YYYYMMDD
    full_date       DATE NOT NULL UNIQUE,
    year            SMALLINT NOT NULL,
    quarter         SMALLINT NOT NULL,
    month_num       SMALLINT NOT NULL,
    month_name      VARCHAR(12) NOT NULL,
    year_month      CHAR(7) NOT NULL,    -- YYYY-MM
    week_of_year    SMALLINT NOT NULL,
    day_of_week     SMALLINT NOT NULL,   -- 1=Mon .. 7=Sun
    day_name        VARCHAR(12) NOT NULL,
    is_weekend      BOOLEAN NOT NULL,
    season_india    VARCHAR(20) NOT NULL -- Winter, Summer, Monsoon, Post-Monsoon/Festive
);

CREATE TABLE IF NOT EXISTS analytics.dim_zone (
    zone_id             INTEGER PRIMARY KEY,
    zone_code           VARCHAR(24) NOT NULL,
    zone_name           VARCHAR(100) NOT NULL,
    hub_city            VARCHAR(50) NOT NULL,
    region              VARCHAR(30) NOT NULL,
    zone_type           VARCHAR(20) NOT NULL,
    base_congestion_idx NUMERIC(4,2) NOT NULL
);

CREATE TABLE IF NOT EXISTS analytics.dim_vehicle (
    vehicle_id          INTEGER PRIMARY KEY,
    registration_no     VARCHAR(24) NOT NULL,
    hub_city            VARCHAR(50) NOT NULL,
    vehicle_type        VARCHAR(30) NOT NULL,
    fuel_type           VARCHAR(20) NOT NULL,
    make_model          VARCHAR(80) NOT NULL,
    model_year          SMALLINT NOT NULL,
    payload_capacity_kg INTEGER NOT NULL,
    rated_km_per_unit   NUMERIC(6,2) NOT NULL,
    odometer_km         NUMERIC(12,2) NOT NULL,
    status              VARCHAR(24) NOT NULL
);

CREATE TABLE IF NOT EXISTS analytics.dim_driver (
    driver_id           INTEGER PRIMARY KEY,
    employee_code       VARCHAR(24) NOT NULL,
    full_name           VARCHAR(100) NOT NULL,
    hub_city            VARCHAR(50) NOT NULL,
    license_tier        VARCHAR(16) NOT NULL,
    experience_years    NUMERIC(4,1) NOT NULL,
    safety_rating       NUMERIC(3,2) NOT NULL,
    status              VARCHAR(20) NOT NULL
);

CREATE TABLE IF NOT EXISTS analytics.dim_route (
    route_id                INTEGER PRIMARY KEY,
    route_code              VARCHAR(32) NOT NULL,
    route_name              VARCHAR(140) NOT NULL,
    hub_city                VARCHAR(50) NOT NULL,
    destination_zone_id     INTEGER NOT NULL,
    route_category          VARCHAR(24) NOT NULL,
    planned_distance_km     NUMERIC(8,2) NOT NULL,
    planned_duration_mins   INTEGER NOT NULL,
    toll_cost_inr           NUMERIC(10,2) NOT NULL
);

CREATE TABLE IF NOT EXISTS analytics.dim_customer (
    customer_id         INTEGER PRIMARY KEY,
    customer_code       VARCHAR(24) NOT NULL,
    company_name        VARCHAR(140) NOT NULL,
    industry_segment    VARCHAR(40) NOT NULL,
    account_tier        VARCHAR(20) NOT NULL,
    sla_window_hours    NUMERIC(5,2) NOT NULL
);

-- Facts
CREATE TABLE IF NOT EXISTS analytics.fact_deliveries (
    delivery_id             BIGINT PRIMARY KEY,
    date_key                INTEGER NOT NULL REFERENCES analytics.dim_date(date_key),
    order_date              DATE NOT NULL,
    zone_id                 INTEGER NOT NULL REFERENCES analytics.dim_zone(zone_id),
    vehicle_id              INTEGER NOT NULL REFERENCES analytics.dim_vehicle(vehicle_id),
    driver_id               INTEGER NOT NULL REFERENCES analytics.dim_driver(driver_id),
    route_id                INTEGER NOT NULL REFERENCES analytics.dim_route(route_id),
    customer_id             INTEGER NOT NULL REFERENCES analytics.dim_customer(customer_id),
    hub_city                VARCHAR(50) NOT NULL,
    status                  VARCHAR(20) NOT NULL,
    is_completed            SMALLINT NOT NULL,
    is_failed               SMALLINT NOT NULL,
    is_on_time              SMALLINT NOT NULL,
    delay_minutes           NUMERIC(8,2) NOT NULL,
    planned_distance_km     NUMERIC(8,2) NOT NULL,
    actual_distance_km      NUMERIC(8,2),
    distance_variance_km    NUMERIC(8,2),
    distance_efficiency_pct NUMERIC(6,2),
    planned_duration_mins   INTEGER NOT NULL,
    actual_duration_mins    INTEGER,
    cargo_weight_kg         NUMERIC(8,2) NOT NULL,
    revenue_inr             NUMERIC(12,2) NOT NULL,
    direct_cost_inr         NUMERIC(12,2) NOT NULL,
    penalty_cost_inr        NUMERIC(10,2) NOT NULL,
    total_cost_inr          NUMERIC(12,2) NOT NULL,
    gross_margin_inr        NUMERIC(12,2) NOT NULL,
    delay_reason            VARCHAR(40),
    failure_reason          VARCHAR(40),
    weather_condition       VARCHAR(20) NOT NULL
);

CREATE TABLE IF NOT EXISTS analytics.fact_fuel (
    fuel_record_id          BIGINT PRIMARY KEY,
    date_key                INTEGER NOT NULL REFERENCES analytics.dim_date(date_key),
    refuel_date             DATE NOT NULL,
    vehicle_id              INTEGER NOT NULL REFERENCES analytics.dim_vehicle(vehicle_id),
    driver_id               INTEGER NOT NULL REFERENCES analytics.dim_driver(driver_id),
    zone_id                 INTEGER NOT NULL REFERENCES analytics.dim_zone(zone_id),
    hub_city                VARCHAR(50) NOT NULL,
    distance_km             NUMERIC(8,2) NOT NULL,
    fuel_units              NUMERIC(8,2) NOT NULL,
    unit_price_inr          NUMERIC(8,2) NOT NULL,
    total_cost_inr          NUMERIC(12,2) NOT NULL,
    km_per_unit             NUMERIC(7,3) NOT NULL,
    cost_per_km_inr         NUMERIC(8,3) NOT NULL,
    rated_km_per_unit       NUMERIC(6,2) NOT NULL,
    efficiency_vs_rated_pct NUMERIC(7,2) NOT NULL
);

CREATE TABLE IF NOT EXISTS analytics.fact_maintenance (
    maintenance_id          BIGINT PRIMARY KEY,
    date_key                INTEGER NOT NULL REFERENCES analytics.dim_date(date_key),
    service_date            DATE NOT NULL,
    vehicle_id              INTEGER NOT NULL REFERENCES analytics.dim_vehicle(vehicle_id),
    hub_city                VARCHAR(50) NOT NULL,
    maintenance_type        VARCHAR(20) NOT NULL,
    issue_category          VARCHAR(32) NOT NULL,
    severity                VARCHAR(16) NOT NULL,
    is_unplanned            SMALLINT NOT NULL,
    downtime_hours          NUMERIC(7,2) NOT NULL,
    repair_cost_inr         NUMERIC(12,2) NOT NULL
);

CREATE TABLE IF NOT EXISTS analytics.fact_daily_fleet_kpis (
    kpi_date                DATE NOT NULL,
    date_key                INTEGER NOT NULL REFERENCES analytics.dim_date(date_key),
    hub_city                VARCHAR(50) NOT NULL,
    total_deliveries        INTEGER NOT NULL,
    completed_deliveries    INTEGER NOT NULL,
    failed_deliveries       INTEGER NOT NULL,
    on_time_deliveries      INTEGER NOT NULL,
    otd_rate_pct            NUMERIC(6,2) NOT NULL,
    avg_delay_mins          NUMERIC(8,2) NOT NULL,
    total_distance_km       NUMERIC(12,2) NOT NULL,
    total_revenue_inr       NUMERIC(14,2) NOT NULL,
    total_direct_cost_inr   NUMERIC(14,2) NOT NULL,
    total_penalty_inr       NUMERIC(12,2) NOT NULL,
    fuel_cost_inr           NUMERIC(14,2) NOT NULL,
    maintenance_cost_inr    NUMERIC(14,2) NOT NULL,
    downtime_hours          NUMERIC(9,2) NOT NULL,
    active_vehicles         INTEGER NOT NULL,
    PRIMARY KEY (kpi_date, hub_city)
);

-- ============================================================================
-- Atomic Star Schema Refresh Function (callable from ETL or Admin/Ops API)
-- ============================================================================
CREATE OR REPLACE FUNCTION analytics.refresh_star_schema()
RETURNS TABLE(table_name TEXT, row_count BIGINT)
LANGUAGE plpgsql
AS $$
BEGIN
    TRUNCATE TABLE
        analytics.fact_daily_fleet_kpis,
        analytics.fact_maintenance,
        analytics.fact_fuel,
        analytics.fact_deliveries,
        analytics.dim_customer,
        analytics.dim_route,
        analytics.dim_driver,
        analytics.dim_vehicle,
        analytics.dim_zone,
        analytics.dim_date
    CASCADE;

    -- Populate dim_date across min/max operational dates
    WITH bounds AS (
        SELECT
            LEAST(
                COALESCE((SELECT MIN(order_date) FROM ops.deliveries), CURRENT_DATE - INTERVAL '540 days'),
                COALESCE((SELECT MIN(refuel_date) FROM ops.fuel_records), CURRENT_DATE - INTERVAL '540 days'),
                COALESCE((SELECT MIN(service_date) FROM ops.maintenance_records), CURRENT_DATE - INTERVAL '540 days')
            )::DATE AS min_d,
            GREATEST(
                COALESCE((SELECT MAX(order_date) FROM ops.deliveries), CURRENT_DATE),
                COALESCE((SELECT MAX(refuel_date) FROM ops.fuel_records), CURRENT_DATE),
                COALESCE((SELECT MAX(service_date) FROM ops.maintenance_records), CURRENT_DATE)
            )::DATE AS max_d
    ),
    series AS (
        SELECT generate_series(min_d, max_d, INTERVAL '1 day')::DATE AS d
        FROM bounds
    )
    INSERT INTO analytics.dim_date
    SELECT
        TO_CHAR(d, 'YYYYMMDD')::INTEGER AS date_key,
        d AS full_date,
        EXTRACT(YEAR FROM d)::SMALLINT,
        EXTRACT(QUARTER FROM d)::SMALLINT,
        EXTRACT(MONTH FROM d)::SMALLINT,
        TRIM(TO_CHAR(d, 'Month')),
        TO_CHAR(d, 'YYYY-MM'),
        EXTRACT(WEEK FROM d)::SMALLINT,
        EXTRACT(ISODOW FROM d)::SMALLINT,
        TRIM(TO_CHAR(d, 'Day')),
        EXTRACT(ISODOW FROM d) IN (6, 7),
        CASE
            WHEN EXTRACT(MONTH FROM d) IN (12, 1, 2) THEN 'Winter'
            WHEN EXTRACT(MONTH FROM d) IN (3, 4, 5) THEN 'Summer'
            WHEN EXTRACT(MONTH FROM d) IN (6, 7, 8, 9) THEN 'Monsoon'
            ELSE 'Festive'
        END
    FROM series;

    INSERT INTO analytics.dim_zone
    SELECT zone_id, zone_code, zone_name, hub_city, region, zone_type, base_congestion_idx
    FROM ops.zones;

    INSERT INTO analytics.dim_vehicle
    SELECT vehicle_id, registration_no, hub_city, vehicle_type, fuel_type, make_model,
           model_year, payload_capacity_kg, rated_km_per_unit, odometer_km, status
    FROM ops.vehicles;

    INSERT INTO analytics.dim_driver
    SELECT driver_id, employee_code, full_name, hub_city, license_tier,
           experience_years, safety_rating, status
    FROM ops.drivers;

    INSERT INTO analytics.dim_route
    SELECT route_id, route_code, route_name, hub_city, destination_zone_id,
           route_category, planned_distance_km, planned_duration_mins, toll_cost_inr
    FROM ops.routes;

    INSERT INTO analytics.dim_customer
    SELECT customer_id, customer_code, company_name, industry_segment, account_tier, sla_window_hours
    FROM ops.customers;

    INSERT INTO analytics.fact_deliveries
    SELECT
        d.delivery_id,
        TO_CHAR(d.order_date, 'YYYYMMDD')::INTEGER AS date_key,
        d.order_date,
        d.destination_zone_id,
        d.vehicle_id,
        d.driver_id,
        d.route_id,
        d.customer_id,
        z.hub_city,
        d.status,
        CASE WHEN d.status = 'completed' THEN 1 ELSE 0 END,
        CASE WHEN d.status = 'failed' THEN 1 ELSE 0 END,
        CASE WHEN d.is_on_time IS TRUE THEN 1 ELSE 0 END,
        d.delay_minutes,
        d.planned_distance_km,
        d.actual_distance_km,
        CASE WHEN d.actual_distance_km IS NOT NULL
             THEN ROUND(d.actual_distance_km - d.planned_distance_km, 2)
             ELSE NULL END,
        CASE WHEN d.actual_distance_km IS NOT NULL AND d.actual_distance_km > 0
             THEN ROUND((d.planned_distance_km / d.actual_distance_km) * 100.0, 2)
             ELSE NULL END,
        d.planned_duration_mins,
        d.actual_duration_mins,
        d.cargo_weight_kg,
        d.revenue_inr,
        d.direct_cost_inr,
        d.penalty_cost_inr,
        ROUND(d.direct_cost_inr + d.penalty_cost_inr, 2),
        ROUND(d.revenue_inr - (d.direct_cost_inr + d.penalty_cost_inr), 2),
        d.delay_reason,
        d.failure_reason,
        d.weather_condition
    FROM ops.deliveries d
    JOIN ops.zones z ON z.zone_id = d.destination_zone_id;

    INSERT INTO analytics.fact_fuel
    SELECT
        f.fuel_record_id,
        TO_CHAR(f.refuel_date, 'YYYYMMDD')::INTEGER,
        f.refuel_date,
        f.vehicle_id,
        f.driver_id,
        f.zone_id,
        v.hub_city,
        f.distance_since_last_km,
        f.fuel_units,
        f.unit_price_inr,
        f.total_cost_inr,
        f.km_per_unit,
        f.cost_per_km_inr,
        v.rated_km_per_unit,
        ROUND((f.km_per_unit / v.rated_km_per_unit) * 100.0, 2)
    FROM ops.fuel_records f
    JOIN ops.vehicles v ON v.vehicle_id = f.vehicle_id;

    INSERT INTO analytics.fact_maintenance
    SELECT
        m.maintenance_id,
        TO_CHAR(m.service_date, 'YYYYMMDD')::INTEGER,
        m.service_date,
        m.vehicle_id,
        v.hub_city,
        m.maintenance_type,
        m.issue_category,
        m.severity,
        CASE WHEN m.maintenance_type = 'unplanned_repair' THEN 1 ELSE 0 END,
        m.downtime_hours,
        m.repair_cost_inr
    FROM ops.maintenance_records m
    JOIN ops.vehicles v ON v.vehicle_id = m.vehicle_id;

    INSERT INTO analytics.fact_daily_fleet_kpis
    WITH del_agg AS (
        SELECT
            order_date AS kpi_date,
            date_key,
            hub_city,
            COUNT(*) AS total_deliveries,
            SUM(is_completed) AS completed_deliveries,
            SUM(is_failed) AS failed_deliveries,
            SUM(is_on_time) AS on_time_deliveries,
            ROUND(COALESCE(SUM(is_on_time)::NUMERIC / NULLIF(SUM(is_completed), 0) * 100.0, 0), 2) AS otd_rate_pct,
            ROUND(AVG(delay_minutes), 2) AS avg_delay_mins,
            ROUND(COALESCE(SUM(COALESCE(actual_distance_km, planned_distance_km)), 0), 2) AS total_distance_km,
            ROUND(SUM(revenue_inr), 2) AS total_revenue_inr,
            ROUND(SUM(direct_cost_inr), 2) AS total_direct_cost_inr,
            ROUND(SUM(penalty_cost_inr), 2) AS total_penalty_inr,
            COUNT(DISTINCT vehicle_id) AS active_vehicles
        FROM analytics.fact_deliveries
        GROUP BY order_date, date_key, hub_city
    ),
    fuel_agg AS (
        SELECT refuel_date AS kpi_date, hub_city, ROUND(SUM(total_cost_inr), 2) AS fuel_cost_inr
        FROM analytics.fact_fuel
        GROUP BY refuel_date, hub_city
    ),
    maint_agg AS (
        SELECT service_date AS kpi_date, hub_city,
               ROUND(SUM(repair_cost_inr), 2) AS maintenance_cost_inr,
               ROUND(SUM(downtime_hours), 2) AS downtime_hours
        FROM analytics.fact_maintenance
        GROUP BY service_date, hub_city
    )
    SELECT
        d.kpi_date,
        d.date_key,
        d.hub_city,
        d.total_deliveries,
        d.completed_deliveries,
        d.failed_deliveries,
        d.on_time_deliveries,
        d.otd_rate_pct,
        d.avg_delay_mins,
        d.total_distance_km,
        d.total_revenue_inr,
        d.total_direct_cost_inr,
        d.total_penalty_inr,
        COALESCE(f.fuel_cost_inr, 0),
        COALESCE(m.maintenance_cost_inr, 0),
        COALESCE(m.downtime_hours, 0),
        d.active_vehicles
    FROM del_agg d
    LEFT JOIN fuel_agg f ON f.kpi_date = d.kpi_date AND f.hub_city = d.hub_city
    LEFT JOIN maint_agg m ON m.kpi_date = d.kpi_date AND m.hub_city = d.hub_city;

    RETURN QUERY
    SELECT 'dim_date'::TEXT, COUNT(*) FROM analytics.dim_date
    UNION ALL SELECT 'fact_deliveries', COUNT(*) FROM analytics.fact_deliveries
    UNION ALL SELECT 'fact_fuel', COUNT(*) FROM analytics.fact_fuel
    UNION ALL SELECT 'fact_maintenance', COUNT(*) FROM analytics.fact_maintenance
    UNION ALL SELECT 'fact_daily_fleet_kpis', COUNT(*) FROM analytics.fact_daily_fleet_kpis;
END;
$$;
