"""Tests for the AST-based Read-Only SQL Guardrail & Analyst Financial Isolation."""

from __future__ import annotations

import pytest

from backend.app.agents.sql_guardrail import SQLGuardrailError, validate_and_rewrite_sql


def test_allows_valid_analytics_select_and_injects_limit():
    rewritten = validate_and_rewrite_sql("SELECT hub_city, COUNT(*) FROM analytics.fact_deliveries GROUP BY hub_city")
    assert "LIMIT 100" in rewritten.upper()


def test_caps_excessive_limit_to_100():
    rewritten = validate_and_rewrite_sql("SELECT * FROM ops.vehicles LIMIT 9999")
    assert "LIMIT 100" in rewritten.upper()
    assert "9999" not in rewritten


@pytest.mark.parametrize(
    "bad_sql",
    [
        "DROP TABLE ops.deliveries",
        "DELETE FROM ops.vehicles WHERE vehicle_id = 1",
        "UPDATE ops.drivers SET safety_rating = 5.0",
        "INSERT INTO ops.zones (zone_code) VALUES ('X')",
        "SELECT * FROM ops.vehicles; DROP TABLE ops.vehicles",
        "SELECT email, password_hash FROM app.users",
        "SELECT * FROM app.ai_sessions",
        "SELECT * FROM app.ai_messages",
        "SELECT * FROM ai_messages",
        "SELECT * INTO ops.copy_veh FROM ops.vehicles",
        "SELECT * FROM pg_catalog.pg_roles",
        "SELECT pg_sleep(10)",
        "SELECT pg_terminate_backend(1)",
        "SELECT set_config('statement_timeout', '0', false)",
        "SELECT * FROM information_schema.tables",
    ],
)
def test_blocks_unsafe_or_restricted_queries(bad_sql: str):
    with pytest.raises(SQLGuardrailError):
        validate_and_rewrite_sql(bad_sql)


def test_allows_safe_string_literals_containing_keywords():
    rewritten = validate_and_rewrite_sql("SELECT delivery_id FROM ops.deliveries WHERE delay_reason = 'set'")
    assert "LIMIT 100" in rewritten.upper()


@pytest.mark.parametrize(
    "restricted_sql",
    [
        # Direct table access to ops.operating_costs (schema-qualified, unqualified, aliased)
        "SELECT * FROM ops.operating_costs",
        "SELECT cost_category, amount_inr FROM ops.operating_costs",
        "SELECT COUNT(*) FROM operating_costs",
        "SELECT oc.hub_city FROM ops.operating_costs AS oc",
        # Direct financial columns on deliveries / fact_deliveries
        "SELECT delivery_id, revenue_inr FROM ops.deliveries",
        "SELECT fd.hub_city, SUM(fd.direct_cost_inr) AS dc FROM analytics.fact_deliveries fd GROUP BY fd.hub_city",
        "SELECT d.delivery_id, d.penalty_cost_inr AS pen FROM ops.deliveries d",
        "SELECT fd.total_cost_inr FROM analytics.fact_deliveries fd",
        "SELECT fd.gross_margin_inr AS gm FROM analytics.fact_deliveries fd",
        # Driver salary & vehicle purchase cost
        "SELECT employee_code, monthly_salary_inr FROM ops.drivers",
        "SELECT v.registration_no, v.purchase_cost_inr AS capex FROM ops.vehicles v",
        # Fact daily fleet KPIs financial columns
        "SELECT kpi_date, total_revenue_inr FROM analytics.fact_daily_fleet_kpis",
        "SELECT kpi_date, total_direct_cost_inr FROM analytics.fact_daily_fleet_kpis",
        "SELECT kpi_date, total_penalty_inr FROM analytics.fact_daily_fleet_kpis",
        # Aliases + JOINs
        (
            "SELECT r.route_code, SUM(f.revenue_inr) AS rev "
            "FROM ops.routes r JOIN analytics.fact_deliveries f ON f.route_id = r.route_id GROUP BY r.route_code"
        ),
        (
            "SELECT z.zone_code, AVG(dr.monthly_salary_inr) AS avg_pay "
            "FROM ops.zones z JOIN ops.drivers dr ON dr.home_zone_id = z.zone_id GROUP BY z.zone_code"
        ),
        # CTEs hiding financial columns or tables
        (
            "WITH hidden AS (SELECT delivery_id, revenue_inr AS x FROM analytics.fact_deliveries) "
            "SELECT delivery_id, x FROM hidden"
        ),
        (
            "WITH costs AS (SELECT hub_city, amount_inr AS amt FROM ops.operating_costs) "
            "SELECT hub_city, SUM(amt) FROM costs GROUP BY hub_city"
        ),
        # Nested subqueries & UNION
        "SELECT sub.val FROM (SELECT gross_margin_inr AS val FROM analytics.fact_deliveries) sub",
        (
            "SELECT delivery_id FROM ops.deliveries "
            "UNION SELECT delivery_id FROM ops.deliveries WHERE penalty_cost_inr > 100"
        ),
        # Side-channel leakage via WHERE / ORDER BY / HAVING
        "SELECT delivery_id FROM ops.deliveries WHERE revenue_inr > 2000",
        "SELECT driver_id FROM ops.drivers ORDER BY monthly_salary_inr DESC",
        "SELECT vehicle_id FROM ops.vehicles WHERE purchase_cost_inr > 1000000",
        # Wildcard expansions on tables containing financial columns
        "SELECT * FROM ops.deliveries",
        "SELECT d.* FROM ops.deliveries d",
        "SELECT * FROM analytics.fact_deliveries",
        "SELECT * FROM ops.drivers",
        "SELECT * FROM ops.vehicles",
        "SELECT * FROM analytics.fact_daily_fleet_kpis",
        "SELECT * FROM (SELECT delivery_id FROM ops.deliveries) sub",
        "WITH c AS (SELECT zone_code FROM ops.zones) SELECT * FROM c",
        # Row-to-JSON bypass & composite field access
        "SELECT row_to_json(d) FROM ops.deliveries d",
        "SELECT to_jsonb(dr) FROM ops.drivers dr",
        "SELECT (d).revenue_inr FROM ops.deliveries d",
    ],
)
def test_analyst_blocked_from_financial_tables_columns_and_bypasses(restricted_sql: str):
    with pytest.raises(SQLGuardrailError):
        validate_and_rewrite_sql(restricted_sql, user_role="analyst")


def test_unknown_role_fails_closed_for_financial_columns():
    with pytest.raises(SQLGuardrailError):
        validate_and_rewrite_sql("SELECT revenue_inr FROM analytics.fact_deliveries", user_role="guest")
    with pytest.raises(SQLGuardrailError):
        validate_and_rewrite_sql("SELECT * FROM ops.operating_costs", user_role="")


@pytest.mark.parametrize(
    "safe_analyst_sql",
    [
        "SELECT hub_city, COUNT(*) AS deliveries FROM analytics.fact_deliveries GROUP BY hub_city",
        "SELECT d.delivery_id, d.tracking_no, d.delay_minutes FROM ops.deliveries d WHERE d.status = 'completed'",
        "SELECT dr.employee_code, dr.full_name, dr.safety_rating FROM ops.drivers dr ORDER BY dr.safety_rating DESC",
        "SELECT v.registration_no, v.vehicle_type, v.odometer_km FROM ops.vehicles v",
        "SELECT * FROM ops.zones",
        "SELECT z.* FROM ops.zones z JOIN ops.deliveries d ON d.destination_zone_id = z.zone_id",
        "SELECT * FROM ml.maintenance_risk",
        (
            "WITH hub_otd AS ("
            "  SELECT hub_city, COUNT(*) AS n, AVG(delay_minutes) AS avg_d "
            "  FROM analytics.fact_deliveries GROUP BY hub_city"
            ") SELECT hub_city, n, avg_d FROM hub_otd ORDER BY avg_d DESC"
        ),
    ],
)
def test_analyst_allowed_non_financial_operational_queries(safe_analyst_sql: str):
    rewritten = validate_and_rewrite_sql(safe_analyst_sql, user_role="analyst")
    assert "LIMIT 100" in rewritten.upper()


@pytest.mark.parametrize("privileged_role", ["admin", "ops_manager"])
def test_admin_and_ops_manager_retain_financial_sql_access(privileged_role: str):
    q1 = validate_and_rewrite_sql(
        "SELECT hub_city, SUM(amount_inr) FROM ops.operating_costs GROUP BY hub_city",
        user_role=privileged_role,
    )
    q2 = validate_and_rewrite_sql(
        "SELECT hub_city, SUM(revenue_inr), SUM(gross_margin_inr) FROM analytics.fact_deliveries GROUP BY hub_city",
        user_role=privileged_role,
    )
    q3 = validate_and_rewrite_sql(
        "SELECT employee_code, monthly_salary_inr FROM ops.drivers",
        user_role=privileged_role,
    )
    assert "LIMIT 100" in q1.upper()
    assert "LIMIT 100" in q2.upper()
    assert "LIMIT 100" in q3.upper()
