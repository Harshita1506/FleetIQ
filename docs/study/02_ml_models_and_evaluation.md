# Study Guide 02 — Machine Learning Models, Zero-Leakage Splits & Evaluation Artifacts

> **Navigation:** [Study Hub Home](./README.md) | [01 SQL & Data Pipeline](./01_sql_and_data_pipeline.md) | **02 ML Models** | [03 Backend & AI](./03_backend_rbac_and_ai.md) | [04 Frontend UI](./04_frontend_and_geospatial_ui.md) | [05 BI, Infra & Config](./05_bi_infra_and_config.md)

This study guide covers **all 8 files** under `ml/` and `ml/artifacts/`. FleetIQ ships two production-disciplined tabular ML pipelines built with `scikit-learn`, `pandas`, `numpy`, and `joblib`—both engineered with strict chronological splits, explicit baseline benchmarks, zero target leakage, and SQL persistence into `ml.*`.

---

## ML Training, Embargo & Persistence Architecture

```mermaid
flowchart TD
    subgraph Sources["Input Data (Live DB or Offline CSV)"]
        DB["ops.vehicles, ops.deliveries, ops.fuel_records, ops.maintenance_records"]
        CSV["data_pipeline/generated_raw/*.csv (--from-csv mode)"]
    end

    ORCH["ml/score_and_persist.py (run_ml_pipeline)"]

    subgraph Model1["Model 1: ml/fuel_anomaly.py"]
        F_FEAT["Causal Features (shift(1) rolling-5 median, peer MAD fit on train <= 2026-07-31)"]
        F_MOD["StandardScaler + IsolationForest (200 trees) + Directional Excess-Burn Gate"]
        F_OUT["fuel_anomaly_model.joblib + fuel_anomaly_eval.json"]
    end

    subgraph Model2["Model 2: ml/maintenance_risk.py"]
        M_FEAT["Weekly Point-in-Time Snapshots (<= t) + Historical Odometer Reconstruction"]
        M_SPLIT["Train <= 2026-06-30 | 30-Day Embargo (2026-07) | Test 2026-08..10"]
        M_MOD["HistGradientBoostingClassifier + Permutation Importance + 2026-11-30 Scoring"]
        M_OUT["maintenance_risk_model.joblib + maintenance_risk_eval.json"]
    end

    subgraph Persist["PostgreSQL ml.* Persistence (Atomic TRUNCATE + INSERT)"]
        RUNS["ml.model_runs (UUID, windows, JSONB metrics & importances)"]
        FA["ml.fuel_anomalies (9,877 scored, 235 flagged)"]
        MR["ml.maintenance_risk (80 vehicles as of 2026-11-30: 45 LOW, 20 MED, 15 HIGH)"]
    end

    DB --> ORCH
    CSV --> ORCH
    ORCH --> F_FEAT --> F_MOD --> F_OUT
    ORCH --> M_FEAT --> M_SPLIT --> M_MOD --> M_OUT
    F_MOD --> RUNS
    F_MOD --> FA
    M_MOD --> RUNS
    M_MOD --> MR
```

---

## Part A — ML Pipeline Code (`ml/`)

### 1. `ml/__init__.py`

- **Basic Functionality (What it does):** Declares `ml/` as an importable Python package with a lightweight module docstring (`"FleetIQ Machine Learning — Fuel Anomaly Detection & Preventive Maintenance Risk."`).
- **Key Concepts to Study:**
  - **Cold-Start Hygiene for ML-Backed APIs:** Never import `scikit-learn`, `pandas`, or `joblib` in `__init__.py`. Because `backend/app/routers/ml.py` lazily imports `ml.score_and_persist.run_ml_pipeline` only when `POST /api/ml/rescore` is called, keeping `ml/__init__.py` empty keeps FastAPI startup fast and memory footprint small on Cloud Run.
- **What Is Done in the Code:** Docstring only; zero runtime imports or side effects.
- **How It Connects to the Rest of FleetIQ:** Imported lazily by `backend/app/routers/ml.py` and invoked directly via `python -m ml.score_and_persist`.

---

### 2. `ml/fuel_anomaly.py`

- **Basic Functionality (What it does):** Trains an unsupervised **Fuel Consumption Anomaly Detector** (`StandardScaler` + `IsolationForest` + peer-class residual directionality) on historical refuels (`<= 2026-07-31`), evaluates it on a future holdout window (`2026-08-01..2026-11-30`) against a robust MAD z-score baseline, assigns severity (`normal` / `warning` / `critical`) and human-readable explanations, and writes model + evaluation artifacts.
- **Key Concepts to Study:**
  - **Isolation Forest (`IsolationForest`):** An ensemble of random decision trees that isolates observations by randomly selecting a feature and split value. Anomalies require fewer splits (shorter average path length) to isolate than dense normal points.
  - **Robust Peer Statistics (Median & MAD):** Mean and standard deviation are distorted by the very fuel-pilferage outliers we want to detect. Using median and **Median Absolute Deviation (MAD)** grouped by `(vehicle_type, fuel_type)` yields outlier-resistant peer baselines.
  - **Directional Anomaly Gating:** Standard `IsolationForest` flags *both* tails (abnormally high efficiency *and* abnormally low efficiency). Adding a directional excess-burn gate (`eff_ratio_to_rated < 0.80` for flagging, `< 0.86` for score boost) eliminates false positives from unusually efficient highway trips.
  - **Zero Distribution & Label Leakage:**
    1. `is_injected_anomaly` is **never** included in `FEATURE_COLS`—it is strictly an offline evaluation label (`y_test`).
    2. Vehicle rolling baselines use `s.shift(1).rolling(5, min_periods=1).median()` so the current refuel never influences its own baseline.
    3. Peer medians/MAD, `StandardScaler`, `IsolationForest`, and the `97.8th` percentile decision threshold are all fit **exclusively** on `train_mask` (`refuel_date <= 2026-07-31`).
  - **Imbalanced Evaluation Metrics:** Uses **PR-AUC** (Precision-Recall AUC), **ROC-AUC**, **Precision**, **Recall**, **F1**, and **Precision@50** (operational audit queue precision for the top 50 alerts).
- **What Is Done in the Code:**
  - `FEATURE_COLS` (6 features): `eff_ratio_to_rated`, `eff_vs_veh_rolling5`, `cost_per_km_vs_peer`, `fuel_per_100km_ratio`, `distance_since_last_km`, `vehicle_age_yrs`.
  - `build_fuel_features(fuel_df, vehicles_df)`: Sorts chronologically per vehicle, computes causal `.shift(1)` rolling-5 medians and efficiency ratios.
  - `_eval_binary(y_true, scores, preds)`: Computes all 6 evaluation metrics.
  - `train_and_score_fuel_anomalies(fuel_df, vehicles_df, save_artifacts=True) -> FuelAnomalyResult`:
    - Fits `IsolationForest(n_estimators=200, contamination=0.04, max_samples=2048, random_state=42)` on scaled training features.
    - Calibrates `train_threshold` at the `97.8th` percentile of training directional scores.
    - Flags anomalies where `directional_score >= train_threshold` AND `eff_ratio_to_rated < 0.80`.
    - Classifies `critical` (`>= 30%` below rated OR `>= 28%` drop vs rolling-5), `warning`, or `normal` with structured explanation strings.
    - Saves `fuel_anomaly_model.joblib` and `fuel_anomaly_eval.json`.
- **How It Connects to the Rest of FleetIQ:** Called by `ml/score_and_persist.py`, persisted to `ml.fuel_anomalies` and `ml.model_runs`, exposed via `GET /api/ml/fuel-anomalies` and `GET /api/vehicles/{vehicle_id}`, and queried by LangGraph's `vehicle_health_analyst_node`.

---

### 3. `ml/maintenance_risk.py`

- **Basic Functionality (What it does):** Trains a supervised **30-Day Preventive Maintenance Risk Classifier** (`HistGradientBoostingClassifier`) on weekly point-in-time vehicle snapshots to predict the probability of an unplanned breakdown within `(t, t + 30 days]`, benchmarks it against a mileage/days heuristic baseline using a strict **30-day temporal embargo**, computes holdout permutation importance, and scores all 80 vehicles as of `2026-11-30`.
- **Key Concepts to Study:**
  - **Why a 30-Day Temporal Embargo Is Non-Negotiable:** Because the target label on snapshot date `t` inspects future maintenance logs in `(t, t + 30 days]`, a naive train/test cutoff on `2026-07-31` would let training rows from mid-July observe August breakdowns that also appear in the test set! Quarantining **`2026-07-01..2026-07-31`** guarantees training labels (`<= 2026-06-30`, observing at most through `2026-07-30`) have **zero overlap** with test snapshots (`>= 2026-08-01`).
  - **Point-in-Time Odometer Reconstruction:** Reading the final `ops.vehicles.odometer_km` column directly would leak future mileage into historical snapshots. Instead, `build_vehicle_snapshots()` reconstructs `odometer_at_snapshot_km = base_odo + cumulative_km(order_date <= as_of)`.
  - **Histogram-Based Gradient Boosting (`HistGradientBoostingClassifier`):** Fast, native-missing-value-capable GBDT (inspired by LightGBM) with L2 regularization (`l2_regularization=1.5`) and shallow trees (`max_depth=4`, `min_samples_leaf=25`) to prevent overfitting on 80-vehicle panel data.
  - **Class Imbalance & Calibration:** With ~11.6% positive rate, applies gentle sample weighting (`min(4.0, (1 - pos_rate) / pos_rate * 0.5)`) and evaluates **Brier Score** alongside **PR-AUC**, **ROC-AUC**, and **Precision@Top15%** (simulating limited workshop capacity).
  - **Holdout Permutation Importance:** Measures true generalization contribution of each feature by shuffling one feature at a time on the unseen test set (10 repeats, `scoring="average_precision"`).
- **What Is Done in the Code:**
  - Date windows: `TRAIN_START = 2025-07-01`, `TRAIN_END = 2026-06-30`, Embargo `2026-07-01..2026-07-31`, `TEST_START = 2026-08-01`, `TEST_END = 2026-10-31`, `LATEST_SCORE_DATE = 2026-11-30`.
  - `FEATURE_COLS` (11 features): `vehicle_age_yrs`, `odometer_at_snapshot_km`, `days_since_service`, `km_since_service`, `prior_unplanned_180d`, `prior_downtime_hrs_180d`, `recent_30d_km`, `recent_30d_deliveries`, `recent_30d_fuel_drop_pct`, `recent_30d_breakdown_alerts`, `is_heavy_or_medium`.
  - `_explain_vehicle_risk(row, prob)`: Assigns risk tier (`HIGH >= 0.50`, `MEDIUM >= 0.25`, `LOW < 0.25`), generates top-3 human-readable risk factor explanations, and recommends workshop actions.
  - `train_and_score_maintenance_risk(...) -> MaintenanceRiskResult`: Benchmarks heuristic `(km_since/15000)*0.6 + (days_since/100)*0.4` (`threshold=0.60`), trains `HistGradientBoostingClassifier` (`threshold=0.42`), computes permutation importance, scores `2026-11-30`, and writes artifacts.
- **How It Connects to the Rest of FleetIQ:** Called by `ml/score_and_persist.py`, persisted to `ml.maintenance_risk` and `ml.model_runs`, served by `GET /api/ml/maintenance-risk`, `GET /api/fleet/overview` (risk counts & operational alerts), `GET /api/vehicles/health`, `GET /api/vehicles/{vehicle_id}`, and LangGraph's `vehicle_health_analyst_node`.

---

### 4. `ml/score_and_persist.py`

- **Basic Functionality (What it does):** Unified orchestrator for both ML models supporting two execution modes: live PostgreSQL mode (reads `ops.*`, writes `ml/artifacts/*`, atomically refreshes `ml.*`) and offline CSV mode (`--from-csv`, reads `data_pipeline/generated_raw/*.csv` and writes `ml/artifacts/*`).
- **Key Concepts to Study:**
  - **Atomic Batch Scoring Persistence:** Executes `TRUNCATE TABLE ml.fuel_anomalies, ml.maintenance_risk, ml.model_runs CASCADE;` followed by `cur.executemany()` inserts inside a single database transaction (`conn.commit()`), ensuring dashboards never see partial or duplicate scoring runs.
  - **Dual CLI + API Invocation Pattern:** Exposes `run_ml_pipeline(from_csv=False, db_url=None)` as a clean Python function so both the CLI (`python -m ml.score_and_persist`) and FastAPI (`POST /api/ml/rescore`) share the exact same execution codepath.
- **What Is Done in the Code:**
  - `load_frames_from_csv()` / `load_frames_from_db(conn)`: Loads the 4 required tables (`vehicles`, `deliveries`, `fuel_records`, `maintenance_records`).
  - `persist_to_db(conn, fuel_res, maint_res)`: Persists `v1.0.0` `ml.model_runs` metadata rows (with JSONB metrics & feature importances) and bulk-inserts all scored fuel and maintenance rows, returning `{"fuel_run_id", "maintenance_run_id"}`.
  - `main()`: Parses `--from-csv` flag and prints JSON metrics summary.
- **How It Connects to the Rest of FleetIQ:** Invoked from the terminal after `etl_load`, and lazily imported inside `POST /api/ml/rescore` (`admin` and `ops_manager` only).

---

## Part B — Persisted Model & Evaluation Artifacts (`ml/artifacts/`)

### 5. `ml/artifacts/fuel_anomaly_eval.json`

- **Basic Functionality (What it does):** Stores the serialized offline evaluation report for Model 1 (`fuel_anomaly_detector`) on the `2026-08-01..2026-11-30` future holdout window.
- **Key Concepts to Study:**
  - **Artifact-Driven CI Regression Gates:** Storing structured JSON evaluation reports lets automated pytest suites verify temporal split hygiene and metric floors without retraining models on every test run.
- **What Is Done in the Code (Verified Values on Disk):**
  - `train_window`: `["2025-06-01", "2026-07-31"]` | `test_window`: `["2026-08-01", "2026-11-30"]`
  - **Baseline (Peer MAD Z-Score):** `PR-AUC = 1.0`, `ROC-AUC = 1.0`, `Precision = 0.8023`, `Recall = 1.0`, `F1 = 0.8903`, `Precision@50 = 1.0`
  - **Model (IsolationForest + Directionality):** `PR-AUC = 1.0`, `ROC-AUC = 1.0`, **`Precision = 0.9452`** (+14.3 pp lift), `Recall = 1.0`, **`F1 = 0.9718`** (+0.0815 lift), `Precision@50 = 1.0`
  - Top `feature_importance`: `fuel_per_100km_ratio (0.2485)`, `cost_per_km_vs_peer (0.2440)`, `eff_ratio_to_rated (0.2428)`, `eff_vs_veh_rolling5 (0.1679)`.
  - Volume: `total_scored = 9877`, `total_flagged_anomalies = 235`.
- **How It Connects to the Rest of FleetIQ:** Written by `ml/fuel_anomaly.py`; asserted by `backend/tests/test_ml_leakage_and_metrics.py` (`train_window[1] < test_window[0]`, `pr_auc >= 0.85`, `precision_at_50 >= 0.85`).

---

### 6. `ml/artifacts/fuel_anomaly_model.joblib`

- **Basic Functionality (What it does):** Serialized binary `joblib` bundle (~9.5 MB) containing the fitted `StandardScaler`, 200-tree `IsolationForest`, training-split `peer_stats` DataFrame, calibrated `threshold`, and ordered `feature_cols` list.
- **Key Concepts to Study:**
  - **Bundling Preprocessing + Threshold + Model:** Serializing the scaler, peer statistics, and calibrated decision threshold *alongside* the estimator prevents train/serve skew when reloading the model for inference.
  - **Scikit-Learn Version Coupling:** Binary `joblib` pickles depend on the exact `scikit-learn` minor version; always regenerate via `python -m ml.score_and_persist` after upgrading `scikit-learn`.
- **What Is Done in the Code:** Saved via `joblib.dump({"scaler", "model", "peer_stats", "threshold", "feature_cols"}, ...)` in `ml/fuel_anomaly.py`.
- **How It Connects to the Rest of FleetIQ:** Produced alongside `fuel_anomaly_eval.json` whenever `score_and_persist` or `POST /api/ml/rescore` executes.

---

### 7. `ml/artifacts/maintenance_risk_eval.json`

- **Basic Functionality (What it does):** Stores the serialized offline evaluation report for Model 2 (`maintenance_risk_classifier`), proving both the 30-day embargo gap and substantial lift over the mileage/days heuristic baseline.
- **Key Concepts to Study:**
  - **Honest Tabular ML Performance:** Unlike synthetic outlier detection, predicting real-style stochastic breakdowns 30 days ahead is inherently noisy (~12% base rate). A `0.4033` PR-AUC (+2.3x over the `0.1751` baseline) and `0.7557` ROC-AUC (+0.1364 lift) with improved Brier calibration (`0.1190` vs `0.1308`) represent realistic, trustworthy predictive lift.
- **What Is Done in the Code (Verified Values on Disk):**
  - Windows: `train_window = ["2025-07-01", "2026-06-30"]`, `embargo_gap = ["2026-07-01", "2026-07-31"]`, `test_window = ["2026-08-01", "2026-10-31"]`
  - Positive rates: `train_positive_rate = 0.1156`, `test_positive_rate = 0.1212`
  - **Heuristic Baseline:** `PR-AUC = 0.1751`, `ROC-AUC = 0.6193`, `Precision@Top15% = 0.1538`, `Brier = 0.1308`
  - **HistGradientBoosting Model:** `PR-AUC = 0.4033`, `ROC-AUC = 0.7557`, `Precision = 0.30`, `Recall = 0.5238`, `F1 = 0.3815`, `Precision@Top15% = 0.3333`, `Brier = 0.1190`
  - Top `feature_importance`: `vehicle_age_yrs (0.3329)`, `odometer_at_snapshot_km (0.2789)`, `days_since_service (0.1759)`, `recent_30d_fuel_drop_pct (0.0685)`, `prior_unplanned_180d (0.0624)`.
  - `latest_risk_distribution` (80 vehicles as of `2026-11-30`): `LOW: 45`, `MEDIUM: 20`, `HIGH: 15`.
- **How It Connects to the Rest of FleetIQ:** Written by `ml/maintenance_risk.py`; asserted by `backend/tests/test_ml_leakage_and_metrics.py` (strict embargo ordering + `pr_auc > baseline + 0.10` + `roc_auc > baseline + 0.05`).

---

### 8. `ml/artifacts/maintenance_risk_model.joblib`

- **Basic Functionality (What it does):** Serialized binary `joblib` bundle (~257 KB) storing the trained `HistGradientBoostingClassifier` and its ordered 11-element `feature_cols` list.
- **Key Concepts to Study:**
  - **Feature Schema Alignment:** Storing `feature_cols` alongside the fitted estimator guarantees that any future inference script passes columns in the exact order expected by the tree splits.
- **What Is Done in the Code:** Saved via `joblib.dump({"model": clf, "feature_cols": FEATURE_COLS}, ...)` in `ml/maintenance_risk.py`.
- **How It Connects to the Rest of FleetIQ:** Produced alongside `maintenance_risk_eval.json` whenever `score_and_persist` or `POST /api/ml/rescore` executes.
