"""Trains, evaluates, and persists both FleetIQ ML models to ml.* tables.

Supports two data input modes:
  - Default (`--from-db`): reads directly from PostgreSQL `ops.*` and persists into `ml.*`.
  - Offline (`--from-csv`): reads from `data_pipeline/generated_raw/` and writes evaluation artifacts only.
"""

from __future__ import annotations

import argparse
import json
import os
from decimal import Decimal
from pathlib import Path

import pandas as pd
import psycopg
from dotenv import load_dotenv

from ml.fuel_anomaly import train_and_score_fuel_anomalies
from ml.maintenance_risk import train_and_score_maintenance_risk

ROOT_DIR = Path(__file__).resolve().parent.parent
CSV_DIR = ROOT_DIR / "data_pipeline" / "generated_raw"
DEFAULT_DB_URL = "postgresql://fleetiq_admin:fleetiq_local_dev_password@localhost:55432/fleetiq"


def load_frames_from_csv() -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    vehicles = pd.read_csv(CSV_DIR / "vehicles.csv")
    deliveries = pd.read_csv(CSV_DIR / "deliveries.csv")
    fuel = pd.read_csv(CSV_DIR / "fuel_records.csv")
    maint = pd.read_csv(CSV_DIR / "maintenance_records.csv")
    return vehicles, deliveries, fuel, maint


def _coerce_decimal_columns(df: pd.DataFrame) -> pd.DataFrame:
    """Convert object columns containing PostgreSQL NUMERIC (decimal.Decimal) values to float64."""
    for col in df.columns:
        if df[col].dtype == "object":
            non_null = df[col].dropna()
            if not non_null.empty and any(isinstance(v, Decimal) for v in non_null):
                df[col] = pd.to_numeric(df[col], errors="coerce").astype("float64")
    return df


def load_frames_from_db(conn: psycopg.Connection) -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    def query_df(sql: str) -> pd.DataFrame:
        with conn.cursor() as cur:
            cur.execute(sql)
            cols = [d.name for d in cur.description]
            return _coerce_decimal_columns(pd.DataFrame(cur.fetchall(), columns=cols))

    vehicles = query_df("SELECT * FROM ops.vehicles")
    deliveries = query_df("SELECT * FROM ops.deliveries")
    fuel = query_df("SELECT * FROM ops.fuel_records")
    maint = query_df("SELECT * FROM ops.maintenance_records")
    return vehicles, deliveries, fuel, maint


def persist_to_db(conn: psycopg.Connection, fuel_res, maint_res) -> dict[str, str]:
    with conn.cursor() as cur:
        # Clean previous runs so dashboards show latest clean model run
        cur.execute("TRUNCATE TABLE ml.fuel_anomalies, ml.maintenance_risk, ml.model_runs CASCADE;")

        # 1. Persist Fuel Anomaly Run & Scores
        cur.execute(
            """
            INSERT INTO ml.model_runs (
                model_name, model_version, algorithm,
                train_start_date, train_end_date, test_start_date, test_end_date,
                baseline_metrics, model_metrics, feature_importance, notes
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s::jsonb, %s::jsonb, %s::jsonb, %s)
            RETURNING run_id;
            """,
            (
                "fuel_anomaly_detector",
                "v1.0.0",
                "IsolationForest + Peer Residual Directionality",
                fuel_res.train_start,
                fuel_res.train_end,
                fuel_res.test_start,
                fuel_res.test_end,
                json.dumps(fuel_res.baseline_metrics),
                json.dumps(fuel_res.model_metrics),
                json.dumps(fuel_res.feature_importance),
                "Temporal split evaluation against held-out injected pilferage & degradation anomalies.",
            ),
        )
        fuel_run_id = str(cur.fetchone()[0])

        fuel_records = [
            (
                fuel_run_id,
                int(r.fuel_record_id),
                int(r.vehicle_id),
                r.refuel_date,
                float(r.km_per_unit),
                float(r.expected_km_per_unit),
                float(r.residual_zscore),
                float(r.isolation_score),
                bool(r.is_anomaly),
                str(r.severity),
                str(r.explanation),
            )
            for r in fuel_res.scored_df.itertuples(index=False)
        ]
        cur.executemany(
            """
            INSERT INTO ml.fuel_anomalies (
                run_id, fuel_record_id, vehicle_id, refuel_date,
                km_per_unit, expected_km_per_unit, residual_zscore,
                isolation_score, is_anomaly, severity, explanation
            ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s);
            """,
            fuel_records,
        )

        # 2. Persist Maintenance Risk Run & Latest Fleet Scores
        cur.execute(
            """
            INSERT INTO ml.model_runs (
                model_name, model_version, algorithm,
                train_start_date, train_end_date, test_start_date, test_end_date,
                baseline_metrics, model_metrics, feature_importance, notes
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s::jsonb, %s::jsonb, %s::jsonb, %s)
            RETURNING run_id;
            """,
            (
                "maintenance_risk_classifier",
                "v1.0.0",
                "HistGradientBoostingClassifier (30d Embargo Split)",
                maint_res.train_start,
                maint_res.train_end,
                maint_res.test_start,
                maint_res.test_end,
                json.dumps(maint_res.baseline_metrics),
                json.dumps(maint_res.model_metrics),
                json.dumps(maint_res.feature_importance),
                "Strict 30-day embargo between train and test snapshots to prevent label horizon leakage.",
            ),
        )
        maint_run_id = str(cur.fetchone()[0])

        maint_records = [
            (
                maint_run_id,
                int(r.vehicle_id),
                r.as_of_date,
                float(r.risk_probability),
                str(r.risk_tier),
                int(r.days_since_service),
                float(r.km_since_service),
                float(r.recent_fuel_drop_pct),
                json.dumps(r.top_risk_factors),
                str(r.recommended_action),
            )
            for r in maint_res.latest_scores_df.itertuples(index=False)
        ]
        cur.executemany(
            """
            INSERT INTO ml.maintenance_risk (
                run_id, vehicle_id, as_of_date, risk_probability, risk_tier,
                days_since_service, km_since_service, recent_fuel_drop_pct,
                top_risk_factors, recommended_action
            ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s::jsonb, %s);
            """,
            maint_records,
        )

    conn.commit()
    return {"fuel_run_id": fuel_run_id, "maintenance_run_id": maint_run_id}


def run_ml_pipeline(from_csv: bool = False, db_url: str | None = None) -> dict[str, object]:
    load_dotenv(ROOT_DIR / ".env")
    url = db_url or os.getenv("DATABASE_URL", DEFAULT_DB_URL)

    if from_csv:
        vehicles, deliveries, fuel, maint = load_frames_from_csv()
        fuel_res = train_and_score_fuel_anomalies(fuel, vehicles, save_artifacts=True)
        maint_res = train_and_score_maintenance_risk(vehicles, deliveries, fuel, maint, save_artifacts=True)
        return {"fuel": fuel_res.model_metrics, "maintenance": maint_res.model_metrics}

    with psycopg.connect(url) as conn:
        vehicles, deliveries, fuel, maint = load_frames_from_db(conn)
        fuel_res = train_and_score_fuel_anomalies(fuel, vehicles, save_artifacts=True)
        maint_res = train_and_score_maintenance_risk(vehicles, deliveries, fuel, maint, save_artifacts=True)
        ids = persist_to_db(conn, fuel_res, maint_res)
        return {"run_ids": ids, "fuel": fuel_res.model_metrics, "maintenance": maint_res.model_metrics}


def main() -> None:
    parser = argparse.ArgumentParser(description="Train, evaluate, and persist FleetIQ ML models.")
    parser.add_argument("--from-csv", action="store_true", help="Train/evaluate offline from generated CSVs")
    args = parser.parse_args()

    out = run_ml_pipeline(from_csv=args.from_csv)
    print(json.dumps(out, indent=2))


if __name__ == "__main__":
    main()
