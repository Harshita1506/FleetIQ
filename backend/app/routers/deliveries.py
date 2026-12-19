"""Module B: Deliveries Explorer & Ordered Lifecycle Timeline API."""

from __future__ import annotations

from datetime import date
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, status

from backend.app.core.db import fetch_all, fetch_one
from backend.app.core.filters import (
    build_period_clause,
    can_view_financials,
    mask_financial_row,
    mask_financial_rows,
    normalize_optional_bool,
    normalize_optional_date,
    normalize_optional_int,
    normalize_optional_str,
)
from backend.app.core.security import get_current_user, resolve_hub_scope

router = APIRouter(prefix="/api/deliveries", tags=["Module B: Deliveries & SLA Explorer"])

_VALID_STATUSES = {"completed", "failed", "pending"}
_VALID_DELAY_REASONS = {
    "traffic_congestion",
    "monsoon_weather",
    "vehicle_breakdown",
    "hub_bottleneck",
    "customer_unavailable",
    "route_detour",
}
_VALID_WEATHER = {"clear", "rain", "heavy_monsoon", "heatwave", "fog"}
_DELIVERY_SORT_COLUMNS: dict[str, str] = {
    "order_date": "d.order_date",
    "promised_delivery_at": "d.promised_delivery_at",
    "actual_delivery_at": "d.actual_delivery_at",
    "delay_minutes": "d.delay_minutes",
    "status": "d.status",
    "customer_name": "c.company_name",
    "tracking_no": "d.tracking_no",
    "hub_city": "z.hub_city",
    "delivery_id": "d.delivery_id",
}


@router.get("")
def list_deliveries(
    hub_city: str | None = Query(default=None),
    period: str | None = Query(default=None),
    date_from: date | None = Query(default=None),
    date_to: date | None = Query(default=None),
    search: str | None = Query(default=None, max_length=64),
    status_filter: str | None = Query(default=None, alias="status"),
    is_on_time: bool | None = Query(default=None),
    zone_code: str | None = Query(default=None),
    zone_id: int | None = Query(default=None),
    route_id: int | None = Query(default=None),
    route_code: str | None = Query(default=None),
    vehicle_id: int | None = Query(default=None),
    driver_id: int | None = Query(default=None),
    customer_id: int | None = Query(default=None),
    delay_reason: str | None = Query(default=None),
    weather_condition: str | None = Query(default=None),
    sort_by: str = Query(default="order_date"),
    sort_dir: str = Query(default="desc"),
    limit: int = Query(default=25, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Bounded, paginated delivery explorer with multi-facet filtering, sorting, KPI summary, and analyst financial masking."""
    effective_hub = resolve_hub_scope(current_user, hub_city)

    limit_val = min(max(normalize_optional_int(limit, 25) or 25, 1), 100)
    offset_val = max(normalize_optional_int(offset, 0) or 0, 0)

    sort_key = (normalize_optional_str(sort_by) or "order_date").lower()
    if sort_key not in _DELIVERY_SORT_COLUMNS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid sort_by '{sort_key}'. Supported: {', '.join(sorted(_DELIVERY_SORT_COLUMNS))}.",
        )
    sort_direction = (normalize_optional_str(sort_dir) or "desc").lower()
    if sort_direction not in {"asc", "desc"}:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid sort_dir. Must be 'asc' or 'desc'.",
        )

    search_val = normalize_optional_str(search)
    status_val = normalize_optional_str(status_filter)
    if status_val is not None:
        status_val = status_val.lower()
        if status_val not in _VALID_STATUSES:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Invalid status '{status_val}'. Supported: {', '.join(sorted(_VALID_STATUSES))}.",
            )

    on_time_val = normalize_optional_bool(is_on_time, None)
    zone_code_val = normalize_optional_str(zone_code)
    zone_id_val = normalize_optional_int(zone_id, None)
    route_id_val = normalize_optional_int(route_id, None)
    route_code_val = normalize_optional_str(route_code)
    vehicle_id_val = normalize_optional_int(vehicle_id, None)
    driver_id_val = normalize_optional_int(driver_id, None)
    customer_id_val = normalize_optional_int(customer_id, None)

    delay_reason_val = normalize_optional_str(delay_reason)
    if delay_reason_val is not None:
        delay_reason_val = delay_reason_val.lower()
        if delay_reason_val not in _VALID_DELAY_REASONS:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Invalid delay_reason '{delay_reason_val}'.",
            )

    weather_val = normalize_optional_str(weather_condition)
    if weather_val is not None:
        weather_val = weather_val.lower()
        if weather_val not in _VALID_WEATHER:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Invalid weather_condition '{weather_val}'.",
            )

    date_from_val = normalize_optional_date(date_from)
    date_to_val = normalize_optional_date(date_to)
    if date_from_val and date_to_val and date_from_val > date_to_val:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="date_from cannot be after date_to.",
        )

    effective_period, period_sql, period_params = build_period_clause(
        period, "d.order_date", default="18m"
    )

    clauses: list[str] = []
    params: list[Any] = []
    if effective_hub:
        clauses.append("z.hub_city = %s")
        params.append(effective_hub)
    if period_sql:
        clauses.append(period_sql)
        params.extend(period_params)
    if date_from_val is not None:
        clauses.append("d.order_date >= %s")
        params.append(date_from_val)
    if date_to_val is not None:
        clauses.append("d.order_date <= %s")
        params.append(date_to_val)
    if search_val:
        clauses.append(
            "(d.tracking_no ILIKE %s OR c.company_name ILIKE %s OR c.customer_code ILIKE %s OR CAST(d.delivery_id AS TEXT) = %s)"
        )
        like_term = f"%{search_val}%"
        params.extend([like_term, like_term, like_term, search_val])
    if status_val:
        clauses.append("d.status = %s")
        params.append(status_val)
    if on_time_val is not None:
        if on_time_val:
            clauses.append("d.is_on_time IS TRUE")
        else:
            clauses.append("d.is_on_time IS FALSE")
    if zone_code_val:
        clauses.append("z.zone_code = %s")
        params.append(zone_code_val.upper())
    if zone_id_val is not None:
        clauses.append("d.destination_zone_id = %s")
        params.append(zone_id_val)
    if route_id_val is not None:
        clauses.append("d.route_id = %s")
        params.append(route_id_val)
    if route_code_val:
        clauses.append("r.route_code = %s")
        params.append(route_code_val.upper())
    if vehicle_id_val is not None:
        clauses.append("d.vehicle_id = %s")
        params.append(vehicle_id_val)
    if driver_id_val is not None:
        clauses.append("d.driver_id = %s")
        params.append(driver_id_val)
    if customer_id_val is not None:
        clauses.append("d.customer_id = %s")
        params.append(customer_id_val)
    if delay_reason_val:
        clauses.append("d.delay_reason = %s")
        params.append(delay_reason_val)
    if weather_val:
        clauses.append("d.weather_condition = %s")
        params.append(weather_val)

    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    base_joins = """
        FROM ops.deliveries d
        JOIN ops.zones z ON z.zone_id = d.destination_zone_id
        JOIN ops.routes r ON r.route_id = d.route_id
        JOIN ops.vehicles v ON v.vehicle_id = d.vehicle_id
        JOIN ops.drivers dr ON dr.driver_id = d.driver_id
        JOIN ops.customers c ON c.customer_id = d.customer_id
        JOIN ops.locations ol ON ol.location_id = d.origin_location_id
        JOIN ops.locations dl ON dl.location_id = d.destination_location_id
    """

    summary_row = (
        fetch_one(
            f"""
            SELECT
                COUNT(*) AS total_count,
                COUNT(*) FILTER (WHERE d.status = 'completed') AS completed_deliveries,
                COUNT(*) FILTER (WHERE d.status = 'completed' AND d.is_on_time IS TRUE) AS on_time_deliveries,
                COUNT(*) FILTER (WHERE d.status = 'completed' AND d.is_on_time IS FALSE) AS delayed_deliveries,
                COUNT(*) FILTER (WHERE d.status = 'failed') AS failed_deliveries,
                COUNT(*) FILTER (WHERE d.status = 'pending') AS pending_deliveries,
                COUNT(*) FILTER (WHERE d.is_on_time IS FALSE) AS sla_breach_count,
                ROUND(AVG(d.delay_minutes), 2) AS avg_delay_mins
            {base_joins}
            {where};
            """,
            tuple(params) if params else None,
        )
        or {}
    )
    total_count = int(summary_row.get("total_count") or 0)
    completed_cnt = int(summary_row.get("completed_deliveries") or 0)
    on_time_cnt = int(summary_row.get("on_time_deliveries") or 0)
    delayed_cnt = int(summary_row.get("delayed_deliveries") or 0)
    failed_cnt = int(summary_row.get("failed_deliveries") or 0)
    pending_cnt = int(summary_row.get("pending_deliveries") or 0)
    breach_cnt = int(summary_row.get("sla_breach_count") or (delayed_cnt + failed_cnt))
    resolved_cnt = completed_cnt + failed_cnt
    sla_breach_rate_pct = round((breach_cnt / resolved_cnt) * 100.0, 2) if resolved_cnt > 0 else 0.0
    otd_rate_pct = round((on_time_cnt / completed_cnt) * 100.0, 2) if completed_cnt > 0 else 0.0

    summary = {
        "total_deliveries": total_count,
        "completed_deliveries": completed_cnt,
        "on_time_deliveries": on_time_cnt,
        "delayed_deliveries": delayed_cnt,
        "failed_deliveries": failed_cnt,
        "pending_deliveries": pending_cnt,
        "sla_breach_count": breach_cnt,
        "sla_breach_rate_pct": sla_breach_rate_pct,
        "otd_rate_pct": otd_rate_pct,
        "avg_delay_mins": summary_row.get("avg_delay_mins"),
    }

    include_fin = can_view_financials(current_user)
    fin_select = (
        """,
            d.revenue_inr,
            d.direct_cost_inr,
            d.penalty_cost_inr"""
        if include_fin
        else ""
    )
    order_col = _DELIVERY_SORT_COLUMNS[sort_key]
    order_dir = "ASC" if sort_direction == "asc" else "DESC"

    rows = fetch_all(
        f"""
        SELECT
            d.delivery_id,
            d.tracking_no,
            d.order_date,
            d.dispatched_at,
            d.promised_delivery_at,
            d.actual_delivery_at,
            d.status,
            d.is_on_time,
            d.delay_minutes,
            d.planned_distance_km,
            d.actual_distance_km,
            d.planned_duration_mins,
            d.actual_duration_mins,
            d.cargo_weight_kg,
            d.delay_reason,
            d.failure_reason,
            d.weather_condition,
            z.zone_id,
            z.zone_code,
            z.zone_name,
            z.hub_city,
            ol.location_code AS origin_location_code,
            ol.location_name AS origin_location_name,
            dl.location_code AS destination_location_code,
            dl.location_name AS destination_location_name,
            r.route_id,
            r.route_code,
            r.route_name,
            v.vehicle_id,
            v.registration_no,
            v.vehicle_type,
            dr.driver_id,
            dr.employee_code,
            dr.full_name AS driver_name,
            c.customer_id,
            c.customer_code,
            c.company_name AS customer_name,
            c.account_tier
            {fin_select}
        {base_joins}
        {where}
        ORDER BY {order_col} {order_dir} NULLS LAST, d.delivery_id DESC
        LIMIT %s OFFSET %s;
        """,
        tuple(params + [limit_val, offset_val]),
    )

    return {
        "period": effective_period,
        "hub_city": effective_hub,
        "sort_by": sort_key,
        "sort_dir": sort_direction,
        "total_count": total_count,
        "summary": summary,
        "limit": limit_val,
        "offset": offset_val,
        "has_more": (offset_val + len(rows)) < total_count,
        "deliveries": mask_financial_rows(rows, current_user),
    }


@router.get("/{delivery_id}")
def delivery_detail(
    delivery_id: int,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Single delivery metadata plus ordered lifecycle events from ops.delivery_events."""
    include_fin = can_view_financials(current_user)
    fin_select = (
        """,
            d.revenue_inr,
            d.direct_cost_inr,
            d.penalty_cost_inr"""
        if include_fin
        else ""
    )

    delivery = fetch_one(
        f"""
        SELECT
            d.delivery_id,
            d.tracking_no,
            d.order_date,
            d.dispatched_at,
            d.promised_delivery_at,
            d.actual_delivery_at,
            d.status,
            d.is_on_time,
            d.delay_minutes,
            d.planned_distance_km,
            d.actual_distance_km,
            d.planned_duration_mins,
            d.actual_duration_mins,
            d.cargo_weight_kg,
            d.delay_reason,
            d.failure_reason,
            d.weather_condition,
            z.zone_id,
            z.zone_code,
            z.zone_name,
            z.hub_city,
            r.route_id,
            r.route_code,
            r.route_name,
            r.route_category,
            v.vehicle_id,
            v.registration_no,
            v.vehicle_type,
            v.make_model,
            dr.driver_id,
            dr.employee_code,
            dr.full_name AS driver_name,
            dr.license_tier,
            c.customer_id,
            c.customer_code,
            c.company_name AS customer_name,
            c.account_tier,
            c.industry_segment,
            c.sla_window_hours,
            ol.location_code AS origin_location_code,
            ol.location_name AS origin_location_name,
            ol.latitude AS origin_lat,
            ol.longitude AS origin_lon,
            dl.location_code AS destination_location_code,
            dl.location_name AS destination_location_name,
            dl.latitude AS destination_lat,
            dl.longitude AS destination_lon
            {fin_select}
        FROM ops.deliveries d
        JOIN ops.zones z ON z.zone_id = d.destination_zone_id
        JOIN ops.routes r ON r.route_id = d.route_id
        JOIN ops.vehicles v ON v.vehicle_id = d.vehicle_id
        JOIN ops.drivers dr ON dr.driver_id = d.driver_id
        JOIN ops.customers c ON c.customer_id = d.customer_id
        JOIN ops.locations ol ON ol.location_id = d.origin_location_id
        JOIN ops.locations dl ON dl.location_id = d.destination_location_id
        WHERE d.delivery_id = %s;
        """,
        (delivery_id,),
    )
    if not delivery:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Delivery not found.")

    resolve_hub_scope(current_user, delivery["hub_city"])

    events = fetch_all(
        """
        SELECT
            e.event_id,
            e.event_type,
            e.event_timestamp,
            e.delay_delta_mins,
            e.notes,
            CASE WHEN e.event_geog IS NOT NULL THEN ST_Y(e.event_geog::geometry) ELSE NULL END AS latitude,
            CASE WHEN e.event_geog IS NOT NULL THEN ST_X(e.event_geog::geometry) ELSE NULL END AS longitude
        FROM ops.delivery_events e
        WHERE e.delivery_id = %s
        ORDER BY e.event_timestamp ASC, e.event_id ASC;
        """,
        (delivery_id,),
    )

    return {
        "delivery": mask_financial_row(delivery, current_user),
        "events": events,
    }
