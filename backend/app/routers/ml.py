"""Machine Learning Telemetry, Fuel Anomalies & Maintenance Risk API."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Query

from backend.app.core.config import get_settings
from backend.app.core.db import fetch_all, fetch_one
from backend.app.core.security import get_current_user, require_roles, resolve_hub_scope

router = APIRouter(prefix="/api/ml", tags=["Machine Learning Intelligence"])


@router.get("/runs")
def list_model_runs(_user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    rows = fetch_all(
        """
        SELECT
            run_id::text, model_name, model_version, algorithm,
            train_start_date, train_end_date, test_start_date, test_end_date,
            baseline_metrics, model_metrics, feature_importance, notes, created_at
        FROM ml.model_runs
        ORDER BY created_at DESC;
        """
    )
    return {"runs": rows}


@router.get("/fuel-anomalies")
def list_fuel_anomalies(
    hub_city: str | None = Query(default=None),
    only_anomalies: bool = Query(default=True),
    limit: int = Query(default=50, ge=5, le=200),
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    effective_hub = resolve_hub_scope(current_user, hub_city)
    clauses = []
    params: list[Any] = []
    if only_anomalies:
        clauses.append("fa.is_anomaly IS TRUE")
    if effective_hub:
        clauses.append("v.hub_city = %s")
        params.append(effective_hub)
    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    params.append(limit)

    count_row = fetch_one(
        f"""
        SELECT COUNT(*) AS total_flagged_count
        FROM ml.fuel_anomalies fa
        JOIN ops.vehicles v ON v.vehicle_id = fa.vehicle_id
        {where};
        """,
        tuple(params[:-1]) if len(params) > 1 else None,
    )

    rows = fetch_all(
        f"""
        SELECT
            fa.anomaly_id, fa.fuel_record_id, fa.vehicle_id,
            v.registration_no, v.hub_city, v.vehicle_type, v.fuel_type,
            fa.refuel_date, fa.km_per_unit, fa.expected_km_per_unit,
            fa.residual_zscore, fa.isolation_score, fa.is_anomaly,
            fa.severity, fa.explanation
        FROM ml.fuel_anomalies fa
        JOIN ops.vehicles v ON v.vehicle_id = fa.vehicle_id
        {where}
        ORDER BY fa.isolation_score DESC, fa.refuel_date DESC
        LIMIT %s;
        """,
        tuple(params),
    )
    return {
        "total_flagged_count": int((count_row or {}).get("total_flagged_count") or len(rows)),
        "anomalies": rows,
    }


@router.get("/maintenance-risk")
def list_maintenance_risk(
    hub_city: str | None = Query(default=None),
    risk_tier: str | None = Query(default=None),
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    effective_hub = resolve_hub_scope(current_user, hub_city)
    clauses = []
    params: list[Any] = []
    if effective_hub:
        clauses.append("v.hub_city = %s")
        params.append(effective_hub)
    if risk_tier:
        clauses.append("mr.risk_tier = %s")
        params.append(risk_tier.upper())
    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""

    rows = fetch_all(
        f"""
        SELECT
            mr.risk_id, mr.vehicle_id, v.registration_no, v.hub_city,
            v.vehicle_type, v.make_model, v.model_year, v.odometer_km,
            mr.as_of_date, mr.risk_probability, mr.risk_tier,
            mr.days_since_service, mr.km_since_service, mr.recent_fuel_drop_pct,
            mr.top_risk_factors, mr.recommended_action
        FROM ml.maintenance_risk mr
        JOIN ops.vehicles v ON v.vehicle_id = mr.vehicle_id
        {where}
        ORDER BY mr.risk_probability DESC;
        """,
        tuple(params),
    )
    return {"predictions": rows}


@router.post("/rescore")
def trigger_ml_rescore(
    _user: dict[str, Any] = Depends(require_roles("admin", "ops_manager")),
) -> dict[str, Any]:
    from ml.score_and_persist import run_ml_pipeline

    settings = get_settings()
    out = run_ml_pipeline(from_csv=False, db_url=settings.DATABASE_URL)
    return {"status": "rescored", **out}
