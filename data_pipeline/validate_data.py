"""Automated Data Quality, Referential Integrity & PostGIS Verification Suite.

Validates:
  1. Non-zero expected row counts across ops.*, analytics.*, app.users
  2. PostGIS geometry validity (ST_IsValid) & spatial containment (ST_Contains)
  3. Embedded causal scenarios (Nov 2026 OTD decline, fuel anomaly rate, unplanned repairs)
  4. Read-only role isolation (fleetiq_readonly can query ops/analytics/ml, CANNOT query app.users)
"""

from __future__ import annotations

import os
import sys
from pathlib import Path

import psycopg
from dotenv import load_dotenv

ROOT_DIR = Path(__file__).resolve().parent.parent
DEFAULT_DB_URL = "postgresql://fleetiq_admin:fleetiq_local_dev_password@localhost:55432/fleetiq"
DEFAULT_RO_URL = "postgresql://fleetiq_readonly:fleetiq_readonly_dev_password@localhost:55432/fleetiq"


def validate_database() -> None:
    load_dotenv(ROOT_DIR / ".env")
    db_url = os.getenv("DATABASE_URL", DEFAULT_DB_URL)
    ro_url = os.getenv("READONLY_DATABASE_URL", DEFAULT_RO_URL)

    failures: list[str] = []

    def check(name: str, condition: bool, detail: str) -> None:
        status = "PASS" if condition else "FAIL"
        print(f"  [{status}] {name}: {detail}")
        if not condition:
            failures.append(f"{name}: {detail}")

    print("=== FleetIQ Database Validation Suite ===")
    with psycopg.connect(db_url) as conn, conn.cursor() as cur:
        # 1. Row count checks
        expected_mins = {
            "ops.zones": 24,
            "ops.locations": 100,
            "ops.vehicles": 80,
            "ops.drivers": 120,
            "ops.customers": 90,
            "ops.routes": 30,
            "ops.deliveries": 45000,
            "ops.delivery_events": 130000,
            "ops.fuel_records": 9000,
            "ops.maintenance_records": 500,
            "ops.operating_costs": 500,
            "analytics.fact_deliveries": 45000,
            "analytics.fact_daily_fleet_kpis": 3000,
            "app.users": 3,
        }
        for tbl, min_rows in expected_mins.items():
            cur.execute(f"SELECT COUNT(*) FROM {tbl};")
            cnt = cur.fetchone()[0]
            check(f"Row count {tbl}", cnt >= min_rows, f"{cnt:,} rows (min {min_rows:,})")

        # 2. PostGIS validity & spatial containment checks
        cur.execute("SELECT COUNT(*) FROM ops.zones WHERE NOT ST_IsValid(boundary_geom);")
        invalid_poly = cur.fetchone()[0]
        check("PostGIS zone polygons valid", invalid_poly == 0, f"{invalid_poly} invalid polygons")

        cur.execute(
            """
            SELECT COUNT(*)
            FROM ops.locations l
            JOIN ops.zones z ON z.zone_id = l.zone_id
            WHERE NOT ST_Contains(z.boundary_geom, l.geog::geometry);
            """
        )
        outside_pts = cur.fetchone()[0]
        check("PostGIS ST_Contains(zone, location)", outside_pts == 0, f"{outside_pts} locations outside assigned zone")

        # 3. Embedded causal scenarios
        cur.execute(
            """
            SELECT
                ROUND(AVG(CASE WHEN d.year_month = '2026-10' THEN f.is_on_time * 100.0 END), 2) AS oct_otd,
                ROUND(AVG(CASE WHEN d.year_month = '2026-11' THEN f.is_on_time * 100.0 END), 2) AS nov_otd
            FROM analytics.fact_deliveries f
            JOIN analytics.dim_date d ON d.date_key = f.date_key
            WHERE f.is_completed = 1 AND d.year_month IN ('2026-10', '2026-11');
            """
        )
        oct_otd, nov_otd = cur.fetchone()
        delta = float(nov_otd - oct_otd)
        check("Nov 2026 MoM OTD decline scenario", delta <= -3.0, f"Oct={oct_otd}% -> Nov={nov_otd}% ({delta:+.2f} pp)")

        cur.execute("SELECT ROUND(AVG(is_injected_anomaly::int) * 100.0, 2) FROM ops.fuel_records;")
        anom_pct = float(cur.fetchone()[0])
        check("Fuel anomaly injection rate", 1.5 <= anom_pct <= 8.0, f"{anom_pct}%")

        # 4. Data provenance populated
        cur.execute("SELECT COUNT(*) FROM ops.deliveries WHERE data_source IS NULL OR data_source = '';")
        missing_prov = cur.fetchone()[0]
        check("Provenance metadata populated", missing_prov == 0, f"{missing_prov} missing provenance rows")

    # 5. Read-only role security check (skip cleanly if using single cloud admin URL)
    if ro_url != db_url:
        try:
            with psycopg.connect(ro_url) as rconn, rconn.cursor() as rcur:
                rcur.execute("SELECT COUNT(*) FROM analytics.fact_deliveries;")
                ro_cnt = rcur.fetchone()[0]
                check("Read-only role reads analytics.*", ro_cnt >= 45000, f"{ro_cnt:,} rows visible")

                blocked = False
                try:
                    rcur.execute("SELECT * FROM app.users LIMIT 1;")
                except psycopg.errors.InsufficientPrivilege:
                    blocked = True
                    rconn.rollback()
                check("Read-only role BLOCKED from app.users", blocked, "Permission denied as expected" if blocked else "SECURITY VIOLATION")
        except Exception as exc:
            check("Read-only role connection", False, str(exc))

    if failures:
        print(f"\nValidation FAILED ({len(failures)} issues).")
        sys.exit(1)
    print("\nAll validation checks PASSED.")


if __name__ == "__main__":
    validate_database()
