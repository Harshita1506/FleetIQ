"""Idempotent PostgreSQL + PostGIS Schema Bootstrap, Bulk ETL Loader & RBAC Seeder.

Works identically against:
  - Local Docker PostGIS (docker-compose.yml)
  - Cloud Neon PostgreSQL + PostGIS
"""

from __future__ import annotations

import io
import os
import time
from pathlib import Path

import bcrypt
import pandas as pd
import psycopg
from dotenv import load_dotenv

from data_pipeline.generate_data import GeneratedDataset, generate_all

ROOT_DIR = Path(__file__).resolve().parent.parent
SCHEMA_DIR = ROOT_DIR / "sql" / "schema"

DEFAULT_DB_URL = "postgresql://fleetiq_admin:fleetiq_local_dev_password@localhost:55432/fleetiq"

# Ordered for FK dependency safety
LOAD_ORDER: list[tuple[str, list[str], str | None]] = [
    (
        "ops.zones",
        [
            "zone_id", "zone_code", "zone_name", "hub_city", "region",
            "zone_type", "base_congestion_idx", "boundary_geom", "centroid_geog", "data_source",
        ],
        "zone_id",
    ),
    (
        "ops.locations",
        [
            "location_id", "location_code", "location_name", "location_type", "zone_id",
            "city", "state", "pincode", "latitude", "longitude", "geog", "data_source",
        ],
        "location_id",
    ),
    (
        "ops.vehicles",
        [
            "vehicle_id", "registration_no", "hub_city", "home_zone_id", "vehicle_type",
            "fuel_type", "make_model", "model_year", "payload_capacity_kg", "rated_km_per_unit",
            "odometer_km", "purchase_cost_inr", "status", "commissioned_date", "data_source",
        ],
        "vehicle_id",
    ),
    (
        "ops.drivers",
        [
            "driver_id", "employee_code", "full_name", "hub_city", "home_zone_id",
            "license_tier", "experience_years", "hire_date", "monthly_salary_inr",
            "safety_rating", "status", "data_source",
        ],
        "driver_id",
    ),
    (
        "ops.customers",
        [
            "customer_id", "customer_code", "company_name", "industry_segment",
            "account_tier", "sla_window_hours", "primary_location_id",
            "contract_start_date", "is_active", "data_source",
        ],
        "customer_id",
    ),
    (
        "ops.routes",
        [
            "route_id", "route_code", "route_name", "hub_city", "origin_location_id",
            "destination_zone_id", "route_category", "planned_distance_km",
            "planned_duration_mins", "toll_cost_inr", "path_geom", "data_source",
        ],
        "route_id",
    ),
    (
        "ops.route_stops",
        [
            "route_stop_id", "route_id", "stop_sequence", "location_id",
            "planned_offset_mins", "planned_dwell_mins",
        ],
        "route_stop_id",
    ),
    (
        "ops.deliveries",
        [
            "delivery_id", "tracking_no", "customer_id", "route_id", "vehicle_id",
            "driver_id", "origin_location_id", "destination_location_id", "destination_zone_id",
            "order_date", "dispatched_at", "promised_delivery_at", "actual_delivery_at",
            "status", "is_on_time", "delay_minutes", "planned_distance_km", "actual_distance_km",
            "planned_duration_mins", "actual_duration_mins", "cargo_weight_kg", "revenue_inr",
            "direct_cost_inr", "penalty_cost_inr", "delay_reason", "failure_reason",
            "weather_condition", "data_source",
        ],
        "delivery_id",
    ),
    (
        "ops.delivery_events",
        [
            "event_id", "delivery_id", "event_type", "event_timestamp",
            "event_geog", "delay_delta_mins", "notes", "data_source",
        ],
        "event_id",
    ),
    (
        "ops.fuel_records",
        [
            "fuel_record_id", "vehicle_id", "driver_id", "zone_id", "refuel_timestamp",
            "refuel_date", "odometer_km", "distance_since_last_km", "fuel_units",
            "unit_price_inr", "total_cost_inr", "is_injected_anomaly", "anomaly_pattern",
            "data_source",
        ],
        "fuel_record_id",
    ),
    (
        "ops.maintenance_records",
        [
            "maintenance_id", "vehicle_id", "service_date", "completed_date",
            "maintenance_type", "issue_category", "severity", "odometer_at_service_km",
            "downtime_hours", "repair_cost_inr", "service_center_name", "notes", "data_source",
        ],
        "maintenance_id",
    ),
    (
        "ops.operating_costs",
        [
            "cost_id", "cost_month", "hub_city", "zone_id", "vehicle_id",
            "cost_category", "amount_inr", "notes", "data_source",
        ],
        "cost_id",
    ),
]

DEMO_USERS = [
    ("admin@fleetiq.in", "Aarav Mehta (VP Fleet Operations)", "Admin@123", "admin", None),
    ("ops@fleetiq.in", "Priya Nair (Regional Ops Manager)", "Ops@123", "ops_manager", "Mumbai"),
    ("analyst@fleetiq.in", "Rohan Kulkarni (Senior Logistics Analyst)", "Analyst@123", "analyst", "Bengaluru"),
]


def apply_schema(conn: psycopg.Connection) -> None:
    sql_files = sorted(SCHEMA_DIR.glob("*.sql"))
    with conn.cursor() as cur:
        for path in sql_files:
            print(f"  Applying schema: {path.name}")
            cur.execute(path.read_text(encoding="utf-8"))
    conn.commit()


def copy_dataframe(conn: psycopg.Connection, table: str, columns: list[str], df: pd.DataFrame) -> None:
    sub = df[columns].copy()
    # Clean nullable integer columns so CSV writes empty string instead of '1.0' or 'nan'
    for col in sub.columns:
        if pd.api.types.is_float_dtype(sub[col]) and col in ("actual_duration_mins", "vehicle_id", "zone_id"):
            sub[col] = sub[col].astype("Int64")

    buf = io.StringIO()
    sub.to_csv(buf, index=False, header=False, na_rep="")
    buf.seek(0)

    col_list = ", ".join(columns)
    copy_sql = f"COPY {table} ({col_list}) FROM STDIN WITH (FORMAT CSV, NULL '')"
    with conn.cursor() as cur:
        with cur.copy(copy_sql) as copy:
            while chunk := buf.read(65536):
                copy.write(chunk)


def reset_sequences(conn: psycopg.Connection) -> None:
    with conn.cursor() as cur:
        for table, _, pk_col in LOAD_ORDER:
            if pk_col:
                cur.execute(
                    f"""
                    SELECT setval(
                        pg_get_serial_sequence('{table}', '{pk_col}'),
                        COALESCE((SELECT MAX({pk_col}) FROM {table}), 1),
                        true
                    );
                    """
                )


def seed_demo_users(conn: psycopg.Connection) -> None:
    with conn.cursor() as cur:
        for email, full_name, plain_pw, role, hub in DEMO_USERS:
            pw_hash = bcrypt.hashpw(plain_pw.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")
            cur.execute(
                """
                INSERT INTO app.users (email, full_name, password_hash, role, assigned_hub)
                VALUES (%s, %s, %s, %s, %s)
                ON CONFLICT (email) DO NOTHING;
                """,
                (email, full_name, pw_hash, role, hub),
            )
    conn.commit()


def run_etl(db_url: str | None = None, dataset: GeneratedDataset | None = None) -> None:
    load_dotenv(ROOT_DIR / ".env")
    url = db_url or os.getenv("DATABASE_URL", DEFAULT_DB_URL)

    t0 = time.perf_counter()
    print("[1/5] Generating deterministic FleetIQ India dataset...")
    ds = dataset or generate_all()

    print(f"[2/5] Connecting to PostgreSQL and applying 4-schema DDL...")
    with psycopg.connect(url) as conn:
        apply_schema(conn)

        print("[3/5] Truncating ops.* and bulk-loading 12 operational tables via COPY...")
        with conn.cursor() as cur:
            cur.execute(
                """
                TRUNCATE TABLE
                    ops.operating_costs,
                    ops.maintenance_records,
                    ops.fuel_records,
                    ops.delivery_events,
                    ops.deliveries,
                    ops.route_stops,
                    ops.routes,
                    ops.customers,
                    ops.drivers,
                    ops.vehicles,
                    ops.locations,
                    ops.zones
                RESTART IDENTITY CASCADE;
                """
            )
        for table, cols, _ in LOAD_ORDER:
            attr = table.split(".")[1]
            df = getattr(ds, attr)
            copy_dataframe(conn, table, cols, df)
            print(f"  Loaded {table:<26} : {len(df):>8,} rows")

        reset_sequences(conn)
        conn.commit()

        print("[4/5] Refreshing analytics.* star schema...")
        with conn.cursor() as cur:
            cur.execute("SELECT table_name, row_count FROM analytics.refresh_star_schema();")
            for tname, rcount in cur.fetchall():
                print(f"  Refreshed analytics.{tname:<22} : {rcount:>8,} rows")
        conn.commit()

        print("[5/5] Seeding demo RBAC users into app.users...")
        seed_demo_users(conn)

    elapsed = time.perf_counter() - t0
    print(f"\nETL complete in {elapsed:.2f}s.")


if __name__ == "__main__":
    run_etl()
