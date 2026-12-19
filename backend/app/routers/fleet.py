"""Module A: Fleet Performance Command Centre & Driver Analytics APIs."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, status

from backend.app.core.db import fetch_all, fetch_one
from backend.app.core.filters import (
    build_period_clause,
    can_view_financials,
    mask_financial_row,
    mask_financial_rows,
    normalize_optional_int,
    normalize_optional_str,
)
from backend.app.core.security import get_current_user, resolve_hub_scope

router = APIRouter(prefix="/api/fleet", tags=["Module A: Fleet Performance"])
drivers_router = APIRouter(prefix="/api/drivers", tags=["Module A: Driver Analytics"])

_DRIVER_SORT_MAP: dict[str, str] = {
    "otd_desc": "otd_pct DESC NULLS LAST, avg_delay_mins ASC NULLS LAST",
    "otd_asc": "otd_pct ASC NULLS LAST, avg_delay_mins DESC NULLS LAST",
    "delay_desc": "avg_delay_mins DESC NULLS LAST, otd_pct ASC NULLS LAST",
    "deliveries_desc": "total_deliveries DESC, otd_pct DESC NULLS LAST",
    "safety_asc": "dr.safety_rating ASC, otd_pct ASC NULLS LAST",
    "safety_desc": "dr.safety_rating DESC, otd_pct DESC NULLS LAST",
}
_VALID_LICENSE_TIERS = {"LMV", "HMV", "EV_CERT"}


def _build_where(clauses: list[str]) -> str:
    return f"WHERE {' AND '.join(clauses)}" if clauses else ""


def _to_params(params: list[Any]) -> tuple[Any, ...] | None:
    return tuple(params) if params else None


def _build_operational_alerts(
    kpis: dict[str, Any],
    mom: list[dict[str, Any]],
    hub_breakdown: list[dict[str, Any]],
    effective_hub: str | None,
) -> list[dict[str, Any]]:
    alerts: list[dict[str, Any]] = []

    if mom:
        latest = mom[0]
        delta = latest.get("mom_otd_delta_pp")
        if isinstance(delta, (int, float)) and delta < -2.0:
            alerts.append(
                {
                    "id": "mom_otd_decline",
                    "severity": "critical" if delta <= -5.0 else "warning",
                    "category": "sla_performance",
                    "title": f"On-Time Delivery declined {abs(delta):.2f} pp MoM",
                    "message": (
                        f"OTD dropped to {latest.get('otd_pct')}% in {latest.get('year_month')} "
                        f"with average delay {latest.get('avg_delay_mins')} mins."
                    ),
                    "metric_value": delta,
                    "hub_city": effective_hub,
                    "action_route": "/deliveries?is_on_time=false",
                }
            )

    high_risk = int(kpis.get("high_risk_vehicles_count") or 0)
    if high_risk > 0:
        alerts.append(
            {
                "id": "high_risk_vehicles",
                "severity": "critical" if high_risk >= 5 else "warning",
                "category": "maintenance_ml",
                "title": f"{high_risk} vehicles flagged HIGH 30-day breakdown risk",
                "message": "Preventive maintenance model identified vehicles requiring scheduled workshop inspection.",
                "metric_value": high_risk,
                "hub_city": effective_hub,
                "action_route": "/vehicles?risk=HIGH",
            }
        )

    critical_anoms = int(kpis.get("critical_fuel_anomalies_count") or 0)
    if critical_anoms > 0:
        alerts.append(
            {
                "id": "critical_fuel_anomalies",
                "severity": "warning",
                "category": "fuel_ml",
                "title": f"{critical_anoms} critical fuel anomalies detected",
                "message": "Isolation Forest flagged severe fuel-efficiency drops requiring fuel & injector audit.",
                "metric_value": critical_anoms,
                "hub_city": effective_hub,
                "action_route": "/vehicles?tab=fuel",
            }
        )

    if hub_breakdown:
        worst_hub = hub_breakdown[0]
        worst_otd = worst_hub.get("latest_month_otd_pct")
        if isinstance(worst_otd, (int, float)) and worst_otd < 85.0:
            alerts.append(
                {
                    "id": "lowest_hub_otd",
                    "severity": "critical" if worst_otd < 78.0 else "warning",
                    "category": "hub_watchlist",
                    "title": f"{worst_hub.get('hub_city')} hub trailing at {worst_otd:.2f}% OTD",
                    "message": f"Average delay reached {worst_hub.get('avg_delay_mins')} mins across hub corridors.",
                    "metric_value": worst_otd,
                    "hub_city": worst_hub.get("hub_city"),
                    "action_route": f"/routes?hub={worst_hub.get('hub_city')}",
                }
            )

    return alerts


@router.get("/overview")
def fleet_overview(
    hub_city: str | None = Query(default=None),
    period: str | None = Query(default=None),
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    effective_hub = resolve_hub_scope(current_user, hub_city)
    effective_period, del_period_sql, del_period_params = build_period_clause(
        period, "fd.order_date", default="18m"
    )

    del_clauses: list[str] = []
    del_params: list[Any] = []
    if effective_hub:
        del_clauses.append("fd.hub_city = %s")
        del_params.append(effective_hub)
    if del_period_sql:
        del_clauses.append(del_period_sql)
        del_params.extend(del_period_params)
    del_where = _build_where(del_clauses)

    totals = (
        fetch_one(
            f"""
            SELECT
                COUNT(*) AS total_deliveries,
                SUM(fd.is_completed) AS completed_deliveries,
                COUNT(*) FILTER (WHERE fd.is_completed = 1 AND fd.is_on_time = 0) AS delayed_deliveries,
                SUM(fd.is_failed) AS failed_deliveries,
                COUNT(*) FILTER (WHERE fd.status = 'pending') AS pending_deliveries,
                ROUND(SUM(fd.is_completed)::NUMERIC / NULLIF(COUNT(*), 0) * 100.0, 2) AS delivery_success_rate_pct,
                ROUND(AVG(CASE WHEN fd.is_completed = 1 THEN fd.is_on_time * 100.0 END), 2) AS overall_otd_pct,
                ROUND(AVG(fd.delay_minutes), 2) AS avg_delay_mins,
                ROUND(AVG(fd.actual_duration_mins), 1) AS avg_duration_mins,
                ROUND(AVG(fd.distance_efficiency_pct), 2) AS avg_route_efficiency_pct,
                COUNT(DISTINCT fd.vehicle_id) AS active_vehicles,
                COUNT(DISTINCT fd.driver_id) AS active_drivers
            FROM analytics.fact_deliveries fd
            {del_where};
            """,
            _to_params(del_params),
        )
        or {}
    )

    # True daily fleet utilization % from analytics.fact_daily_fleet_kpis
    _, kpi_period_sql, kpi_period_params = build_period_clause(period, "dk.kpi_date", default="18m")
    dk_clauses: list[str] = []
    dk_params: list[Any] = []
    if effective_hub:
        dk_clauses.append("dk.hub_city = %s")
        dk_params.append(effective_hub)
    if kpi_period_sql:
        dk_clauses.append(kpi_period_sql)
        dk_params.extend(kpi_period_params)
    dk_where = _build_where(dk_clauses)
    veh_where = "AND v.hub_city = %s" if effective_hub else ""
    util_params = list(dk_params) + ([effective_hub] if effective_hub else [])

    util_row = (
        fetch_one(
            f"""
            WITH daily AS (
                SELECT dk.kpi_date, SUM(dk.active_vehicles) AS daily_active_vehicles
                FROM analytics.fact_daily_fleet_kpis dk
                {dk_where}
                GROUP BY dk.kpi_date
            ),
            fleet AS (
                SELECT COUNT(*) AS fleet_size
                FROM ops.vehicles v
                WHERE v.status <> 'retired' {veh_where}
            )
            SELECT
                COALESCE(f.fleet_size, 0) AS total_fleet_vehicles,
                ROUND(COALESCE(AVG(d.daily_active_vehicles), 0)::NUMERIC, 1) AS avg_daily_active_vehicles,
                ROUND(
                    COALESCE(AVG(d.daily_active_vehicles), 0)::NUMERIC / NULLIF(f.fleet_size, 0) * 100.0,
                    2
                ) AS fleet_utilization_pct
            FROM fleet f
            LEFT JOIN daily d ON TRUE
            GROUP BY f.fleet_size;
            """,
            _to_params(util_params),
        )
        or {}
    )

    # Fuel spend & unit fuel cost from analytics.fact_fuel (period & hub scoped)
    _, fuel_period_sql, fuel_period_params = build_period_clause(period, "ff.refuel_date", default="18m")
    ff_clauses: list[str] = []
    ff_params: list[Any] = []
    if effective_hub:
        ff_clauses.append("ff.hub_city = %s")
        ff_params.append(effective_hub)
    if fuel_period_sql:
        ff_clauses.append(fuel_period_sql)
        ff_params.extend(fuel_period_params)
    ff_where = _build_where(ff_clauses)

    fuel_row = (
        fetch_one(
            f"""
            SELECT
                ROUND(COALESCE(SUM(ff.total_cost_inr), 0), 2) AS fuel_spend_inr,
                ROUND(COALESCE(AVG(ff.cost_per_km_inr), 0), 2) AS avg_fuel_cost_per_km_inr
            FROM analytics.fact_fuel ff
            {ff_where};
            """,
            _to_params(ff_params),
        )
        or {}
    )

    # ML health risk counters (hub scoped; fuel anomalies also period scoped)
    _, anom_period_sql, anom_period_params = build_period_clause(period, "fa.refuel_date", default="18m")
    mr_where = "WHERE v.hub_city = %s" if effective_hub else ""
    mr_params: list[Any] = [effective_hub] if effective_hub else []
    fa_clauses = ["fa.is_anomaly IS TRUE", "fa.severity = 'critical'"]
    fa_params: list[Any] = []
    if effective_hub:
        fa_clauses.append("v.hub_city = %s")
        fa_params.append(effective_hub)
    if anom_period_sql:
        fa_clauses.append(anom_period_sql)
        fa_params.extend(anom_period_params)
    fa_where = _build_where(fa_clauses)

    ml_row = (
        fetch_one(
            f"""
            WITH latest_risk AS (
                SELECT DISTINCT ON (mr.vehicle_id)
                    mr.vehicle_id, mr.risk_tier
                FROM ml.maintenance_risk mr
                JOIN ops.vehicles v ON v.vehicle_id = mr.vehicle_id
                {mr_where}
                ORDER BY mr.vehicle_id, mr.as_of_date DESC
            )
            SELECT
                (SELECT COUNT(*) FROM latest_risk WHERE risk_tier = 'HIGH') AS high_risk_vehicles_count,
                (SELECT COUNT(*) FROM latest_risk WHERE risk_tier = 'MEDIUM') AS medium_risk_vehicles_count,
                (SELECT COUNT(*) FROM latest_risk WHERE risk_tier IN ('HIGH', 'MEDIUM')) AS elevated_risk_vehicles_count,
                (SELECT COUNT(*) FROM latest_risk WHERE risk_tier = 'LOW') AS low_risk_vehicles_count,
                (SELECT COUNT(*) FROM latest_risk) AS scored_vehicles_count,
                (
                    SELECT COUNT(*)
                    FROM ml.fuel_anomalies fa
                    JOIN ops.vehicles v ON v.vehicle_id = fa.vehicle_id
                    {fa_where}
                ) AS critical_fuel_anomalies_count;
            """,
            _to_params(mr_params + fa_params),
        )
        or {}
    )

    kpis = {
        **totals,
        "fleet_utilization_pct": util_row.get("fleet_utilization_pct", 0.0),
        "total_fleet_vehicles": util_row.get("total_fleet_vehicles", 0),
        "avg_daily_active_vehicles": util_row.get("avg_daily_active_vehicles", 0.0),
        "fuel_spend_inr": fuel_row.get("fuel_spend_inr", 0.0),
        "avg_fuel_cost_per_km_inr": fuel_row.get("avg_fuel_cost_per_km_inr", 0.0),
        "high_risk_vehicles_count": ml_row.get("high_risk_vehicles_count", 0),
        "medium_risk_vehicles_count": ml_row.get("medium_risk_vehicles_count", 0),
        "elevated_risk_vehicles_count": ml_row.get("elevated_risk_vehicles_count", 0),
        "low_risk_vehicles_count": ml_row.get("low_risk_vehicles_count", 0),
        "scored_vehicles_count": ml_row.get("scored_vehicles_count", 0),
        "critical_fuel_anomalies_count": ml_row.get("critical_fuel_anomalies_count", 0),
    }

    # Latest vs Previous month OTD comparison (hub-scoped; keeps full MoM context)
    mom_where = "WHERE fd.hub_city = %s" if effective_hub else ""
    mom_params = (effective_hub,) if effective_hub else None
    mom = fetch_all(
        f"""
        WITH m AS (
            SELECT
                dd.year_month,
                COUNT(*) AS deliveries,
                SUM(fd.is_completed) AS completed,
                COUNT(*) FILTER (WHERE fd.is_completed = 1 AND fd.is_on_time = 0) AS delayed,
                SUM(fd.is_failed) AS failed,
                ROUND(AVG(CASE WHEN fd.is_completed = 1 THEN fd.is_on_time * 100.0 END), 2) AS otd_pct,
                ROUND(AVG(fd.delay_minutes), 2) AS avg_delay_mins
            FROM analytics.fact_deliveries fd
            JOIN analytics.dim_date dd ON dd.date_key = fd.date_key
            {mom_where}
            GROUP BY dd.year_month
        )
        SELECT
            year_month, deliveries, completed, delayed, failed, otd_pct, avg_delay_mins,
            ROUND(otd_pct - LAG(otd_pct) OVER (ORDER BY year_month), 2) AS mom_otd_delta_pp
        FROM m
        ORDER BY year_month DESC
        LIMIT 2;
        """,
        mom_params,
    )

    hub_breakdown = fetch_all(
        f"""
        WITH latest AS (SELECT MAX(year_month) AS ym FROM analytics.dim_date),
        hub_del AS (
            SELECT
                fd.hub_city,
                MIN(fd.order_date) AS min_d,
                MAX(fd.order_date) AS max_d,
                COUNT(*) AS total_deliveries,
                SUM(fd.is_completed) AS completed,
                COUNT(*) FILTER (WHERE fd.is_completed = 1 AND fd.is_on_time = 0) AS delayed,
                SUM(fd.is_failed) AS failed,
                ROUND(AVG(CASE WHEN fd.is_completed = 1 THEN fd.is_on_time * 100.0 END), 2) AS overall_otd_pct,
                ROUND(AVG(CASE WHEN dd.year_month = l.ym AND fd.is_completed = 1 THEN fd.is_on_time * 100.0 END), 2) AS latest_month_otd_pct,
                ROUND(AVG(fd.delay_minutes), 2) AS avg_delay_mins
            FROM analytics.fact_deliveries fd
            JOIN analytics.dim_date dd ON dd.date_key = fd.date_key
            CROSS JOIN latest l
            {del_where}
            GROUP BY fd.hub_city
        ),
        hub_fleet AS (
            SELECT hub_city, COUNT(*) AS fleet_size
            FROM ops.vehicles
            WHERE status <> 'retired'
            GROUP BY hub_city
        ),
        hub_util AS (
            SELECT
                hd.hub_city,
                ROUND(COALESCE(AVG(dk.active_vehicles), 0)::NUMERIC, 1) AS avg_daily_active_vehicles,
                ROUND(
                    COALESCE(AVG(dk.active_vehicles), 0)::NUMERIC / NULLIF(hf.fleet_size, 0) * 100.0,
                    2
                ) AS fleet_utilization_pct
            FROM hub_del hd
            JOIN hub_fleet hf ON hf.hub_city = hd.hub_city
            LEFT JOIN analytics.fact_daily_fleet_kpis dk
              ON dk.hub_city = hd.hub_city
             AND dk.kpi_date BETWEEN hd.min_d AND hd.max_d
            GROUP BY hd.hub_city, hf.fleet_size
        )
        SELECT
            hd.hub_city,
            hd.total_deliveries,
            hd.completed,
            hd.delayed,
            hd.failed,
            hd.overall_otd_pct,
            hd.latest_month_otd_pct,
            hd.avg_delay_mins,
            COALESCE(hf.fleet_size, 0) AS fleet_size,
            COALESCE(hu.avg_daily_active_vehicles, 0) AS avg_daily_active_vehicles,
            COALESCE(hu.fleet_utilization_pct, 0) AS fleet_utilization_pct
        FROM hub_del hd
        LEFT JOIN hub_fleet hf ON hf.hub_city = hd.hub_city
        LEFT JOIN hub_util hu ON hu.hub_city = hd.hub_city
        ORDER BY hd.latest_month_otd_pct ASC;
        """,
        _to_params(del_params),
    )

    alerts = _build_operational_alerts(kpis, mom, hub_breakdown, effective_hub)

    return {
        "period": effective_period,
        "hub_city": effective_hub,
        "kpis": kpis,
        "latest_vs_prior": mom,
        "hub_breakdown": hub_breakdown,
        "alerts": alerts,
    }


@router.get("/daily-kpis")
def daily_fleet_kpis(
    hub_city: str | None = Query(default=None),
    period: str | None = Query(default="1m"),
    days: int | None = Query(default=None, ge=7, le=548),
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Daily OTD %, fleet utilisation, delay, and delivery volume from analytics.fact_daily_fleet_kpis."""
    effective_hub = resolve_hub_scope(current_user, hub_city)
    days_val = normalize_optional_int(days, None)

    clauses: list[str] = []
    params: list[Any] = []
    if effective_hub:
        clauses.append("dk.hub_city = %s")
        params.append(effective_hub)

    if days_val is not None:
        effective_period = f"{days_val}d"
        clauses.append(
            "dk.kpi_date >= ((SELECT MAX(kpi_date) FROM analytics.fact_daily_fleet_kpis) - (%s * INTERVAL '1 day'))::DATE"
        )
        params.append(max(days_val - 1, 0))
    else:
        effective_period, period_sql, period_params = build_period_clause(
            period, "dk.kpi_date", default="1m"
        )
        if period_sql:
            clauses.append(period_sql)
            params.extend(period_params)

    where = _build_where(clauses)
    veh_where = "AND v.hub_city = %s" if effective_hub else ""
    query_params = ([effective_hub] if effective_hub else []) + list(params)

    include_fin = can_view_financials(current_user)
    fin_select = (
        """,
            ROUND(SUM(dk.total_revenue_inr), 2) AS total_revenue_inr,
            ROUND(SUM(dk.total_direct_cost_inr), 2) AS total_direct_cost_inr,
            ROUND(SUM(dk.total_penalty_inr), 2) AS total_penalty_inr"""
        if include_fin
        else ""
    )

    rows = fetch_all(
        f"""
        WITH fleet AS (
            SELECT COUNT(*) AS fleet_size
            FROM ops.vehicles v
            WHERE v.status <> 'retired' {veh_where}
        )
        SELECT
            dk.kpi_date,
            SUM(dk.total_deliveries) AS total_deliveries,
            SUM(dk.completed_deliveries) AS completed_deliveries,
            GREATEST(SUM(dk.completed_deliveries) - SUM(dk.on_time_deliveries), 0) AS delayed_deliveries,
            SUM(dk.failed_deliveries) AS failed_deliveries,
            SUM(dk.on_time_deliveries) AS on_time_deliveries,
            ROUND(
                COALESCE(SUM(dk.on_time_deliveries)::NUMERIC / NULLIF(SUM(dk.completed_deliveries), 0) * 100.0, 0),
                2
            ) AS otd_rate_pct,
            ROUND(
                COALESCE(SUM(dk.avg_delay_mins * dk.total_deliveries) / NULLIF(SUM(dk.total_deliveries), 0), 0),
                2
            ) AS avg_delay_mins,
            ROUND(SUM(dk.total_distance_km), 2) AS total_distance_km,
            SUM(dk.active_vehicles) AS active_vehicles,
            f.fleet_size,
            ROUND(
                COALESCE(SUM(dk.active_vehicles)::NUMERIC / NULLIF(f.fleet_size, 0) * 100.0, 0),
                2
            ) AS fleet_utilization_pct,
            ROUND(SUM(dk.downtime_hours), 2) AS downtime_hours,
            ROUND(SUM(dk.fuel_cost_inr), 2) AS fuel_cost_inr,
            ROUND(SUM(dk.maintenance_cost_inr), 2) AS maintenance_cost_inr
            {fin_select}
        FROM analytics.fact_daily_fleet_kpis dk
        CROSS JOIN fleet f
        {where}
        GROUP BY dk.kpi_date, f.fleet_size
        ORDER BY dk.kpi_date ASC;
        """,
        _to_params(query_params),
    )

    return {
        "period": effective_period,
        "hub_city": effective_hub,
        "daily_kpis": mask_financial_rows(rows, current_user),
    }


@router.get("/monthly-trends")
def monthly_trends(
    hub_city: str | None = Query(default=None),
    period: str | None = Query(default=None),
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    effective_hub = resolve_hub_scope(current_user, hub_city)
    effective_period, period_sql, period_params = build_period_clause(
        period, "fd.order_date", default="18m"
    )
    clauses: list[str] = []
    params: list[Any] = []
    if effective_hub:
        clauses.append("fd.hub_city = %s")
        params.append(effective_hub)
    if period_sql:
        clauses.append(period_sql)
        params.extend(period_params)
    where = _build_where(clauses)

    rows = fetch_all(
        f"""
        WITH m AS (
            SELECT
                dd.year_month,
                COUNT(*) AS total_deliveries,
                SUM(fd.is_completed) AS completed,
                COUNT(*) FILTER (WHERE fd.is_completed = 1 AND fd.is_on_time = 0) AS delayed,
                SUM(fd.is_failed) AS failed,
                ROUND(AVG(CASE WHEN fd.is_completed = 1 THEN fd.is_on_time * 100.0 END), 2) AS otd_pct,
                ROUND(AVG(fd.delay_minutes), 2) AS avg_delay_mins,
                ROUND(AVG(fd.distance_efficiency_pct), 2) AS route_efficiency_pct
            FROM analytics.fact_deliveries fd
            JOIN analytics.dim_date dd ON dd.date_key = fd.date_key
            {where}
            GROUP BY dd.year_month
        )
        SELECT
            year_month, total_deliveries, completed, delayed, failed, otd_pct,
            ROUND(otd_pct - LAG(otd_pct) OVER (ORDER BY year_month), 2) AS mom_otd_delta_pp,
            avg_delay_mins, route_efficiency_pct
        FROM m
        ORDER BY year_month ASC;
        """,
        _to_params(params),
    )
    return {"period": effective_period, "trends": rows}


@router.get("/drivers")
def driver_performance(
    hub_city: str | None = Query(default=None),
    sort_by: str = Query(default="otd_desc"),
    license_tier: str | None = Query(default=None),
    period: str | None = Query(default=None),
    limit: int = Query(default=25, ge=5, le=120),
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    effective_hub = resolve_hub_scope(current_user, hub_city)
    sort_key = (normalize_optional_str(sort_by) or "otd_desc").lower()
    if sort_key not in _DRIVER_SORT_MAP:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid sort_by '{sort_key}'. Supported: {', '.join(sorted(_DRIVER_SORT_MAP))}.",
        )

    tier_val = normalize_optional_str(license_tier)
    if tier_val is not None:
        tier_val = tier_val.upper()
        if tier_val not in _VALID_LICENSE_TIERS:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Invalid license_tier '{tier_val}'. Supported: {', '.join(sorted(_VALID_LICENSE_TIERS))}.",
            )

    limit_val = normalize_optional_int(limit, 25) or 25
    effective_period, period_sql, period_params = build_period_clause(
        period, "fd.order_date", default="18m"
    )

    clauses: list[str] = []
    params: list[Any] = []
    if effective_hub:
        clauses.append("dr.hub_city = %s")
        params.append(effective_hub)
    if tier_val:
        clauses.append("dr.license_tier = %s")
        params.append(tier_val)
    if period_sql:
        clauses.append(period_sql)
        params.extend(period_params)
    where = _build_where(clauses)
    params.append(limit_val)

    rows = fetch_all(
        f"""
        SELECT
            dr.driver_id,
            dr.employee_code,
            dr.full_name,
            dr.hub_city,
            dr.license_tier,
            dr.experience_years,
            dr.safety_rating,
            COUNT(fd.delivery_id) AS total_deliveries,
            COUNT(DISTINCT fd.order_date) AS active_days,
            ROUND(COUNT(fd.delivery_id)::NUMERIC / NULLIF(COUNT(DISTINCT fd.order_date), 0), 2) AS deliveries_per_day,
            ROUND(AVG(CASE WHEN fd.is_completed = 1 THEN fd.is_on_time * 100.0 END), 2) AS otd_pct,
            COUNT(*) FILTER (WHERE fd.is_completed = 1 AND fd.is_on_time = 0) AS delayed_deliveries,
            ROUND(AVG(fd.delay_minutes), 2) AS avg_delay_mins,
            SUM(fd.is_failed) AS failed_deliveries
        FROM analytics.dim_driver dr
        JOIN analytics.fact_deliveries fd ON fd.driver_id = dr.driver_id
        {where}
        GROUP BY dr.driver_id, dr.employee_code, dr.full_name, dr.hub_city,
                 dr.license_tier, dr.experience_years, dr.safety_rating
        ORDER BY {_DRIVER_SORT_MAP[sort_key]}
        LIMIT %s;
        """,
        tuple(params),
    )
    return {
        "period": effective_period,
        "sort_by": sort_key,
        "drivers": mask_financial_rows(rows, current_user),
    }


def _classify_driver_performance(
    otd_pct: Any,
    total_deliveries: Any,
    failed_deliveries: Any,
) -> str:
    """Objective, deterministic performance classification derived solely from delivery SLA metrics."""
    if otd_pct is None:
        return "Insufficient Data"
    otd = float(otd_pct)
    total = int(total_deliveries or 0)
    failed = int(failed_deliveries or 0)
    fail_rate = (failed / total * 100.0) if total > 0 else 0.0
    if otd < 88.0 or fail_rate >= 5.0:
        return "Requires Attention"
    if otd >= 92.0 and fail_rate < 3.5:
        return "Top Performer"
    return "On Target"


@drivers_router.get("/analytics")
def driver_analytics(
    hub_city: str | None = Query(default=None),
    period: str | None = Query(default=None),
    license_tier: str | None = Query(default=None),
    min_deliveries: int = Query(default=1, ge=1, le=500),
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Driver workforce analytics (Q4.1 quartiles/top-bottom rankings + Q4.2 tenure & license cohorts)."""
    effective_hub = resolve_hub_scope(current_user, hub_city)
    tier_val = normalize_optional_str(license_tier)
    if tier_val is not None:
        tier_val = tier_val.upper()
        if tier_val not in _VALID_LICENSE_TIERS:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Invalid license_tier '{tier_val}'. Supported: {', '.join(sorted(_VALID_LICENSE_TIERS))}.",
            )

    min_del_val = normalize_optional_int(min_deliveries, 1) or 1
    effective_period, period_sql, period_params = build_period_clause(
        period, "fd.order_date", default="18m"
    )
    include_fin = can_view_financials(current_user)

    clauses: list[str] = []
    params: list[Any] = []
    if effective_hub:
        clauses.append("d.hub_city = %s")
        params.append(effective_hub)
    if tier_val:
        clauses.append("d.license_tier = %s")
        params.append(tier_val)
    if period_sql:
        clauses.append(period_sql)
        params.extend(period_params)
    where = _build_where(clauses)

    salary_select = ", d.monthly_salary_inr" if include_fin else ""
    salary_group = ", d.monthly_salary_inr" if include_fin else ""
    rev_select = (
        """,
                ROUND(SUM(fd.revenue_inr), 2) AS revenue_inr,
                ROUND(SUM(fd.penalty_cost_inr), 2) AS penalty_cost_inr"""
        if include_fin
        else ""
    )

    ranked_drivers = fetch_all(
        f"""
        WITH driver_stats AS (
            SELECT
                d.driver_id,
                d.employee_code,
                d.full_name,
                d.hub_city,
                d.license_tier,
                d.experience_years,
                d.hire_date,
                d.safety_rating,
                d.status
                {salary_select},
                COUNT(fd.delivery_id) AS total_deliveries,
                SUM(fd.is_completed) AS completed_deliveries,
                COUNT(*) FILTER (WHERE fd.is_completed = 1 AND fd.is_on_time = 0) AS delayed_deliveries,
                SUM(fd.is_failed) AS failed_deliveries,
                COUNT(DISTINCT fd.order_date) AS active_days,
                ROUND(COUNT(fd.delivery_id)::NUMERIC / NULLIF(COUNT(DISTINCT fd.order_date), 0), 2) AS deliveries_per_day,
                ROUND(AVG(CASE WHEN fd.is_completed = 1 THEN fd.is_on_time * 100.0 END), 2) AS otd_pct,
                ROUND(AVG(fd.delay_minutes), 2) AS avg_delay_mins
                {rev_select}
            FROM ops.drivers d
            JOIN analytics.fact_deliveries fd ON fd.driver_id = d.driver_id
            {where}
            GROUP BY d.driver_id, d.employee_code, d.full_name, d.hub_city,
                     d.license_tier, d.experience_years, d.hire_date, d.safety_rating, d.status
                     {salary_group}
            HAVING COUNT(fd.delivery_id) >= %s
        )
        SELECT
            *,
            ROW_NUMBER() OVER (PARTITION BY hub_city ORDER BY otd_pct DESC NULLS LAST, avg_delay_mins ASC) AS hub_top_rank,
            ROW_NUMBER() OVER (PARTITION BY hub_city ORDER BY otd_pct ASC NULLS LAST, avg_delay_mins DESC) AS hub_bottom_rank,
            RANK() OVER (ORDER BY otd_pct DESC NULLS LAST) AS fleet_otd_rank,
            NTILE(4) OVER (ORDER BY otd_pct DESC NULLS LAST, avg_delay_mins ASC) AS performance_quartile
        FROM driver_stats
        ORDER BY otd_pct DESC NULLS LAST, avg_delay_mins ASC;
        """,
        tuple(params + [min_del_val]),
    )
    ranked_drivers = mask_financial_rows(ranked_drivers, current_user)
    for row in ranked_drivers:
        total_d = int(row.get("total_deliveries") or 0)
        failed_d = int(row.get("failed_deliveries") or 0)
        row["failure_rate_pct"] = round((failed_d / total_d) * 100.0, 2) if total_d > 0 else 0.0
        row["performance_classification"] = _classify_driver_performance(
            row.get("otd_pct"), total_d, failed_d
        )

    top_performers = ranked_drivers[:10]
    underperformers = sorted(
        ranked_drivers,
        key=lambda r: (
            r.get("otd_pct") if r.get("otd_pct") is not None else 999.0,
            -(r.get("avg_delay_mins") if r.get("avg_delay_mins") is not None else 0.0),
        ),
    )[:10]

    otd_vals = [float(r["otd_pct"]) for r in ranked_drivers if r.get("otd_pct") is not None]
    workforce_summary = {
        "total_drivers": len(ranked_drivers),
        "active_drivers": sum(
            1 for r in ranked_drivers if str(r.get("status") or "active").lower() == "active"
        ),
        "total_deliveries": sum(int(r.get("total_deliveries") or 0) for r in ranked_drivers),
        "completed_deliveries": sum(int(r.get("completed_deliveries") or 0) for r in ranked_drivers),
        "delayed_deliveries": sum(int(r.get("delayed_deliveries") or 0) for r in ranked_drivers),
        "failed_deliveries": sum(int(r.get("failed_deliveries") or 0) for r in ranked_drivers),
        "avg_driver_otd_pct": round(sum(otd_vals) / len(otd_vals), 2) if otd_vals else 0.0,
        "top_performers_count": sum(
            1 for r in ranked_drivers if r.get("performance_classification") == "Top Performer"
        ),
        "on_target_count": sum(
            1 for r in ranked_drivers if r.get("performance_classification") == "On Target"
        ),
        "attention_drivers_count": sum(
            1 for r in ranked_drivers if r.get("performance_classification") == "Requires Attention"
        ),
        "classification_rule": "Top Performer: OTD >= 92% & failure < 3.5%; On Target: 88%–91.99%; Requires Attention: OTD < 88% or failure >= 5%.",
    }

    # Quartile summary computed over ranked_drivers
    quartile_buckets: dict[int, list[dict[str, Any]]] = {1: [], 2: [], 3: [], 4: []}
    for row in ranked_drivers:
        q = int(row.get("performance_quartile") or 4)
        quartile_buckets.setdefault(q, []).append(row)

    quartile_summary = []
    for q in (1, 2, 3, 4):
        bucket = quartile_buckets.get(q, [])
        otds = [float(r["otd_pct"]) for r in bucket if r.get("otd_pct") is not None]
        delays = [float(r["avg_delay_mins"]) for r in bucket if r.get("avg_delay_mins") is not None]
        safeties = [float(r["safety_rating"]) for r in bucket if r.get("safety_rating") is not None]
        quartile_summary.append(
            {
                "performance_quartile": q,
                "driver_count": len(bucket),
                "total_deliveries": sum(int(r.get("total_deliveries") or 0) for r in bucket),
                "avg_otd_pct": round(sum(otds) / len(otds), 2) if otds else None,
                "avg_delay_mins": round(sum(delays) / len(delays), 2) if delays else None,
                "avg_safety_rating": round(sum(safeties) / len(safeties), 2) if safeties else None,
            }
        )

    cohort_penalty_select = (
        ", ROUND(SUM(fd.penalty_cost_inr) / NULLIF(COUNT(*), 0), 2) AS avg_penalty_per_delivery_inr"
        if include_fin
        else ""
    )

    license_cohorts = fetch_all(
        f"""
        SELECT
            d.license_tier,
            COUNT(DISTINCT d.driver_id) AS drivers_in_cohort,
            COUNT(fd.delivery_id) AS total_deliveries,
            COUNT(*) FILTER (WHERE fd.is_completed = 1 AND fd.is_on_time = 0) AS delayed_deliveries,
            ROUND(AVG(d.safety_rating), 2) AS avg_safety_rating,
            ROUND(AVG(CASE WHEN fd.is_completed = 1 THEN fd.is_on_time * 100.0 END), 2) AS otd_pct,
            ROUND(SUM(fd.is_failed)::NUMERIC / NULLIF(COUNT(*), 0) * 100.0, 2) AS failure_rate_pct,
            ROUND(AVG(fd.delay_minutes), 2) AS avg_delay_mins
            {cohort_penalty_select}
        FROM ops.drivers d
        JOIN analytics.fact_deliveries fd ON fd.driver_id = d.driver_id
        {where}
        GROUP BY d.license_tier
        ORDER BY otd_pct DESC NULLS LAST;
        """,
        _to_params(params),
    )

    tenure_cohorts = fetch_all(
        f"""
        WITH cohorts AS (
            SELECT
                CASE
                    WHEN d.experience_years < 3 THEN '1. Junior (<3 yrs)'
                    WHEN d.experience_years < 7 THEN '2. Mid-Level (3-7 yrs)'
                    WHEN d.experience_years < 11 THEN '3. Senior (7-11 yrs)'
                    ELSE '4. Veteran (11+ yrs)'
                END AS experience_cohort,
                d.driver_id,
                d.safety_rating,
                fd.is_completed,
                fd.is_on_time,
                fd.is_failed,
                fd.delay_minutes,
                fd.penalty_cost_inr
            FROM ops.drivers d
            JOIN analytics.fact_deliveries fd ON fd.driver_id = d.driver_id
            {where}
        )
        SELECT
            experience_cohort,
            COUNT(DISTINCT driver_id) AS drivers_in_cohort,
            COUNT(*) AS total_deliveries,
            COUNT(*) FILTER (WHERE is_completed = 1 AND is_on_time = 0) AS delayed_deliveries,
            ROUND(AVG(safety_rating), 2) AS avg_safety_rating,
            ROUND(AVG(CASE WHEN is_completed = 1 THEN is_on_time * 100.0 END), 2) AS otd_pct,
            ROUND(SUM(is_failed)::NUMERIC / NULLIF(COUNT(*), 0) * 100.0, 2) AS failure_rate_pct,
            ROUND(AVG(delay_minutes), 2) AS avg_delay_mins
            {", ROUND(SUM(penalty_cost_inr) / NULLIF(COUNT(*), 0), 2) AS avg_penalty_per_delivery_inr" if include_fin else ""}
        FROM cohorts
        GROUP BY experience_cohort
        ORDER BY experience_cohort ASC;
        """,
        _to_params(params),
    )

    return {
        "period": effective_period,
        "hub_city": effective_hub,
        "total_drivers": len(ranked_drivers),
        "summary": workforce_summary,
        "top_performers": top_performers,
        "underperformers": underperformers,
        "quartile_summary": quartile_summary,
        "license_cohorts": mask_financial_rows(license_cohorts, current_user),
        "tenure_cohorts": mask_financial_rows(tenure_cohorts, current_user),
        "drivers": ranked_drivers,
    }


@drivers_router.get("/{driver_id}")
def driver_detail(
    driver_id: int,
    period: str | None = Query(default=None),
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Individual driver profile and operational performance history with hub & RBAC enforcement."""
    include_fin = can_view_financials(current_user)
    salary_select = ", d.monthly_salary_inr" if include_fin else ""

    profile = fetch_one(
        f"""
        SELECT
            d.driver_id,
            d.employee_code,
            d.full_name,
            d.hub_city,
            d.home_zone_id,
            z.zone_code AS home_zone_code,
            z.zone_name AS home_zone_name,
            d.license_tier,
            d.experience_years,
            d.hire_date,
            d.safety_rating,
            d.status
            {salary_select}
        FROM ops.drivers d
        JOIN ops.zones z ON z.zone_id = d.home_zone_id
        WHERE d.driver_id = %s;
        """,
        (driver_id,),
    )
    if not profile:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Driver not found.")

    # Enforce hub scoping against the driver's hub
    resolve_hub_scope(current_user, profile["hub_city"])

    effective_period, period_sql, period_params = build_period_clause(
        period, "fd.order_date", default="18m"
    )
    fd_where = f"WHERE fd.driver_id = %s {'AND ' + period_sql if period_sql else ''}"
    fd_params: tuple[Any, ...] = tuple([driver_id] + period_params)

    summary = (
        fetch_one(
            f"""
            SELECT
                COUNT(*) AS total_deliveries,
                SUM(fd.is_completed) AS completed_deliveries,
                COUNT(*) FILTER (WHERE fd.is_completed = 1 AND fd.is_on_time = 0) AS delayed_deliveries,
                SUM(fd.is_failed) AS failed_deliveries,
                COUNT(DISTINCT fd.order_date) AS active_days,
                ROUND(COUNT(*)::NUMERIC / NULLIF(COUNT(DISTINCT fd.order_date), 0), 2) AS deliveries_per_day,
                ROUND(AVG(CASE WHEN fd.is_completed = 1 THEN fd.is_on_time * 100.0 END), 2) AS otd_pct,
                ROUND(AVG(fd.delay_minutes), 2) AS avg_delay_mins,
                ROUND(AVG(fd.distance_efficiency_pct), 2) AS avg_route_efficiency_pct
            FROM analytics.fact_deliveries fd
            {fd_where};
            """,
            fd_params,
        )
        or {}
    )

    monthly_history = fetch_all(
        f"""
        SELECT
            dd.year_month,
            COUNT(*) AS total_deliveries,
            SUM(fd.is_completed) AS completed,
            COUNT(*) FILTER (WHERE fd.is_completed = 1 AND fd.is_on_time = 0) AS delayed,
            SUM(fd.is_failed) AS failed,
            ROUND(AVG(CASE WHEN fd.is_completed = 1 THEN fd.is_on_time * 100.0 END), 2) AS otd_pct,
            ROUND(AVG(fd.delay_minutes), 2) AS avg_delay_mins
        FROM analytics.fact_deliveries fd
        JOIN analytics.dim_date dd ON dd.date_key = fd.date_key
        {fd_where}
        GROUP BY dd.year_month
        ORDER BY dd.year_month ASC;
        """,
        fd_params,
    )

    delay_reasons = fetch_all(
        f"""
        SELECT
            COALESCE(fd.delay_reason, 'unspecified') AS delay_reason,
            COUNT(*) AS count,
            ROUND(AVG(fd.delay_minutes), 2) AS avg_delay_mins
        FROM analytics.fact_deliveries fd
        {fd_where}
          AND fd.delay_reason IS NOT NULL
        GROUP BY 1
        ORDER BY count DESC;
        """,
        fd_params,
    )

    _, ff_period_sql, ff_period_params = build_period_clause(period, "ff.refuel_date", default="18m")
    ff_where = f"WHERE ff.driver_id = %s {'AND ' + ff_period_sql if ff_period_sql else ''}"
    fuel_summary = (
        fetch_one(
            f"""
            SELECT
                COUNT(*) AS refuel_events,
                ROUND(AVG(ff.km_per_unit), 2) AS avg_km_per_unit,
                ROUND(AVG(ff.cost_per_km_inr), 2) AS avg_cost_per_km_inr,
                ROUND(AVG(ff.efficiency_vs_rated_pct), 2) AS avg_efficiency_vs_rated_pct
            FROM analytics.fact_fuel ff
            {ff_where};
            """,
            tuple([driver_id] + ff_period_params),
        )
        or {}
    )

    del_fin_select = ", d.revenue_inr, d.penalty_cost_inr" if include_fin else ""
    _, d_period_sql, d_period_params = build_period_clause(period, "d.order_date", default="18m")
    d_where = f"WHERE d.driver_id = %s {'AND ' + d_period_sql if d_period_sql else ''}"
    d_params: tuple[Any, ...] = tuple([driver_id] + d_period_params)

    assigned_vehicles = fetch_all(
        f"""
        SELECT
            v.vehicle_id,
            v.registration_no,
            v.vehicle_type,
            v.make_model,
            v.fuel_type,
            v.status,
            COUNT(d.delivery_id) AS trips_count,
            COUNT(*) FILTER (WHERE d.status = 'completed') AS completed_trips,
            ROUND(
                AVG(CASE WHEN d.status = 'completed' THEN CASE WHEN d.is_on_time THEN 100.0 ELSE 0.0 END END),
                2
            ) AS otd_pct,
            MAX(d.order_date) AS last_trip_date
        FROM ops.deliveries d
        JOIN ops.vehicles v ON v.vehicle_id = d.vehicle_id
        {d_where}
        GROUP BY v.vehicle_id, v.registration_no, v.vehicle_type, v.make_model, v.fuel_type, v.status
        ORDER BY trips_count DESC, last_trip_date DESC
        LIMIT 10;
        """,
        d_params,
    )

    failure_reasons = fetch_all(
        f"""
        SELECT
            COALESCE(d.failure_reason, 'unspecified') AS failure_reason,
            COUNT(*) AS count
        FROM ops.deliveries d
        {d_where}
          AND d.status = 'failed'
        GROUP BY 1
        ORDER BY count DESC;
        """,
        d_params,
    )

    recent_deliveries = fetch_all(
        f"""
        SELECT
            d.delivery_id,
            d.tracking_no,
            d.order_date,
            d.promised_delivery_at,
            d.actual_delivery_at,
            d.status,
            d.is_on_time,
            d.delay_minutes,
            d.delay_reason,
            d.failure_reason,
            d.weather_condition,
            r.route_code,
            z.zone_code,
            v.registration_no,
            c.company_name
            {del_fin_select}
        FROM ops.deliveries d
        JOIN ops.routes r ON r.route_id = d.route_id
        JOIN ops.zones z ON z.zone_id = d.destination_zone_id
        JOIN ops.vehicles v ON v.vehicle_id = d.vehicle_id
        JOIN ops.customers c ON c.customer_id = d.customer_id
        {d_where}
        ORDER BY d.order_date DESC, d.delivery_id DESC
        LIMIT 25;
        """,
        d_params,
    )

    summary_enriched = dict(summary)
    summary_enriched["performance_classification"] = _classify_driver_performance(
        summary.get("otd_pct"),
        summary.get("total_deliveries"),
        summary.get("failed_deliveries"),
    )

    return {
        "period": effective_period,
        "driver": mask_financial_row(profile, current_user),
        "summary": summary_enriched,
        "monthly_history": monthly_history,
        "delay_reasons": delay_reasons,
        "failure_reasons": failure_reasons,
        "assigned_vehicles": assigned_vehicles,
        "fuel_summary": fuel_summary,
        "recent_deliveries": mask_financial_rows(recent_deliveries, current_user),
    }
