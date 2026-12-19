# FleetIQ Database Schema & ER Diagram

FleetIQ uses a **4-schema PostgreSQL 16 + PostGIS 3.4** architecture designed to cleanly separate OLTP operational storage, OLAP dimensional reporting, ML inference outputs, and application security/RBAC state.

## Why 4 Schemas? (Design Trade-offs & Interview Talking Points)

1. **`ops` (Normalized 3NF Operational Layer):** Stores the 12 core logistics entities with strict foreign keys, `CHECK` constraints, generated efficiency columns (`km_per_unit`, `cost_per_km_inr`), and PostGIS `GEOMETRY`/`GEOGRAPHY` columns (`SRID 4326`). Every table includes `data_source` for honest data provenance.
2. **`analytics` (Dimensional Star Schema):** Exposes clean `dim_*` and `fact_*` tables refreshed atomically via `analytics.refresh_star_schema()`. Power BI Desktop connects directly to `analytics.*`, avoiding messy many-to-many joins and keeping DAX simple and fast.
3. **`ml` (Machine Learning Output Layer):** Persists model metadata (`ml_model_runs`), scored fuel anomalies (`ml_fuel_anomalies`), and 30-day preventive maintenance risk tiers (`ml_maintenance_risk`). Storing predictions in SQL means Power BI, FastAPI, and LangGraph AI agents all read the exact same versioned ML outputs.
4. **`app` (Application & Security Isolation Layer):** Holds RBAC `users`, `refresh_tokens`, per-user `ai_sessions`/`ai_messages`, and `ai_audit_logs`. The AI SQL agent connects via `fleetiq_readonly`, which has `SELECT` on `ops`, `analytics`, and `ml` **only**—and zero privileges on `app.*` (defense-in-depth against prompt-injection credential leakage).

---

## Entity-Relationship Diagram (`ops` Core Operational Schema)

```mermaid
erDiagram
    ZONES ||--o{ LOCATIONS : contains
    ZONES ||--o{ VEHICLES : home_base
    ZONES ||--o{ DRIVERS : home_base
    ZONES ||--o{ ROUTES : destination
    ZONES ||--o{ DELIVERIES : destination_zone
    ZONES ||--o{ FUEL_RECORDS : refuel_zone
    ZONES ||--o{ OPERATING_COSTS : zone_costs

    LOCATIONS ||--o{ CUSTOMERS : primary_site
    LOCATIONS ||--o{ ROUTES : origin
    LOCATIONS ||--o{ ROUTE_STOPS : stop_point
    LOCATIONS ||--o{ DELIVERIES : origin_and_dest

    ROUTES ||--o{ ROUTE_STOPS : has_stops
    ROUTES ||--o{ DELIVERIES : assigned_to

    VEHICLES ||--o{ DELIVERIES : executes
    VEHICLES ||--o{ FUEL_RECORDS : consumes
    VEHICLES ||--o{ MAINTENANCE_RECORDS : undergoes
    VEHICLES ||--o{ OPERATING_COSTS : incurs

    DRIVERS ||--o{ DELIVERIES : drives
    DRIVERS ||--o{ FUEL_RECORDS : refuels

    CUSTOMERS ||--o{ DELIVERIES : orders

    DELIVERIES ||--o{ DELIVERY_EVENTS : logs

    ZONES {
        int zone_id PK
        varchar zone_code UK
        varchar hub_city
        varchar region
        varchar zone_type
        geometry boundary_geom
        geography centroid_geog
    }
    LOCATIONS {
        int location_id PK
        varchar location_code UK
        int zone_id FK
        varchar location_type
        geography geog
    }
    VEHICLES {
        int vehicle_id PK
        varchar registration_no UK
        int home_zone_id FK
        varchar vehicle_type
        varchar fuel_type
        numeric rated_km_per_unit
        numeric odometer_km
        varchar status
    }
    DRIVERS {
        int driver_id PK
        varchar employee_code UK
        int home_zone_id FK
        varchar license_tier
        numeric experience_years
        numeric safety_rating
    }
    CUSTOMERS {
        int customer_id PK
        varchar customer_code UK
        int primary_location_id FK
        varchar industry_segment
        varchar account_tier
        numeric sla_window_hours
    }
    ROUTES {
        int route_id PK
        varchar route_code UK
        int origin_location_id FK
        int destination_zone_id FK
        numeric planned_distance_km
        int planned_duration_mins
        geometry path_geom
    }
    ROUTE_STOPS {
        int route_stop_id PK
        int route_id FK
        smallint stop_sequence
        int location_id FK
    }
    DELIVERIES {
        bigint delivery_id PK
        varchar tracking_no UK
        int customer_id FK
        int route_id FK
        int vehicle_id FK
        int driver_id FK
        int destination_zone_id FK
        date order_date
        varchar status
        boolean is_on_time
        numeric delay_minutes
        numeric revenue_inr
        numeric direct_cost_inr
        numeric penalty_cost_inr
    }
    DELIVERY_EVENTS {
        bigint event_id PK
        bigint delivery_id FK
        varchar event_type
        timestamptz event_timestamp
        geography event_geog
    }
    FUEL_RECORDS {
        bigint fuel_record_id PK
        int vehicle_id FK
        int driver_id FK
        int zone_id FK
        date refuel_date
        numeric distance_since_last_km
        numeric fuel_units
        numeric total_cost_inr
        numeric km_per_unit
    }
    MAINTENANCE_RECORDS {
        bigint maintenance_id PK
        int vehicle_id FK
        date service_date
        varchar maintenance_type
        varchar issue_category
        varchar severity
        numeric downtime_hours
        numeric repair_cost_inr
    }
    OPERATING_COSTS {
        bigint cost_id PK
        date cost_month
        varchar hub_city
        int zone_id FK
        int vehicle_id FK
        varchar cost_category
        numeric amount_inr
    }
```

---

## Star Schema Diagram (`analytics` Reporting Layer)

```mermaid
erDiagram
    DIM_DATE ||--o{ FACT_DELIVERIES : date_key
    DIM_ZONE ||--o{ FACT_DELIVERIES : zone_id
    DIM_VEHICLE ||--o{ FACT_DELIVERIES : vehicle_id
    DIM_DRIVER ||--o{ FACT_DELIVERIES : driver_id
    DIM_ROUTE ||--o{ FACT_DELIVERIES : route_id
    DIM_CUSTOMER ||--o{ FACT_DELIVERIES : customer_id

    DIM_DATE ||--o{ FACT_FUEL : date_key
    DIM_VEHICLE ||--o{ FACT_FUEL : vehicle_id
    DIM_DRIVER ||--o{ FACT_FUEL : driver_id
    DIM_ZONE ||--o{ FACT_FUEL : zone_id

    DIM_DATE ||--o{ FACT_MAINTENANCE : date_key
    DIM_VEHICLE ||--o{ FACT_MAINTENANCE : vehicle_id

    DIM_DATE ||--o{ FACT_DAILY_FLEET_KPIS : date_key
```
