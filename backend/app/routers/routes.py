"""Module B: Route & Delivery Intelligence + Live PostGIS GeoJSON & Map Layers API."""

from __future__ import annotations

import json
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, status

from backend.app.core.db import fetch_all, fetch_one
from backend.app.core.filters import (
    build_period_clause,
    normalize_optional_bool,
    normalize_optional_int,
    normalize_optional_str,
)
from backend.app.core.security import get_current_user, resolve_hub_scope

router = APIRouter(prefix="/api/routes", tags=["Module B: Route & Geospatial Intelligence"])

_VALID_ROUTE_CATEGORIES = {"last_mile", "inter_zone", "express_corridor", "industrial_linehaul"}


def _to_float_props(row: dict[str, Any]) -> dict[str, Any]:
    return {k: (float(v) if hasattr(v, "as_tuple") else v) for k, v in row.items()}


@router.get("/performance")
def route_performance(
    hub_city: str | None = Query(default=None),
    period: str | None = Query(default=None),
    route_category: str | None = Query(default=None),
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    effective_hub = resolve_hub_scope(current_user, hub_city)
    cat_val = normalize_optional_str(route_category)
    if cat_val is not None:
        cat_val = cat_val.lower()
        if cat_val not in _VALID_ROUTE_CATEGORIES:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Invalid route_category '{cat_val}'. Supported: {', '.join(sorted(_VALID_ROUTE_CATEGORIES))}.",
            )

    effective_period, period_sql, period_params = build_period_clause(
        period, "fd.order_date", default="18m"
    )

    clauses = ["fd.status <> 'pending'"]
    params: list[Any] = []
    if effective_hub:
        clauses.append("r.hub_city = %s")
        params.append(effective_hub)
    if cat_val:
        clauses.append("r.route_category = %s")
        params.append(cat_val)
    if period_sql:
        clauses.append(period_sql)
        params.extend(period_params)
    where = f"WHERE {' AND '.join(clauses)}"

    routes = fetch_all(
        f"""
        WITH latest AS (SELECT MAX(year_month) AS ym FROM analytics.dim_date)
        SELECT
            r.route_id,
            r.route_code,
            r.route_name,
            r.hub_city,
            r.route_category,
            r.planned_distance_km,
            ROUND((ST_Length(r.path_geom::geography) / 1000.0)::NUMERIC, 2) AS postgis_corridor_km,
            COUNT(fd.delivery_id) AS total_trips,
            SUM(fd.is_failed) AS failed_trips,
            ROUND(AVG(fd.actual_distance_km), 2) AS avg_actual_km,
            ROUND(AVG(fd.distance_variance_km), 2) AS avg_detour_km,
            ROUND(AVG(fd.distance_efficiency_pct), 2) AS route_efficiency_pct,
            ROUND(AVG(fd.delay_minutes), 2) AS avg_delay_mins,
            ROUND(AVG(CASE WHEN fd.is_completed = 1 THEN fd.is_on_time * 100.0 END), 2) AS overall_otd_pct,
            ROUND(AVG(CASE WHEN fd.is_completed = 1 THEN fd.is_on_time * 100.0 END), 2) AS otd_pct,
            ROUND(AVG(CASE WHEN dd.year_month = l.ym AND fd.is_completed = 1 THEN fd.is_on_time * 100.0 END), 2) AS latest_month_otd_pct
        FROM ops.routes r
        JOIN analytics.fact_deliveries fd ON fd.route_id = r.route_id
        JOIN analytics.dim_date dd ON dd.date_key = fd.date_key
        CROSS JOIN latest l
        {where}
        GROUP BY r.route_id, r.route_code, r.route_name, r.hub_city, r.route_category, r.planned_distance_km, r.path_geom
        ORDER BY latest_month_otd_pct ASC NULLS LAST, avg_delay_mins DESC;
        """,
        tuple(params) if params else None,
    )

    dr_clauses = ["fd.delay_reason IS NOT NULL"]
    dr_params: list[Any] = []
    if effective_hub:
        dr_clauses.append("r.hub_city = %s")
        dr_params.append(effective_hub)
    if cat_val:
        dr_clauses.append("r.route_category = %s")
        dr_params.append(cat_val)
    if period_sql:
        dr_clauses.append(period_sql)
        dr_params.extend(period_params)
    dr_where = f"WHERE {' AND '.join(dr_clauses)}"

    delay_reasons = fetch_all(
        f"""
        SELECT
            COALESCE(fd.delay_reason, 'none') AS delay_reason,
            COUNT(*) AS count,
            ROUND(AVG(fd.delay_minutes), 2) AS avg_delay_mins
        FROM analytics.fact_deliveries fd
        JOIN ops.routes r ON r.route_id = fd.route_id
        {dr_where}
        GROUP BY 1
        ORDER BY count DESC;
        """,
        tuple(dr_params) if dr_params else None,
    )

    return {"period": effective_period, "routes": routes, "delay_reasons": delay_reasons}


@router.get("/zones-geojson")
def zones_geojson(
    hub_city: str | None = Query(default=None),
    period: str | None = Query(default=None),
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Returns a real PostGIS GeoJSON FeatureCollection of India zones with KPIs and delay density."""
    effective_hub = resolve_hub_scope(current_user, hub_city)
    # Preserve default latest-month KPI window when `period` is omitted
    effective_period, period_sql, period_params = build_period_clause(
        period, "fd.order_date", default="1m"
    )

    fd_clauses: list[str] = []
    fd_params: list[Any] = []
    if period_sql:
        fd_clauses.append(period_sql)
        fd_params.extend(period_params)
    if effective_hub:
        fd_clauses.append("fd.hub_city = %s")
        fd_params.append(effective_hub)
    fd_where = f"WHERE {' AND '.join(fd_clauses)}" if fd_clauses else ""

    z_where = "WHERE z.hub_city = %s" if effective_hub else ""
    all_params = fd_params + ([effective_hub] if effective_hub else [])

    rows = fetch_all(
        f"""
        WITH filtered_fd AS (
            SELECT
                fd.zone_id,
                fd.is_completed,
                fd.is_on_time,
                fd.delay_minutes,
                fd.is_failed,
                fd.delay_reason
            FROM analytics.fact_deliveries fd
            {fd_where}
        ),
        zone_kpis AS (
            SELECT
                fd.zone_id,
                COUNT(*) AS deliveries,
                COUNT(*) FILTER (WHERE fd.is_completed = 1 AND fd.is_on_time = 0) AS delayed_deliveries,
                ROUND(AVG(CASE WHEN fd.is_completed = 1 THEN fd.is_on_time * 100.0 END), 2) AS latest_otd_pct,
                ROUND(AVG(fd.delay_minutes), 2) AS avg_delay_mins,
                SUM(fd.is_failed) AS failed_deliveries
            FROM filtered_fd fd
            GROUP BY fd.zone_id
        ),
        zone_reasons AS (
            SELECT
                zone_id,
                json_agg(
                    json_build_object(
                        'delay_reason', delay_reason,
                        'count', reason_count,
                        'avg_delay_mins', reason_avg_delay
                    )
                    ORDER BY reason_count DESC
                ) AS top_delay_reasons
            FROM (
                SELECT
                    fd.zone_id,
                    fd.delay_reason,
                    COUNT(*) AS reason_count,
                    ROUND(AVG(fd.delay_minutes), 2) AS reason_avg_delay,
                    ROW_NUMBER() OVER (PARTITION BY fd.zone_id ORDER BY COUNT(*) DESC) AS rn
                FROM filtered_fd fd
                WHERE fd.delay_reason IS NOT NULL
                GROUP BY fd.zone_id, fd.delay_reason
            ) ranked
            WHERE rn <= 3
            GROUP BY zone_id
        )
        SELECT
            z.zone_id,
            z.zone_code,
            z.zone_name,
            z.hub_city,
            z.region,
            z.zone_type,
            z.base_congestion_idx,
            ROUND((ST_Area(z.boundary_geom::geography) / 1000000.0)::NUMERIC, 2) AS zone_area_sq_km,
            ST_Y(z.centroid_geog::geometry) AS center_lat,
            ST_X(z.centroid_geog::geometry) AS center_lon,
            ST_AsGeoJSON(z.boundary_geom) AS geom_json,
            COALESCE(k.deliveries, 0) AS latest_deliveries,
            COALESCE(k.deliveries, 0) AS total_deliveries,
            COALESCE(k.delayed_deliveries, 0) AS delayed_deliveries,
            COALESCE(k.latest_otd_pct, 0) AS latest_otd_pct,
            COALESCE(k.latest_otd_pct, 0) AS otd_pct,
            COALESCE(k.avg_delay_mins, 0) AS avg_delay_mins,
            COALESCE(k.failed_deliveries, 0) AS failed_deliveries,
            COALESCE(zr.top_delay_reasons, '[]'::json) AS top_delay_reasons,
            ROUND(
                COALESCE(k.delayed_deliveries, 0)::NUMERIC
                / NULLIF((ST_Area(z.boundary_geom::geography) / 1000000.0)::NUMERIC, 0),
                2
            ) AS delayed_per_sq_km
        FROM ops.zones z
        LEFT JOIN zone_kpis k ON k.zone_id = z.zone_id
        LEFT JOIN zone_reasons zr ON zr.zone_id = z.zone_id
        {z_where}
        ORDER BY z.hub_city, z.zone_code;
        """,
        tuple(all_params) if all_params else None,
    )

    features = []
    for r in rows:
        geom = json.loads(r.pop("geom_json"))
        features.append({"type": "Feature", "geometry": geom, "properties": _to_float_props(r)})

    return {"type": "FeatureCollection", "period": effective_period, "features": features}


@router.get("/corridors-geojson")
def corridors_geojson(
    hub_city: str | None = Query(default=None),
    period: str | None = Query(default=None),
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Returns a PostGIS GeoJSON FeatureCollection of planned delivery corridors enriched with KPIs."""
    effective_hub = resolve_hub_scope(current_user, hub_city)
    effective_period, period_sql, period_params = build_period_clause(
        period, "fd.order_date", default="18m"
    )

    fd_clauses = ["fd.status <> 'pending'"]
    fd_params: list[Any] = []
    if effective_hub:
        fd_clauses.append("fd.hub_city = %s")
        fd_params.append(effective_hub)
    if period_sql:
        fd_clauses.append(period_sql)
        fd_params.extend(period_params)
    fd_where = f"WHERE {' AND '.join(fd_clauses)}"

    r_where = "WHERE r.hub_city = %s" if effective_hub else ""
    all_params = fd_params + ([effective_hub] if effective_hub else [])

    rows = fetch_all(
        f"""
        WITH latest AS (SELECT MAX(year_month) AS ym FROM analytics.dim_date),
        route_kpis AS (
            SELECT
                fd.route_id,
                COUNT(*) AS total_trips,
                SUM(fd.is_failed) AS failed_trips,
                ROUND(AVG(CASE WHEN fd.is_completed = 1 THEN fd.is_on_time * 100.0 END), 2) AS otd_pct,
                ROUND(AVG(CASE WHEN dd.year_month = l.ym AND fd.is_completed = 1 THEN fd.is_on_time * 100.0 END), 2) AS latest_month_otd_pct,
                ROUND(AVG(fd.delay_minutes), 2) AS avg_delay_mins,
                ROUND(AVG(fd.distance_efficiency_pct), 2) AS route_efficiency_pct,
                ROUND(AVG(fd.actual_distance_km), 2) AS avg_actual_km
            FROM analytics.fact_deliveries fd
            JOIN analytics.dim_date dd ON dd.date_key = fd.date_key
            CROSS JOIN latest l
            {fd_where}
            GROUP BY fd.route_id
        )
        SELECT
            r.route_id,
            r.route_code,
            r.route_name,
            r.hub_city,
            r.route_category,
            r.planned_distance_km,
            r.planned_duration_mins,
            ROUND((ST_Length(r.path_geom::geography) / 1000.0)::NUMERIC, 2) AS postgis_corridor_km,
            COALESCE(k.total_trips, 0) AS total_trips,
            COALESCE(k.failed_trips, 0) AS failed_trips,
            COALESCE(k.otd_pct, 0) AS otd_pct,
            COALESCE(k.latest_month_otd_pct, k.otd_pct, 0) AS latest_month_otd_pct,
            COALESCE(k.avg_delay_mins, 0) AS avg_delay_mins,
            COALESCE(k.route_efficiency_pct, 100) AS route_efficiency_pct,
            COALESCE(k.avg_actual_km, r.planned_distance_km) AS avg_actual_km,
            ST_AsGeoJSON(r.path_geom) AS geom_json
        FROM ops.routes r
        LEFT JOIN route_kpis k ON k.route_id = r.route_id
        {r_where}
        ORDER BY r.route_id;
        """,
        tuple(all_params) if all_params else None,
    )
    features = []
    for r in rows:
        geom = json.loads(r.pop("geom_json"))
        features.append({"type": "Feature", "geometry": geom, "properties": _to_float_props(r)})
    return {"type": "FeatureCollection", "period": effective_period, "features": features}


@router.get("/map-layers")
def route_map_layers(
    hub_city: str | None = Query(default=None),
    period: str | None = Query(default="1m"),
    route_id: int | None = Query(default=None),
    include_customer_sites: bool = Query(default=True),
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Spatial GeoJSON layers: hub/warehouse/customer locations, route stop waypoints & event hotspots."""
    effective_hub = resolve_hub_scope(current_user, hub_city)
    route_id_val = normalize_optional_int(route_id, None)
    include_cust_val = normalize_optional_bool(include_customer_sites, True)
    effective_period, period_sql, period_params = build_period_clause(
        period, "d.order_date", default="1m"
    )

    # 1. Operational facility locations (hub, warehouse, customer_site)
    loc_types = ("hub", "warehouse", "customer_site") if include_cust_val else ("hub", "warehouse")
    loc_clauses = ["l.location_type = ANY(%s)"]
    loc_params: list[Any] = [list(loc_types)]
    if effective_hub:
        loc_clauses.append("z.hub_city = %s")
        loc_params.append(effective_hub)

    loc_rows = fetch_all(
        f"""
        SELECT
            l.location_id,
            l.location_code,
            l.location_name,
            l.location_type,
            l.city,
            l.state,
            l.pincode,
            l.latitude,
            l.longitude,
            z.zone_id,
            z.zone_code,
            z.zone_name,
            z.hub_city,
            ST_AsGeoJSON(l.geog::geometry) AS geom_json
        FROM ops.locations l
        JOIN ops.zones z ON z.zone_id = l.zone_id
        WHERE {' AND '.join(loc_clauses)}
        ORDER BY
            CASE l.location_type WHEN 'hub' THEN 1 WHEN 'warehouse' THEN 2 ELSE 3 END,
            l.location_id;
        """,
        tuple(loc_params),
    )
    location_features = []
    for r in loc_rows:
        geom = json.loads(r.pop("geom_json"))
        location_features.append({"type": "Feature", "geometry": geom, "properties": _to_float_props(r)})

    # 2. Route stop waypoints
    stop_clauses: list[str] = []
    stop_params: list[Any] = []
    if effective_hub:
        stop_clauses.append("r.hub_city = %s")
        stop_params.append(effective_hub)
    if route_id_val is not None:
        stop_clauses.append("rs.route_id = %s")
        stop_params.append(route_id_val)
    stop_where = f"WHERE {' AND '.join(stop_clauses)}" if stop_clauses else ""

    stop_rows = fetch_all(
        f"""
        SELECT
            rs.route_stop_id,
            rs.route_id,
            r.route_code,
            r.route_name,
            r.hub_city,
            rs.stop_sequence,
            rs.planned_offset_mins,
            rs.planned_dwell_mins,
            l.location_id,
            l.location_code,
            l.location_name,
            l.location_type,
            l.latitude,
            l.longitude,
            ST_AsGeoJSON(l.geog::geometry) AS geom_json
        FROM ops.route_stops rs
        JOIN ops.routes r ON r.route_id = rs.route_id
        JOIN ops.locations l ON l.location_id = rs.location_id
        {stop_where}
        ORDER BY rs.route_id, rs.stop_sequence;
        """,
        tuple(stop_params) if stop_params else None,
    )
    stop_features = []
    for r in stop_rows:
        geom = json.loads(r.pop("geom_json"))
        stop_features.append({"type": "Feature", "geometry": geom, "properties": _to_float_props(r)})

    # 3. Aggregated delay & breakdown hotspots from ops.delivery_events
    hs_clauses = [
        "e.event_type IN ('traffic_hold', 'breakdown_alert', 'failed')",
        "e.event_geog IS NOT NULL",
    ]
    hs_params: list[Any] = []
    if effective_hub:
        hs_clauses.append("z.hub_city = %s")
        hs_params.append(effective_hub)
    if route_id_val is not None:
        hs_clauses.append("d.route_id = %s")
        hs_params.append(route_id_val)
    if period_sql:
        hs_clauses.append(period_sql)
        hs_params.extend(period_params)

    hotspot_rows = fetch_all(
        f"""
        SELECT
            z.hub_city,
            z.zone_code,
            z.zone_name,
            ROUND(AVG(ST_Y(e.event_geog::geometry))::NUMERIC, 5) AS latitude,
            ROUND(AVG(ST_X(e.event_geog::geometry))::NUMERIC, 5) AS longitude,
            COUNT(*) AS incident_count,
            COUNT(*) FILTER (WHERE e.event_type = 'traffic_hold') AS traffic_holds,
            COUNT(*) FILTER (WHERE e.event_type = 'breakdown_alert') AS breakdown_alerts,
            COUNT(*) FILTER (WHERE e.event_type = 'failed') AS failed_events,
            ROUND(AVG(e.delay_delta_mins)::NUMERIC, 2) AS avg_delay_delta_mins,
            ROUND(PERCENTILE_CONT(0.90) WITHIN GROUP (ORDER BY e.delay_delta_mins)::NUMERIC, 2) AS p90_delay_delta_mins,
            MODE() WITHIN GROUP (ORDER BY e.event_type) AS dominant_event_type
        FROM ops.delivery_events e
        JOIN ops.deliveries d ON d.delivery_id = e.delivery_id
        JOIN ops.zones z ON z.zone_id = d.destination_zone_id
        WHERE {' AND '.join(hs_clauses)}
        GROUP BY z.hub_city, z.zone_code, z.zone_name, ST_SnapToGrid(e.event_geog::geometry, 0.015)
        ORDER BY incident_count DESC
        LIMIT 150;
        """,
        tuple(hs_params) if hs_params else None,
    )
    hotspot_features = []
    for r in hotspot_rows:
        props = _to_float_props(r)
        hotspot_features.append(
            {
                "type": "Feature",
                "geometry": {
                    "type": "Point",
                    "coordinates": [props["longitude"], props["latitude"]],
                },
                "properties": props,
            }
        )

    return {
        "period": effective_period,
        "hub_city": effective_hub,
        "locations": {"type": "FeatureCollection", "features": location_features},
        "route_stops": {"type": "FeatureCollection", "features": stop_features},
        "hotspots": {"type": "FeatureCollection", "features": hotspot_features},
    }


@router.get("/event-bottlenecks")
def event_bottlenecks(
    hub_city: str | None = Query(default=None),
    period: str | None = Query(default=None),
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    effective_hub = resolve_hub_scope(current_user, hub_city)
    effective_period, period_sql, period_params = build_period_clause(
        period, "d.order_date", default="18m"
    )

    needs_delivery_join = bool(effective_hub or period_sql)
    clauses: list[str] = []
    params: list[Any] = []
    if effective_hub:
        clauses.append("r.hub_city = %s")
        params.append(effective_hub)
    if period_sql:
        clauses.append(period_sql)
        params.extend(period_params)

    hub_join = (
        f"""
        JOIN ops.deliveries d ON d.delivery_id = e.delivery_id
        JOIN ops.routes r ON r.route_id = d.route_id
        WHERE {' AND '.join(clauses)}
        """
        if needs_delivery_join
        else ""
    )

    rows = fetch_all(
        f"""
        WITH tr AS (
            SELECT
                e.event_type AS from_stage,
                LEAD(e.event_type) OVER (PARTITION BY e.delivery_id ORDER BY e.event_timestamp, e.event_id) AS to_stage,
                EXTRACT(
                    EPOCH FROM (
                        LEAD(e.event_timestamp) OVER (PARTITION BY e.delivery_id ORDER BY e.event_timestamp, e.event_id)
                        - e.event_timestamp
                    )
                ) / 60.0 AS stage_mins
            FROM ops.delivery_events e
            {hub_join}
        )
        SELECT
            from_stage || ' -> ' || to_stage AS transition,
            COUNT(*) AS count,
            ROUND(AVG(stage_mins)::NUMERIC, 2) AS avg_mins,
            ROUND(PERCENTILE_CONT(0.90) WITHIN GROUP (ORDER BY stage_mins)::NUMERIC, 2) AS p90_mins
        FROM tr
        WHERE to_stage IS NOT NULL
        GROUP BY from_stage, to_stage
        ORDER BY avg_mins DESC;
        """,
        tuple(params) if params else None,
    )
    return {"period": effective_period, "transitions": rows}


@router.get("/{route_id}/detail")
def route_detail(
    route_id: int,
    period: str | None = Query(default=None),
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Single route detail with ordered stops, monthly performance, delay reasons & vehicles."""
    route = fetch_one(
        """
        SELECT
            r.route_id,
            r.route_code,
            r.route_name,
            r.hub_city,
            r.route_category,
            r.planned_distance_km,
            r.planned_duration_mins,
            r.toll_cost_inr,
            ROUND((ST_Length(r.path_geom::geography) / 1000.0)::NUMERIC, 2) AS postgis_corridor_km,
            ST_AsGeoJSON(r.path_geom) AS geom_json,
            ol.location_code AS origin_location_code,
            ol.location_name AS origin_location_name,
            ol.latitude AS origin_lat,
            ol.longitude AS origin_lon,
            z.zone_id AS destination_zone_id,
            z.zone_code AS destination_zone_code,
            z.zone_name AS destination_zone_name,
            z.zone_type AS destination_zone_type
        FROM ops.routes r
        JOIN ops.locations ol ON ol.location_id = r.origin_location_id
        JOIN ops.zones z ON z.zone_id = r.destination_zone_id
        WHERE r.route_id = %s;
        """,
        (route_id,),
    )
    if not route:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Route not found.")

    resolve_hub_scope(current_user, route["hub_city"])
    geom_raw = route.pop("geom_json", None)
    route["geometry"] = json.loads(geom_raw) if geom_raw else None

    effective_period, period_sql, period_params = build_period_clause(
        period, "fd.order_date", default="18m"
    )
    fd_where = f"WHERE fd.route_id = %s AND fd.status <> 'pending' {'AND ' + period_sql if period_sql else ''}"
    fd_params: tuple[Any, ...] = tuple([route_id] + period_params)

    stops = fetch_all(
        """
        SELECT
            rs.route_stop_id,
            rs.stop_sequence,
            rs.planned_offset_mins,
            rs.planned_dwell_mins,
            l.location_id,
            l.location_code,
            l.location_name,
            l.location_type,
            l.city,
            l.pincode,
            l.latitude,
            l.longitude
        FROM ops.route_stops rs
        JOIN ops.locations l ON l.location_id = rs.location_id
        WHERE rs.route_id = %s
        ORDER BY rs.stop_sequence ASC;
        """,
        (route_id,),
    )

    monthly_performance = fetch_all(
        f"""
        SELECT
            dd.year_month,
            COUNT(*) AS total_trips,
            SUM(fd.is_completed) AS completed_trips,
            COUNT(*) FILTER (WHERE fd.is_completed = 1 AND fd.is_on_time = 0) AS delayed_trips,
            SUM(fd.is_failed) AS failed_trips,
            ROUND(AVG(CASE WHEN fd.is_completed = 1 THEN fd.is_on_time * 100.0 END), 2) AS otd_pct,
            ROUND(AVG(fd.delay_minutes), 2) AS avg_delay_mins,
            ROUND(AVG(fd.actual_distance_km), 2) AS avg_actual_km,
            ROUND(AVG(fd.distance_efficiency_pct), 2) AS route_efficiency_pct,
            ROUND(AVG(fd.distance_variance_km), 2) AS avg_detour_km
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

    vehicles = fetch_all(
        f"""
        WITH vr AS (
            SELECT DISTINCT ON (vehicle_id)
                vehicle_id, risk_probability, risk_tier
            FROM ml.maintenance_risk
            ORDER BY vehicle_id, as_of_date DESC
        )
        SELECT
            v.vehicle_id,
            v.registration_no,
            v.vehicle_type,
            v.fuel_type,
            v.make_model,
            v.status,
            COUNT(fd.delivery_id) AS trips_on_route,
            ROUND(AVG(CASE WHEN fd.is_completed = 1 THEN fd.is_on_time * 100.0 END), 2) AS otd_pct,
            ROUND(AVG(fd.delay_minutes), 2) AS avg_delay_mins,
            COALESCE(vr.risk_probability, 0) AS risk_probability,
            COALESCE(vr.risk_tier, 'LOW') AS risk_tier
        FROM analytics.fact_deliveries fd
        JOIN ops.vehicles v ON v.vehicle_id = fd.vehicle_id
        LEFT JOIN vr ON vr.vehicle_id = v.vehicle_id
        {fd_where}
        GROUP BY v.vehicle_id, v.registration_no, v.vehicle_type, v.fuel_type,
                 v.make_model, v.status, vr.risk_probability, vr.risk_tier
        ORDER BY trips_on_route DESC, otd_pct ASC
        LIMIT 15;
        """,
        fd_params,
    )

    return {
        "period": effective_period,
        "route": route,
        "stops": stops,
        "monthly_performance": monthly_performance,
        "delay_reasons": delay_reasons,
        "vehicles": vehicles,
    }
