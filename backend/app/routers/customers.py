"""Module B: Customer & SLA Performance Analytics API."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, status

from backend.app.core.db import fetch_all, fetch_one
from backend.app.core.filters import (
    build_period_clause,
    can_view_financials,
    mask_financial_row,
    mask_financial_rows,
    normalize_optional_str,
)
from backend.app.core.security import get_current_user, resolve_hub_scope

router = APIRouter(prefix="/api/customers", tags=["Module B: Customer & SLA Analytics"])

_VALID_TIERS = {"enterprise", "mid_market", "smb"}
_VALID_SEGMENTS = {"ecommerce", "pharma", "fmcg", "automotive", "electronics", "industrial"}


@router.get("/analytics")
def customer_analytics(
    hub_city: str | None = Query(default=None),
    period: str | None = Query(default=None),
    account_tier: str | None = Query(default=None),
    industry_segment: str | None = Query(default=None),
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Customer SLA compliance by account tier (4h/6h/8h), industry segment, and breach watchlists."""
    effective_hub = resolve_hub_scope(current_user, hub_city)

    tier_val = normalize_optional_str(account_tier)
    if tier_val is not None:
        tier_val = tier_val.lower()
        if tier_val not in _VALID_TIERS:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Invalid account_tier '{tier_val}'. Supported: {', '.join(sorted(_VALID_TIERS))}.",
            )

    segment_val = normalize_optional_str(industry_segment)
    if segment_val is not None:
        segment_val = segment_val.lower()
        if segment_val not in _VALID_SEGMENTS:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Invalid industry_segment '{segment_val}'. Supported: {', '.join(sorted(_VALID_SEGMENTS))}.",
            )

    effective_period, period_sql, period_params = build_period_clause(
        period, "fd.order_date", default="18m"
    )
    include_fin = can_view_financials(current_user)

    clauses: list[str] = []
    params: list[Any] = []
    if effective_hub:
        clauses.append("fd.hub_city = %s")
        params.append(effective_hub)
    if tier_val:
        clauses.append("c.account_tier = %s")
        params.append(tier_val)
    if segment_val:
        clauses.append("c.industry_segment = %s")
        params.append(segment_val)
    if period_sql:
        clauses.append(period_sql)
        params.extend(period_params)

    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    query_params = tuple(params) if params else None

    fin_agg = (
        """,
            ROUND(SUM(fd.revenue_inr), 2) AS revenue_inr,
            ROUND(SUM(fd.penalty_cost_inr), 2) AS penalty_cost_inr"""
        if include_fin
        else ""
    )

    by_account_tier = fetch_all(
        f"""
        SELECT
            c.account_tier,
            ROUND(AVG(c.sla_window_hours), 1) AS sla_window_hours,
            COUNT(DISTINCT c.customer_id) AS customer_count,
            COUNT(fd.delivery_id) AS total_deliveries,
            SUM(fd.is_completed) AS completed_deliveries,
            SUM(fd.is_on_time) AS on_time_deliveries,
            COUNT(*) FILTER (WHERE fd.is_completed = 1 AND fd.is_on_time = 0) AS delayed_deliveries,
            SUM(fd.is_failed) AS failed_deliveries,
            ROUND(AVG(CASE WHEN fd.is_completed = 1 THEN fd.is_on_time * 100.0 END), 2) AS otd_pct,
            ROUND(AVG(fd.delay_minutes), 2) AS avg_delay_mins
            {fin_agg}
        FROM ops.customers c
        JOIN analytics.fact_deliveries fd ON fd.customer_id = c.customer_id
        {where}
        GROUP BY c.account_tier
        ORDER BY sla_window_hours ASC;
        """,
        query_params,
    )

    by_industry_segment = fetch_all(
        f"""
        SELECT
            c.industry_segment,
            COUNT(DISTINCT c.customer_id) AS customer_count,
            COUNT(fd.delivery_id) AS total_deliveries,
            SUM(fd.is_completed) AS completed_deliveries,
            SUM(fd.is_on_time) AS on_time_deliveries,
            COUNT(*) FILTER (WHERE fd.is_completed = 1 AND fd.is_on_time = 0) AS delayed_deliveries,
            SUM(fd.is_failed) AS failed_deliveries,
            ROUND(AVG(CASE WHEN fd.is_completed = 1 THEN fd.is_on_time * 100.0 END), 2) AS otd_pct,
            ROUND(AVG(fd.delay_minutes), 2) AS avg_delay_mins
            {fin_agg}
        FROM ops.customers c
        JOIN analytics.fact_deliveries fd ON fd.customer_id = c.customer_id
        {where}
        GROUP BY c.industry_segment
        ORDER BY otd_pct ASC NULLS LAST, total_deliveries DESC;
        """,
        query_params,
    )

    customers = fetch_all(
        f"""
        SELECT
            c.customer_id,
            c.customer_code,
            c.company_name,
            c.industry_segment,
            c.account_tier,
            c.sla_window_hours,
            z.hub_city,
            z.zone_code,
            COUNT(fd.delivery_id) AS total_deliveries,
            SUM(fd.is_completed) AS completed_deliveries,
            SUM(fd.is_on_time) AS on_time_deliveries,
            COUNT(*) FILTER (WHERE fd.is_completed = 1 AND fd.is_on_time = 0) AS delayed_deliveries,
            SUM(fd.is_failed) AS failed_deliveries,
            ROUND(AVG(CASE WHEN fd.is_completed = 1 THEN fd.is_on_time * 100.0 END), 2) AS otd_pct,
            ROUND(AVG(fd.delay_minutes), 2) AS avg_delay_mins
            {fin_agg}
        FROM ops.customers c
        JOIN ops.locations l ON l.location_id = c.primary_location_id
        JOIN ops.zones z ON z.zone_id = l.zone_id
        JOIN analytics.fact_deliveries fd ON fd.customer_id = c.customer_id
        {where}
        GROUP BY c.customer_id, c.customer_code, c.company_name, c.industry_segment,
                 c.account_tier, c.sla_window_hours, z.hub_city, z.zone_code
        ORDER BY otd_pct ASC NULLS LAST, delayed_deliveries DESC;
        """,
        query_params,
    )

    customers = mask_financial_rows(customers, current_user)
    sla_breach_watchlist = customers[:15]

    total_deliveries = sum(int(r.get("total_deliveries") or 0) for r in customers)
    completed = sum(int(r.get("completed_deliveries") or 0) for r in customers)
    on_time = sum(int(r.get("on_time_deliveries") or 0) for r in customers)
    delayed = sum(int(r.get("delayed_deliveries") or 0) for r in customers)
    failed = sum(int(r.get("failed_deliveries") or 0) for r in customers)
    weighted_delay_num = sum(
        float(r.get("avg_delay_mins") or 0.0) * int(r.get("total_deliveries") or 0)
        for r in customers
    )

    summary: dict[str, Any] = {
        "total_customers": len(customers),
        "total_deliveries": total_deliveries,
        "completed_deliveries": completed,
        "on_time_deliveries": on_time,
        "delayed_deliveries": delayed,
        "failed_deliveries": failed,
        "overall_otd_pct": round((on_time / completed) * 100.0, 2) if completed > 0 else 0.0,
        "avg_delay_mins": round(weighted_delay_num / total_deliveries, 2) if total_deliveries > 0 else 0.0,
        "at_risk_accounts_count": sum(
            1 for r in customers if r.get("otd_pct") is not None and float(r["otd_pct"]) < 82.0
        ),
        "sla_exposure_count": sum(
            1 for r in customers if r.get("otd_pct") is not None and float(r["otd_pct"]) < 85.0
        ),
        "sla_exposure_threshold_pct": 85.0,
    }
    if include_fin:
        summary["total_revenue_inr"] = round(sum(float(r.get("revenue_inr") or 0.0) for r in customers), 2)
        summary["total_penalty_cost_inr"] = round(sum(float(r.get("penalty_cost_inr") or 0.0) for r in customers), 2)

    return {
        "period": effective_period,
        "hub_city": effective_hub,
        "summary": mask_financial_row(summary, current_user),
        "by_account_tier": mask_financial_rows(by_account_tier, current_user),
        "by_industry_segment": mask_financial_rows(by_industry_segment, current_user),
        "sla_breach_watchlist": sla_breach_watchlist,
        "customers": customers,
    }


@router.get("/{customer_id}")
def customer_detail(
    customer_id: int,
    period: str | None = Query(default=None),
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Individual customer SLA scorecard and delivery history with hub & financial RBAC enforcement."""
    include_fin = can_view_financials(current_user)

    profile = fetch_one(
        """
        SELECT
            c.customer_id,
            c.customer_code,
            c.company_name,
            c.industry_segment,
            c.account_tier,
            c.sla_window_hours,
            c.contract_start_date,
            c.is_active,
            l.location_code,
            l.location_name,
            l.city,
            l.state,
            l.pincode,
            l.latitude,
            l.longitude,
            z.zone_id,
            z.zone_code,
            z.zone_name,
            z.hub_city
        FROM ops.customers c
        JOIN ops.locations l ON l.location_id = c.primary_location_id
        JOIN ops.zones z ON z.zone_id = l.zone_id
        WHERE c.customer_id = %s;
        """,
        (customer_id,),
    )
    if not profile:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Customer not found.")

    resolve_hub_scope(current_user, profile["hub_city"])

    effective_period, period_sql, period_params = build_period_clause(
        period, "fd.order_date", default="18m"
    )
    fd_where = f"WHERE fd.customer_id = %s {'AND ' + period_sql if period_sql else ''}"
    fd_params: tuple[Any, ...] = tuple([customer_id] + period_params)

    fin_summary_select = (
        """,
            ROUND(SUM(fd.revenue_inr), 2) AS revenue_inr,
            ROUND(SUM(fd.penalty_cost_inr), 2) AS penalty_cost_inr,
            ROUND(SUM(fd.gross_margin_inr), 2) AS gross_margin_inr"""
        if include_fin
        else ""
    )

    summary = (
        fetch_one(
            f"""
            SELECT
                COUNT(*) AS total_deliveries,
                SUM(fd.is_completed) AS completed_deliveries,
                SUM(fd.is_on_time) AS on_time_deliveries,
                COUNT(*) FILTER (WHERE fd.is_completed = 1 AND fd.is_on_time = 0) AS delayed_deliveries,
                SUM(fd.is_failed) AS failed_deliveries,
                ROUND(SUM(fd.is_completed)::NUMERIC / NULLIF(COUNT(*), 0) * 100.0, 2) AS delivery_success_rate_pct,
                ROUND(AVG(CASE WHEN fd.is_completed = 1 THEN fd.is_on_time * 100.0 END), 2) AS otd_pct,
                ROUND(
                    (COUNT(*) FILTER (WHERE fd.is_completed = 1 AND fd.is_on_time = 0) + SUM(fd.is_failed))::NUMERIC
                    / NULLIF(SUM(fd.is_completed) + SUM(fd.is_failed), 0) * 100.0,
                    2
                ) AS sla_breach_rate_pct,
                ROUND(AVG(fd.delay_minutes), 2) AS avg_delay_mins,
                ROUND(AVG(fd.actual_duration_mins), 1) AS avg_duration_mins,
                ROUND(AVG(fd.distance_efficiency_pct), 2) AS avg_route_efficiency_pct
                {fin_summary_select}
            FROM analytics.fact_deliveries fd
            {fd_where};
            """,
            fd_params,
        )
        or {}
    )

    monthly_trend = fetch_all(
        f"""
        SELECT
            dd.year_month,
            COUNT(*) AS total_deliveries,
            SUM(fd.is_completed) AS completed,
            SUM(fd.is_on_time) AS on_time,
            COUNT(*) FILTER (WHERE fd.is_completed = 1 AND fd.is_on_time = 0) AS delayed,
            SUM(fd.is_failed) AS failed,
            ROUND(AVG(CASE WHEN fd.is_completed = 1 THEN fd.is_on_time * 100.0 END), 2) AS otd_pct,
            ROUND(AVG(fd.delay_minutes), 2) AS avg_delay_mins
            {", ROUND(SUM(fd.revenue_inr), 2) AS revenue_inr, ROUND(SUM(fd.penalty_cost_inr), 2) AS penalty_cost_inr" if include_fin else ""}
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

    del_fin_select = ", d.revenue_inr, d.direct_cost_inr, d.penalty_cost_inr" if include_fin else ""
    _, d_period_sql, d_period_params = build_period_clause(period, "d.order_date", default="18m")
    d_where = f"WHERE d.customer_id = %s {'AND ' + d_period_sql if d_period_sql else ''}"
    d_params: tuple[Any, ...] = tuple([customer_id] + d_period_params)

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
            v.registration_no,
            dr.full_name AS driver_name
            {del_fin_select}
        FROM ops.deliveries d
        JOIN ops.routes r ON r.route_id = d.route_id
        JOIN ops.vehicles v ON v.vehicle_id = d.vehicle_id
        JOIN ops.drivers dr ON dr.driver_id = d.driver_id
        {d_where}
        ORDER BY d.order_date DESC, d.delivery_id DESC
        LIMIT 25;
        """,
        d_params,
    )

    return {
        "period": effective_period,
        "customer": profile,
        "summary": mask_financial_row(summary, current_user),
        "monthly_trend": mask_financial_rows(monthly_trend, current_user),
        "delay_reasons": delay_reasons,
        "failure_reasons": failure_reasons,
        "recent_deliveries": mask_financial_rows(recent_deliveries, current_user),
    }
