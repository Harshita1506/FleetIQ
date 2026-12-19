"""Tests for LangGraph Multi-Agent Routing, RBAC Enforcement & Grounded Synthesis."""

from __future__ import annotations

import asyncio
from collections import deque
import contextvars
import json
import threading
import time
from unittest.mock import patch

import pytest
from fastapi import HTTPException

from backend.app.agents.graph import _detect_hub, _rule_based_routing, run_investigation, stream_investigation
from backend.app.agents.tools import get_delivery_performance_evidence
from backend.app.routers.ai import InvestigateRequest, investigate_sync


def test_hub_detection():
    assert _detect_hub("Why did on-time delivery drop in Mumbai this month?") == "Mumbai"
    assert _detect_hub("Show fuel anomalies in Bangalore") == "Bengaluru"
    assert _detect_hub("Compare Delhi NCR and national routes") == "Delhi NCR"
    assert _detect_hub("Which vehicles need maintenance?") is None


def test_coordinator_routing_and_rbac():
    agents_admin, _ = _rule_based_routing("Why did on-time delivery decline this month?", "admin")
    assert set(agents_admin) == {"delivery_analyst", "route_analyst", "vehicle_health_analyst", "financial_analyst"}

    # RBAC check: analyst must NEVER invoke financial_analyst
    agents_analyst, rationale = _rule_based_routing("Why did on-time delivery decline this month?", "analyst")
    assert "financial_analyst" not in agents_analyst
    assert "RBAC" in rationale

    # Targeted routing: vehicle-only question should not wake route/financial unnecessarily
    veh_only, _ = _rule_based_routing("Which vehicles have abnormal fuel consumption or high maintenance risk?", "admin")
    assert veh_only == ["vehicle_health_analyst"]


def test_parallel_graph_execution_with_mocked_tools():
    mock_del = {
        "tool": "get_delivery_performance_evidence",
        "hub_filter": "Mumbai",
        "recent_months": [{"year_month": "2026-11", "total_deliveries": 612, "completed": 580, "failed": 32, "otd_pct": 74.2, "mom_otd_delta_pp": -14.1, "avg_delay_mins": 26.5}],
        "hub_mom_comparison": [{"hub_city": "Mumbai", "deliveries": 612, "prev_otd_pct": 88.3, "current_otd_pct": 74.2, "otd_delta_pp": -14.1, "avg_delay_mins": 26.5, "fail_rate_pct": 5.2}],
        "latest_month_delay_reasons": [{"delay_reason": "monsoon_weather", "delayed_deliveries": 95, "avg_delay_mins": 48.2}],
    }
    mock_rte = {
        "tool": "get_route_intelligence_evidence",
        "hub_filter": "Mumbai",
        "worst_zones_latest_month": [{"zone_code": "BOM-SUB", "zone_name": "Andheri & Thane", "hub_city": "Mumbai", "zone_type": "suburban", "deliveries": 210, "otd_pct": 68.5, "avg_delay_mins": 34.1, "route_efficiency_pct": 86.2}],
        "worst_routes_latest_month": [{"route_code": "RT-BOM-SUB-01", "route_name": "Mumbai Hub -> BOM-SUB", "hub_city": "Mumbai", "trips": 110, "planned_km": 24.5, "actual_km": 28.9, "efficiency_pct": 84.8, "avg_delay_mins": 36.2, "otd_pct": 66.1}],
    }
    mock_veh = {
        "tool": "get_vehicle_health_evidence",
        "hub_filter": "Mumbai",
        "maintenance_monthly_trend": [
            {"year_month": "2026-11", "total_services": 12, "unplanned_breakdowns": 7, "total_downtime_hrs": 196.0, "repair_cost_inr": 285000.0},
            {"year_month": "2026-10", "total_services": 7, "unplanned_breakdowns": 2, "total_downtime_hrs": 64.0, "repair_cost_inr": 95000.0},
        ],
        "top_maintenance_risk_vehicles": [
            {"registration_no": "MH01AB1037", "hub_city": "Mumbai", "vehicle_type": "heavy_truck", "model_year": 2018, "risk_probability": 0.78, "risk_tier": "HIGH", "days_since_service": 74, "km_since_service": 13400.0, "recent_fuel_drop_pct": 19.5, "recommended_action": "Inspect within 7 days"}
        ],
        "top_fuel_anomaly_vehicles": [
            {"registration_no": "MH01AB1037", "hub_city": "Mumbai", "vehicle_type": "heavy_truck", "anomaly_count": 6, "avg_anom_km_per_unit": 3.2, "rated_km_per_unit": 5.4, "max_severity": "critical"}
        ],
    }
    mock_fin = {
        "tool": "get_financial_impact_evidence",
        "hub_filter": "Mumbai",
        "monthly_financials": [
            {"year_month": "2026-11", "deliveries": 612, "successful_deliveries": 580, "failed_deliveries": 32, "revenue_inr": 725000.0, "direct_cost_inr": 412000.0, "penalty_cost_inr": 49500.0, "gross_margin_inr": 263500.0, "cost_per_successful_delivery_inr": 795.69}
        ],
        "latest_month_failure_delay_cost": [
            {"outcome_group": "Failed: severe_weather", "deliveries": 18, "penalty_inr": 24100.0, "direct_cost_inr": 13400.0, "gross_margin_inr": -19200.0}
        ],
    }

    with (
        patch("backend.app.agents.graph._get_llm", return_value=None),
        patch("backend.app.agents.graph.get_delivery_performance_evidence", return_value=mock_del),
        patch("backend.app.agents.graph.get_route_intelligence_evidence", return_value=mock_rte),
        patch("backend.app.agents.graph.get_vehicle_health_evidence", return_value=mock_veh),
        patch("backend.app.agents.graph.get_financial_impact_evidence", return_value=mock_fin),
    ):
        res = run_investigation("Why did on-time delivery performance decline in Mumbai this month?", user_role="admin")

    assert res["status"] == "success"
    assert len(res["agents_invoked"]) == 4
    report = res["report"]
    assert "74.2%" in report["executive_summary"]
    assert len(report["root_causes"]) >= 4
    assert len(report["recommendations"]) >= 3
    assert report["chart_spec"]["xKey"] == "hub_city"


def test_specialist_nodes_handle_none_metrics_safely():
    mock_del = {
        "tool": "get_delivery_performance_evidence",
        "hub_filter": "Pune",
        "recent_months": [{"year_month": "2026-11", "total_deliveries": None, "completed": None, "failed": None, "otd_pct": None, "mom_otd_delta_pp": None, "avg_delay_mins": None}],
        "hub_mom_comparison": [{"hub_city": "Pune", "deliveries": 100, "prev_otd_pct": None, "current_otd_pct": 85.0, "otd_delta_pp": None, "avg_delay_mins": None, "fail_rate_pct": None}],
        "latest_month_delay_reasons": [{"delay_reason": None, "delayed_deliveries": None, "avg_delay_mins": None}],
    }
    mock_veh = {
        "tool": "get_vehicle_health_evidence",
        "hub_filter": "Pune",
        "maintenance_monthly_trend": [{"year_month": "2026-11", "total_services": 1, "unplanned_breakdowns": None, "total_downtime_hrs": None, "repair_cost_inr": None}],
        "top_maintenance_risk_vehicles": [{"registration_no": "MH12AB1234", "hub_city": "Pune", "vehicle_type": "cargo_van", "risk_probability": None, "risk_tier": "LOW", "km_since_service": None}],
        "top_fuel_anomaly_vehicles": [{"registration_no": "MH12AB1234", "hub_city": "Pune", "anomaly_count": None, "avg_anom_km_per_unit": None, "rated_km_per_unit": None}],
    }
    mock_fin = {
        "tool": "get_financial_impact_evidence",
        "hub_filter": "Pune",
        "monthly_financials": [{"year_month": "2026-11", "deliveries": 100, "successful_deliveries": 95, "failed_deliveries": None, "revenue_inr": None, "direct_cost_inr": None, "penalty_cost_inr": None, "gross_margin_inr": None, "net_operating_profit_inr": None, "cost_per_successful_delivery_inr": None}],
        "latest_month_failure_delay_cost": [{"outcome_group": "On-Time", "deliveries": None, "penalty_inr": None}],
    }

    with (
        patch("backend.app.agents.graph._get_llm", return_value=None),
        patch("backend.app.agents.graph.get_delivery_performance_evidence", return_value=mock_del),
        patch("backend.app.agents.graph.get_route_intelligence_evidence", return_value={"tool": "get_route_intelligence_evidence", "worst_zones_latest_month": [], "worst_routes_latest_month": []}),
        patch("backend.app.agents.graph.get_vehicle_health_evidence", return_value=mock_veh),
        patch("backend.app.agents.graph.get_financial_impact_evidence", return_value=mock_fin),
    ):
        res = run_investigation("Why did delivery performance drop in Pune?", user_role="admin", hub_filter="Pune")

    assert res["status"] == "success"
    assert "N/A" in res["report"]["executive_summary"]


class _NoSocketLoop:
    """Minimal asyncio loop for driving async generators in Windows Sandbox (avoids socketpair)."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._ready: deque[tuple[object, tuple[object, ...], object]] = deque()

    def get_debug(self) -> bool:
        return False

    def create_future(self) -> asyncio.Future[object]:
        return asyncio.Future(loop=self)  # type: ignore[arg-type]

    def call_soon(self, callback, *args, context=None):
        with self._lock:
            self._ready.append((callback, args, context))

    def call_soon_threadsafe(self, callback, *args, context=None):
        self.call_soon(callback, *args, context=context)

    def run_in_executor(self, _executor, func, *args):
        fut = self.create_future()

        def _worker():
            try:
                res = func(*args)
            except BaseException as exc:  # noqa: BLE001
                self.call_soon_threadsafe(fut.set_exception, exc)
            else:
                self.call_soon_threadsafe(fut.set_result, res)

        threading.Thread(target=_worker, daemon=True).start()
        return fut

    def drain(self) -> None:
        while True:
            with self._lock:
                if not self._ready:
                    return
                cb, args, ctx = self._ready.popleft()
            if isinstance(ctx, contextvars.Context):
                ctx.run(cb, *args)
            else:
                cb(*args)

    def run_coro(self, coro):
        prev = asyncio.events._get_running_loop()
        asyncio.events._set_running_loop(self)  # type: ignore[arg-type]
        try:
            step = coro.send(None)
            while True:
                self.drain()
                if isinstance(step, asyncio.Future):
                    deadline = time.monotonic() + 10.0
                    while not step.done():
                        if time.monotonic() > deadline:
                            raise TimeoutError("Timed out waiting on async step")
                        time.sleep(0.005)
                        self.drain()
                    try:
                        exc = step.exception()
                    except asyncio.InvalidStateError:
                        exc = None
                    if exc is not None:
                        step = coro.throw(exc)
                    else:
                        step = coro.send(step.result())
                else:
                    step = coro.send(None)
        except StopIteration as stop:
            return stop.value
        finally:
            asyncio.events._set_running_loop(prev)


def _collect_async_gen(agen) -> list[dict]:
    loop = _NoSocketLoop()
    items = []
    while True:
        try:
            items.append(loop.run_coro(agen.__anext__()))
        except StopAsyncIteration:
            return items


def test_stream_investigation_handles_custom_sql_and_blocked_sql():
    mock_del = {
        "tool": "get_delivery_performance_evidence",
        "hub_filter": None,
        "recent_months": [{"year_month": "2026-11", "total_deliveries": 500, "completed": 480, "failed": 20, "otd_pct": 81.0, "mom_otd_delta_pp": -9.0, "avg_delay_mins": 21.0}],
        "hub_mom_comparison": [],
        "latest_month_delay_reasons": [],
    }
    mock_sql_out = {"sql": "SELECT COUNT(*) FROM ops.vehicles LIMIT 100", "columns": ["count"], "row_count": 1, "rows": [{"count": 80}]}

    with (
        patch("backend.app.agents.graph._get_llm", return_value=None),
        patch("backend.app.agents.graph.run_readonly_sql_tool", return_value=mock_sql_out),
        patch("backend.app.agents.graph.get_delivery_performance_evidence", return_value=mock_del),
    ):
        events = _collect_async_gen(
            stream_investigation(
                "Show delivery KPIs",
                user_role="analyst",
                custom_sql="SELECT COUNT(*) FROM ops.vehicles",
            )
        )

    ev_names = [e["event"] for e in events]
    assert "sql_result" in ev_names
    done_ev = next(e for e in events if e["event"] == "done")
    assert done_ev["data"]["sql_executed"] == ["SELECT COUNT(*) FROM ops.vehicles LIMIT 100"]
    assert done_ev["data"]["report"]["custom_sql_result"] == mock_sql_out

    # Blocked custom_sql emits clean error event rather than dropping or crashing silently
    with patch("backend.app.agents.graph._get_llm", return_value=None):
        blocked_events = _collect_async_gen(
            stream_investigation(
                "Bad query",
                user_role="admin",
                custom_sql="SELECT * FROM app.users",
            )
        )
    assert len(blocked_events) == 1
    assert blocked_events[0]["event"] == "error"
    assert blocked_events[0]["data"]["status"] == "blocked"


def test_failed_investigation_records_audit_log():
    saved_calls = []

    def fake_save(*args, **kwargs):
        saved_calls.append((args, kwargs))

    admin_user = {"user_id": "u-1", "email": "admin@fleetiq.in", "role": "admin", "assigned_hub": None}
    with (
        patch("backend.app.routers.ai._ensure_session", return_value="sess-1"),
        patch("backend.app.routers.ai._save_interaction", side_effect=fake_save),
        patch("backend.app.routers.ai.run_investigation", side_effect=RuntimeError("LLM timeout")),
    ):
        with pytest.raises(HTTPException) as exc:
            investigate_sync(InvestigateRequest(question="Why did OTD drop?"), current_user=admin_user)
        assert exc.value.status_code == 500

    assert len(saved_calls) == 1
    assert saved_calls[0][0][5]["status"] == "error"
    assert "LLM timeout" in saved_calls[0][0][5]["error"]


def test_delivery_evidence_tool_passes_hub_filter_to_all_queries():
    recorded_calls = []

    def fake_ro(sql, params=None):
        recorded_calls.append((sql, params))
        return []

    with patch("backend.app.agents.tools._ro_query", side_effect=fake_ro):
        get_delivery_performance_evidence("Mumbai")

    assert len(recorded_calls) == 3
    for _sql, params in recorded_calls:
        assert params == ("Mumbai",)
    # Confirm hub_mom query includes AND fd.hub_city = %s filter
    assert "AND fd.hub_city = %s" in recorded_calls[1][0]
    assert json.dumps(recorded_calls[1][1]) == '["Mumbai"]'
