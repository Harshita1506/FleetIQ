"""Module C: Vehicle Health, Fuel Efficiency & Maintenance Intelligence API."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, status

from backend.app.core.db import fetch_all, fetch_one
from backend.app.core.filters import (
    build_period_clause,
    can_view_financials,
    mask_financial_row,
)
from backend.app.core.security import get_current_user, resolve_hub_scope

router = APIRouter(prefix="/api/vehicles", tags=["Module C: Vehicle Health & Maintenance"])


@router.get("/health")
def vehicle_health_overview(
    hub_city: str | None = Query(default=None),
    period: str | None = Query(default=None),
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    effective_hub = resolve_hub_scope(current_user, hub_city)
    effective_period, fuel_period_sql, fuel_period_params = build_period_clause(
        period, "ff.refuel_date", default="18m"
    )
    _, maint_period_sql, maint_period_params = build_period_clause(
        period, "fm.service_date", default="18m"
    )

    veh_where = "WHERE v.hub_city = %s" if effective_hub else ""
    veh_params: list[Any] = [effective_hub] if effective_hub else []

    fuel_join_period = f"AND {fuel_period_sql}" if fuel_period_sql else ""
    summary_params = fuel_period_params + veh_params
    summary = fetch_one(
        f"""
        SELECT
            COUNT(DISTINCT v.vehicle_id) AS total_vehicles,
            ROUND(AVG(ff.km_per_unit), 2) AS avg_km_per_unit,
            ROUND(AVG(ff.cost_per_km_inr), 2) AS avg_fuel_cost_per_km_inr,
            ROUND(SUM(ff.total_cost_inr), 2) AS total_fuel_spend_inr
        FROM ops.vehicles v
        LEFT JOIN analytics.fact_fuel ff
            ON ff.vehicle_id = v.vehicle_id {fuel_join_period}
        {veh_where};
        """,
        tuple(summary_params) if summary_params else None,
    )

    maint_clauses: list[str] = []
    maint_params: list[Any] = []
    if effective_hub:
        maint_clauses.append("v.hub_city = %s")
        maint_params.append(effective_hub)
    if maint_period_sql:
        maint_clauses.append(maint_period_sql)
        maint_params.extend(maint_period_params)
    maint_where = f"WHERE {' AND '.join(maint_clauses)}" if maint_clauses else ""

    maint_summary = fetch_one(
        f"""
        SELECT
            COUNT(*) AS total_services,
            SUM(fm.is_unplanned) AS unplanned_breakdowns,
            ROUND(SUM(fm.downtime_hours), 1) AS total_downtime_hrs,
            ROUND(SUM(fm.repair_cost_inr), 2) AS total_repair_cost_inr
        FROM analytics.fact_maintenance fm
        JOIN ops.vehicles v ON v.vehicle_id = fm.vehicle_id
        {maint_where};
        """,
        tuple(maint_params) if maint_params else None,
    )

    vf_where = f"WHERE {fuel_period_sql.replace('ff.', '')}" if fuel_period_sql else ""
    vm_where = f"WHERE {maint_period_sql.replace('fm.', '')}" if maint_period_sql else ""
    fleet_params = fuel_period_params + maint_period_params + veh_params

    fleet_table = fetch_all(
        f"""
        WITH vf AS (
            SELECT
                vehicle_id,
                COUNT(*) AS refuels,
                ROUND(AVG(km_per_unit), 2) AS avg_km_per_unit,
                ROUND(AVG(cost_per_km_inr), 2) AS avg_cost_per_km_inr,
                ROUND(SUM(total_cost_inr), 2) AS fuel_spend_inr
            FROM analytics.fact_fuel
            {vf_where}
            GROUP BY vehicle_id
        ),
        vm AS (
            SELECT
                vehicle_id,
                COUNT(*) AS service_events,
                SUM(is_unplanned) AS unplanned_breakdowns,
                ROUND(SUM(downtime_hours), 1) AS downtime_hrs,
                ROUND(SUM(repair_cost_inr), 2) AS repair_cost_inr
            FROM analytics.fact_maintenance
            {vm_where}
            GROUP BY vehicle_id
        ),
        vr AS (
            SELECT DISTINCT ON (vehicle_id)
                vehicle_id, risk_probability, risk_tier, days_since_service, km_since_service
            FROM ml.maintenance_risk
            ORDER BY vehicle_id, as_of_date DESC
        ),
        va AS (
            SELECT vehicle_id, COUNT(*) FILTER (WHERE is_anomaly IS TRUE) AS fuel_anomaly_count
            FROM ml.fuel_anomalies
            GROUP BY vehicle_id
        )
        SELECT
            v.vehicle_id, v.registration_no, v.hub_city, v.vehicle_type, v.fuel_type,
            v.make_model, v.model_year, v.odometer_km, v.rated_km_per_unit,
            COALESCE(vf.avg_km_per_unit, 0) AS avg_km_per_unit,
            COALESCE(vf.avg_cost_per_km_inr, 0) AS avg_cost_per_km_inr,
            COALESCE(vf.fuel_spend_inr, 0) AS fuel_spend_inr,
            COALESCE(vm.unplanned_breakdowns, 0) AS unplanned_breakdowns,
            COALESCE(vm.downtime_hrs, 0) AS downtime_hrs,
            COALESCE(vm.repair_cost_inr, 0) AS repair_cost_inr,
            COALESCE(va.fuel_anomaly_count, 0) AS fuel_anomaly_count,
            COALESCE(vr.risk_probability, 0) AS risk_probability,
            COALESCE(vr.risk_tier, 'LOW') AS risk_tier
        FROM ops.vehicles v
        LEFT JOIN vf ON vf.vehicle_id = v.vehicle_id
        LEFT JOIN vm ON vm.vehicle_id = v.vehicle_id
        LEFT JOIN vr ON vr.vehicle_id = v.vehicle_id
        LEFT JOIN va ON va.vehicle_id = v.vehicle_id
        {veh_where}
        ORDER BY COALESCE(vr.risk_probability, 0) DESC, COALESCE(vm.unplanned_breakdowns, 0) DESC;
        """,
        tuple(fleet_params) if fleet_params else None,
    )

    monthly_maint = fetch_all(
        f"""
        SELECT
            dd.year_month,
            COUNT(*) AS total_services,
            SUM(fm.is_unplanned) AS unplanned_breakdowns,
            ROUND(SUM(fm.downtime_hours), 1) AS downtime_hrs,
            ROUND(SUM(fm.repair_cost_inr), 2) AS repair_cost_inr
        FROM analytics.fact_maintenance fm
        JOIN analytics.dim_date dd ON dd.date_key = fm.date_key
        JOIN ops.vehicles v ON v.vehicle_id = fm.vehicle_id
        {maint_where}
        GROUP BY dd.year_month
        ORDER BY dd.year_month ASC;
        """,
        tuple(maint_params) if maint_params else None,
    )

    return {
        "period": effective_period,
        "fuel_summary": summary,
        "maintenance_summary": maint_summary,
        "monthly_maintenance": monthly_maint,
        "vehicles": fleet_table,
    }


@router.get("/{vehicle_id}")
def vehicle_detail(
    vehicle_id: int,
    period: str | None = Query(default=None),
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Comprehensive single-vehicle profile, peer fuel comparison (Q3.1), ML risk, and histories."""
    include_fin = can_view_financials(current_user)
    purchase_select = ", v.purchase_cost_inr" if include_fin else ""

    profile = fetch_one(
        f"""
        SELECT
            v.vehicle_id,
            v.registration_no,
            v.hub_city,
            v.home_zone_id,
            z.zone_code AS home_zone_code,
            z.zone_name AS home_zone_name,
            v.vehicle_type,
            v.fuel_type,
            v.make_model,
            v.model_year,
            v.payload_capacity_kg,
            v.rated_km_per_unit,
            v.odometer_km,
            v.status,
            v.commissioned_date
            {purchase_select}
        FROM ops.vehicles v
        JOIN ops.zones z ON z.zone_id = v.home_zone_id
        WHERE v.vehicle_id = %s;
        """,
        (vehicle_id,),
    )
    if not profile:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Vehicle not found.")

    # Enforce server-side hub scoping
    resolve_hub_scope(current_user, profile["hub_city"])

    effective_period, fuel_period_sql, fuel_period_params = build_period_clause(
        period, "ff.refuel_date", default="18m"
    )
    _, del_period_sql, del_period_params = build_period_clause(
        period, "fd.order_date", default="18m"
    )

    # Vehicle fuel efficiency + peer-class benchmark (Q3.1)
    ff_veh_where = f"WHERE ff.vehicle_id = %s {'AND ' + fuel_period_sql if fuel_period_sql else ''}"
    ff_peer_where = (
        f"WHERE v2.vehicle_type = %s AND v2.fuel_type = %s "
        f"{'AND ' + fuel_period_sql if fuel_period_sql else ''}"
    )
    fuel_eff_params = (
        [vehicle_id]
        + fuel_period_params
        + [profile["vehicle_type"], profile["fuel_type"]]
        + fuel_period_params
    )
    fuel_efficiency = (
        fetch_one(
            f"""
            WITH veh AS (
                SELECT
                    COUNT(*) AS refuels,
                    ROUND(AVG(ff.km_per_unit), 2) AS avg_km_per_unit,
                    ROUND(AVG(ff.cost_per_km_inr), 2) AS avg_cost_per_km_inr,
                    ROUND(SUM(ff.total_cost_inr), 2) AS total_fuel_spend_inr,
                    ROUND(AVG(ff.efficiency_vs_rated_pct), 2) AS avg_efficiency_vs_rated_pct,
                    ROUND(SUM(ff.distance_km), 2) AS total_refuel_distance_km
                FROM analytics.fact_fuel ff
                {ff_veh_where}
            ),
            peer AS (
                SELECT
                    COUNT(DISTINCT v2.vehicle_id) AS peer_vehicle_count,
                    ROUND(AVG(ff.km_per_unit), 2) AS peer_avg_km_per_unit,
                    ROUND(AVG(ff.cost_per_km_inr), 2) AS peer_avg_cost_per_km_inr
                FROM analytics.fact_fuel ff
                JOIN ops.vehicles v2 ON v2.vehicle_id = ff.vehicle_id
                {ff_peer_where}
            )
            SELECT
                veh.refuels,
                veh.avg_km_per_unit,
                veh.avg_cost_per_km_inr,
                veh.total_fuel_spend_inr,
                veh.avg_efficiency_vs_rated_pct,
                veh.total_refuel_distance_km,
                peer.peer_vehicle_count,
                peer.peer_avg_km_per_unit,
                peer.peer_avg_cost_per_km_inr,
                ROUND(
                    (veh.avg_cost_per_km_inr - peer.peer_avg_cost_per_km_inr)
                    / NULLIF(peer.peer_avg_cost_per_km_inr, 0) * 100.0,
                    2
                ) AS cost_per_km_vs_peer_pct,
                ROUND(
                    (veh.avg_km_per_unit - peer.peer_avg_km_per_unit)
                    / NULLIF(peer.peer_avg_km_per_unit, 0) * 100.0,
                    2
                ) AS efficiency_vs_peer_pct
            FROM veh
            CROSS JOIN peer;
            """,
            tuple(fuel_eff_params),
        )
        or {}
    )

    maintenance_risk = fetch_one(
        """
        SELECT
            mr.risk_id,
            mr.as_of_date,
            mr.risk_probability,
            mr.risk_tier,
            mr.days_since_service,
            mr.km_since_service,
            mr.recent_fuel_drop_pct,
            mr.top_risk_factors,
            mr.recommended_action,
            mr.scored_at
        FROM ml.maintenance_risk mr
        WHERE mr.vehicle_id = %s
        ORDER BY mr.as_of_date DESC, mr.scored_at DESC
        LIMIT 1;
        """,
        (vehicle_id,),
    )

    maintenance_history = fetch_all(
        """
        SELECT
            m.maintenance_id,
            m.service_date,
            m.completed_date,
            m.maintenance_type,
            m.issue_category,
            m.severity,
            m.odometer_at_service_km,
            m.downtime_hours,
            m.repair_cost_inr,
            m.service_center_name,
            m.notes
        FROM ops.maintenance_records m
        WHERE m.vehicle_id = %s
        ORDER BY m.service_date DESC, m.maintenance_id DESC
        LIMIT 50;
        """,
        (vehicle_id,),
    )

    fuel_anomalies = fetch_all(
        """
        SELECT
            fa.anomaly_id,
            fa.fuel_record_id,
            fa.refuel_date,
            fa.km_per_unit,
            fa.expected_km_per_unit,
            fa.residual_zscore,
            fa.isolation_score,
            fa.is_anomaly,
            fa.severity,
            fa.explanation
        FROM ml.fuel_anomalies fa
        WHERE fa.vehicle_id = %s
          AND fa.is_anomaly IS TRUE
        ORDER BY fa.refuel_date DESC, fa.isolation_score DESC
        LIMIT 50;
        """,
        (vehicle_id,),
    )

    recent_fuel_logs = fetch_all(
        """
        SELECT
            ff.fuel_record_id,
            ff.refuel_date,
            ff.distance_km,
            ff.fuel_units,
            ff.unit_price_inr,
            ff.total_cost_inr AS fuel_spend_inr,
            ff.km_per_unit,
            ff.cost_per_km_inr,
            ff.efficiency_vs_rated_pct
        FROM analytics.fact_fuel ff
        WHERE ff.vehicle_id = %s
        ORDER BY ff.refuel_date DESC, ff.fuel_record_id DESC
        LIMIT 20;
        """,
        (vehicle_id,),
    )

    del_where = f"WHERE fd.vehicle_id = %s {'AND ' + del_period_sql if del_period_sql else ''}"
    operational_summary = (
        fetch_one(
            f"""
            SELECT
                COUNT(*) AS total_deliveries,
                SUM(fd.is_completed) AS completed_deliveries,
                COUNT(*) FILTER (WHERE fd.is_completed = 1 AND fd.is_on_time = 0) AS delayed_deliveries,
                SUM(fd.is_failed) AS failed_deliveries,
                ROUND(AVG(CASE WHEN fd.is_completed = 1 THEN fd.is_on_time * 100.0 END), 2) AS otd_pct,
                ROUND(AVG(fd.delay_minutes), 2) AS avg_delay_mins,
                ROUND(COALESCE(SUM(COALESCE(fd.actual_distance_km, fd.planned_distance_km)), 0), 2) AS total_distance_km
            FROM analytics.fact_deliveries fd
            {del_where};
            """,
            tuple([vehicle_id] + del_period_params),
        )
        or {}
    )

    return {
        "period": effective_period,
        "vehicle": mask_financial_row(profile, current_user),
        "fuel_efficiency": fuel_efficiency,
        "maintenance_risk": maintenance_risk,
        "maintenance_history": maintenance_history,
        "fuel_anomalies": fuel_anomalies,
        "recent_fuel_logs": recent_fuel_logs,
        "operational_summary": operational_summary,
    }
