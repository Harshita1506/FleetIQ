-- ============================================================================
-- 04: Driver Performance Rankings, Top-N / Bottom-N & Tenure Cohort Analysis
-- Techniques: ROW_NUMBER(), RANK(), DENSE_RANK(), NTILE(4), Cohort Bucketing
-- ============================================================================

-- Q4.1: Top-3 & Bottom-3 Drivers Per Hub by Composite OTD & Productivity Scorecard
WITH driver_stats AS (
    SELECT
        dr.driver_id,
        dr.employee_code,
        dr.full_name,
        dr.hub_city,
        dr.license_tier,
        dr.experience_years,
        dr.safety_rating,
        COUNT(fd.delivery_id) AS total_deliveries,
        COUNT(DISTINCT fd.order_date) AS active_days,
        ROUND(COUNT(fd.delivery_id)::NUMERIC / NULLIF(COUNT(DISTINCT fd.order_date), 0), 2) AS deliveries_per_day,
        ROUND(AVG(CASE WHEN fd.is_completed = 1 THEN fd.is_on_time * 100.0 END), 2) AS otd_pct,
        ROUND(AVG(fd.delay_minutes), 2) AS avg_delay_mins,
        ROUND(SUM(fd.revenue_inr), 2) AS total_revenue_inr
    FROM analytics.dim_driver dr
    JOIN analytics.fact_deliveries fd ON fd.driver_id = dr.driver_id
    GROUP BY dr.driver_id, dr.employee_code, dr.full_name, dr.hub_city, dr.license_tier, dr.experience_years, dr.safety_rating
    HAVING COUNT(fd.delivery_id) >= 50
),
ranked_drivers AS (
    SELECT
        *,
        ROW_NUMBER() OVER (PARTITION BY hub_city ORDER BY otd_pct DESC, avg_delay_mins ASC) AS top_rn,
        ROW_NUMBER() OVER (PARTITION BY hub_city ORDER BY otd_pct ASC, avg_delay_mins DESC) AS bottom_rn,
        RANK() OVER (ORDER BY otd_pct DESC) AS fleet_otd_rank,
        NTILE(4) OVER (ORDER BY otd_pct DESC) AS performance_quartile
    FROM driver_stats
)
SELECT
    hub_city,
    CASE WHEN top_rn <= 3 THEN 'TOP_3' ELSE 'BOTTOM_3' END AS tier_group,
    employee_code,
    full_name,
    experience_years,
    safety_rating,
    total_deliveries,
    deliveries_per_day,
    otd_pct,
    avg_delay_mins,
    fleet_otd_rank,
    performance_quartile
FROM ranked_drivers
WHERE top_rn <= 3 OR bottom_rn <= 3
ORDER BY hub_city, tier_group DESC, otd_pct DESC;


-- Q4.2: Driver Experience Tenure Cohort Analysis
WITH cohorts AS (
    SELECT
        CASE
            WHEN dr.experience_years < 3 THEN '1. Junior (<3 yrs)'
            WHEN dr.experience_years < 7 THEN '2. Mid-Level (3-7 yrs)'
            WHEN dr.experience_years < 11 THEN '3. Senior (7-11 yrs)'
            ELSE '4. Veteran (11+ yrs)'
        END AS experience_cohort,
        dr.driver_id,
        dr.safety_rating,
        fd.is_completed,
        fd.is_on_time,
        fd.is_failed,
        fd.delay_minutes,
        fd.revenue_inr,
        fd.penalty_cost_inr
    FROM analytics.dim_driver dr
    JOIN analytics.fact_deliveries fd ON fd.driver_id = dr.driver_id
)
SELECT
    experience_cohort,
    COUNT(DISTINCT driver_id) AS drivers_in_cohort,
    COUNT(*) AS total_deliveries,
    ROUND(AVG(safety_rating), 2) AS avg_safety_rating,
    ROUND(AVG(CASE WHEN is_completed = 1 THEN is_on_time * 100.0 END), 2) AS otd_pct,
    ROUND(SUM(is_failed)::NUMERIC / NULLIF(COUNT(*), 0) * 100.0, 2) AS failure_rate_pct,
    ROUND(AVG(delay_minutes), 2) AS avg_delay_mins,
    ROUND(SUM(penalty_cost_inr) / NULLIF(COUNT(*), 0), 2) AS avg_penalty_per_delivery_inr
FROM cohorts
GROUP BY experience_cohort
ORDER BY experience_cohort;
