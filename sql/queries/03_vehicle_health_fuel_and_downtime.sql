-- ============================================================================
-- 03: Vehicle Health, Fuel Efficiency Anomalies & Recursive Calendar Downtime
-- Techniques: Correlated Subqueries, Recursive CTE, PERCENTILE_CONT, Multi-Fact Joins
-- ============================================================================

-- Q3.1: Correlated Subquery — Vehicles Whose Avg Fuel Cost/km Exceeds Their Vehicle-Class Peer Average by >12%
WITH vehicle_fuel AS (
    SELECT
        v.vehicle_id,
        v.registration_no,
        v.hub_city,
        v.vehicle_type,
        v.fuel_type,
        v.model_year,
        v.rated_km_per_unit,
        COUNT(f.fuel_record_id) AS refuels,
        ROUND(AVG(f.km_per_unit), 2) AS avg_km_per_unit,
        ROUND(AVG(f.cost_per_km_inr), 2) AS avg_cost_per_km_inr,
        ROUND(SUM(f.total_cost_inr), 2) AS total_fuel_spend_inr
    FROM ops.vehicles v
    JOIN ops.fuel_records f ON f.vehicle_id = v.vehicle_id
    GROUP BY v.vehicle_id, v.registration_no, v.hub_city, v.vehicle_type, v.fuel_type, v.model_year, v.rated_km_per_unit
)
SELECT
    vf.vehicle_id,
    vf.registration_no,
    vf.hub_city,
    vf.vehicle_type,
    vf.model_year,
    vf.rated_km_per_unit,
    vf.avg_km_per_unit,
    vf.avg_cost_per_km_inr,
    (
        SELECT ROUND(AVG(vf2.avg_cost_per_km_inr), 2)
        FROM vehicle_fuel vf2
        WHERE vf2.vehicle_type = vf.vehicle_type
          AND vf2.fuel_type = vf.fuel_type
    ) AS peer_class_avg_cost_per_km,
    vf.total_fuel_spend_inr
FROM vehicle_fuel vf
WHERE vf.avg_cost_per_km_inr > 1.12 * (
    SELECT AVG(vf2.avg_cost_per_km_inr)
    FROM vehicle_fuel vf2
    WHERE vf2.vehicle_type = vf.vehicle_type
      AND vf2.fuel_type = vf.fuel_type
)
ORDER BY vf.avg_cost_per_km_inr DESC;


-- Q3.2: Recursive CTE — Continuous 30-Day Calendar Spine for Zero-Gap Fleet Utilization & Downtime
WITH RECURSIVE date_spine(cal_date) AS (
    SELECT (SELECT MAX(order_date) - INTERVAL '29 days' FROM ops.deliveries)::DATE
    UNION ALL
    SELECT (cal_date + INTERVAL '1 day')::DATE
    FROM date_spine
    WHERE cal_date < (SELECT MAX(order_date) FROM ops.deliveries)
),
total_fleet AS (
    SELECT COUNT(*) AS fleet_size FROM ops.vehicles WHERE status <> 'retired'
),
daily_active AS (
    SELECT order_date, COUNT(DISTINCT vehicle_id) AS active_vehicles, COUNT(*) AS deliveries
    FROM ops.deliveries
    GROUP BY order_date
),
daily_down AS (
    SELECT service_date, COUNT(DISTINCT vehicle_id) AS vehicles_in_service, ROUND(SUM(downtime_hours), 2) AS downtime_hours
    FROM ops.maintenance_records
    GROUP BY service_date
)
SELECT
    ds.cal_date,
    tf.fleet_size,
    COALESCE(da.active_vehicles, 0) AS active_vehicles,
    ROUND(COALESCE(da.active_vehicles, 0)::NUMERIC / tf.fleet_size * 100.0, 2) AS fleet_utilization_pct,
    COALESCE(dd.vehicles_in_service, 0) AS vehicles_in_maintenance,
    COALESCE(dd.downtime_hours, 0) AS downtime_hours,
    COALESCE(da.deliveries, 0) AS deliveries
FROM date_spine ds
CROSS JOIN total_fleet tf
LEFT JOIN daily_active da ON da.order_date = ds.cal_date
LEFT JOIN daily_down dd ON dd.service_date = ds.cal_date
ORDER BY ds.cal_date DESC;


-- Q3.3: Maintenance Cost & Unplanned Downtime Leaderboard by Vehicle
SELECT
    v.vehicle_id,
    v.registration_no,
    v.hub_city,
    v.vehicle_type,
    v.model_year,
    v.odometer_km,
    COUNT(m.maintenance_id) AS total_service_events,
    COUNT(*) FILTER (WHERE m.maintenance_type = 'unplanned_repair') AS unplanned_breakdowns,
    ROUND(SUM(m.downtime_hours), 1) AS total_downtime_hrs,
    ROUND(SUM(m.repair_cost_inr), 2) AS total_repair_cost_inr,
    ROUND(
        SUM(m.repair_cost_inr) FILTER (WHERE m.maintenance_type = 'unplanned_repair')
        / NULLIF(SUM(m.repair_cost_inr), 0) * 100.0,
        2
    ) AS unplanned_cost_share_pct
FROM ops.vehicles v
JOIN ops.maintenance_records m ON m.vehicle_id = v.vehicle_id
GROUP BY v.vehicle_id, v.registration_no, v.hub_city, v.vehicle_type, v.model_year, v.odometer_km
ORDER BY unplanned_breakdowns DESC, total_downtime_hrs DESC
LIMIT 15;
