"""Fuel Consumption Anomaly Detection Pipeline (Baseline Residual Z-Score vs Isolation Forest).

Zero-Leakage Protocol:
  - `is_injected_anomaly` is strictly held out for offline evaluation and NEVER used as a feature.
  - Peer class baselines & Isolation Forest parameters are fitted strictly on the training period
    (2025-06-01 to 2026-07-31) and evaluated on the future holdout (2026-08-01 to 2026-11-30).
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from datetime import date
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import IsolationForest
from sklearn.metrics import average_precision_score, f1_score, precision_score, recall_score, roc_auc_score
from sklearn.preprocessing import StandardScaler

ARTIFACTS_DIR = Path(__file__).parent / "artifacts"
TRAIN_END = date(2026, 7, 31)
TEST_START = date(2026, 8, 1)

FEATURE_COLS = [
    "eff_ratio_to_rated",
    "eff_vs_veh_rolling5",
    "cost_per_km_vs_peer",
    "fuel_per_100km_ratio",
    "distance_since_last_km",
    "vehicle_age_yrs",
]


@dataclass
class FuelAnomalyResult:
    model_metrics: dict[str, float]
    baseline_metrics: dict[str, float]
    feature_importance: dict[str, float]
    scored_df: pd.DataFrame
    train_start: date
    train_end: date
    test_start: date
    test_end: date


FUEL_NUMERIC_COLS = (
    "distance_since_last_km",
    "fuel_units",
    "total_cost_inr",
    "rated_km_per_unit",
    "model_year",
)


def _to_float64(series: pd.Series) -> pd.Series:
    """Coerce Decimal/object/numeric series to float64, turning missing/invalid values into NaN."""
    return pd.to_numeric(series, errors="coerce").astype("float64")


def build_fuel_features(fuel_df: pd.DataFrame, vehicles_df: pd.DataFrame) -> pd.DataFrame:
    df = fuel_df.merge(
        vehicles_df[["vehicle_id", "vehicle_type", "fuel_type", "model_year", "rated_km_per_unit", "registration_no", "hub_city"]],
        on="vehicle_id",
        how="left",
    ).copy()
    df["refuel_date"] = pd.to_datetime(df["refuel_date"]).dt.date

    # PostgreSQL NUMERIC columns load via psycopg as decimal.Decimal (object dtype);
    # coerce numeric feature inputs to float64 before division, rolling, and clipping.
    for col in FUEL_NUMERIC_COLS:
        df[col] = _to_float64(df[col])

    df["km_per_unit"] = df["distance_since_last_km"] / df["fuel_units"].where(df["fuel_units"] > 0.0)
    df["cost_per_km_inr"] = df["total_cost_inr"] / df["distance_since_last_km"].where(df["distance_since_last_km"] > 0.0)
    df = df.sort_values(["vehicle_id", "refuel_date", "fuel_record_id"]).reset_index(drop=True)

    # Strictly causal trailing 5-refuel median per vehicle (shifted by 1 -> zero current-row leakage)
    df["veh_rolling5_kpu"] = (
        df.groupby("vehicle_id")["km_per_unit"]
        .transform(lambda s: s.shift(1).rolling(5, min_periods=1).median())
        .fillna(df["rated_km_per_unit"])
        .astype("float64")
    )

    valid_rated = df["rated_km_per_unit"].where(df["rated_km_per_unit"] > 0.0)
    df["eff_ratio_to_rated"] = df["km_per_unit"] / valid_rated
    df["eff_vs_veh_rolling5"] = df["km_per_unit"] / df["veh_rolling5_kpu"].clip(lower=0.5)
    df["fuel_per_100km_ratio"] = (100.0 / df["km_per_unit"].clip(lower=0.5)) / (100.0 / valid_rated)
    df["vehicle_age_yrs"] = 2026.0 - df["model_year"]
    return df


def _eval_binary(y_true: np.ndarray, scores: np.ndarray, preds: np.ndarray) -> dict[str, float]:
    top50_idx = np.argsort(scores)[::-1][:50]
    p_at_50 = float(y_true[top50_idx].mean()) if len(top50_idx) > 0 else 0.0
    return {
        "pr_auc": round(float(average_precision_score(y_true, scores)), 4),
        "roc_auc": round(float(roc_auc_score(y_true, scores)), 4),
        "precision": round(float(precision_score(y_true, preds, zero_division=0)), 4),
        "recall": round(float(recall_score(y_true, preds, zero_division=0)), 4),
        "f1": round(float(f1_score(y_true, preds, zero_division=0)), 4),
        "precision_at_50": round(p_at_50, 4),
    }


def train_and_score_fuel_anomalies(
    fuel_df: pd.DataFrame,
    vehicles_df: pd.DataFrame,
    save_artifacts: bool = True,
) -> FuelAnomalyResult:
    df = build_fuel_features(fuel_df, vehicles_df)

    train_mask = df["refuel_date"] <= TRAIN_END
    test_mask = df["refuel_date"] >= TEST_START

    # Fit peer class statistics strictly on training split (prevents distribution leakage)
    peer_stats = (
        df.loc[train_mask]
        .groupby(["vehicle_type", "fuel_type"])
        .agg(
            peer_med_cost_km=("cost_per_km_inr", "median"),
            peer_med_eff=("eff_ratio_to_rated", "median"),
            peer_mad_eff=(
                "eff_ratio_to_rated",
                lambda s: float(np.nanmedian(np.abs(s.dropna() - np.nanmedian(s.dropna())))) if s.notna().any() else 0.0,
            ),
        )
        .reset_index()
    )
    df = df.merge(peer_stats, on=["vehicle_type", "fuel_type"], how="left")
    df["cost_per_km_vs_peer"] = df["cost_per_km_inr"] / df["peer_med_cost_km"].clip(lower=0.5)

    # Robust MAD residual z-score (Baseline detector)
    mad_scale = (df["peer_mad_eff"] * 1.4826).clip(lower=0.03)
    df["residual_zscore"] = (df["eff_ratio_to_rated"] - df["peer_med_eff"]) / mad_scale
    df["baseline_score"] = -df["residual_zscore"]  # higher = more abnormally low efficiency
    df["baseline_pred"] = (df["residual_zscore"] < -2.6).astype(int)

    # Isolation Forest fitted strictly on training features
    scaler = StandardScaler()
    X_train = scaler.fit_transform(df.loc[train_mask, FEATURE_COLS].fillna(0.0))
    X_all = scaler.transform(df[FEATURE_COLS].fillna(0.0))

    iso = IsolationForest(
        n_estimators=200,
        contamination=0.04,
        max_samples=2048,
        random_state=42,
        n_jobs=-1,
    )
    iso.fit(X_train)

    # Raw decision_function: negative = anomalous. Combine with directional excess-burn gate
    raw_iso = -iso.decision_function(X_all)  # higher = more anomalous
    # Directional gate: only excess fuel consumption (eff_ratio_to_rated < 0.85) is operational fuel waste/pilferage
    z_safe = df["residual_zscore"].fillna(0.0)
    directional_score = np.where(df["eff_ratio_to_rated"] < 0.86, raw_iso + np.clip(-z_safe * 0.08, 0, 1.5), raw_iso - 0.5)
    df["isolation_score"] = np.round(directional_score, 4)

    # Calibrate threshold strictly on training distribution (97.8th percentile of train directional_score)
    train_threshold = float(np.quantile(directional_score[train_mask], 0.978))
    df["is_anomaly"] = (directional_score >= train_threshold) & (df["eff_ratio_to_rated"] < 0.80)

    # Severity tiers & human-readable operational explanations
    def classify_row(row: pd.Series) -> tuple[str, str]:
        if not row["is_anomaly"]:
            return "normal", "Fuel efficiency within expected peer operating range."
        pct_below = (1.0 - float(row["eff_ratio_to_rated"])) * 100.0
        drop_vs_hist = (1.0 - float(row["eff_vs_veh_rolling5"])) * 100.0
        if pct_below >= 30.0 or drop_vs_hist >= 28.0:
            sev = "critical"
            cause = "sharp sudden spike consistent with potential fuel pilferage or unauthorized siphon"
        else:
            sev = "warning"
            cause = "sustained efficiency drop consistent with injector/engine degradation"
        expl = (
            f"Observed {row['km_per_unit']:.2f} km/unit vs rated {row['rated_km_per_unit']:.2f} "
            f"({pct_below:.1f}% below rated; z={row['residual_zscore']:.2f}) — {cause}."
        )
        return sev, expl

    sev_expl = df.apply(classify_row, axis=1)
    df["severity"] = [x[0] for x in sev_expl]
    df["explanation"] = [x[1] for x in sev_expl]

    # Evaluate strictly on future holdout test period
    y_test = df.loc[test_mask, "is_injected_anomaly"].astype(int).to_numpy()
    base_metrics = _eval_binary(
        y_test,
        df.loc[test_mask, "baseline_score"].to_numpy(),
        df.loc[test_mask, "baseline_pred"].to_numpy(),
    )
    model_metrics = _eval_binary(
        y_test,
        df.loc[test_mask, "isolation_score"].to_numpy(),
        df.loc[test_mask, "is_anomaly"].astype(int).to_numpy(),
    )

    # Feature attribution proxy: absolute correlation with anomaly score on holdout
    feat_imp = {}
    for col in FEATURE_COLS:
        corr = float(abs(np.corrcoef(df.loc[test_mask, col].fillna(0.0), df.loc[test_mask, "isolation_score"])[0, 1]))
        feat_imp[col] = round(0.0 if np.isnan(corr) else corr, 4)
    total_imp = sum(feat_imp.values()) or 1.0
    feat_imp = {k: round(v / total_imp, 4) for k, v in sorted(feat_imp.items(), key=lambda kv: kv[1], reverse=True)}

    scored_cols = [
        "fuel_record_id",
        "vehicle_id",
        "refuel_date",
        "km_per_unit",
        "rated_km_per_unit",
        "residual_zscore",
        "isolation_score",
        "is_anomaly",
        "severity",
        "explanation",
    ]
    scored_df = df[scored_cols].rename(columns={"rated_km_per_unit": "expected_km_per_unit"}).copy()
    scored_df["km_per_unit"] = scored_df["km_per_unit"].round(3)
    scored_df["expected_km_per_unit"] = scored_df["expected_km_per_unit"].round(3)
    scored_df["residual_zscore"] = scored_df["residual_zscore"].round(4)

    result = FuelAnomalyResult(
        model_metrics=model_metrics,
        baseline_metrics=base_metrics,
        feature_importance=feat_imp,
        scored_df=scored_df,
        train_start=df.loc[train_mask, "refuel_date"].min(),
        train_end=TRAIN_END,
        test_start=TEST_START,
        test_end=df.loc[test_mask, "refuel_date"].max(),
    )

    if save_artifacts:
        ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)
        joblib.dump(
            {
                "scaler": scaler,
                "model": iso,
                "peer_stats": peer_stats,
                "threshold": train_threshold,
                "feature_cols": FEATURE_COLS,
            },
            ARTIFACTS_DIR / "fuel_anomaly_model.joblib",
        )
        (ARTIFACTS_DIR / "fuel_anomaly_eval.json").write_text(
            json.dumps(
                {
                    "model_name": "fuel_anomaly_detector",
                    "algorithm": "IsolationForest + Peer Residual Directionality",
                    "train_window": [str(result.train_start), str(result.train_end)],
                    "test_window": [str(result.test_start), str(result.test_end)],
                    "baseline_metrics": result.baseline_metrics,
                    "model_metrics": result.model_metrics,
                    "feature_importance": result.feature_importance,
                    "total_scored": len(scored_df),
                    "total_flagged_anomalies": int(scored_df["is_anomaly"].sum()),
                },
                indent=2,
            ),
            encoding="utf-8",
        )

    return result
