"""Curated Analytical Tools & Read-Only SQL Tool for FleetIQ Specialist Agents.

Every tool returns structured, grounded metrics directly from PostgreSQL so
specialist agents never hallucinate numbers or causal factors.
"""

from __future__ import annotations

from decimal import Decimal
from typing import Any

from backend.app.agents.sql_guardrail import execute_safe_readonly_sql
from backend.app.core.db import get_readonly_db
from backend.app.core.filters import build_period_clause


def _clean(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    for row in rows:
        item = {}
        for k, v in row.items():
            if isinstance(v, Decimal):
                item[k] = float(v)
            elif hasattr(v, "isoformat"):
                item[k] = v.isoformat()
            else:
                item[k] = v
        out.append(item)
    return out


def _ro_query(sql: str, params: tuple[Any, ...] | None = None) -> list[dict[str, Any]]:
    with get_readonly_db() as conn, conn.cursor() as cur:
        cur.execute(sql, params)
        return _clean(list(cur.fetchall()))


def _sanitize_sql_for_audit(sql: str, params: tuple[Any, ...] | None = None) -> str:
    """Format executed parameterized read-only SQL cleanly for evidence transparency."""
    compact = " ".join(line.strip() for line in sql.strip().splitlines() if line.strip())
    if params:
        for value in params:
            if isinstance(value, str):
                escaped = value.replace("'", "''")
                literal = f"'{escaped}'"
            elif value is None:
                literal = "NULL"
            else:
                literal = str(value)
            compact = compact.replace("%s", literal, 1)
    return compact


def _period_clause_optional(
    period: str | None,
    column_expr: str,
    *,
    is_year_month: bool = False,
) -> tuple[str | None, str, list[Any]]:
    """Resolve optional period filter; returns (None, '', []) when omitted."""
    if period is None or not str(period).strip():
        return None, "", []
    effective, sql_pred, params = build_period_clause(
        period, column_expr, default="18m", is_year_month=is_year_month
    )
    return effective, sql_pred, params


def get_delivery_performance_evidence(
    hub_city: str | None = None,
    period: str | None = None,
    *,
    include_customer_sla: bool = False,
) -> dict[str, Any]:
    """Delivery Performance Analyst tool: MoM OTD trends, hub deltas, delay drivers & customer SLA breaches."""
    hub_filter = "AND fd.hub_city = %s" if hub_city else ""
    effective_period, period_sql, period_params = _period_clause_optional(period, "fd.order_date")
    period_filter = f"AND {period_sql}" if period_sql else ""
    sql_queries: list[str] = []

    monthly_params_list: list[Any] = []
    if hub_city:
        monthly_params_list.append(hub_city)
    monthly_params_list.extend(period_params)
    monthly_params = tuple(monthly_params_list) if monthly_params_list else None

    monthly_sql = f"""
        WITH m AS (
            SELECT
                dd.year_month,
                COUNT(*) AS total_deliveries,
                SUM(fd.is_completed) AS completed,
                SUM(fd.is_failed) AS failed,
                ROUND(AVG(CASE WHEN fd.is_completed = 1 THEN fd.is_on_time * 100.0 END), 2) AS otd_pct,
                ROUND(AVG(fd.delay_minutes), 2) AS avg_delay_mins
            FROM analytics.fact_deliveries fd
            JOIN analytics.dim_date dd ON dd.date_key = fd.date_key
            WHERE 1=1 {hub_filter} {period_filter}
            GROUP BY dd.year_month
        )
        SELECT
            year_month, total_deliveries, completed, failed, otd_pct,
            ROUND(otd_pct - LAG(otd_pct) OVER (ORDER BY year_month), 2) AS mom_otd_delta_pp,
            avg_delay_mins
        FROM m
        ORDER BY year_month DESC
        LIMIT 6;
        """
    monthly = _ro_query(monthly_sql, monthly_params)
    sql_queries.append(_sanitize_sql_for_audit(monthly_sql, monthly_params))

    hub_mom_params = (hub_city,) if hub_city else None
    hub_mom_sql = f"""
        WITH latest_two AS (
            SELECT DISTINCT year_month FROM analytics.dim_date ORDER BY year_month DESC LIMIT 2
        ),
        hm AS (
            SELECT
                fd.hub_city,
                dd.year_month,
                COUNT(*) AS deliveries,
                ROUND(AVG(CASE WHEN fd.is_completed = 1 THEN fd.is_on_time * 100.0 END), 2) AS otd_pct,
                ROUND(AVG(fd.delay_minutes), 2) AS avg_delay_mins,
                ROUND(SUM(fd.is_failed)::NUMERIC / NULLIF(COUNT(*), 0) * 100.0, 2) AS fail_rate_pct
            FROM analytics.fact_deliveries fd
            JOIN analytics.dim_date dd ON dd.date_key = fd.date_key
            WHERE dd.year_month IN (SELECT year_month FROM latest_two)
              {hub_filter}
            GROUP BY fd.hub_city, dd.year_month
        ),
        diff AS (
            SELECT
                hub_city, year_month, deliveries, otd_pct, avg_delay_mins, fail_rate_pct,
                LAG(otd_pct) OVER (PARTITION BY hub_city ORDER BY year_month) AS prev_otd_pct
            FROM hm
        )
        SELECT hub_city, deliveries, prev_otd_pct, otd_pct AS current_otd_pct,
               ROUND(otd_pct - prev_otd_pct, 2) AS otd_delta_pp, avg_delay_mins, fail_rate_pct
        FROM diff
        WHERE prev_otd_pct IS NOT NULL
        ORDER BY otd_delta_pp ASC;
        """
    hub_mom = _ro_query(hub_mom_sql, hub_mom_params)
    sql_queries.append(_sanitize_sql_for_audit(hub_mom_sql, hub_mom_params))

    if effective_period is None:
        delay_where_time = "dd.year_month = l.ym"
        delay_cte = "WITH latest AS (SELECT MAX(year_month) AS ym FROM analytics.dim_date)"
        delay_join = "CROSS JOIN latest l"
        delay_params_list: list[Any] = [hub_city] if hub_city else []
    else:
        delay_where_time = period_sql if period_sql else "1=1"
        delay_cte = ""
        delay_join = ""
        delay_params_list = list(period_params)
        if hub_city:
            delay_params_list.append(hub_city)
    delay_params = tuple(delay_params_list) if delay_params_list else None

    delay_sql = f"""
        {delay_cte}
        SELECT
            COALESCE(fd.delay_reason, 'unspecified') AS delay_reason,
            COUNT(*) AS delayed_deliveries,
            ROUND(AVG(fd.delay_minutes), 2) AS avg_delay_mins
        FROM analytics.fact_deliveries fd
        JOIN analytics.dim_date dd ON dd.date_key = fd.date_key
        {delay_join}
        WHERE {delay_where_time}
          AND fd.is_on_time = 0
          AND fd.status <> 'pending'
          {hub_filter}
        GROUP BY 1
        ORDER BY delayed_deliveries DESC;
        """
    delay_reasons = _ro_query(delay_sql, delay_params)
    sql_queries.append(_sanitize_sql_for_audit(delay_sql, delay_params))

    customer_sla_breaches: list[dict[str, Any]] = []
    if include_customer_sla:
        sla_sql = f"""
            {delay_cte}
            SELECT
                c.customer_code,
                c.company_name,
                fd.hub_city,
                c.account_tier AS contract_tier,
                c.sla_window_hours,
                COUNT(*) AS deliveries,
                ROUND(AVG(CASE WHEN fd.is_completed = 1 THEN fd.is_on_time * 100.0 END), 2) AS otd_pct,
                COUNT(*) FILTER (WHERE fd.is_on_time = 0 AND fd.status <> 'pending') AS sla_breaches,
                ROUND(AVG(fd.delay_minutes), 2) AS avg_delay_mins
            FROM analytics.fact_deliveries fd
            JOIN analytics.dim_customer c ON c.customer_id = fd.customer_id
            JOIN analytics.dim_date dd ON dd.date_key = fd.date_key
            {delay_join}
            WHERE {delay_where_time}
              AND fd.status <> 'pending'
              {hub_filter}
            GROUP BY c.customer_code, c.company_name, fd.hub_city, c.account_tier, c.sla_window_hours
            HAVING COUNT(*) FILTER (WHERE fd.is_on_time = 0 AND fd.status <> 'pending') > 0
            ORDER BY sla_breaches DESC, otd_pct ASC
            LIMIT 10;
            """
        customer_sla_breaches = _ro_query(sla_sql, delay_params)
        sql_queries.append(_sanitize_sql_for_audit(sla_sql, delay_params))

    return {
        "tool": "get_delivery_performance_evidence",
        "hub_filter": hub_city,
        "period": effective_period,
        "recent_months": monthly,
        "hub_mom_comparison": hub_mom,
        "latest_month_delay_reasons": delay_reasons,
        "customer_sla_breaches": customer_sla_breaches,
        "sql_queries": sql_queries,
    }


def get_route_intelligence_evidence(
    hub_city: str | None = None,
    period: str | None = None,
) -> dict[str, Any]:
    """Route Intelligence Analyst tool: worst routes, high-delay PostGIS zones, detour inefficiency."""
    hub_filter = "AND r.hub_city = %s" if hub_city else ""
    zone_hub_filter = "AND z.hub_city = %s" if hub_city else ""
    effective_period, period_sql, period_params = _period_clause_optional(period, "fd.order_date")
    sql_queries: list[str] = []

    if effective_period is None:
        time_cte = "WITH latest AS (SELECT MAX(year_month) AS ym FROM analytics.dim_date)"
        time_join = "CROSS JOIN latest l"
        time_where = "dd.year_month = l.ym"
        q_params_list: list[Any] = [hub_city] if hub_city else []
    else:
        time_cte = ""
        time_join = ""
        time_where = period_sql if period_sql else "1=1"
        q_params_list = list(period_params)
        if hub_city:
            q_params_list.append(hub_city)
    q_params = tuple(q_params_list) if q_params_list else None

    zones_sql = f"""
        {time_cte}
        SELECT
            z.zone_code, z.zone_name, z.hub_city, z.zone_type,
            COUNT(*) AS deliveries,
            ROUND(AVG(CASE WHEN fd.is_completed = 1 THEN fd.is_on_time * 100.0 END), 2) AS otd_pct,
            ROUND(AVG(fd.delay_minutes), 2) AS avg_delay_mins,
            ROUND(AVG(fd.distance_efficiency_pct), 2) AS route_efficiency_pct
        FROM analytics.fact_deliveries fd
        JOIN analytics.dim_date dd ON dd.date_key = fd.date_key
        JOIN analytics.dim_zone z ON z.zone_id = fd.zone_id
        {time_join}
        WHERE {time_where} {zone_hub_filter}
        GROUP BY z.zone_code, z.zone_name, z.hub_city, z.zone_type
        ORDER BY otd_pct ASC, avg_delay_mins DESC
        LIMIT 8;
        """
    worst_zones = _ro_query(zones_sql, q_params)
    sql_queries.append(_sanitize_sql_for_audit(zones_sql, q_params))

    routes_sql = f"""
        {time_cte}
        SELECT
            r.route_code, r.route_name, r.hub_city,
            COUNT(*) AS trips,
            ROUND(AVG(fd.planned_distance_km), 2) AS planned_km,
            ROUND(AVG(fd.actual_distance_km), 2) AS actual_km,
            ROUND(AVG(fd.distance_efficiency_pct), 2) AS efficiency_pct,
            ROUND(AVG(fd.delay_minutes), 2) AS avg_delay_mins,
            ROUND(AVG(CASE WHEN fd.is_completed = 1 THEN fd.is_on_time * 100.0 END), 2) AS otd_pct
        FROM analytics.fact_deliveries fd
        JOIN analytics.dim_date dd ON dd.date_key = fd.date_key
        JOIN analytics.dim_route r ON r.route_id = fd.route_id
        {time_join}
        WHERE {time_where} AND fd.status <> 'pending' {hub_filter}
        GROUP BY r.route_code, r.route_name, r.hub_city
        ORDER BY otd_pct ASC, avg_delay_mins DESC
        LIMIT 8;
        """
    worst_routes = _ro_query(routes_sql, q_params)
    sql_queries.append(_sanitize_sql_for_audit(routes_sql, q_params))

    return {
        "tool": "get_route_intelligence_evidence",
        "hub_filter": hub_city,
        "period": effective_period,
        "worst_zones_latest_month": worst_zones,
        "worst_routes_latest_month": worst_routes,
        "sql_queries": sql_queries,
    }


def get_vehicle_health_evidence(
    hub_city: str | None = None,
    period: str | None = None,
) -> dict[str, Any]:
    """Vehicle Health Analyst tool: breakdowns, downtime, ML fuel anomalies, ML maintenance risk."""
    hub_filter = "AND v.hub_city = %s" if hub_city else ""
    effective_period, fm_period_sql, fm_period_params = _period_clause_optional(period, "fm.service_date")
    _, fa_period_sql, fa_period_params = _period_clause_optional(period, "fa.refuel_date")
    sql_queries: list[str] = []

    maint_params_list: list[Any] = [hub_city] if hub_city else []
    maint_params_list.extend(fm_period_params)
    maint_params = tuple(maint_params_list) if maint_params_list else None
    fm_period_filter = f"AND {fm_period_sql}" if fm_period_sql else ""

    maint_sql = f"""
        SELECT
            dd.year_month,
            COUNT(*) AS total_services,
            SUM(fm.is_unplanned) AS unplanned_breakdowns,
            ROUND(SUM(fm.downtime_hours), 1) AS total_downtime_hrs,
            ROUND(SUM(fm.repair_cost_inr), 2) AS repair_cost_inr
        FROM analytics.fact_maintenance fm
        JOIN analytics.dim_date dd ON dd.date_key = fm.date_key
        JOIN analytics.dim_vehicle v ON v.vehicle_id = fm.vehicle_id
        WHERE 1=1 {hub_filter} {fm_period_filter}
        GROUP BY dd.year_month
        ORDER BY dd.year_month DESC
        LIMIT 6;
        """
    maint_mom = _ro_query(maint_sql, maint_params)
    sql_queries.append(_sanitize_sql_for_audit(maint_sql, maint_params))

    risk_params = (hub_city,) if hub_city else None
    risk_sql = f"""
        SELECT
            v.registration_no, v.hub_city, v.vehicle_type, v.model_year,
            mr.risk_probability, mr.risk_tier, mr.days_since_service,
            mr.km_since_service, mr.recent_fuel_drop_pct, mr.recommended_action
        FROM ml.maintenance_risk mr
        JOIN ops.vehicles v ON v.vehicle_id = mr.vehicle_id
        WHERE 1=1 {hub_filter}
        ORDER BY mr.risk_probability DESC
        LIMIT 8;
        """
    high_risk_vehicles = _ro_query(risk_sql, risk_params)
    sql_queries.append(_sanitize_sql_for_audit(risk_sql, risk_params))

    fuel_params_list: list[Any] = [hub_city] if hub_city else []
    fuel_params_list.extend(fa_period_params)
    fuel_params = tuple(fuel_params_list) if fuel_params_list else None
    fa_period_filter = f"AND {fa_period_sql}" if fa_period_sql else ""

    fuel_sql = f"""
        SELECT
            v.registration_no, v.hub_city, v.vehicle_type,
            COUNT(*) AS anomaly_count,
            ROUND(AVG(fa.km_per_unit), 2) AS avg_anom_km_per_unit,
            ROUND(AVG(fa.expected_km_per_unit), 2) AS rated_km_per_unit,
            MAX(fa.severity) AS max_severity
        FROM ml.fuel_anomalies fa
        JOIN ops.vehicles v ON v.vehicle_id = fa.vehicle_id
        WHERE fa.is_anomaly IS TRUE {hub_filter} {fa_period_filter}
        GROUP BY v.registration_no, v.hub_city, v.vehicle_type
        ORDER BY anomaly_count DESC
        LIMIT 8;
        """
    fuel_anomalies = _ro_query(fuel_sql, fuel_params)
    sql_queries.append(_sanitize_sql_for_audit(fuel_sql, fuel_params))

    return {
        "tool": "get_vehicle_health_evidence",
        "hub_filter": hub_city,
        "period": effective_period,
        "maintenance_monthly_trend": maint_mom,
        "top_maintenance_risk_vehicles": high_risk_vehicles,
        "top_fuel_anomaly_vehicles": fuel_anomalies,
        "sql_queries": sql_queries,
    }


def get_financial_impact_evidence(
    hub_city: str | None = None,
    period: str | None = None,
) -> dict[str, Any]:
    """Financial Analyst tool: full unit economics, operating cost breakdown, SLA penalties & failure attribution."""
    hub_filter = "AND fd.hub_city = %s" if hub_city else ""
    fm_filter = "AND fm.hub_city = %s" if hub_city else ""
    oc_filter = "AND oc.hub_city = %s" if hub_city else ""

    effective_period, fd_period_sql, fd_period_params = _period_clause_optional(period, "fd.order_date")
    _, fm_period_sql, fm_period_params = _period_clause_optional(period, "fm.service_date")
    _, oc_period_sql, oc_period_params = _period_clause_optional(period, "oc.cost_month")

    fd_period_filter = f"AND {fd_period_sql}" if fd_period_sql else ""
    fm_period_filter = f"AND {fm_period_sql}" if fm_period_sql else ""
    oc_period_filter = f"AND {oc_period_sql}" if oc_period_sql else ""
    sql_queries: list[str] = []

    monthly_params_list: list[Any] = []
    if hub_city:
        monthly_params_list.append(hub_city)
    monthly_params_list.extend(fd_period_params)
    if hub_city:
        monthly_params_list.append(hub_city)
    monthly_params_list.extend(fm_period_params)
    if hub_city:
        monthly_params_list.append(hub_city)
    monthly_params_list.extend(oc_period_params)
    monthly_params = tuple(monthly_params_list) if monthly_params_list else None

    monthly_sql = f"""
        WITH del_m AS (
            SELECT
                dd.year_month,
                COUNT(*) AS deliveries,
                SUM(fd.is_completed) AS successful_deliveries,
                SUM(fd.is_failed) AS failed_deliveries,
                ROUND(SUM(fd.revenue_inr), 2) AS revenue_inr,
                ROUND(SUM(fd.direct_cost_inr), 2) AS direct_cost_inr,
                ROUND(SUM(fd.penalty_cost_inr), 2) AS penalty_cost_inr,
                ROUND(SUM(fd.gross_margin_inr), 2) AS gross_margin_inr
            FROM analytics.fact_deliveries fd
            JOIN analytics.dim_date dd ON dd.date_key = fd.date_key
            WHERE 1=1 {hub_filter} {fd_period_filter}
            GROUP BY dd.year_month
        ),
        maint_m AS (
            SELECT
                dd.year_month,
                ROUND(SUM(fm.repair_cost_inr), 2) AS maintenance_spend_inr
            FROM analytics.fact_maintenance fm
            JOIN analytics.dim_date dd ON dd.date_key = fm.date_key
            WHERE 1=1 {fm_filter} {fm_period_filter}
            GROUP BY dd.year_month
        ),
        fixed_m AS (
            SELECT
                TO_CHAR(oc.cost_month, 'YYYY-MM') AS year_month,
                ROUND(COALESCE(SUM(oc.amount_inr) FILTER (WHERE oc.cost_category <> 'sla_penalties'), 0), 2) AS fixed_operating_cost_inr
            FROM ops.operating_costs oc
            WHERE oc.cost_category <> 'sla_penalties' {oc_filter} {oc_period_filter}
            GROUP BY 1
        )
        SELECT
            d.year_month,
            d.deliveries,
            d.successful_deliveries,
            d.failed_deliveries,
            d.revenue_inr,
            d.direct_cost_inr,
            d.penalty_cost_inr,
            d.gross_margin_inr,
            COALESCE(m.maintenance_spend_inr, 0) AS maintenance_spend_inr,
            COALESCE(fx.fixed_operating_cost_inr, 0) AS fixed_operating_cost_inr,
            ROUND(d.revenue_inr - (d.direct_cost_inr + d.penalty_cost_inr + COALESCE(m.maintenance_spend_inr, 0) + COALESCE(fx.fixed_operating_cost_inr, 0)), 2) AS net_operating_profit_inr,
            ROUND((d.direct_cost_inr + d.penalty_cost_inr + COALESCE(m.maintenance_spend_inr, 0) + COALESCE(fx.fixed_operating_cost_inr, 0)) / NULLIF(d.successful_deliveries, 0), 2) AS cost_per_successful_delivery_inr
        FROM del_m d
        LEFT JOIN maint_m m ON m.year_month = d.year_month
        LEFT JOIN fixed_m fx ON fx.year_month = d.year_month
        ORDER BY d.year_month DESC
        LIMIT 6;
        """
    monthly_fin = _ro_query(monthly_sql, monthly_params)
    sql_queries.append(_sanitize_sql_for_audit(monthly_sql, monthly_params))

    if effective_period is None:
        fail_cte = "WITH latest AS (SELECT MAX(year_month) AS ym FROM analytics.dim_date)"
        fail_join = "CROSS JOIN latest l"
        fail_where = "dd.year_month = l.ym"
        fail_params_list: list[Any] = [hub_city] if hub_city else []
    else:
        fail_cte = ""
        fail_join = ""
        fail_where = fd_period_sql if fd_period_sql else "1=1"
        fail_params_list = list(fd_period_params)
        if hub_city:
            fail_params_list.append(hub_city)
    fail_params = tuple(fail_params_list) if fail_params_list else None

    fail_sql = f"""
        {fail_cte}
        SELECT
            CASE
                WHEN fd.status = 'failed' THEN 'Failed: ' || COALESCE(fd.failure_reason, 'unknown')
                WHEN fd.is_on_time = 0 THEN 'Delayed: ' || COALESCE(fd.delay_reason, 'unknown')
                ELSE 'On-Time'
            END AS outcome_group,
            COUNT(*) AS deliveries,
            ROUND(SUM(fd.penalty_cost_inr), 2) AS penalty_inr,
            ROUND(SUM(fd.direct_cost_inr), 2) AS direct_cost_inr,
            ROUND(SUM(fd.gross_margin_inr), 2) AS gross_margin_inr
        FROM analytics.fact_deliveries fd
        JOIN analytics.dim_date dd ON dd.date_key = fd.date_key
        {fail_join}
        WHERE {fail_where} AND fd.status <> 'pending' {hub_filter}
        GROUP BY 1
        ORDER BY penalty_inr DESC
        LIMIT 8;
        """
    failure_cost = _ro_query(fail_sql, fail_params)
    sql_queries.append(_sanitize_sql_for_audit(fail_sql, fail_params))

    oc_params_list: list[Any] = []
    if hub_city:
        oc_params_list.append(hub_city)
    oc_params_list.extend(oc_period_params)
    oc_params = tuple(oc_params_list) if oc_params_list else None

    op_cost_sql = f"""
        WITH scoped AS (
            SELECT oc.cost_category, oc.cost_month, oc.amount_inr
            FROM ops.operating_costs oc
            WHERE oc.cost_category <> 'sla_penalties' {oc_filter} {oc_period_filter}
        ),
        latest_m AS (
            SELECT MAX(cost_month) AS max_month FROM scoped
        ),
        agg AS (
            SELECT
                s.cost_category,
                ROUND(COALESCE(SUM(s.amount_inr) FILTER (WHERE s.cost_month = lm.max_month), 0), 2) AS latest_month_inr,
                ROUND(COALESCE(SUM(s.amount_inr), 0), 2) AS period_total_inr
            FROM scoped s
            CROSS JOIN latest_m lm
            GROUP BY s.cost_category
        )
        SELECT
            cost_category,
            latest_month_inr,
            period_total_inr,
            ROUND(period_total_inr / NULLIF(SUM(period_total_inr) OVER (), 0) * 100.0, 2) AS share_pct
        FROM agg
        ORDER BY period_total_inr DESC;
        """
    operating_cost_breakdown = _ro_query(op_cost_sql, oc_params)
    sql_queries.append(_sanitize_sql_for_audit(op_cost_sql, oc_params))

    return {
        "tool": "get_financial_impact_evidence",
        "hub_filter": hub_city,
        "period": effective_period,
        "monthly_financials": monthly_fin,
        "latest_month_failure_delay_cost": failure_cost,
        "operating_cost_breakdown": operating_cost_breakdown,
        "sql_queries": sql_queries,
    }


def run_readonly_sql_tool(sql_query: str, user_role: str = "admin") -> dict[str, Any]:
    """Guarded read-only SQL fallback tool for ad-hoc analytical questions."""
    return execute_safe_readonly_sql(sql_query, max_rows=100, user_role=user_role)
