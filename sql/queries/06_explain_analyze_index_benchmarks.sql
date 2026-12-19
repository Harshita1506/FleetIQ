-- ============================================================================
-- 06: Query Optimization & EXPLAIN (ANALYZE, BUFFERS) Index Benchmarks
-- Demonstrates B-Tree Composite, Partial Index, and PostGIS GiST Spatial Index
-- ============================================================================

-- Benchmark 1: Partial Index on Delayed/Failed Deliveries (idx_deliveries_delayed_partial)
EXPLAIN (ANALYZE, BUFFERS)
SELECT
    destination_zone_id,
    delay_reason,
    COUNT(*) AS delayed_count,
    ROUND(AVG(delay_minutes), 2) AS avg_delay
FROM ops.deliveries
WHERE order_date >= DATE '2026-11-01'
  AND (is_on_time IS FALSE OR status = 'failed')
GROUP BY destination_zone_id, delay_reason
ORDER BY delayed_count DESC;

-- Benchmark 2: Composite Index on Delivery Events (idx_delivery_events_delivery_ts)
EXPLAIN (ANALYZE, BUFFERS)
SELECT event_type, event_timestamp, delay_delta_mins
FROM ops.delivery_events
WHERE delivery_id BETWEEN 45000 AND 45200
ORDER BY delivery_id, event_timestamp;

-- Benchmark 3: PostGIS GiST Spatial Index (idx_zones_boundary_gist & idx_locations_geog_gist)
EXPLAIN (ANALYZE, BUFFERS)
SELECT
    z.zone_code,
    COUNT(l.location_id) AS locations_within_5km
FROM ops.zones z
JOIN ops.locations l
  ON ST_DWithin(z.centroid_geog, l.geog, 5000)
WHERE z.hub_city = 'Mumbai'
GROUP BY z.zone_code;
