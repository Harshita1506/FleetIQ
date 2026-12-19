"""Phase 2F Tests: AI Copilot Upgrades, BI Metadata RBAC & Security Hardening (No TestClient)."""

from __future__ import annotations

from unittest.mock import patch

import pytest
from fastapi import HTTPException

from backend.app.agents.graph import (
    _detect_hub,
    _rule_based_routing,
    run_investigation,
)
from backend.app.agents.tools import (
    get_delivery_performance_evidence,
    get_financial_impact_evidence,
    get_route_intelligence_evidence,
    get_vehicle_health_evidence,
)
from backend.app.core.config import Settings
from backend.app.main import SecurityHeadersMiddleware, create_app
from backend.app.routers.ai import (
    InvestigateRequest,
    _SlidingWindowRateLimiter,
    investigate_sync,
    reset_rate_limiter,
)
from backend.app.routers.bi import bi_summary


def test_routing_customer_sla_and_operating_cost_with_rbac():
    agents_sla, _ = _rule_based_routing("Which customers are experiencing SLA breaches?", "analyst")
    assert agents_sla == ["delivery_analyst"]

    agents_cost_admin, _ = _rule_based_routing("What is driving operating costs?", "admin")
    assert "financial_analyst" in agents_cost_admin

    agents_cost_analyst, rationale = _rule_based_routing("What is driving operating costs?", "analyst")
    assert "financial_analyst" not in agents_cost_analyst
    assert "RBAC" in rationale
    assert agents_cost_analyst == ["delivery_analyst"]


def test_tools_period_filtering_sla_breaches_cost_breakdown_and_sql_queries():
    recorded: list[tuple[str, tuple | None]] = []

    def fake_ro(sql, params=None):
        recorded.append((sql, params))
        return []

    with patch("backend.app.agents.tools._ro_query", side_effect=fake_ro):
        del_out = get_delivery_performance_evidence("Mumbai", period="3m", include_customer_sla=True)
        rte_out = get_route_intelligence_evidence("Mumbai", period="3m")
        veh_out = get_vehicle_health_evidence("Mumbai", period="3m")
        fin_out = get_financial_impact_evidence("Mumbai", period="6m")

    assert del_out["period"] == "3m"
    assert len(del_out["sql_queries"]) == 4
    sla_sql = del_out["sql_queries"][3].lower()
    assert "dim_customer" in sla_sql
    assert "sla_breaches" in sla_sql
    # Strictly operational — zero financial columns in customer SLA breach query
    for forbidden in ("revenue_inr", "penalty_cost_inr", "direct_cost_inr", "gross_margin_inr"):
        assert forbidden not in sla_sql

    assert rte_out["period"] == "3m"
    assert len(rte_out["sql_queries"]) == 2
    assert veh_out["period"] == "3m"
    assert len(veh_out["sql_queries"]) == 3

    assert fin_out["period"] == "6m"
    assert len(fin_out["sql_queries"]) == 3
    op_cost_sql = fin_out["sql_queries"][2].lower()
    assert "ops.operating_costs" in op_cost_sql
    assert "cost_category" in op_cost_sql


def test_dynamic_recommendations_and_sql_evidence_no_financial_leak_for_analyst():
    mock_del = {
        "tool": "get_delivery_performance_evidence",
        "hub_filter": "Bengaluru",
        "period": "3m",
        "recent_months": [
            {
                "year_month": "2026-11",
                "total_deliveries": 710,
                "completed": 680,
                "failed": 30,
                "otd_pct": 81.5,
                "mom_otd_delta_pp": -6.2,
                "avg_delay_mins": 19.4,
            }
        ],
        "hub_mom_comparison": [
            {
                "hub_city": "Bengaluru",
                "deliveries": 710,
                "prev_otd_pct": 87.7,
                "current_otd_pct": 81.5,
                "otd_delta_pp": -6.2,
                "avg_delay_mins": 19.4,
                "fail_rate_pct": 4.2,
            }
        ],
        "latest_month_delay_reasons": [
            {"delay_reason": "traffic_congestion", "delayed_deliveries": 88, "avg_delay_mins": 29.5}
        ],
        "customer_sla_breaches": [
            {
                "customer_code": "CUST-BLR-01",
                "company_name": "Deccan MedTech Logistics",
                "hub_city": "Bengaluru",
                "contract_tier": "enterprise",
                "sla_window_hours": 4.0,
                "deliveries": 64,
                "otd_pct": 71.9,
                "sla_breaches": 18,
                "avg_delay_mins": 31.2,
            }
        ],
        "sql_queries": [
            "SELECT * FROM analytics.fact_deliveries WHERE hub_city = 'Bengaluru' LIMIT 6;",
            "SELECT c.customer_code FROM analytics.dim_customer c LIMIT 10;",
        ],
    }

    with (
        patch("backend.app.agents.graph._get_llm", return_value=None),
        patch("backend.app.agents.graph.get_delivery_performance_evidence", return_value=mock_del),
    ):
        res = run_investigation(
            "Which customers are experiencing SLA breaches in Bengaluru?",
            user_role="analyst",
            period="3m",
        )

    assert res["status"] == "success"
    assert res["agents_invoked"] == ["delivery_analyst"]
    report = res["report"]
    # Customer SLA highlight & dynamic recommendation grounded in retrieved customer
    assert any("Deccan MedTech Logistics" in h for h in report["root_causes"])
    assert any("Deccan MedTech Logistics" in r for r in report["recommendations"])
    # Zero financial leak in recommendations for analyst
    rec_blob = " ".join(report["recommendations"]).lower()
    for fin_term in ("₹", "inr", "penalty", "cost per successful", "margin", "revenue", "operating spend"):
        assert fin_term not in rec_blob
    # SQL evidence populated in specialist finding, report, and audit payload
    assert len(report["specialist_findings"][0]["sql_executed"]) == 2
    assert len(report["sql_executed"]) == 2
    assert len(res["sql_executed"]) == 2


def test_operating_cost_investigation_for_admin_highlights_and_dynamic_recs():
    mock_fin = {
        "tool": "get_financial_impact_evidence",
        "hub_filter": "Mumbai",
        "period": "6m",
        "monthly_financials": [
            {
                "year_month": "2026-11",
                "deliveries": 600,
                "successful_deliveries": 570,
                "failed_deliveries": 30,
                "revenue_inr": 840000.0,
                "direct_cost_inr": 450000.0,
                "penalty_cost_inr": 52000.0,
                "gross_margin_inr": 338000.0,
                "net_operating_profit_inr": 110000.0,
                "cost_per_successful_delivery_inr": 1280.7,
            }
        ],
        "latest_month_failure_delay_cost": [
            {"outcome_group": "Delayed: monsoon_weather", "deliveries": 75, "penalty_inr": 31000.0}
        ],
        "operating_cost_breakdown": [
            {
                "cost_category": "driver_wages",
                "latest_month_inr": 210000.0,
                "period_total_inr": 1260000.0,
                "share_pct": 48.5,
            }
        ],
        "sql_queries": ["SELECT cost_category FROM ops.operating_costs;"],
    }

    with (
        patch("backend.app.agents.graph._get_llm", return_value=None),
        patch("backend.app.agents.graph.get_financial_impact_evidence", return_value=mock_fin),
    ):
        res = run_investigation(
            "What is driving operating costs in Mumbai?",
            user_role="admin",
            period="6m",
        )

    assert res["status"] == "success"
    assert res["agents_invoked"] == ["financial_analyst"]
    report = res["report"]
    assert any("driver_wages" in h for h in report["root_causes"])
    assert any("driver_wages" in r for r in report["recommendations"])
    assert report["sql_executed"] == ["SELECT cost_category FROM ops.operating_costs;"]


def test_multiturn_hub_fallback_respects_server_hub_scope_and_router_plumbing():
    history = [
        {"sender": "user", "content": "Show delivery delays in Mumbai"},
        {"sender": "assistant", "content": "Mumbai OTD dropped by 10 pp."},
    ]
    assert _detect_hub("Which customers had SLA breaches?", history) == "Mumbai"
    assert _detect_hub("Compare with Pune routes", history) == "Pune"

    captured_kwargs: dict = {}

    def fake_run(**kwargs):
        captured_kwargs.update(kwargs)
        return {
            "status": "success",
            "report": {"executive_summary": "ok"},
            "agents_invoked": ["delivery_analyst"],
            "tools_called": ["get_delivery_performance_evidence"],
            "sql_executed": [],
            "llm_provider": "mock",
            "llm_model": "gemini-2.5-flash",
            "latency_ms": 5,
        }

    reset_rate_limiter()
    ops_chennai = {"user_id": "u-ops-maa", "email": "ops.maa@fleetiq.in", "role": "ops_manager", "assigned_hub": "Chennai"}
    with (
        patch("backend.app.routers.ai._ensure_session", return_value="sess-existing"),
        patch("backend.app.routers.ai._load_conversation_history", return_value=history),
        patch("backend.app.routers.ai._save_interaction"),
        patch("backend.app.routers.ai.run_investigation", side_effect=fake_run),
    ):
        investigate_sync(
            InvestigateRequest(
                question="Which customers had SLA breaches?",
                session_id="sess-existing",
                period="3m",
            ),
            current_user=ops_chennai,
        )

    # Server-side hub_filter ('Chennai') is preserved and never overridden by history ('Mumbai')
    assert captured_kwargs["hub_filter"] == "Chennai"
    assert captured_kwargs["period"] == "3m"
    assert captured_kwargs["conversation_history"] == history


def test_ai_rate_limiter_enforces_sliding_window():
    limiter = _SlidingWindowRateLimiter(max_requests=3, window_seconds=60.0)
    limiter.check("u1", now=100.0)
    limiter.check("u1", now=110.0)
    limiter.check("u1", now=120.0)
    with pytest.raises(HTTPException) as exc:
        limiter.check("u1", now=130.0)
    assert exc.value.status_code == 429

    # Different user is unaffected
    limiter.check("u2", now=130.0)
    # After window expires, u1 is allowed again
    limiter.check("u1", now=161.0)


def test_bi_summary_route_registered_and_rbac_filters_financials():
    app = create_app()
    paths = set(app.openapi()["paths"].keys())
    assert "/api/bi/summary" in paths

    fake_schema_status = {
        "connected": True,
        "latest_date_key": 20261130,
        "date_range": {"start": "2025-06-01", "end": "2026-11-30"},
        "latest_ml_run_at": "2026-12-01T00:00:00+00:00",
        "tables": [{"schema": "analytics", "table": "fact_deliveries", "full_name": "analytics.fact_deliveries", "kind": "fact", "row_count": 49249}],
    }

    admin_user = {"user_id": "a1", "role": "admin", "assigned_hub": None}
    analyst_user = {"user_id": "an1", "role": "analyst", "assigned_hub": "Bengaluru"}

    with patch("backend.app.routers.bi._inspect_star_schema_live", return_value=fake_schema_status):
        admin_res = bi_summary(hub_city=None, current_user=admin_user)
        analyst_res = bi_summary(hub_city=None, current_user=analyst_user)

    assert admin_res["status"] == "connected"
    assert admin_res["latest_data_date"] == "2026-11-30"
    assert admin_res["latest_ml_run_at"] == "2026-12-01T00:00:00+00:00"
    assert admin_res["star_schema_tables"] == fake_schema_status["tables"]
    assert admin_res["financials_included"] is True
    assert admin_res["powerbi_connection"]["host"] == "localhost"
    assert admin_res["powerbi_connection"]["port"] == 55432
    assert admin_res["powerbi_connection"]["server"] == "localhost:55432"
    assert admin_res["powerbi_connection"]["database"] == "fleetiq"
    assert admin_res["powerbi_connection"]["schema"] == "analytics"
    assert all("source" in k and "description" in k for k in admin_res["kpi_definitions"])
    assert all("description" in q for q in admin_res["sql_playbook"])
    assert all("description" in m for m in admin_res["dax_measures"])
    assert all("page" in p for p in admin_res["report_pages"])
    assert any(q["file"] == "05_financial_profitability_and_failure_impact.sql" for q in admin_res["sql_playbook"])
    assert any(k["financial"] for k in admin_res["kpi_definitions"])
    assert any(m["financial"] for m in admin_res["dax_measures"])
    assert len(admin_res["report_pages"]) == 4

    # Strict analyst financial isolation
    assert analyst_res["financials_included"] is False
    assert analyst_res["hub_city"] == "Bengaluru"
    assert not any(q["file"] == "05_financial_profitability_and_failure_impact.sql" for q in analyst_res["sql_playbook"])
    assert all(not k["financial"] for k in analyst_res["kpi_definitions"])
    assert all(not m["financial"] for m in analyst_res["dax_measures"])
    assert all(not p["financial"] for p in analyst_res["report_pages"])

    # Cross-hub access blocked for hub-scoped analyst
    with (
        pytest.raises(HTTPException) as exc,
        patch("backend.app.routers.bi._inspect_star_schema_live", return_value=fake_schema_status),
    ):
        bi_summary(hub_city="Mumbai", current_user=analyst_user)
    assert exc.value.status_code == 403


def test_production_security_validation_and_security_headers_middleware():
    # Local dev allows defaults without raising
    dev_issues = Settings(_env_file=None, APP_ENV="development").validate_production_security()
    assert len(dev_issues) >= 1

    # Production rejects default JWT secret
    with pytest.raises(RuntimeError, match="JWT_SECRET_KEY"):
        Settings(_env_file=None, APP_ENV="production").validate_production_security()

    # Production rejects wildcard CORS
    with pytest.raises(RuntimeError, match="CORS_ORIGINS"):
        Settings(
            _env_file=None,
            APP_ENV="production",
            JWT_SECRET_KEY="fleetiq-prod-signing-secret-9f4c2a18b7e3401189c7f22a",
            CORS_ORIGINS="*",
        ).validate_production_security()

    # Valid production config passes cleanly
    prod_issues = Settings(
        _env_file=None,
        APP_ENV="production",
        JWT_SECRET_KEY="fleetiq-prod-signing-secret-9f4c2a18b7e3401189c7f22a",
        CORS_ORIGINS="https://fleetiq.example.com",
    ).validate_production_security()
    assert prod_issues == []

    # Verify SecurityHeadersMiddleware injects expected headers on ASGI http.response.start
    captured_headers: dict[bytes, bytes] = {}

    async def dummy_app(_scope, _receive, send):
        await send({"type": "http.response.start", "status": 200, "headers": []})
        await send({"type": "http.response.body", "body": b"ok"})

    async def capture_send(message):
        if message["type"] == "http.response.start":
            for k, v in message["headers"]:
                captured_headers[k.lower()] = v

    mw = SecurityHeadersMiddleware(dummy_app)
    coro = mw({"type": "http"}, None, capture_send)
    # Drive coroutine directly without needing socketpair event loop
    try:
        coro.send(None)
    except StopIteration:
        pass

    assert captured_headers[b"x-content-type-options"] == b"nosniff"
    assert captured_headers[b"x-frame-options"] == b"DENY"
    assert captured_headers[b"referrer-policy"] == b"strict-origin-when-cross-origin"
