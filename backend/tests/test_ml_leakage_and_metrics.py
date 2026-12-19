"""Tests verifying ML temporal split discipline (zero leakage), baseline lift, and Decimal safety."""

from __future__ import annotations

import json
from datetime import date
from decimal import Decimal
from pathlib import Path

import numpy as np
import pandas as pd

from ml.fuel_anomaly import build_fuel_features
from ml.maintenance_risk import build_vehicle_snapshots
from ml.score_and_persist import _coerce_decimal_columns

ARTIFACTS = Path(__file__).resolve().parent.parent.parent / "ml" / "artifacts"


def test_maintenance_risk_strict_embargo_and_baseline_lift():
    eval_path = ARTIFACTS / "maintenance_risk_eval.json"
    assert eval_path.exists(), "Run `python -m ml.score_and_persist --from-csv` first."
    data = json.loads(eval_path.read_text(encoding="utf-8"))

    # Strict 30-day embargo between train end and test start
    assert data["train_window"][1] < data["embargo_gap"][0]
    assert data["embargo_gap"][1] < data["test_window"][0]

    # Model must meaningfully outperform heuristic baseline on PR-AUC & ROC-AUC
    assert data["model_metrics"]["pr_auc"] > data["baseline_metrics"]["pr_auc"] + 0.10
    assert data["model_metrics"]["roc_auc"] > data["baseline_metrics"]["roc_auc"] + 0.05


def test_fuel_anomaly_temporal_split_and_precision():
    eval_path = ARTIFACTS / "fuel_anomaly_eval.json"
    assert eval_path.exists()
    data = json.loads(eval_path.read_text(encoding="utf-8"))

    assert data["train_window"][1] < data["test_window"][0]
    assert data["model_metrics"]["pr_auc"] >= 0.85
    assert data["model_metrics"]["precision_at_50"] >= 0.85


def test_fuel_features_handles_postgres_decimals_and_missing_values():
    vehicles_df = pd.DataFrame(
        [
            {
                "vehicle_id": 1,
                "vehicle_type": "heavy_truck",
                "fuel_type": "diesel",
                "model_year": 2021,
                "rated_km_per_unit": Decimal("4.50"),
                "registration_no": "MH-01-AB-1001",
                "hub_city": "Mumbai",
            }
        ]
    )
    fuel_df = pd.DataFrame(
        [
            {
                "fuel_record_id": 101,
                "vehicle_id": 1,
                "refuel_date": date(2026, 6, 1),
                "distance_since_last_km": Decimal("450.00"),
                "fuel_units": Decimal("100.00"),
                "total_cost_inr": Decimal("9200.00"),
            },
            {
                "fuel_record_id": 102,
                "vehicle_id": 1,
                "refuel_date": date(2026, 6, 8),
                "distance_since_last_km": Decimal("360.00"),
                "fuel_units": Decimal("100.00"),
                "total_cost_inr": Decimal("9200.00"),
            },
            {
                "fuel_record_id": 103,
                "vehicle_id": 1,
                "refuel_date": date(2026, 6, 15),
                "distance_since_last_km": Decimal("400.00"),
                "fuel_units": None,
                "total_cost_inr": Decimal("9000.00"),
            },
            {
                "fuel_record_id": 104,
                "vehicle_id": 1,
                "refuel_date": date(2026, 6, 22),
                "distance_since_last_km": Decimal("0.00"),
                "fuel_units": Decimal("0.00"),
                "total_cost_inr": Decimal("100.00"),
            },
        ]
    )

    feat_df = build_fuel_features(fuel_df, vehicles_df)

    for col in (
        "km_per_unit",
        "cost_per_km_inr",
        "veh_rolling5_kpu",
        "eff_ratio_to_rated",
        "eff_vs_veh_rolling5",
        "fuel_per_100km_ratio",
        "vehicle_age_yrs",
    ):
        assert feat_df[col].dtype == np.float64, f"{col} should be float64"

    # Row 0: 450 / 100 = 4.5 km/unit, rated = 4.5 -> ratios equal 1.0
    assert np.isclose(feat_df.loc[0, "km_per_unit"], 4.5)
    assert np.isclose(feat_df.loc[0, "eff_ratio_to_rated"], 1.0)
    assert np.isclose(feat_df.loc[0, "eff_vs_veh_rolling5"], 1.0)
    assert np.isclose(feat_df.loc[0, "vehicle_age_yrs"], 5.0)

    # Row 1: 360 / 100 = 3.6 vs prior rolling median 4.5 -> 0.8
    assert np.isclose(feat_df.loc[1, "km_per_unit"], 3.6)
    assert np.isclose(feat_df.loc[1, "veh_rolling5_kpu"], 4.5)
    assert np.isclose(feat_df.loc[1, "eff_vs_veh_rolling5"], 0.8)

    # Rows 2 & 3 (missing / zero fuel_units) produce NaN rather than TypeError or inf
    assert np.isnan(feat_df.loc[2, "km_per_unit"])
    assert np.isnan(feat_df.loc[2, "eff_vs_veh_rolling5"])
    assert np.isnan(feat_df.loc[3, "km_per_unit"])
    assert np.isnan(feat_df.loc[3, "cost_per_km_inr"])


def test_maintenance_snapshots_handles_postgres_decimals_and_missing_values():
    vehicles_df = pd.DataFrame(
        [
            {
                "vehicle_id": 1,
                "registration_no": "KA-01-XY-2002",
                "hub_city": "Bengaluru",
                "vehicle_type": "medium_truck",
                "model_year": 2020,
                "rated_km_per_unit": Decimal("6.00"),
                "odometer_km": Decimal("50000.00"),
            }
        ]
    )
    deliveries_df = pd.DataFrame(
        [
            {
                "vehicle_id": 1,
                "order_date": date(2026, 6, 10),
                "planned_distance_km": Decimal("120.50"),
                "actual_distance_km": None,
                "delay_reason": "vehicle_breakdown",
            },
            {
                "vehicle_id": 1,
                "order_date": date(2026, 6, 20),
                "planned_distance_km": Decimal("80.00"),
                "actual_distance_km": Decimal("90.25"),
                "delay_reason": None,
            },
        ]
    )
    fuel_df = pd.DataFrame(
        [
            {
                "vehicle_id": 1,
                "refuel_date": date(2026, 6, 15),
                "distance_since_last_km": Decimal("240.00"),
                "fuel_units": Decimal("50.00"),
            },
            {
                "vehicle_id": 1,
                "refuel_date": date(2026, 6, 18),
                "distance_since_last_km": Decimal("100.00"),
                "fuel_units": None,
            },
        ]
    )
    maint_df = pd.DataFrame(
        [
            {
                "vehicle_id": 1,
                "service_date": date(2026, 5, 1),
                "maintenance_type": "unplanned_repair",
                "downtime_hours": Decimal("12.50"),
            },
            {
                "vehicle_id": 1,
                "service_date": date(2026, 5, 20),
                "maintenance_type": "preventive",
                "downtime_hours": None,
            },
        ]
    )

    snaps = build_vehicle_snapshots(
        vehicles_df,
        deliveries_df,
        fuel_df,
        maint_df,
        snapshot_dates=[date(2026, 6, 25)],
    )

    assert len(snaps) == 1
    row = snaps.iloc[0]
    assert np.isclose(row["recent_30d_km"], 210.75)
    assert np.isclose(row["prior_downtime_hrs_180d"], 12.5)
    # Valid fuel row has 240/50 = 4.8 vs rated 6.0 -> 20.0% drop
    assert np.isclose(row["recent_30d_fuel_drop_pct"], 20.0)
    assert int(row["recent_30d_breakdown_alerts"]) == 1


def test_coerce_decimal_columns_converts_numeric_and_preserves_strings():
    raw = pd.DataFrame(
        {
            "registration_no": ["MH-01-AA-1111", "KA-01-BB-2222"],
            "fuel_units": [Decimal("45.25"), None],
            "refuel_date": [date(2026, 6, 1), date(2026, 6, 2)],
        }
    )
    out = _coerce_decimal_columns(raw.copy())
    assert out["fuel_units"].dtype == np.float64
    assert np.isclose(out.loc[0, "fuel_units"], 45.25)
    assert np.isnan(out.loc[1, "fuel_units"])
    assert out["registration_no"].tolist() == ["MH-01-AA-1111", "KA-01-BB-2222"]
    assert out["refuel_date"].tolist() == [date(2026, 6, 1), date(2026, 6, 2)]
