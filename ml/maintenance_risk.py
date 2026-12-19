"""Preventive Maintenance Risk Classifier (30-Day Unplanned Breakdown Prediction).

Zero-Leakage Temporal Validation Protocol:
  - Weekly vehicle snapshots across 80 vehicles.
  - Features on snapshot date `t` use ONLY history strictly <= t.
  - Target y = 1 if vehicle suffers an `unplanned_repair` in (t, t + 30 days].
  - Train snapshots: 2025-07-01 .. 2026-06-30
  - Embargo gap:     2026-07-01 .. 2026-07-31 (prevents 30-day label overlap leakage!)
  - Test snapshots:  2026-08-01 .. 2026-10-31 (fully observed through 2026-11-30)
  - Live scoring:    as_of_date = 2026-11-30 across all 80 vehicles.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from datetime import date, timedelta
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.inspection import permutation_importance
from sklearn.metrics import (
    average_precision_score,
    brier_score_loss,
    f1_score,
    precision_score,
    recall_score,
    roc_auc_score,
)

ARTIFACTS_DIR = Path(__file__).parent / "artifacts"

TRAIN_START = date(2025, 7, 1)
TRAIN_END = date(2026, 6, 30)
TEST_START = date(2026, 8, 1)
TEST_END = date(2026, 10, 31)
LATEST_SCORE_DATE = date(2026, 11, 30)

FEATURE_COLS = [
    "vehicle_age_yrs",
    "odometer_at_snapshot_km",
    "days_since_service",
    "km_since_service",
    "prior_unplanned_180d",
    "prior_downtime_hrs_180d",
    "recent_30d_km",
    "recent_30d_deliveries",
    "recent_30d_fuel_drop_pct",
    "recent_30d_breakdown_alerts",
    "is_heavy_or_medium",
]


@dataclass
class MaintenanceRiskResult:
    model_metrics: dict[str, float]
    baseline_metrics: dict[str, float]
    feature_importance: dict[str, float]
    latest_scores_df: pd.DataFrame
    train_start: date
    train_end: date
    test_start: date
    test_end: date


def build_vehicle_snapshots(
    vehicles_df: pd.DataFrame,
    deliveries_df: pd.DataFrame,
    fuel_df: pd.DataFrame,
    maint_df: pd.DataFrame,
    snapshot_dates: list[date],
) -> pd.DataFrame:
    v_df = vehicles_df.copy()
    for col in ("rated_km_per_unit", "odometer_km", "model_year"):
        v_df[col] = pd.to_numeric(v_df[col], errors="coerce").astype("float64")

    del_df = deliveries_df.copy()
    del_df["order_date"] = pd.to_datetime(del_df["order_date"]).dt.date
    for col in ("actual_distance_km", "planned_distance_km"):
        del_df[col] = pd.to_numeric(del_df[col], errors="coerce").astype("float64")
    del_df["trip_km"] = del_df["actual_distance_km"].fillna(del_df["planned_distance_km"]).fillna(0.0)
    del_df["is_bk_delay"] = (del_df["delay_reason"] == "vehicle_breakdown").astype(int)

    f_df = fuel_df.copy()
    f_df["refuel_date"] = pd.to_datetime(f_df["refuel_date"]).dt.date
    for col in ("distance_since_last_km", "fuel_units"):
        f_df[col] = pd.to_numeric(f_df[col], errors="coerce").astype("float64")
    f_df["km_per_unit"] = f_df["distance_since_last_km"] / f_df["fuel_units"].where(f_df["fuel_units"] > 0.0)

    m_df = maint_df.copy()
    m_df["service_date"] = pd.to_datetime(m_df["service_date"]).dt.date
    m_df["downtime_hours"] = pd.to_numeric(m_df["downtime_hours"], errors="coerce").fillna(0.0).astype("float64")
    m_df["is_unplanned"] = (m_df["maintenance_type"] == "unplanned_repair").astype(int)

    # Pre-group by vehicle_id for fast O(N) point-in-time slicing
    del_by_v = {vid: grp for vid, grp in del_df.groupby("vehicle_id")}
    fuel_by_v = {vid: grp for vid, grp in f_df.groupby("vehicle_id")}
    maint_by_v = {vid: grp for vid, grp in m_df.groupby("vehicle_id")}

    rows: list[dict[str, Any]] = []
    for _, v in v_df.iterrows():
        vid = int(v["vehicle_id"])
        rated = float(v["rated_km_per_unit"]) if pd.notna(v["rated_km_per_unit"]) else 0.0
        age = max(1, 2026 - int(v["model_year"])) if pd.notna(v["model_year"]) else 1
        final_odo = float(v["odometer_km"]) if pd.notna(v["odometer_km"]) else 0.0
        is_hm = 1 if v["vehicle_type"] in ("heavy_truck", "medium_truck") else 0

        v_del = del_by_v.get(vid)
        v_fuel = fuel_by_v.get(vid)
        v_maint = maint_by_v.get(vid)

        total_del_km = float(v_del["trip_km"].sum()) if v_del is not None else 0.0
        base_odo = max(0.0, final_odo - total_del_km)

        for as_of in snapshot_dates:
            d30 = as_of - timedelta(days=30)
            d180 = as_of - timedelta(days=180)
            horizon_end = as_of + timedelta(days=30)

            # Maintenance history strictly <= as_of
            if v_maint is not None:
                past_m = v_maint[v_maint["service_date"] <= as_of]
                if len(past_m) > 0:
                    last_srv_dt = past_m["service_date"].max()
                    days_since = (as_of - last_srv_dt).days
                else:
                    last_srv_dt = date(2025, 5, 1)
                    days_since = (as_of - last_srv_dt).days

                m180 = past_m[past_m["service_date"] > d180]
                prior_unp_180 = int(m180["is_unplanned"].sum())
                prior_down_180 = float(m180["downtime_hours"].sum())

                # Target label strictly in (as_of, as_of + 30d]
                fut_m = v_maint[
                    (v_maint["service_date"] > as_of)
                    & (v_maint["service_date"] <= horizon_end)
                    & (v_maint["is_unplanned"] == 1)
                ]
                target = 1 if len(fut_m) > 0 else 0
            else:
                last_srv_dt = date(2025, 5, 1)
                days_since = (as_of - last_srv_dt).days
                prior_unp_180 = 0
                prior_down_180 = 0.0
                target = 0

            # Deliveries strictly <= as_of
            if v_del is not None:
                past_d = v_del[v_del["order_date"] <= as_of]
                cum_km = float(past_d["trip_km"].sum())
                km_since = float(past_d.loc[past_d["order_date"] > last_srv_dt, "trip_km"].sum())
                d_recent = past_d[past_d["order_date"] > d30]
                rec_km = float(d_recent["trip_km"].sum())
                rec_cnt = int(len(d_recent))
                rec_bk_alerts = int(d_recent["is_bk_delay"].sum())
            else:
                cum_km = 0.0
                km_since = 0.0
                rec_km = 0.0
                rec_cnt = 0
                rec_bk_alerts = 0

            # Fuel efficiency drop strictly <= as_of (trailing 30 days)
            if v_fuel is not None:
                f_recent = v_fuel[(v_fuel["refuel_date"] <= as_of) & (v_fuel["refuel_date"] > d30)]
                if len(f_recent) > 0:
                    avg_kpu = float(f_recent["km_per_unit"].mean())
                    if np.isfinite(avg_kpu) and rated > 0.0:
                        fuel_drop_pct = max(-10.0, (1.0 - (avg_kpu / rated)) * 100.0)
                    else:
                        fuel_drop_pct = 0.0
                else:
                    fuel_drop_pct = 0.0
            else:
                fuel_drop_pct = 0.0

            rows.append(
                {
                    "vehicle_id": vid,
                    "registration_no": str(v["registration_no"]),
                    "hub_city": str(v["hub_city"]),
                    "vehicle_type": str(v["vehicle_type"]),
                    "as_of_date": as_of,
                    "vehicle_age_yrs": age,
                    "odometer_at_snapshot_km": round(base_odo + cum_km, 2),
                    "days_since_service": int(days_since),
                    "km_since_service": round(km_since, 2),
                    "prior_unplanned_180d": prior_unp_180,
                    "prior_downtime_hrs_180d": round(prior_down_180, 2),
                    "recent_30d_km": round(rec_km, 2),
                    "recent_30d_deliveries": rec_cnt,
                    "recent_30d_fuel_drop_pct": round(fuel_drop_pct, 2),
                    "recent_30d_breakdown_alerts": rec_bk_alerts,
                    "is_heavy_or_medium": is_hm,
                    "target_unplanned_30d": target,
                }
            )

    return pd.DataFrame(rows)


def _eval_classifier(y_true: np.ndarray, probs: np.ndarray, threshold: float = 0.45) -> dict[str, float]:
    preds = (probs >= threshold).astype(int)
    k = max(1, int(round(len(y_true) * 0.15)))
    top_k_idx = np.argsort(probs)[::-1][:k]
    p_at_top15 = float(y_true[top_k_idx].mean())
    return {
        "pr_auc": round(float(average_precision_score(y_true, probs)), 4),
        "roc_auc": round(float(roc_auc_score(y_true, probs)), 4),
        "precision": round(float(precision_score(y_true, preds, zero_division=0)), 4),
        "recall": round(float(recall_score(y_true, preds, zero_division=0)), 4),
        "f1": round(float(f1_score(y_true, preds, zero_division=0)), 4),
        "precision_at_top15pct": round(p_at_top15, 4),
        "brier_score": round(float(brier_score_loss(y_true, probs)), 4),
    }


def _explain_vehicle_risk(row: pd.Series, prob: float) -> tuple[str, list[dict[str, Any]], str]:
    factors: list[dict[str, Any]] = []
    if row["recent_30d_fuel_drop_pct"] >= 10.0:
        factors.append({"factor": "Fuel efficiency drop", "value": f"-{row['recent_30d_fuel_drop_pct']:.1f}% vs rated"})
    if row["km_since_service"] >= 9000:
        factors.append({"factor": "High mileage since service", "value": f"{row['km_since_service']:,.0f} km"})
    if row["days_since_service"] >= 60:
        factors.append({"factor": "Overdue service interval", "value": f"{int(row['days_since_service'])} days"})
    if row["vehicle_age_yrs"] >= 6:
        factors.append({"factor": "Aging asset", "value": f"{int(row['vehicle_age_yrs'])} years old"})
    if row["recent_30d_breakdown_alerts"] > 0:
        factors.append({"factor": "Recent breakdown alerts", "value": f"{int(row['recent_30d_breakdown_alerts'])} events (30d)"})
    if not factors:
        factors.append({"factor": "Normal wear profile", "value": f"{row['km_since_service']:,.0f} km since service"})

    if prob >= 0.50:
        tier = "HIGH"
        action = "Schedule preventive workshop inspection within 7 days (check fuel injectors, brakes & suspension)."
    elif prob >= 0.25:
        tier = "MEDIUM"
        action = "Monitor fuel burn & queue preventive servicing within next 14–21 days."
    else:
        tier = "LOW"
        action = "Continue standard operating schedule."
    return tier, factors[:3], action


def train_and_score_maintenance_risk(
    vehicles_df: pd.DataFrame,
    deliveries_df: pd.DataFrame,
    fuel_df: pd.DataFrame,
    maint_df: pd.DataFrame,
    save_artifacts: bool = True,
) -> MaintenanceRiskResult:
    # Weekly snapshots from TRAIN_START to TEST_END + LATEST_SCORE_DATE
    snap_dates: list[date] = []
    cur = TRAIN_START
    while cur <= TEST_END:
        snap_dates.append(cur)
        cur += timedelta(days=7)
    snap_dates.append(LATEST_SCORE_DATE)

    snaps = build_vehicle_snapshots(vehicles_df, deliveries_df, fuel_df, maint_df, snap_dates)

    train_df = snaps[(snaps["as_of_date"] >= TRAIN_START) & (snaps["as_of_date"] <= TRAIN_END)].copy()
    test_df = snaps[(snaps["as_of_date"] >= TEST_START) & (snaps["as_of_date"] <= TEST_END)].copy()
    latest_df = snaps[snaps["as_of_date"] == LATEST_SCORE_DATE].copy()

    X_train, y_train = train_df[FEATURE_COLS], train_df["target_unplanned_30d"].to_numpy()
    X_test, y_test = test_df[FEATURE_COLS], test_df["target_unplanned_30d"].to_numpy()

    # Heuristic Baseline: normalized rule score based strictly on km_since_service & days_since_service
    base_raw = (test_df["km_since_service"] / 15000.0) * 0.6 + (test_df["days_since_service"] / 100.0) * 0.4
    base_probs = np.clip(base_raw.to_numpy(), 0.01, 0.99)
    baseline_metrics = _eval_classifier(y_test, base_probs, threshold=0.60)

    # HistGradientBoostingClassifier with gentle class balancing
    pos_rate = max(0.01, float(y_train.mean()))
    pos_weight = min(4.0, (1.0 - pos_rate) / pos_rate * 0.5)
    sample_w = np.where(y_train == 1, pos_weight, 1.0)

    clf = HistGradientBoostingClassifier(
        max_iter=180,
        learning_rate=0.045,
        max_depth=4,
        min_samples_leaf=25,
        l2_regularization=1.5,
        random_state=42,
    )
    clf.fit(X_train, y_train, sample_weight=sample_w)

    test_probs = clf.predict_proba(X_test)[:, 1]
    model_metrics = _eval_classifier(y_test, test_probs, threshold=0.42)

    # Permutation importance on strict temporal holdout
    perm = permutation_importance(clf, X_test, y_test, scoring="average_precision", n_repeats=10, random_state=42)
    raw_imp = {col: max(0.0, float(val)) for col, val in zip(FEATURE_COLS, perm.importances_mean)}
    imp_sum = sum(raw_imp.values()) or 1.0
    feat_imp = {k: round(v / imp_sum, 4) for k, v in sorted(raw_imp.items(), key=lambda kv: kv[1], reverse=True)}

    # Score latest fleet snapshot (all 80 vehicles as of 2026-11-30)
    latest_probs = clf.predict_proba(latest_df[FEATURE_COLS])[:, 1]
    scored_rows: list[dict[str, Any]] = []
    for (_, row), prob in zip(latest_df.iterrows(), latest_probs):
        tier, factors, action = _explain_vehicle_risk(row, float(prob))
        scored_rows.append(
            {
                "vehicle_id": int(row["vehicle_id"]),
                "as_of_date": LATEST_SCORE_DATE,
                "risk_probability": round(float(prob), 4),
                "risk_tier": tier,
                "days_since_service": int(row["days_since_service"]),
                "km_since_service": round(float(row["km_since_service"]), 2),
                "recent_fuel_drop_pct": round(float(row["recent_30d_fuel_drop_pct"]), 2),
                "top_risk_factors": factors,
                "recommended_action": action,
            }
        )
    latest_scores_df = pd.DataFrame(scored_rows).sort_values("risk_probability", ascending=False).reset_index(drop=True)

    result = MaintenanceRiskResult(
        model_metrics=model_metrics,
        baseline_metrics=baseline_metrics,
        feature_importance=feat_imp,
        latest_scores_df=latest_scores_df,
        train_start=TRAIN_START,
        train_end=TRAIN_END,
        test_start=TEST_START,
        test_end=TEST_END,
    )

    if save_artifacts:
        ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)
        joblib.dump({"model": clf, "feature_cols": FEATURE_COLS}, ARTIFACTS_DIR / "maintenance_risk_model.joblib")
        (ARTIFACTS_DIR / "maintenance_risk_eval.json").write_text(
            json.dumps(
                {
                    "model_name": "maintenance_risk_classifier",
                    "algorithm": "HistGradientBoostingClassifier (30-Day Embargo Temporal Split)",
                    "train_window": [str(TRAIN_START), str(TRAIN_END)],
                    "embargo_gap": ["2026-07-01", "2026-07-31"],
                    "test_window": [str(TEST_START), str(TEST_END)],
                    "train_positive_rate": round(float(y_train.mean()), 4),
                    "test_positive_rate": round(float(y_test.mean()), 4),
                    "baseline_metrics": baseline_metrics,
                    "model_metrics": model_metrics,
                    "feature_importance": feat_imp,
                    "latest_risk_distribution": latest_scores_df["risk_tier"].value_counts().to_dict(),
                },
                indent=2,
            ),
            encoding="utf-8",
        )

    return result
