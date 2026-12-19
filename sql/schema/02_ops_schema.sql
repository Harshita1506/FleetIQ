-- ============================================================================
-- FleetIQ Database Initialization — Step 02: Operational 3NF Schema (ops.*)
-- 12 Linked Entities + PostGIS Spatial Columns + Data Provenance Tracking
-- Network: India Multi-Region (Bengaluru, Mumbai, Delhi NCR, Hyderabad, Chennai, Pune)
-- Currency: INR (₹) | Units: km, liters
-- ============================================================================

-- 1. Zones (Metro hubs & urban/suburban/industrial delivery zones with PostGIS polygons)
CREATE TABLE IF NOT EXISTS ops.zones (
    zone_id             SERIAL PRIMARY KEY,
    zone_code           VARCHAR(24) NOT NULL UNIQUE,
    zone_name           VARCHAR(100) NOT NULL,
    hub_city            VARCHAR(50) NOT NULL CHECK (hub_city IN (
                            'Bengaluru', 'Mumbai', 'Delhi NCR', 'Hyderabad', 'Chennai', 'Pune'
                        )),
    region              VARCHAR(30) NOT NULL CHECK (region IN ('South', 'West', 'North')),
    zone_type           VARCHAR(20) NOT NULL CHECK (zone_type IN ('urban_core', 'suburban', 'industrial', 'airport_corridor')),
    base_congestion_idx NUMERIC(4,2) NOT NULL CHECK (base_congestion_idx BETWEEN 0.50 AND 3.00),
    boundary_geom       GEOMETRY(Polygon, 4326) NOT NULL,
    centroid_geog       GEOGRAPHY(Point, 4326) NOT NULL,
    data_source         VARCHAR(64) NOT NULL DEFAULT 'real_geo_india_v1',
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Locations (Hubs, regional warehouses, customer drop points)
CREATE TABLE IF NOT EXISTS ops.locations (
    location_id         SERIAL PRIMARY KEY,
    location_code       VARCHAR(32) NOT NULL UNIQUE,
    location_name       VARCHAR(140) NOT NULL,
    location_type       VARCHAR(24) NOT NULL CHECK (location_type IN ('hub', 'warehouse', 'customer_site', 'fuel_station', 'service_center')),
    zone_id             INTEGER NOT NULL REFERENCES ops.zones(zone_id),
    city                VARCHAR(50) NOT NULL,
    state               VARCHAR(50) NOT NULL,
    pincode             VARCHAR(10),
    latitude            NUMERIC(9,6) NOT NULL CHECK (latitude BETWEEN 6.0 AND 38.0),
    longitude           NUMERIC(9,6) NOT NULL CHECK (longitude BETWEEN 68.0 AND 98.0),
    geog                GEOGRAPHY(Point, 4326) NOT NULL,
    data_source         VARCHAR(64) NOT NULL DEFAULT 'real_geo_india_v1',
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Vehicles (80 fleet assets across 6 Indian metro hubs)
CREATE TABLE IF NOT EXISTS ops.vehicles (
    vehicle_id          SERIAL PRIMARY KEY,
    registration_no     VARCHAR(24) NOT NULL UNIQUE,
    hub_city            VARCHAR(50) NOT NULL,
    home_zone_id        INTEGER NOT NULL REFERENCES ops.zones(zone_id),
    vehicle_type        VARCHAR(30) NOT NULL CHECK (vehicle_type IN ('cargo_van', 'light_truck', 'medium_truck', 'heavy_truck', 'ev_van')),
    fuel_type           VARCHAR(20) NOT NULL CHECK (fuel_type IN ('diesel', 'cng', 'electric')),
    make_model          VARCHAR(80) NOT NULL,
    model_year          SMALLINT NOT NULL CHECK (model_year BETWEEN 2015 AND 2026),
    payload_capacity_kg INTEGER NOT NULL CHECK (payload_capacity_kg > 0),
    rated_km_per_unit   NUMERIC(6,2) NOT NULL CHECK (rated_km_per_unit > 0), -- km/L or km/kWh
    odometer_km         NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (odometer_km >= 0),
    purchase_cost_inr   NUMERIC(14,2) NOT NULL CHECK (purchase_cost_inr > 0),
    status              VARCHAR(24) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'in_maintenance', 'retired')),
    commissioned_date   DATE NOT NULL,
    data_source         VARCHAR(64) NOT NULL DEFAULT 'synthetic_calibrated_v1',
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Drivers (120 fleet drivers)
CREATE TABLE IF NOT EXISTS ops.drivers (
    driver_id           SERIAL PRIMARY KEY,
    employee_code       VARCHAR(24) NOT NULL UNIQUE,
    full_name           VARCHAR(100) NOT NULL,
    hub_city            VARCHAR(50) NOT NULL,
    home_zone_id        INTEGER NOT NULL REFERENCES ops.zones(zone_id),
    license_tier        VARCHAR(16) NOT NULL CHECK (license_tier IN ('LMV', 'HMV', 'EV_CERT')),
    experience_years    NUMERIC(4,1) NOT NULL CHECK (experience_years >= 0),
    hire_date           DATE NOT NULL,
    monthly_salary_inr  NUMERIC(10,2) NOT NULL CHECK (monthly_salary_inr > 0),
    safety_rating       NUMERIC(3,2) NOT NULL CHECK (safety_rating BETWEEN 1.00 AND 5.00),
    status              VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'on_leave', 'inactive')),
    data_source         VARCHAR(64) NOT NULL DEFAULT 'synthetic_calibrated_v1',
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Customers (B2B enterprise, e-commerce, pharma, retail accounts)
CREATE TABLE IF NOT EXISTS ops.customers (
    customer_id         SERIAL PRIMARY KEY,
    customer_code       VARCHAR(24) NOT NULL UNIQUE,
    company_name        VARCHAR(140) NOT NULL,
    industry_segment    VARCHAR(40) NOT NULL CHECK (industry_segment IN (
                            'ecommerce', 'pharma', 'fmcg', 'automotive', 'electronics', 'industrial'
                        )),
    account_tier        VARCHAR(20) NOT NULL CHECK (account_tier IN ('enterprise', 'mid_market', 'smb')),
    sla_window_hours    NUMERIC(5,2) NOT NULL CHECK (sla_window_hours > 0),
    primary_location_id INTEGER NOT NULL REFERENCES ops.locations(location_id),
    contract_start_date DATE NOT NULL,
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    data_source         VARCHAR(64) NOT NULL DEFAULT 'synthetic_calibrated_v1',
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. Routes (Planned delivery corridors with PostGIS LineString paths)
CREATE TABLE IF NOT EXISTS ops.routes (
    route_id                SERIAL PRIMARY KEY,
    route_code              VARCHAR(32) NOT NULL UNIQUE,
    route_name              VARCHAR(140) NOT NULL,
    hub_city                VARCHAR(50) NOT NULL,
    origin_location_id      INTEGER NOT NULL REFERENCES ops.locations(location_id),
    destination_zone_id     INTEGER NOT NULL REFERENCES ops.zones(zone_id),
    route_category          VARCHAR(24) NOT NULL CHECK (route_category IN ('last_mile', 'inter_zone', 'express_corridor', 'industrial_linehaul')),
    planned_distance_km     NUMERIC(8,2) NOT NULL CHECK (planned_distance_km > 0),
    planned_duration_mins   INTEGER NOT NULL CHECK (planned_duration_mins > 0),
    toll_cost_inr           NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (toll_cost_inr >= 0),
    path_geom               GEOMETRY(LineString, 4326) NOT NULL,
    data_source             VARCHAR(64) NOT NULL DEFAULT 'real_geo_india_v1',
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. Route Stops (Ordered stop waypoints along each route)
CREATE TABLE IF NOT EXISTS ops.route_stops (
    route_stop_id           SERIAL PRIMARY KEY,
    route_id                INTEGER NOT NULL REFERENCES ops.routes(route_id) ON DELETE CASCADE,
    stop_sequence           SMALLINT NOT NULL CHECK (stop_sequence >= 1),
    location_id             INTEGER NOT NULL REFERENCES ops.locations(location_id),
    planned_offset_mins     INTEGER NOT NULL CHECK (planned_offset_mins >= 0),
    planned_dwell_mins      INTEGER NOT NULL DEFAULT 12 CHECK (planned_dwell_mins >= 0),
    UNIQUE (route_id, stop_sequence)
);

-- 8. Deliveries (~50,000 operational delivery orders over 18 months)
CREATE TABLE IF NOT EXISTS ops.deliveries (
    delivery_id             BIGSERIAL PRIMARY KEY,
    tracking_no             VARCHAR(32) NOT NULL UNIQUE,
    customer_id             INTEGER NOT NULL REFERENCES ops.customers(customer_id),
    route_id                INTEGER NOT NULL REFERENCES ops.routes(route_id),
    vehicle_id              INTEGER NOT NULL REFERENCES ops.vehicles(vehicle_id),
    driver_id               INTEGER NOT NULL REFERENCES ops.drivers(driver_id),
    origin_location_id      INTEGER NOT NULL REFERENCES ops.locations(location_id),
    destination_location_id INTEGER NOT NULL REFERENCES ops.locations(location_id),
    destination_zone_id     INTEGER NOT NULL REFERENCES ops.zones(zone_id),
    order_date              DATE NOT NULL,
    dispatched_at           TIMESTAMPTZ NOT NULL,
    promised_delivery_at    TIMESTAMPTZ NOT NULL,
    actual_delivery_at      TIMESTAMPTZ,
    status                  VARCHAR(20) NOT NULL CHECK (status IN ('completed', 'failed', 'pending')),
    is_on_time              BOOLEAN,
    delay_minutes           NUMERIC(8,2) NOT NULL DEFAULT 0,
    planned_distance_km     NUMERIC(8,2) NOT NULL CHECK (planned_distance_km > 0),
    actual_distance_km      NUMERIC(8,2) CHECK (actual_distance_km IS NULL OR actual_distance_km > 0),
    planned_duration_mins   INTEGER NOT NULL CHECK (planned_duration_mins > 0),
    actual_duration_mins    INTEGER CHECK (actual_duration_mins IS NULL OR actual_duration_mins > 0),
    cargo_weight_kg         NUMERIC(8,2) NOT NULL CHECK (cargo_weight_kg > 0),
    revenue_inr             NUMERIC(12,2) NOT NULL CHECK (revenue_inr >= 0),
    direct_cost_inr         NUMERIC(12,2) NOT NULL CHECK (direct_cost_inr >= 0),
    penalty_cost_inr        NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (penalty_cost_inr >= 0),
    delay_reason            VARCHAR(40) CHECK (delay_reason IS NULL OR delay_reason IN (
                                'traffic_congestion', 'monsoon_weather', 'vehicle_breakdown',
                                'hub_bottleneck', 'customer_unavailable', 'route_detour'
                            )),
    failure_reason          VARCHAR(40) CHECK (failure_reason IS NULL OR failure_reason IN (
                                'customer_unavailable', 'address_issue', 'vehicle_breakdown',
                                'damaged_goods', 'severe_weather'
                            )),
    weather_condition       VARCHAR(20) NOT NULL DEFAULT 'clear' CHECK (weather_condition IN ('clear', 'rain', 'heavy_monsoon', 'heatwave', 'fog')),
    data_source             VARCHAR(64) NOT NULL DEFAULT 'synthetic_calibrated_v1',
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (promised_delivery_at >= dispatched_at),
    CHECK (status <> 'completed' OR actual_delivery_at IS NOT NULL)
);

-- 9. Delivery Events (~160,000 fine-grained milestone & GPS events)
CREATE TABLE IF NOT EXISTS ops.delivery_events (
    event_id                BIGSERIAL PRIMARY KEY,
    delivery_id             BIGINT NOT NULL REFERENCES ops.deliveries(delivery_id) ON DELETE CASCADE,
    event_type              VARCHAR(24) NOT NULL CHECK (event_type IN (
                                'dispatched', 'hub_departed', 'in_transit', 'traffic_hold',
                                'breakdown_alert', 'attempted', 'delivered', 'failed'
                            )),
    event_timestamp         TIMESTAMPTZ NOT NULL,
    event_geog              GEOGRAPHY(Point, 4326),
    delay_delta_mins        NUMERIC(7,2) NOT NULL DEFAULT 0,
    notes                   TEXT,
    data_source             VARCHAR(64) NOT NULL DEFAULT 'synthetic_calibrated_v1'
);

-- 10. Fuel Records (~15,000 refueling/charging logs with efficiency metrics)
CREATE TABLE IF NOT EXISTS ops.fuel_records (
    fuel_record_id          BIGSERIAL PRIMARY KEY,
    vehicle_id              INTEGER NOT NULL REFERENCES ops.vehicles(vehicle_id),
    driver_id               INTEGER NOT NULL REFERENCES ops.drivers(driver_id),
    zone_id                 INTEGER NOT NULL REFERENCES ops.zones(zone_id),
    refuel_timestamp        TIMESTAMPTZ NOT NULL,
    refuel_date             DATE NOT NULL,
    odometer_km             NUMERIC(12,2) NOT NULL CHECK (odometer_km >= 0),
    distance_since_last_km  NUMERIC(8,2) NOT NULL CHECK (distance_since_last_km > 0),
    fuel_units              NUMERIC(8,2) NOT NULL CHECK (fuel_units > 0), -- liters or kWh
    unit_price_inr          NUMERIC(8,2) NOT NULL CHECK (unit_price_inr > 0),
    total_cost_inr          NUMERIC(12,2) NOT NULL CHECK (total_cost_inr > 0),
    km_per_unit             NUMERIC(7,3) GENERATED ALWAYS AS (ROUND(distance_since_last_km / fuel_units, 3)) STORED,
    cost_per_km_inr         NUMERIC(8,3) GENERATED ALWAYS AS (ROUND(total_cost_inr / distance_since_last_km, 3)) STORED,
    is_injected_anomaly     BOOLEAN NOT NULL DEFAULT FALSE, -- Ground-truth flag strictly for ML eval (never used as feature!)
    anomaly_pattern         VARCHAR(32),                    -- e.g., 'fuel_pilferage', 'engine_degradation'
    data_source             VARCHAR(64) NOT NULL DEFAULT 'synthetic_calibrated_v1'
);

-- 11. Maintenance Records (~1,500 preventive & unplanned service events)
CREATE TABLE IF NOT EXISTS ops.maintenance_records (
    maintenance_id          BIGSERIAL PRIMARY KEY,
    vehicle_id              INTEGER NOT NULL REFERENCES ops.vehicles(vehicle_id),
    service_date            DATE NOT NULL,
    completed_date          DATE,
    maintenance_type        VARCHAR(20) NOT NULL CHECK (maintenance_type IN ('preventive', 'unplanned_repair', 'inspection', 'tire_battery')),
    issue_category          VARCHAR(32) NOT NULL CHECK (issue_category IN (
                                'scheduled_service', 'engine_fuel_system', 'brake_suspension',
                                'electrical_battery', 'transmission', 'tires_alignment', 'cooling_system'
                            )),
    severity                VARCHAR(16) NOT NULL CHECK (severity IN ('low', 'medium', 'high', 'critical')),
    odometer_at_service_km  NUMERIC(12,2) NOT NULL CHECK (odometer_at_service_km >= 0),
    downtime_hours          NUMERIC(7,2) NOT NULL CHECK (downtime_hours >= 0),
    repair_cost_inr         NUMERIC(12,2) NOT NULL CHECK (repair_cost_inr >= 0),
    service_center_name     VARCHAR(100) NOT NULL,
    notes                   TEXT,
    data_source             VARCHAR(64) NOT NULL DEFAULT 'synthetic_calibrated_v1'
);

-- 12. Operating Costs (Monthly hub/vehicle fixed & indirect costs in INR)
CREATE TABLE IF NOT EXISTS ops.operating_costs (
    cost_id                 BIGSERIAL PRIMARY KEY,
    cost_month              DATE NOT NULL, -- Always first day of month (YYYY-MM-01)
    hub_city                VARCHAR(50) NOT NULL,
    zone_id                 INTEGER REFERENCES ops.zones(zone_id),
    vehicle_id              INTEGER REFERENCES ops.vehicles(vehicle_id),
    cost_category           VARCHAR(32) NOT NULL CHECK (cost_category IN (
                                'driver_wages', 'vehicle_lease_depreciation', 'insurance_permits',
                                'tolls_parking', 'hub_warehouse_overhead', 'sla_penalties'
                            )),
    amount_inr              NUMERIC(14,2) NOT NULL CHECK (amount_inr >= 0),
    notes                   TEXT,
    data_source             VARCHAR(64) NOT NULL DEFAULT 'synthetic_calibrated_v1'
);
