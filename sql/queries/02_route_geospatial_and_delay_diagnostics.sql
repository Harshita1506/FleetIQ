-- ============================================================================
-- 02: Route Efficiency, PostGIS Geospatial Hotspots & Event Bottlenecks
-- Techniques: PostGIS (ST_Length, ST_Contains, ST_Distance), DENSE_RANK(), LEAD()
-- ============================================================================

-- Q2.1: Route Efficiency Comparison (Planned vs Actual Distance, Geodesic Path Length & Delay Rank)
WITH route_perf AS (
    SELECT
        r.route_id,
        r.route_code,
        r.route_name,
        r.hub_city,
        r.route_category,
        ROUND((ST_Length(r.path_geom::geography) / 1000.0)::NUMERIC, 2) AS postgis_corridor_km,
        r.planned_distance_km,
        COUNT(d.delivery_id) AS total_trips,
        ROUND(AVG(d.actual_distance_km), 2) AS avg_actual_km,
        ROUND(AVG(d.actual_distance_km - d.planned_distance_km), 2) AS avg_detour_km,
        ROUND(AVG(d.planned_distance_km / NULLIF(d.actual_distance_km, 0) * 100.0), 2) AS route_efficiency_pct,
        ROUND(AVG(d.delay_minutes), 2) AS avg_delay_mins,
        ROUND(AVG(CASE WHEN d.status = 'completed' THEN (d.is_on_time::int) * 100.0 END), 2) AS otd_pct
    FROM ops.routes r
    JOIN ops.deliveries d ON d.route_id = r.route_id
    WHERE d.status <> 'pending'
    GROUP BY r.route_id, r.route_code, r.route_name, r.hub_city, r.route_category, r.path_geom, r.planned_distance_km
)
SELECT
    *,
    DENSE_RANK() OVER (ORDER BY avg_delay_mins DESC) AS worst_delay_rank,
    DENSE_RANK() OVER (PARTITION BY hub_city ORDER BY route_efficiency_pct ASC) AS hub_inefficiency_rank
FROM route_perf
ORDER BY worst_delay_rank
LIMIT 15;


-- Q2.2: PostGIS Spatial Zone Hotspot Analysis (Latest Month Delay Concentration & Area Density)
WITH latest_month AS (
    SELECT MAX(DATE_TRUNC('month', order_date))::DATE AS m_start FROM ops.deliveries
)
SELECT
    z.zone_code,
    z.zone_name,
    z.hub_city,
    z.zone_type,
    ROUND((ST_Area(z.boundary_geom::geography) / 1000000.0)::NUMERIC, 2) AS zone_area_sq_km,
    COUNT(d.delivery_id) AS deliveries,
    COUNT(*) FILTER (WHERE d.is_on_time IS FALSE) AS delayed_or_failed,
    ROUND(
        COUNT(*) FILTER (WHERE d.is_on_time IS TRUE)::NUMERIC
        / NULLIF(COUNT(*) FILTER (WHERE d.status = 'completed'), 0) * 100.0,
        2
    ) AS otd_pct,
    ROUND(AVG(d.delay_minutes), 2) AS avg_delay_mins,
    ROUND(
        (COUNT(*) FILTER (WHERE d.is_on_time IS FALSE))::NUMERIC
        / NULLIF((ST_Area(z.boundary_geom::geography) / 1000000.0)::NUMERIC, 0),
        2
    ) AS delayed_per_sq_km,
    MODE() WITHIN GROUP (ORDER BY d.delay_reason) FILTER (WHERE d.delay_reason IS NOT NULL) AS top_delay_driver
FROM ops.zones z
JOIN ops.deliveries d ON d.destination_zone_id = z.zone_id
CROSS JOIN latest_month lm
WHERE DATE_TRUNC('month', d.order_date)::DATE = lm.m_start
GROUP BY z.zone_id, z.zone_code, z.zone_name, z.hub_city, z.zone_type, z.boundary_geom
ORDER BY otd_pct ASC, avg_delay_mins DESC;


-- Q2.3: Delivery Lifecycle Event Transition Latency (LEAD Window Over Timestamps)
WITH event_transitions AS (
    SELECT
        e.delivery_id,
        e.event_type AS from_stage,
        LEAD(e.event_type) OVER (PARTITION BY e.delivery_id ORDER BY e.event_timestamp, e.event_id) AS to_stage,
        EXTRACT(
            EPOCH FROM (
                LEAD(e.event_timestamp) OVER (PARTITION BY e.delivery_id ORDER BY e.event_timestamp, e.event_id)
                - e.event_timestamp
            )
        ) / 60.0 AS stage_duration_mins,
        e.delay_delta_mins
    FROM ops.delivery_events e
)
SELECT
    from_stage || ' -> ' || to_stage AS lifecycle_transition,
    COUNT(*) AS transition_count,
    ROUND(AVG(stage_duration_mins)::NUMERIC, 2) AS avg_stage_mins,
    ROUND(PERCENTILE_CONT(0.90) WITHIN GROUP (ORDER BY stage_duration_mins)::NUMERIC, 2) AS p90_stage_mins,
    ROUND(AVG(delay_delta_mins)::NUMERIC, 2) AS avg_recorded_delay_delta
FROM event_transitions
WHERE to_stage IS NOT NULL
GROUP BY from_stage, to_stage
ORDER BY avg_stage_mins DESC;
