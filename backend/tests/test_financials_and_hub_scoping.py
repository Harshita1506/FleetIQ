"""Targeted tests for Financial Operating Cost integration & Server-Side Hub Scoping."""

from __future__ import annotations

from unittest.mock import patch

import pytest
from fastapi import HTTPException

from backend.app.routers.ai import InvestigateRequest, investigate_sync
from backend.app.routers.financials import financial_summary
from backend.app.routers.fleet import driver_performance, fleet_overview, monthly_trends
from backend.app.routers.ml import list_fuel_anomalies, list_maintenance_risk
from backend.app.routers.routes import (
    corridors_geojson,
    event_bottlenecks,
    route_performance,
    zones_geojson,
)
from backend.app.routers.vehicles import vehicle_health_overview


def test_financial_summary_integrates_operating_costs_without_double_counting():
    captured_queries: list[tuple[str, tuple | None]] = []

    def fake_fetch_all(sql: str, params=None):
        captured_queries.append((sql, params))
        return []

    admin_user = {"user_id": "a1", "role": "admin", "assigned_hub": None}
    with patch("backend.app.routers.financials.fetch_all", side_effect=fake_fetch_all):
        res = financial_summary(hub_city="Mumbai", current_user=admin_user)

    assert "operating_cost_breakdown" in res
    assert "cost_methodology" in res
    assert len(captured_queries) == 4

    monthly_sql, monthly_params = captured_queries[0]
    hub_pnl_sql, hub_pnl_params = captured_queries[1]
    breakdown_sql, breakdown_params = captured_queries[2]

    # Fixed operating costs integrated from ops.operating_costs, excluding sla_penalties
    assert "ops.operating_costs" in monthly_sql
    assert "oc.cost_category <> 'sla_penalties'" in monthly_sql
    assert "driver_wages" in monthly_sql
    assert "vehicle_lease_depreciation" in monthly_sql
    assert "insurance_permits" in monthly_sql
    assert "hub_warehouse_overhead" in monthly_sql
    assert monthly_params == ("Mumbai", "Mumbai", "Mumbai")

    # hub_pnl filters by hub_city across all CTEs and integrates operating_costs + maintenance
    assert "ops.operating_costs" in hub_pnl_sql
    assert "cost_category <> 'sla_penalties'" in hub_pnl_sql
    assert "net_operating_profit_inr" in hub_pnl_sql
    assert hub_pnl_params == ("Mumbai", "Mumbai", "Mumbai", "Mumbai")

    # Operating cost breakdown excludes sla_penalties to prevent double counting
    assert "oc.cost_category <> 'sla_penalties'" in breakdown_sql
    assert breakdown_params == ("Mumbai",)

    # Double-counting guard explanation explicitly documented
    note = res["cost_methodology"]["double_counting_prevention"]
    assert "fuel_spend_inr" in note
    assert "sla_penalties" in note


def test_cross_hub_access_blocked_and_assigned_hub_enforced_on_endpoints():
    ops_mumbai = {"user_id": "o1", "role": "ops_manager", "assigned_hub": "Mumbai"}
    analyst_blr = {"user_id": "an1", "role": "analyst", "assigned_hub": "Bengaluru"}
    admin = {"user_id": "a1", "role": "admin", "assigned_hub": None}

    # 1. Cross-hub explicit requests MUST fail with 403 across all domain routers
    cross_hub_calls = [
        lambda: fleet_overview(hub_city="Bengaluru", current_user=ops_mumbai),
        lambda: monthly_trends(hub_city="Bengaluru", current_user=ops_mumbai),
        lambda: driver_performance(hub_city="Bengaluru", limit=10, current_user=ops_mumbai),
        lambda: route_performance(hub_city="Bengaluru", current_user=ops_mumbai),
        lambda: zones_geojson(hub_city="Bengaluru", current_user=ops_mumbai),
        lambda: corridors_geojson(hub_city="Bengaluru", current_user=ops_mumbai),
        lambda: event_bottlenecks(hub_city="Bengaluru", current_user=ops_mumbai),
        lambda: vehicle_health_overview(hub_city="Bengaluru", current_user=ops_mumbai),
        lambda: list_fuel_anomalies(hub_city="Bengaluru", current_user=ops_mumbai),
        lambda: list_maintenance_risk(hub_city="Bengaluru", current_user=ops_mumbai),
        lambda: financial_summary(hub_city="Bengaluru", current_user=ops_mumbai),
        lambda: fleet_overview(hub_city="Mumbai", current_user=analyst_blr),
        lambda: investigate_sync(
            InvestigateRequest(question="Check routes", hub_filter="Mumbai"),
            current_user=analyst_blr,
        ),
    ]
    for fn in cross_hub_calls:
        with pytest.raises(HTTPException) as exc:
            fn()
        assert exc.value.status_code == 403

    # 2. Unspecified hub_city automatically pins hub-scoped user to assigned_hub
    recorded_fleet = []
    with (
        patch("backend.app.routers.fleet.fetch_one", return_value={}),
        patch("backend.app.routers.fleet.fetch_all", side_effect=lambda s, p=None: recorded_fleet.append(p) or []),
    ):
        fleet_overview(hub_city=None, current_user=analyst_blr)
    assert recorded_fleet == [("Bengaluru",), ("Bengaluru",)]

    recorded_routes = []
    with patch("backend.app.routers.routes.fetch_all", side_effect=lambda s, p=None: recorded_routes.append(p) or []):
        event_bottlenecks(hub_city=None, current_user=ops_mumbai)
    assert recorded_routes == [("Mumbai",)]

    # 3. Admin with hub_city=None retains all-India (params=None) access
    admin_fleet = []
    with (
        patch("backend.app.routers.fleet.fetch_one", return_value={}),
        patch("backend.app.routers.fleet.fetch_all", side_effect=lambda s, p=None: admin_fleet.append(p) or []),
    ):
        fleet_overview(hub_city=None, current_user=admin)
    assert admin_fleet == [None, None]
