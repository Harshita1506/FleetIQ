"""Module D: Financial & Operational Analytics API (RBAC: admin & ops_manager only)."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Query

from backend.app.core.db import fetch_all
from backend.app.core.filters import build_period_clause
from backend.app.core.security import require_roles, resolve_hub_scope

router = APIRouter(prefix="/api/financials", tags=["Module D: Financial Analytics (Restricted)"])


def _where_clause(clauses: list[str]) -> str:
    return f"WHERE {' AND '.join(clauses)}" if clauses else ""


@router.get("/summary")
def financial_summary(
    hub_city: str | None = Query(default=None),
    period: str | None = Query(default=None),
    current_user: dict[str, Any] = Depends(require_roles("admin", "ops_manager")),
) -> dict[str, Any]:
    effective_hub = resolve_hub_scope(current_user, hub_city)

    effective_period, fd_period_sql, fd_period_params = build_period_clause(
        period, "fd.order_date", default="18m"
    )
    _, ff_period_sql, ff_period_params = build_period_clause(
        period, "refuel_date", default="18m"
    )
    _, fm_period_sql, fm_period_params = build_period_clause(
        period, "fm.service_date", default="18m"
    )
    _, fm_bare_period_sql, fm_bare_period_params = build_period_clause(
        period, "service_date", default="18m"
    )
    _, fd_bare_period_sql, fd_bare_period_params = build_period_clause(
        period, "order_date", default="18m"
    )
    _, oc_period_sql, oc_period_params = build_period_clause(
        period, "oc.cost_month", default="18m"
    )
    _, oc_bare_period_sql, oc_bare_period_params = build_period_clause(
        period, "cost_month", default="18m"
    )

    # 1. Monthly P&L query
    fd_m_clauses: list[str] = []
    fd_m_params: list[Any] = []
    if effective_hub:
        fd_m_clauses.append("fd.hub_city = %s")
        fd_m_params.append(effective_hub)
    if fd_period_sql:
        fd_m_clauses.append(fd_period_sql)
        fd_m_params.extend(fd_period_params)

    fm_m_clauses: list[str] = []
    fm_m_params: list[Any] = []
    if effective_hub:
        fm_m_clauses.append("fm.hub_city = %s")
        fm_m_params.append(effective_hub)
    if fm_period_sql:
        fm_m_clauses.append(fm_period_sql)
        fm_m_params.extend(fm_period_params)

    oc_m_clauses = ["oc.cost_category <> 'sla_penalties'"]
    oc_m_params: list[Any] = []
    if effective_hub:
        oc_m_clauses.append("oc.hub_city = %s")
        oc_m_params.append(effective_hub)
    if oc_period_sql:
        oc_m_clauses.append(oc_period_sql)
        oc_m_params.extend(oc_period_params)

    monthly_params = fd_m_params + fm_m_params + oc_m_params

    monthly = fetch_all(
        f"""
        WITH del_m AS (
            SELECT
                dd.year_month,
                COUNT(*) AS total_deliveries,
                SUM(fd.is_completed) AS successful_deliveries,
                SUM(fd.is_failed) AS failed_deliveries,
                ROUND(SUM(fd.revenue_inr), 2) AS revenue_inr,
                ROUND(SUM(fd.direct_cost_inr), 2) AS direct_cost_inr,
                ROUND(SUM(fd.penalty_cost_inr), 2) AS penalty_cost_inr,
                ROUND(SUM(fd.gross_margin_inr), 2) AS gross_margin_inr,
                ROUND(SUM(fd.total_cost_inr), 2) AS delivery_variable_cost_inr
            FROM analytics.fact_deliveries fd
            JOIN analytics.dim_date dd ON dd.date_key = fd.date_key
            {_where_clause(fd_m_clauses)}
            GROUP BY dd.year_month
        ),
        maint_m AS (
            SELECT
                dd.year_month,
                ROUND(SUM(fm.repair_cost_inr), 2) AS maintenance_spend_inr
            FROM analytics.fact_maintenance fm
            JOIN analytics.dim_date dd ON dd.date_key = fm.date_key
            {_where_clause(fm_m_clauses)}
            GROUP BY dd.year_month
        ),
        fixed_m AS (
            SELECT
                TO_CHAR(oc.cost_month, 'YYYY-MM') AS year_month,
                ROUND(COALESCE(SUM(oc.amount_inr) FILTER (WHERE oc.cost_category = 'driver_wages'), 0), 2) AS driver_wages_inr,
                ROUND(COALESCE(SUM(oc.amount_inr) FILTER (WHERE oc.cost_category = 'vehicle_lease_depreciation'), 0), 2) AS vehicle_lease_depreciation_inr,
                ROUND(COALESCE(SUM(oc.amount_inr) FILTER (WHERE oc.cost_category = 'insurance_permits'), 0), 2) AS insurance_permits_inr,
                ROUND(COALESCE(SUM(oc.amount_inr) FILTER (WHERE oc.cost_category = 'hub_warehouse_overhead'), 0), 2) AS hub_warehouse_overhead_inr,
                ROUND(COALESCE(SUM(oc.amount_inr) FILTER (WHERE oc.cost_category <> 'sla_penalties'), 0), 2) AS fixed_operating_cost_inr
            FROM ops.operating_costs oc
            {_where_clause(oc_m_clauses)}
            GROUP BY 1
        )
        SELECT
            d.year_month,
            d.total_deliveries,
            d.successful_deliveries,
            d.failed_deliveries,
            d.revenue_inr,
            d.direct_cost_inr,
            d.penalty_cost_inr,
            d.gross_margin_inr,
            COALESCE(m.maintenance_spend_inr, 0) AS maintenance_spend_inr,
            COALESCE(fx.driver_wages_inr, 0) AS driver_wages_inr,
            COALESCE(fx.vehicle_lease_depreciation_inr, 0) AS vehicle_lease_depreciation_inr,
            COALESCE(fx.insurance_permits_inr, 0) AS insurance_permits_inr,
            COALESCE(fx.hub_warehouse_overhead_inr, 0) AS hub_warehouse_overhead_inr,
            COALESCE(fx.fixed_operating_cost_inr, 0) AS fixed_operating_cost_inr,
            ROUND(d.direct_cost_inr + d.penalty_cost_inr + COALESCE(m.maintenance_spend_inr, 0) + COALESCE(fx.fixed_operating_cost_inr, 0), 2) AS total_operating_cost_inr,
            ROUND(d.revenue_inr - (d.direct_cost_inr + d.penalty_cost_inr + COALESCE(m.maintenance_spend_inr, 0) + COALESCE(fx.fixed_operating_cost_inr, 0)), 2) AS net_operating_profit_inr,
            ROUND(d.delivery_variable_cost_inr / NULLIF(d.total_deliveries, 0), 2) AS variable_cost_per_delivery_inr,
            ROUND((d.direct_cost_inr + d.penalty_cost_inr + COALESCE(m.maintenance_spend_inr, 0) + COALESCE(fx.fixed_operating_cost_inr, 0)) / NULLIF(d.total_deliveries, 0), 2) AS cost_per_delivery_inr,
            ROUND((d.direct_cost_inr + d.penalty_cost_inr + COALESCE(m.maintenance_spend_inr, 0) + COALESCE(fx.fixed_operating_cost_inr, 0)) / NULLIF(d.successful_deliveries, 0), 2) AS cost_per_successful_delivery_inr
        FROM del_m d
        LEFT JOIN maint_m m ON m.year_month = d.year_month
        LEFT JOIN fixed_m fx ON fx.year_month = d.year_month
        ORDER BY d.year_month ASC;
        """,
        tuple(monthly_params) if monthly_params else None,
    )

    # 2. Hub P&L query
    del_h_clauses: list[str] = []
    del_h_params: list[Any] = []
    if effective_hub:
        del_h_clauses.append("hub_city = %s")
        del_h_params.append(effective_hub)
    if fd_bare_period_sql:
        del_h_clauses.append(fd_bare_period_sql)
        del_h_params.extend(fd_bare_period_params)

    fuel_h_clauses: list[str] = []
    fuel_h_params: list[Any] = []
    if effective_hub:
        fuel_h_clauses.append("hub_city = %s")
        fuel_h_params.append(effective_hub)
    if ff_period_sql:
        fuel_h_clauses.append(ff_period_sql)
        fuel_h_params.extend(ff_period_params)

    maint_h_clauses: list[str] = []
    maint_h_params: list[Any] = []
    if effective_hub:
        maint_h_clauses.append("hub_city = %s")
        maint_h_params.append(effective_hub)
    if fm_bare_period_sql:
        maint_h_clauses.append(fm_bare_period_sql)
        maint_h_params.extend(fm_bare_period_params)

    fixed_h_clauses = ["cost_category <> 'sla_penalties'"]
    fixed_h_params: list[Any] = []
    if effective_hub:
        fixed_h_clauses.append("hub_city = %s")
        fixed_h_params.append(effective_hub)
    if oc_bare_period_sql:
        fixed_h_clauses.append(oc_bare_period_sql)
        fixed_h_params.extend(oc_bare_period_params)

    hub_pnl_params = del_h_params + fuel_h_params + maint_h_params + fixed_h_params

    hub_pnl = fetch_all(
        f"""
        WITH del_fin AS (
            SELECT
                hub_city,
                COUNT(*) AS total_deliveries,
                SUM(is_completed) AS successful_deliveries,
                SUM(is_failed) AS failed_deliveries,
                ROUND(SUM(revenue_inr), 2) AS revenue_inr,
                ROUND(SUM(direct_cost_inr), 2) AS direct_cost_inr,
                ROUND(SUM(penalty_cost_inr), 2) AS penalty_cost_inr,
                ROUND(SUM(gross_margin_inr), 2) AS gross_margin_inr
            FROM analytics.fact_deliveries
            {_where_clause(del_h_clauses)}
            GROUP BY hub_city
        ),
        fuel_fin AS (
            SELECT hub_city, ROUND(SUM(total_cost_inr), 2) AS fuel_spend_inr
            FROM analytics.fact_fuel
            {_where_clause(fuel_h_clauses)}
            GROUP BY hub_city
        ),
        maint_fin AS (
            SELECT hub_city, ROUND(SUM(repair_cost_inr), 2) AS maintenance_spend_inr
            FROM analytics.fact_maintenance
            {_where_clause(maint_h_clauses)}
            GROUP BY hub_city
        ),
        fixed_fin AS (
            SELECT
                hub_city,
                ROUND(COALESCE(SUM(amount_inr) FILTER (WHERE cost_category = 'driver_wages'), 0), 2) AS driver_wages_inr,
                ROUND(COALESCE(SUM(amount_inr) FILTER (WHERE cost_category = 'vehicle_lease_depreciation'), 0), 2) AS vehicle_lease_depreciation_inr,
                ROUND(COALESCE(SUM(amount_inr) FILTER (WHERE cost_category = 'insurance_permits'), 0), 2) AS insurance_permits_inr,
                ROUND(COALESCE(SUM(amount_inr) FILTER (WHERE cost_category = 'hub_warehouse_overhead'), 0), 2) AS hub_warehouse_overhead_inr,
                ROUND(COALESCE(SUM(amount_inr) FILTER (WHERE cost_category <> 'sla_penalties'), 0), 2) AS fixed_operating_cost_inr
            FROM ops.operating_costs
            {_where_clause(fixed_h_clauses)}
            GROUP BY hub_city
        )
        SELECT
            d.hub_city,
            d.total_deliveries,
            d.successful_deliveries,
            d.failed_deliveries,
            d.revenue_inr,
            d.direct_cost_inr,
            COALESCE(f.fuel_spend_inr, 0) AS fuel_spend_inr,
            COALESCE(m.maintenance_spend_inr, 0) AS maintenance_spend_inr,
            COALESCE(fx.driver_wages_inr, 0) AS driver_wages_inr,
            COALESCE(fx.vehicle_lease_depreciation_inr, 0) AS vehicle_lease_depreciation_inr,
            COALESCE(fx.insurance_permits_inr, 0) AS insurance_permits_inr,
            COALESCE(fx.hub_warehouse_overhead_inr, 0) AS hub_warehouse_overhead_inr,
            COALESCE(fx.fixed_operating_cost_inr, 0) AS fixed_operating_cost_inr,
            d.penalty_cost_inr,
            d.gross_margin_inr,
            ROUND(d.direct_cost_inr + COALESCE(m.maintenance_spend_inr, 0) + COALESCE(fx.fixed_operating_cost_inr, 0) + d.penalty_cost_inr, 2) AS total_operating_cost_inr,
            ROUND((d.direct_cost_inr + COALESCE(m.maintenance_spend_inr, 0) + COALESCE(fx.fixed_operating_cost_inr, 0) + d.penalty_cost_inr) / NULLIF(d.total_deliveries, 0), 2) AS full_cost_per_delivery_inr,
            ROUND((d.direct_cost_inr + COALESCE(m.maintenance_spend_inr, 0) + COALESCE(fx.fixed_operating_cost_inr, 0) + d.penalty_cost_inr) / NULLIF(d.successful_deliveries, 0), 2) AS cost_per_successful_delivery_inr,
            ROUND((d.revenue_inr - (d.direct_cost_inr + COALESCE(m.maintenance_spend_inr, 0) + d.penalty_cost_inr)) / NULLIF(d.revenue_inr, 0) * 100.0, 2) AS contribution_margin_pct,
            ROUND(d.revenue_inr - (d.direct_cost_inr + COALESCE(m.maintenance_spend_inr, 0) + COALESCE(fx.fixed_operating_cost_inr, 0) + d.penalty_cost_inr), 2) AS net_operating_profit_inr,
            ROUND((d.revenue_inr - (d.direct_cost_inr + COALESCE(m.maintenance_spend_inr, 0) + COALESCE(fx.fixed_operating_cost_inr, 0) + d.penalty_cost_inr)) / NULLIF(d.revenue_inr, 0) * 100.0, 2) AS net_operating_margin_pct
        FROM del_fin d
        LEFT JOIN fuel_fin f ON f.hub_city = d.hub_city
        LEFT JOIN maint_fin m ON m.hub_city = d.hub_city
        LEFT JOIN fixed_fin fx ON fx.hub_city = d.hub_city
        ORDER BY net_operating_margin_pct DESC;
        """,
        tuple(hub_pnl_params) if hub_pnl_params else None,
    )

    # 3. Operating cost breakdown
    operating_cost_breakdown = fetch_all(
        f"""
        SELECT
            oc.cost_category,
            ROUND(SUM(oc.amount_inr), 2) AS amount_inr
        FROM ops.operating_costs oc
        {_where_clause(oc_m_clauses)}
        GROUP BY oc.cost_category
        ORDER BY amount_inr DESC;
        """,
        tuple(oc_m_params) if oc_m_params else None,
    )

    # 4. Failure & delay penalty attribution
    fi_clauses = ["fd.status <> 'pending'"]
    fi_params: list[Any] = []
    if effective_hub:
        fi_clauses.append("fd.hub_city = %s")
        fi_params.append(effective_hub)
    if fd_period_sql:
        fi_clauses.append(fd_period_sql)
        fi_params.extend(fd_period_params)

    failure_impact = fetch_all(
        f"""
        SELECT
            CASE
                WHEN fd.status = 'failed' THEN 'Failed: ' || COALESCE(fd.failure_reason, 'unknown')
                WHEN fd.is_on_time = 0 THEN 'Delayed: ' || COALESCE(fd.delay_reason, 'unknown')
                ELSE 'On-Time Completed'
            END AS outcome_category,
            COUNT(*) AS deliveries,
            ROUND(AVG(fd.delay_minutes), 2) AS avg_delay_mins,
            ROUND(SUM(fd.direct_cost_inr), 2) AS direct_cost_inr,
            ROUND(SUM(fd.penalty_cost_inr), 2) AS penalty_cost_inr,
            ROUND(SUM(fd.revenue_inr), 2) AS revenue_inr,
            ROUND(SUM(fd.gross_margin_inr), 2) AS gross_margin_inr
        FROM analytics.fact_deliveries fd
        {_where_clause(fi_clauses)}
        GROUP BY 1
        ORDER BY penalty_cost_inr DESC, deliveries DESC;
        """,
        tuple(fi_params) if fi_params else None,
    )

    return {
        "period": effective_period,
        "hub_city": effective_hub,
        "monthly_financials": monthly,
        "hub_pnl": hub_pnl,
        "operating_cost_breakdown": operating_cost_breakdown,
        "failure_impact": failure_impact,
        "cost_methodology": {
            "direct_cost_includes": [
                "dispatch_base_fee",
                "estimated_trip_fuel_cost",
                "route_tolls",
                "variable_trip_duration_cost",
            ],
            "fixed_operating_costs_included": [
                "driver_wages",
                "vehicle_lease_depreciation",
                "insurance_permits",
                "hub_warehouse_overhead",
            ],
            "double_counting_prevention": (
                "fuel_spend_inr is shown as a refueling benchmark and NOT added onto direct_cost_inr "
                "(which already embeds estimated trip fuel). ops.operating_costs.sla_penalties is "
                "excluded from fixed_operating_cost_inr because delivery-level penalty_cost_inr is already summed."
            ),
        },
    }
