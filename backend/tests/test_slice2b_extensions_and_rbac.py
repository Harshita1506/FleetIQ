"""Comprehensive tests for Phase 2 Slice 2B Backend Analytical Extensions & RBAC."""

from __future__ import annotations

from datetime import date
from typing import Any
from unittest.mock import MagicMock, patch

import pytest
from fastapi import HTTPException

from backend.app.core.filters import build_period_clause, parse_period, validate_hub_name
from backend.app.main import create_app
from backend.app.routers.admin import UpdateRoleRequest, update_user_role
from backend.app.routers.ai import ReadonlySQLRequest, execute_guarded_sql
from backend.app.routers.customers import customer_analytics, customer_detail
from backend.app.routers.deliveries import delivery_detail, list_deliveries
from backend.app.routers.financials import financial_summary
from backend.app.routers.fleet import (
    daily_fleet_kpis,
    driver_analytics,
    driver_detail,
    driver_performance,
    fleet_overview,
)
from backend.app.routers.routes import (
    corridors_geojson,
    route_detail,
    route_map_layers,
    route_performance,
    zones_geojson,
)
from backend.app.routers.vehicles import vehicle_detail

ADMIN_USER = {"user_id": "u-admin", "email": "admin@fleetiq.in", "role": "admin", "assigned_hub": None}
OPS_MUMBAI = {"user_id": "u-ops", "email": "ops@fleetiq.in", "role": "ops_manager", "assigned_hub": "Mumbai"}
ANALYST_BLR = {"user_id": "u-an", "email": "analyst@fleetiq.in", "role": "analyst", "assigned_hub": "Bengaluru"}


def test_slice2b_openapi_routes_registered():
    app = create_app()
    paths = set(app.openapi()["paths"].keys())
    for expected in (
        "/api/fleet/overview",
        "/api/fleet/daily-kpis",
        "/api/fleet/drivers",
        "/api/drivers/analytics",
        "/api/drivers/{driver_id}",
        "/api/deliveries",
        "/api/deliveries/{delivery_id}",
        "/api/customers/analytics",
        "/api/customers/{customer_id}",
        "/api/vehicles/{vehicle_id}",
        "/api/routes/map-layers",
        "/api/routes/{route_id}/detail",
        "/api/financials/summary",
        "/api/admin/users/{user_id}/role",
    ):
        assert expected in paths, f"Missing expected Slice 2B route: {expected}"


def test_shared_period_filtering_helper():
    assert parse_period(None) == "18m"
    assert parse_period("1m") == "1m"
    assert parse_period("3M") == "3m"
    assert parse_period("6m") == "6m"
    assert parse_period("18m") == "18m"
    assert parse_period("2026-11") == "2026-11"

    eff_18, sql_18, params_18 = build_period_clause("18m", "fd.order_date")
    assert eff_18 == "18m"
    assert sql_18 == ""
    assert params_18 == []

    eff_1m, sql_1m, params_1m = build_period_clause("1m", "fd.order_date")
    assert eff_1m == "1m"
    assert "%s" in sql_1m
    assert params_1m == [0]

    eff_3m, sql_3m, params_3m = build_period_clause("3m", "fd.order_date")
    assert eff_3m == "3m"
    assert params_3m == [2]

    eff_6m, sql_6m, params_6m = build_period_clause("6m", "fd.order_date")
    assert eff_6m == "6m"
    assert params_6m == [5]

    eff_ym, sql_ym, params_ym = build_period_clause("2026-11", "fd.order_date")
    assert eff_ym == "2026-11"
    assert params_ym == ["2026-11-01", "2026-11-01"]

    for bad in ("2y", "2026-13", "2026-00", "1m; DROP TABLE ops.zones"):
        with pytest.raises(HTTPException) as exc:
            parse_period(bad)
        assert exc.value.status_code == 400


def test_fleet_overview_extended_kpis_alerts_and_period_filtering():
    one_returns = iter(
        [
            {
                "total_deliveries": 2800,
                "completed_deliveries": 2650,
                "delayed_deliveries": 410,
                "failed_deliveries": 150,
                "pending_deliveries": 0,
                "delivery_success_rate_pct": 94.64,
                "overall_otd_pct": 84.53,
                "avg_delay_mins": 18.4,
                "avg_duration_mins": 74.2,
                "avg_route_efficiency_pct": 91.2,
                "active_vehicles": 78,
                "active_drivers": 118,
            },
            {"total_fleet_vehicles": 80, "avg_daily_active_vehicles": 66.4, "fleet_utilization_pct": 83.0},
            {"fuel_spend_inr": 1450000.0, "avg_fuel_cost_per_km_inr": 11.45},
            {
                "high_risk_vehicles_count": 7,
                "medium_risk_vehicles_count": 9,
                "elevated_risk_vehicles_count": 16,
                "low_risk_vehicles_count": 14,
                "scored_vehicles_count": 30,
                "critical_fuel_anomalies_count": 14,
            },
        ]
    )
    all_returns = iter(
        [
            [
                {"year_month": "2026-11", "deliveries": 2800, "otd_pct": 80.81, "avg_delay_mins": 21.5, "mom_otd_delta_pp": -10.98},
                {"year_month": "2026-10", "deliveries": 2750, "otd_pct": 91.79, "avg_delay_mins": 12.1, "mom_otd_delta_pp": 0.4},
            ],
            [
                {"hub_city": "Mumbai", "total_deliveries": 520, "latest_month_otd_pct": 74.2, "avg_delay_mins": 26.5},
            ],
        ]
    )

    captured_one_params = []

    def fake_one(sql, params=None):
        captured_one_params.append((sql, params))
        return next(one_returns)

    with (
        patch("backend.app.routers.fleet.fetch_one", side_effect=fake_one),
        patch("backend.app.routers.fleet.fetch_all", side_effect=lambda s, p=None: next(all_returns)),
    ):
        res = fleet_overview(hub_city=None, period="3m", current_user=ANALYST_BLR)

    assert res["period"] == "3m"
    assert res["hub_city"] == "Bengaluru"
    kpis = res["kpis"]
    assert kpis["delayed_deliveries"] == 410
    assert kpis["delivery_success_rate_pct"] == 94.64
    assert kpis["fleet_utilization_pct"] == 83.0
    assert kpis["fuel_spend_inr"] == 1450000.0
    assert kpis["avg_fuel_cost_per_km_inr"] == 11.45
    assert kpis["high_risk_vehicles_count"] == 7
    assert kpis["medium_risk_vehicles_count"] == 9
    assert kpis["elevated_risk_vehicles_count"] == 16
    assert kpis["low_risk_vehicles_count"] == 14
    assert kpis["scored_vehicles_count"] == 30
    assert kpis["high_risk_vehicles_count"] + kpis["medium_risk_vehicles_count"] == kpis["elevated_risk_vehicles_count"]
    assert kpis["elevated_risk_vehicles_count"] + kpis["low_risk_vehicles_count"] == kpis["scored_vehicles_count"]
    assert kpis["critical_fuel_anomalies_count"] == 14
    # No confidential revenue/profit/margin keys exposed on overview
    for secret in ("revenue_inr", "gross_margin_inr", "net_operating_profit_inr", "penalty_cost_inr"):
        assert secret not in kpis
    # Structured operational alerts emitted
    alert_ids = {a["id"] for a in res["alerts"]}
    assert {"mom_otd_decline", "high_risk_vehicles", "critical_fuel_anomalies", "lowest_hub_otd"} <= alert_ids
    # Period param (2 = 3m-1) and assigned_hub ('Bengaluru') passed to queries
    assert "Bengaluru" in captured_one_params[0][1]
    assert 2 in captured_one_params[0][1]


def test_daily_kpis_masks_financials_for_analyst_and_keeps_for_admin():
    sample_row = {
        "kpi_date": date(2026, 11, 20),
        "total_deliveries": 95,
        "completed_deliveries": 90,
        "delayed_deliveries": 14,
        "failed_deliveries": 5,
        "on_time_deliveries": 76,
        "otd_rate_pct": 84.44,
        "avg_delay_mins": 16.5,
        "total_distance_km": 1920.0,
        "active_vehicles": 64,
        "fleet_size": 80,
        "fleet_utilization_pct": 80.0,
        "downtime_hours": 12.0,
        "fuel_cost_inr": 45000.0,
        "maintenance_cost_inr": 15000.0,
        "total_revenue_inr": 190000.0,
        "total_direct_cost_inr": 102000.0,
        "total_penalty_inr": 8500.0,
    }

    captured_analyst_calls: list[tuple[str, Any]] = []
    with patch(
        "backend.app.routers.fleet.fetch_all",
        side_effect=lambda s, p=None: captured_analyst_calls.append((s, p)) or [dict(sample_row)],
    ):
        res_an = daily_fleet_kpis(hub_city=None, period="1m", current_user=ANALYST_BLR)

    assert "total_revenue_inr" not in captured_analyst_calls[0][0]
    # Fleet CTE hub param must precede dk.hub_city and period month-offset param
    assert captured_analyst_calls[0][1] == ("Bengaluru", "Bengaluru", 0)
    row_an = res_an["daily_kpis"][0]
    assert "total_revenue_inr" not in row_an
    assert "total_direct_cost_inr" not in row_an
    assert "total_penalty_inr" not in row_an
    assert row_an["fleet_utilization_pct"] == 80.0

    with patch("backend.app.routers.fleet.fetch_all", return_value=[dict(sample_row)]):
        res_adm = daily_fleet_kpis(hub_city=None, period="1m", current_user=ADMIN_USER)
    assert res_adm["daily_kpis"][0]["total_revenue_inr"] == 190000.0


def test_deliveries_pagination_filters_and_analyst_masking():
    captured_sqls: list[tuple[str, Any]] = []
    sample_delivery = {
        "delivery_id": 1001,
        "tracking_no": "FIQ-BOM-0001001",
        "hub_city": "Mumbai",
        "status": "completed",
        "is_on_time": False,
        "delay_minutes": 42.5,
        "revenue_inr": 1850.0,
        "direct_cost_inr": 920.0,
        "penalty_cost_inr": 250.0,
    }

    def fake_one(sql, params=None):
        captured_sqls.append((sql, params))
        return {"total_count": 60}

    def fake_all(sql, params=None):
        captured_sqls.append((sql, params))
        return [dict(sample_delivery)]

    with (
        patch("backend.app.routers.deliveries.fetch_one", side_effect=fake_one),
        patch("backend.app.routers.deliveries.fetch_all", side_effect=fake_all),
    ):
        res_an = list_deliveries(
            hub_city=None,
            period="3m",
            search="FIQ-BLR",
            status_filter="completed",
            is_on_time=False,
            zone_code="blr-cor",
            route_id=2,
            vehicle_id=5,
            driver_id=9,
            customer_id=12,
            delay_reason="traffic_congestion",
            weather_condition="rain",
            date_from=date(2026, 9, 1),
            date_to=date(2026, 11, 30),
            limit=20,
            offset=20,
            current_user=ANALYST_BLR,
        )

    assert res_an["total_count"] == 60
    assert res_an["limit"] == 20
    assert res_an["offset"] == 20
    assert res_an["has_more"] is True
    assert res_an["hub_city"] == "Bengaluru"
    row = res_an["deliveries"][0]
    assert "revenue_inr" not in row
    assert "direct_cost_inr" not in row
    assert "penalty_cost_inr" not in row
    # Verify all filters were parameterized in SQL
    list_sql, list_params = captured_sqls[1]
    assert "d.tracking_no ILIKE %s" in list_sql
    assert "d.is_on_time IS FALSE" in list_sql
    assert "d.delay_reason = %s" in list_sql
    assert "d.weather_condition = %s" in list_sql
    assert "d.revenue_inr" not in list_sql
    assert "%FIQ-BLR%" in list_params
    assert "BLR-COR" in list_params

    # Admin sees financial fields
    with (
        patch("backend.app.routers.deliveries.fetch_one", return_value={"total_count": 1}),
        patch("backend.app.routers.deliveries.fetch_all", return_value=[dict(sample_delivery)]),
    ):
        res_adm = list_deliveries(hub_city="Mumbai", current_user=ADMIN_USER)
    assert res_adm["deliveries"][0]["revenue_inr"] == 1850.0
    assert res_adm["deliveries"][0]["penalty_cost_inr"] == 250.0

    # Cross-hub denied
    with pytest.raises(HTTPException) as exc:
        list_deliveries(hub_city="Mumbai", current_user=ANALYST_BLR)
    assert exc.value.status_code == 403


def test_delivery_detail_timeline_hub_scope_and_masking():
    mock_del = {
        "delivery_id": 55,
        "tracking_no": "FIQ-BLR-00055",
        "hub_city": "Bengaluru",
        "status": "completed",
        "revenue_inr": 1500.0,
        "direct_cost_inr": 800.0,
        "penalty_cost_inr": 120.0,
    }
    mock_events = [
        {"event_id": 1, "event_type": "dispatched", "event_timestamp": "2026-11-10T08:00:00Z", "delay_delta_mins": 0.0, "latitude": 12.97, "longitude": 77.59},
        {"event_id": 2, "event_type": "traffic_hold", "event_timestamp": "2026-11-10T09:15:00Z", "delay_delta_mins": 28.0, "latitude": 12.93, "longitude": 77.62},
        {"event_id": 3, "event_type": "delivered", "event_timestamp": "2026-11-10T10:30:00Z", "delay_delta_mins": 0.0, "latitude": 12.91, "longitude": 77.64},
    ]

    with (
        patch("backend.app.routers.deliveries.fetch_one", return_value=dict(mock_del)),
        patch("backend.app.routers.deliveries.fetch_all", return_value=mock_events),
    ):
        res = delivery_detail(55, current_user=ANALYST_BLR)
    assert len(res["events"]) == 3
    assert res["events"][1]["event_type"] == "traffic_hold"
    assert "revenue_inr" not in res["delivery"]
    assert "penalty_cost_inr" not in res["delivery"]

    # Ops manager scoped to Mumbai cannot view a Bengaluru delivery
    with patch("backend.app.routers.deliveries.fetch_one", return_value=dict(mock_del)):
        with pytest.raises(HTTPException) as exc:
            delivery_detail(55, current_user=OPS_MUMBAI)
        assert exc.value.status_code == 403

    # Missing delivery -> 404
    with patch("backend.app.routers.deliveries.fetch_one", return_value=None):
        with pytest.raises(HTTPException) as exc404:
            delivery_detail(999999, current_user=ADMIN_USER)
        assert exc404.value.status_code == 404


def test_driver_sorting_analytics_quartiles_and_salary_masking():
    # 1. Extended /api/fleet/drivers sorting for underperformers + license_tier + period
    captured: list[tuple[str, Any]] = []
    with patch(
        "backend.app.routers.fleet.fetch_all",
        side_effect=lambda s, p=None: captured.append((s, p)) or [],
    ):
        res = driver_performance(
            hub_city=None,
            sort_by="otd_asc",
            license_tier="HMV",
            period="3m",
            limit=15,
            current_user=ANALYST_BLR,
        )
    assert res["sort_by"] == "otd_asc"
    assert "otd_pct ASC" in captured[0][0]
    assert "dr.license_tier = %s" in captured[0][0]
    assert captured[0][1] == ("Bengaluru", "HMV", 2, 15)

    # 2. /api/drivers/analytics returns top & underperformers, NTILE(4), cohorts, and hides salary for analyst
    ranked = [
        {"driver_id": 1, "full_name": "Top Driver", "otd_pct": 96.5, "avg_delay_mins": 4.2, "safety_rating": 4.9, "total_deliveries": 200, "performance_quartile": 1, "monthly_salary_inr": 38000.0},
        {"driver_id": 2, "full_name": "Mid Driver", "otd_pct": 88.0, "avg_delay_mins": 11.0, "safety_rating": 4.4, "total_deliveries": 180, "performance_quartile": 2, "monthly_salary_inr": 32000.0},
        {"driver_id": 3, "full_name": "Low Driver", "otd_pct": 71.2, "avg_delay_mins": 29.5, "safety_rating": 3.5, "total_deliveries": 150, "performance_quartile": 4, "monthly_salary_inr": 26000.0},
    ]
    all_seq = iter([ranked, [{"license_tier": "HMV", "otd_pct": 86.2}], [{"experience_cohort": "1. Junior (<3 yrs)", "otd_pct": 82.0}]])
    with patch("backend.app.routers.fleet.fetch_all", side_effect=lambda s, p=None: next(all_seq)):
        an_res = driver_analytics(hub_city=None, period="6m", current_user=ANALYST_BLR)

    assert an_res["top_performers"][0]["driver_id"] == 1
    assert an_res["underperformers"][0]["driver_id"] == 3
    assert len(an_res["quartile_summary"]) == 4
    assert "monthly_salary_inr" not in an_res["drivers"][0]

    # 3. /api/drivers/{driver_id} masks salary for analyst and enforces hub scope
    mock_driver = {"driver_id": 7, "full_name": "Ravi K", "hub_city": "Bengaluru", "monthly_salary_inr": 35000.0}
    with (
        patch("backend.app.routers.fleet.fetch_one", side_effect=[dict(mock_driver), {}, {}]),
        patch("backend.app.routers.fleet.fetch_all", return_value=[]),
    ):
        det_an = driver_detail(7, current_user=ANALYST_BLR)
    assert "monthly_salary_inr" not in det_an["driver"]

    with (
        patch("backend.app.routers.fleet.fetch_one", side_effect=[dict(mock_driver), {}, {}]),
        patch("backend.app.routers.fleet.fetch_all", return_value=[]),
    ):
        det_adm = driver_detail(7, current_user=ADMIN_USER)
    assert det_adm["driver"]["monthly_salary_inr"] == 35000.0

    # Cross-hub blocked
    with patch("backend.app.routers.fleet.fetch_one", return_value=dict(mock_driver)):
        with pytest.raises(HTTPException) as exc:
            driver_detail(7, current_user=OPS_MUMBAI)
        assert exc.value.status_code == 403


def test_customer_analytics_and_detail_financial_masking_and_hub_scope():
    tiers = [{"account_tier": "enterprise", "sla_window_hours": 4.0, "otd_pct": 86.0, "revenue_inr": 500000.0, "penalty_cost_inr": 15000.0}]
    segs = [{"industry_segment": "pharma", "otd_pct": 84.5, "revenue_inr": 300000.0, "penalty_cost_inr": 9000.0}]
    custs = [
        {"customer_id": 10, "company_name": "MedPlus", "hub_city": "Bengaluru", "total_deliveries": 400, "completed_deliveries": 380, "on_time_deliveries": 300, "delayed_deliveries": 80, "failed_deliveries": 20, "otd_pct": 78.95, "revenue_inr": 300000.0, "penalty_cost_inr": 9000.0}
    ]
    with patch("backend.app.routers.customers.fetch_all", side_effect=[tiers, segs, custs]):
        res_an = customer_analytics(hub_city=None, period="3m", current_user=ANALYST_BLR)

    assert res_an["summary"]["at_risk_accounts_count"] == 1
    assert "total_revenue_inr" not in res_an["summary"]
    assert "revenue_inr" not in res_an["by_account_tier"][0]
    assert "penalty_cost_inr" not in res_an["customers"][0]
    assert len(res_an["sla_breach_watchlist"]) == 1

    with patch("backend.app.routers.customers.fetch_all", side_effect=[tiers, segs, custs]):
        res_ops = customer_analytics(hub_city="Mumbai", period="3m", current_user=OPS_MUMBAI)
    assert res_ops["summary"]["total_revenue_inr"] == 300000.0
    assert res_ops["by_account_tier"][0]["revenue_inr"] == 500000.0

    # Detail cross-hub denied
    with patch("backend.app.routers.customers.fetch_one", return_value={"customer_id": 10, "hub_city": "Mumbai"}):
        with pytest.raises(HTTPException) as exc:
            customer_detail(10, current_user=ANALYST_BLR)
        assert exc.value.status_code == 403


def test_vehicle_detail_peer_comparison_ml_and_purchase_cost_masking():
    veh = {"vehicle_id": 12, "registration_no": "KA01AB1012", "hub_city": "Bengaluru", "vehicle_type": "heavy_truck", "fuel_type": "diesel", "purchase_cost_inr": 2850000.0}
    fuel_eff = {"avg_km_per_unit": 4.8, "peer_avg_km_per_unit": 5.4, "avg_cost_per_km_inr": 19.5, "peer_avg_cost_per_km_inr": 16.8, "cost_per_km_vs_peer_pct": 16.07}
    risk = {"risk_probability": 0.76, "risk_tier": "HIGH", "top_risk_factors": [{"feature": "km_since_service", "impact": 0.31}]}
    op_sum = {"total_deliveries": 612, "otd_pct": 85.4}

    with (
        patch("backend.app.routers.vehicles.fetch_one", side_effect=[dict(veh), fuel_eff, risk, op_sum]),
        patch("backend.app.routers.vehicles.fetch_all", side_effect=[[{"maintenance_id": 1}], [{"anomaly_id": 2}], [{"fuel_record_id": 3}]]),
    ):
        res_an = vehicle_detail(12, current_user=ANALYST_BLR)

    assert "purchase_cost_inr" not in res_an["vehicle"]
    assert res_an["fuel_efficiency"]["peer_avg_cost_per_km_inr"] == 16.8
    assert res_an["maintenance_risk"]["risk_tier"] == "HIGH"
    assert res_an["maintenance_risk"]["top_risk_factors"][0]["feature"] == "km_since_service"
    assert len(res_an["maintenance_history"]) == 1
    assert len(res_an["fuel_anomalies"]) == 1

    # Cross-hub denied
    with patch("backend.app.routers.vehicles.fetch_one", return_value=dict(veh)):
        with pytest.raises(HTTPException) as exc:
            vehicle_detail(12, current_user=OPS_MUMBAI)
        assert exc.value.status_code == 403


def test_route_map_layers_corridors_and_route_detail():
    loc_rows = [{"location_id": 1, "location_type": "hub", "hub_city": "Mumbai", "geom_json": '{"type":"Point","coordinates":[72.87,19.07]}'}]
    stop_rows = [{"route_stop_id": 1, "route_id": 3, "stop_sequence": 1, "geom_json": '{"type":"Point","coordinates":[72.88,19.09]}'}]
    hs_rows = [{"hub_city": "Mumbai", "zone_code": "BOM-SUB", "latitude": 19.12, "longitude": 72.86, "incident_count": 42, "traffic_holds": 30, "breakdown_alerts": 7, "failed_events": 5}]

    with patch("backend.app.routers.routes.fetch_all", side_effect=[loc_rows, stop_rows, hs_rows]):
        layers = route_map_layers(hub_city=None, period="1m", current_user=OPS_MUMBAI)

    assert layers["hub_city"] == "Mumbai"
    assert layers["locations"]["type"] == "FeatureCollection"
    assert layers["locations"]["features"][0]["geometry"]["type"] == "Point"
    assert layers["route_stops"]["features"][0]["properties"]["stop_sequence"] == 1
    assert layers["hotspots"]["features"][0]["properties"]["incident_count"] == 42

    # Enriched corridors GeoJSON properties
    corridor_row = {
        "route_id": 3,
        "route_code": "RT-BOM-01",
        "hub_city": "Mumbai",
        "otd_pct": 81.2,
        "avg_delay_mins": 22.4,
        "route_efficiency_pct": 88.5,
        "total_trips": 950,
        "failed_trips": 31,
        "geom_json": '{"type":"LineString","coordinates":[[72.87,19.07],[72.90,19.11]]}',
    }
    with patch("backend.app.routers.routes.fetch_all", return_value=[dict(corridor_row)]):
        corrs = corridors_geojson(hub_city="Mumbai", period="3m", current_user=OPS_MUMBAI)
    props = corrs["features"][0]["properties"]
    assert props["otd_pct"] == 81.2
    assert props["route_efficiency_pct"] == 88.5
    assert props["total_trips"] == 950
    assert props["failed_trips"] == 31

    # Route detail + cross-hub denial
    r_meta = {"route_id": 3, "route_code": "RT-BOM-01", "hub_city": "Mumbai", "geom_json": '{"type":"LineString","coordinates":[[72.87,19.07],[72.90,19.11]]}'}
    with (
        patch("backend.app.routers.routes.fetch_one", return_value=dict(r_meta)),
        patch("backend.app.routers.routes.fetch_all", side_effect=[[{"stop_sequence": 1}], [{"year_month": "2026-11"}], [{"delay_reason": "monsoon_weather"}], [{"vehicle_id": 4}]]),
    ):
        r_det = route_detail(3, current_user=OPS_MUMBAI)
    assert r_det["route"]["geometry"]["type"] == "LineString"
    assert len(r_det["stops"]) == 1
    assert len(r_det["monthly_performance"]) == 1
    assert len(r_det["delay_reasons"]) == 1
    assert len(r_det["vehicles"]) == 1

    with patch("backend.app.routers.routes.fetch_one", return_value=dict(r_meta)):
        with pytest.raises(HTTPException) as exc:
            route_detail(3, current_user=ANALYST_BLR)
        assert exc.value.status_code == 403

    # Zones GeoJSON cross-hub denial
    with pytest.raises(HTTPException) as exc_z:
        zones_geojson(hub_city="Delhi NCR", current_user=ANALYST_BLR)
    assert exc_z.value.status_code == 403


def test_financials_summary_period_filtering_preserves_reconciled_methodology():
    captured: list[tuple[str, Any]] = []
    with patch(
        "backend.app.routers.financials.fetch_all",
        side_effect=lambda s, p=None: captured.append((s, p)) or [],
    ):
        res = financial_summary(hub_city="Mumbai", period="2026-11", current_user=ADMIN_USER)

    assert res["period"] == "2026-11"
    assert len(captured) == 4
    # Every query includes parameterized month range bounds
    for sql, params in captured:
        assert "2026-11-01" in params
        assert "Mumbai" in params
    assert "sla_penalties" in captured[0][0]
    assert "ops.operating_costs" in captured[1][0]


def test_admin_update_user_assigned_hub_and_is_active_validation():
    assert validate_hub_name("bengaluru") == "Bengaluru"
    assert validate_hub_name(None) is None
    with pytest.raises(HTTPException) as exc_bad_hub:
        validate_hub_name("Kolkata")
    assert exc_bad_hub.value.status_code == 400

    # Mock DB cursor for valid updates
    mock_cur = MagicMock()
    mock_cur.__enter__.return_value = mock_cur
    mock_cur.fetchone.return_value = {
        "user_id": "u-target",
        "email": "ops@fleetiq.in",
        "full_name": "Ops User",
        "role": "ops_manager",
        "assigned_hub": "Hyderabad",
        "is_active": False,
    }
    mock_conn = MagicMock()
    mock_conn.__enter__.return_value = mock_conn
    mock_conn.cursor.return_value = mock_cur

    with patch("backend.app.routers.admin.get_db", return_value=mock_conn):
        updated = update_user_role(
            "u-target",
            UpdateRoleRequest(role="ops_manager", assigned_hub="hyderabad", is_active=False),
            current_user=ADMIN_USER,
        )
    assert updated["user"]["assigned_hub"] == "Hyderabad"
    assert updated["user"]["is_active"] is False
    exec_sql, exec_params = mock_cur.execute.call_args[0]
    assert "assigned_hub = %s" in exec_sql
    assert exec_params == ("ops_manager", "Hyderabad", False, "u-target")

    # Reject invalid role/hub combination (admin with specific hub)
    with pytest.raises(HTTPException) as exc_combo:
        update_user_role(
            "u-target",
            UpdateRoleRequest(role="admin", assigned_hub="Mumbai", is_active=True),
            current_user=ADMIN_USER,
        )
    assert exc_combo.value.status_code == 400

    # Prevent self-deactivation and self-demotion
    with pytest.raises(HTTPException) as exc_self_deact:
        update_user_role(
            ADMIN_USER["user_id"],
            UpdateRoleRequest(role="admin", is_active=False),
            current_user=ADMIN_USER,
        )
    assert exc_self_deact.value.status_code == 400

    with pytest.raises(HTTPException) as exc_self_demote:
        update_user_role(
            ADMIN_USER["user_id"],
            UpdateRoleRequest(role="analyst", is_active=True),
            current_user=ADMIN_USER,
        )
    assert exc_self_demote.value.status_code == 400


def test_ai_sql_endpoint_passes_user_role_to_guardrail():
    with pytest.raises(HTTPException) as exc:
        execute_guarded_sql(
            ReadonlySQLRequest(sql="SELECT delivery_id, revenue_inr FROM analytics.fact_deliveries"),
            current_user=ANALYST_BLR,
        )
    assert exc.value.status_code == 400
    assert "analyst" in exc.value.detail.lower()


def test_route_performance_and_zones_geojson_expose_otd_fields():
    captured_perf: list[tuple[str, Any]] = []
    sample_route = {
        "route_id": 7,
        "route_code": "RT-BOM-CORE-01",
        "route_name": "Mumbai Hub -> Lower Parel",
        "hub_city": "Mumbai",
        "route_category": "last_mile",
        "planned_distance_km": 18.0,
        "postgis_corridor_km": 7.8,
        "total_trips": 1719,
        "failed_trips": 41,
        "avg_actual_km": 18.86,
        "avg_detour_km": 0.86,
        "route_efficiency_pct": 95.72,
        "avg_delay_mins": 10.45,
        "overall_otd_pct": 84.45,
        "otd_pct": 84.45,
        "latest_month_otd_pct": 48.15,
    }
    perf_returns = iter([[sample_route], [{"delay_reason": "traffic_congestion", "count": 120, "avg_delay_mins": 14.2}]])

    def fake_perf_all(sql, params=None):
        captured_perf.append((sql, params))
        return next(perf_returns)

    with patch("backend.app.routers.routes.fetch_all", side_effect=fake_perf_all):
        res = route_performance(hub_city="Mumbai", period="18m", route_category=None, current_user=OPS_MUMBAI)

    assert "AS overall_otd_pct" in captured_perf[0][0]
    assert "AS otd_pct" in captured_perf[0][0]
    assert "AS latest_month_otd_pct" in captured_perf[0][0]
    assert res["routes"][0]["overall_otd_pct"] == 84.45
    assert res["routes"][0]["otd_pct"] == 84.45
    assert res["routes"][0]["latest_month_otd_pct"] == 48.15

    # Cross-hub access remains blocked for hub-scoped analyst
    with pytest.raises(HTTPException) as exc_hub:
        route_performance(hub_city="Mumbai", period="18m", route_category=None, current_user=ANALYST_BLR)
    assert exc_hub.value.status_code == 403

    # Zones GeoJSON exposes both latest_* and canonical total_deliveries / otd_pct
    captured_zones: list[tuple[str, Any]] = []
    zone_row = {
        "zone_id": 5,
        "zone_code": "BOM-CORE",
        "zone_name": "Lower Parel & BKC",
        "hub_city": "Mumbai",
        "region": "West",
        "zone_type": "urban_core",
        "base_congestion_idx": 1.95,
        "zone_area_sq_km": 111.87,
        "center_lat": 19.035,
        "center_lon": 72.855,
        "latest_deliveries": 1720,
        "total_deliveries": 1720,
        "delayed_deliveries": 261,
        "latest_otd_pct": 84.45,
        "otd_pct": 84.45,
        "avg_delay_mins": 10.44,
        "failed_deliveries": 41,
        "delayed_per_sq_km": 2.33,
        "top_delay_reasons": [{"delay_reason": "traffic_congestion", "count": 140, "avg_delay_mins": 16.5}],
        "geom_json": '{"type":"Polygon","coordinates":[[[72.8,19.0],[72.9,19.0],[72.9,19.1],[72.8,19.0]]]}',
    }
    with patch(
        "backend.app.routers.routes.fetch_all",
        side_effect=lambda s, p=None: captured_zones.append((s, p)) or [dict(zone_row)],
    ):
        zres = zones_geojson(hub_city="Mumbai", period="18m", current_user=OPS_MUMBAI)

    assert "AS total_deliveries" in captured_zones[0][0]
    assert "AS otd_pct" in captured_zones[0][0]
    assert "AS top_delay_reasons" in captured_zones[0][0]
    zprops = zres["features"][0]["properties"]
    assert zprops["otd_pct"] == 84.45
    assert zprops["latest_otd_pct"] == 84.45
    assert zprops["total_deliveries"] == 1720
    assert zprops["latest_deliveries"] == 1720
    assert zprops["top_delay_reasons"][0]["delay_reason"] == "traffic_congestion"


def test_slice2e_deliveries_summary_sorting_and_customer_search():
    captured: list[tuple[str, Any]] = []
    mock_summary = {
        "total_count": 200,
        "completed_deliveries": 180,
        "on_time_deliveries": 150,
        "delayed_deliveries": 30,
        "failed_deliveries": 15,
        "pending_deliveries": 5,
        "sla_breach_count": 45,
        "avg_delay_mins": 14.2,
    }
    mock_row = {
        "delivery_id": 42,
        "tracking_no": "FIQ-BOM-000042",
        "hub_city": "Mumbai",
        "customer_name": "Tata Motors Supply",
        "status": "completed",
        "is_on_time": False,
        "delay_minutes": 36.0,
        "revenue_inr": 2400.0,
        "direct_cost_inr": 1100.0,
        "penalty_cost_inr": 350.0,
    }

    with (
        patch(
            "backend.app.routers.deliveries.fetch_one",
            side_effect=lambda s, p=None: captured.append((s, p)) or dict(mock_summary),
        ),
        patch(
            "backend.app.routers.deliveries.fetch_all",
            side_effect=lambda s, p=None: captured.append((s, p)) or [dict(mock_row)],
        ),
    ):
        res = list_deliveries(
            hub_city=None,
            period="3m",
            search="Tata",
            sort_by="delay_minutes",
            sort_dir="desc",
            limit=25,
            offset=0,
            current_user=ANALYST_BLR,
        )

    assert res["sort_by"] == "delay_minutes"
    assert res["sort_dir"] == "desc"
    assert res["summary"]["total_deliveries"] == 200
    assert res["summary"]["completed_deliveries"] == 180
    assert res["summary"]["delayed_deliveries"] == 30
    assert res["summary"]["failed_deliveries"] == 15
    assert res["summary"]["sla_breach_count"] == 45
    assert res["summary"]["sla_breach_rate_pct"] == round(45 / 195 * 100.0, 2)
    assert "revenue_inr" not in res["deliveries"][0]
    assert "c.company_name ILIKE %s" in captured[1][0]
    assert "ORDER BY d.delay_minutes DESC" in captured[1][0]

    # Invalid sort column rejected cleanly with HTTP 400
    with pytest.raises(HTTPException) as exc_sort:
        list_deliveries(sort_by="revenue_inr; DROP TABLE ops.deliveries", current_user=ADMIN_USER)
    assert exc_sort.value.status_code == 400


def test_slice2e_driver_classification_and_detail_vehicles():
    ranked = [
        {
            "driver_id": 1,
            "full_name": "Asha Rao",
            "status": "active",
            "otd_pct": 94.5,
            "avg_delay_mins": 4.0,
            "total_deliveries": 300,
            "completed_deliveries": 295,
            "delayed_deliveries": 16,
            "failed_deliveries": 5,
            "performance_quartile": 1,
            "monthly_salary_inr": 40000.0,
        },
        {
            "driver_id": 2,
            "full_name": "Kiran Patel",
            "status": "active",
            "otd_pct": 89.5,
            "avg_delay_mins": 9.5,
            "total_deliveries": 250,
            "completed_deliveries": 244,
            "delayed_deliveries": 26,
            "failed_deliveries": 6,
            "performance_quartile": 2,
            "monthly_salary_inr": 34000.0,
        },
        {
            "driver_id": 3,
            "full_name": "Vikram Das",
            "status": "active",
            "otd_pct": 84.0,
            "avg_delay_mins": 18.2,
            "total_deliveries": 200,
            "completed_deliveries": 188,
            "delayed_deliveries": 30,
            "failed_deliveries": 12,
            "performance_quartile": 4,
            "monthly_salary_inr": 30000.0,
        },
    ]
    with patch("backend.app.routers.fleet.fetch_all", side_effect=[ranked, [], []]):
        res = driver_analytics(hub_city=None, period="18m", current_user=ANALYST_BLR)

    classes = {d["driver_id"]: d["performance_classification"] for d in res["drivers"]}
    assert classes == {1: "Top Performer", 2: "On Target", 3: "Requires Attention"}
    assert res["summary"]["total_drivers"] == 3
    assert res["summary"]["active_drivers"] == 3
    assert res["summary"]["attention_drivers_count"] == 1
    assert res["summary"]["top_performers_count"] == 1
    assert "monthly_salary_inr" not in res["drivers"][0]

    # Driver detail includes assigned_vehicles and failure_reasons while masking salary for analyst
    mock_driver = {"driver_id": 3, "full_name": "Vikram Das", "hub_city": "Bengaluru", "monthly_salary_inr": 30000.0}
    mock_summary = {"total_deliveries": 200, "completed_deliveries": 188, "failed_deliveries": 12, "otd_pct": 84.0}
    with (
        patch("backend.app.routers.fleet.fetch_one", side_effect=[dict(mock_driver), dict(mock_summary), {}]),
        patch(
            "backend.app.routers.fleet.fetch_all",
            side_effect=[
                [{"year_month": "2026-11", "otd_pct": 81.0}],
                [{"delay_reason": "traffic_congestion", "count": 14}],
                [{"vehicle_id": 9, "registration_no": "KA01AB1009", "trips_count": 88}],
                [{"failure_reason": "vehicle_breakdown", "count": 5}],
                [{"delivery_id": 100, "tracking_no": "FIQ-BLR-100", "revenue_inr": 900.0}],
            ],
        ),
    ):
        det = driver_detail(3, period="3m", current_user=ANALYST_BLR)

    assert det["summary"]["performance_classification"] == "Requires Attention"
    assert det["assigned_vehicles"][0]["registration_no"] == "KA01AB1009"
    assert det["failure_reasons"][0]["failure_reason"] == "vehicle_breakdown"
    assert "monthly_salary_inr" not in det["driver"]
    assert "revenue_inr" not in det["recent_deliveries"][0]


def test_slice2e_customer_sla_exposure_and_detail_quality_masking():
    custs = [
        {"customer_id": 1, "company_name": "Alpha Pharma", "hub_city": "Bengaluru", "total_deliveries": 200, "completed_deliveries": 190, "on_time_deliveries": 155, "delayed_deliveries": 35, "failed_deliveries": 10, "otd_pct": 81.58, "avg_delay_mins": 16.0, "revenue_inr": 250000.0, "penalty_cost_inr": 12000.0},
        {"customer_id": 2, "company_name": "Beta Retail", "hub_city": "Bengaluru", "total_deliveries": 200, "completed_deliveries": 195, "on_time_deliveries": 164, "delayed_deliveries": 31, "failed_deliveries": 5, "otd_pct": 84.1, "avg_delay_mins": 11.0, "revenue_inr": 210000.0, "penalty_cost_inr": 4000.0},
        {"customer_id": 3, "company_name": "Gamma Auto", "hub_city": "Bengaluru", "total_deliveries": 200, "completed_deliveries": 198, "on_time_deliveries": 182, "delayed_deliveries": 16, "failed_deliveries": 2, "otd_pct": 91.92, "avg_delay_mins": 6.0, "revenue_inr": 310000.0, "penalty_cost_inr": 1000.0},
    ]
    with patch("backend.app.routers.customers.fetch_all", side_effect=[[], [], custs]):
        res = customer_analytics(hub_city=None, period="6m", current_user=ANALYST_BLR)

    assert res["summary"]["at_risk_accounts_count"] == 1
    assert res["summary"]["sla_exposure_count"] == 2
    assert "total_revenue_inr" not in res["summary"]
    assert "penalty_cost_inr" not in res["customers"][0]

    # Customer detail returns failure_reasons and masks financial fields for analyst
    mock_profile = {"customer_id": 1, "company_name": "Alpha Pharma", "hub_city": "Bengaluru", "account_tier": "enterprise"}
    mock_summary = {
        "total_deliveries": 200,
        "completed_deliveries": 190,
        "delayed_deliveries": 35,
        "failed_deliveries": 10,
        "otd_pct": 81.58,
        "delivery_success_rate_pct": 95.0,
        "sla_breach_rate_pct": 22.5,
        "revenue_inr": 250000.0,
        "gross_margin_inr": 75000.0,
        "penalty_cost_inr": 12000.0,
    }
    with (
        patch("backend.app.routers.customers.fetch_one", side_effect=[dict(mock_profile), dict(mock_summary)]),
        patch(
            "backend.app.routers.customers.fetch_all",
            side_effect=[
                [{"year_month": "2026-11", "otd_pct": 79.0, "revenue_inr": 40000.0}],
                [{"delay_reason": "monsoon_weather", "count": 12}],
                [{"failure_reason": "customer_unavailable", "count": 4}],
                [{"delivery_id": 99, "tracking_no": "FIQ-BLR-099", "revenue_inr": 1200.0, "penalty_cost_inr": 150.0}],
            ],
        ),
    ):
        det = customer_detail(1, period="6m", current_user=ANALYST_BLR)

    assert det["summary"]["delivery_success_rate_pct"] == 95.0
    assert det["summary"]["sla_breach_rate_pct"] == 22.5
    assert det["failure_reasons"][0]["failure_reason"] == "customer_unavailable"
    for secret in ("revenue_inr", "gross_margin_inr", "penalty_cost_inr"):
        assert secret not in det["summary"]
    assert "revenue_inr" not in det["monthly_trend"][0]
    assert "penalty_cost_inr" not in det["recent_deliveries"][0]
