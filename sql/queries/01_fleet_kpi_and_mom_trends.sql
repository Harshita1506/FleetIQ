-- ============================================================================
-- 01: Fleet Performance KPIs, Month-over-Month Trends & Rolling Averages
-- Techniques: Conditional Aggregation (FILTER), CTEs, LAG(), Window Frames
-- ============================================================================

-- Q1.1: Executive Monthly Fleet Scorecard with MoM OTD & Revenue Delta (LAG)
WITH monthly_metrics AS (
    SELECT
        dd.year_month,
        COUNT(*) AS total_deliveries,
        COUNT(*) FILTER (WHERE fd.status = 'completed') AS completed_deliveries,
        COUNT(*) FILTER (WHERE fd.status = 'failed') AS failed_deliveries,
        COUNT(*) FILTER (WHERE fd.status = 'pending') AS pending_deliveries,
        ROUND(
            COUNT(*) FILTER (WHERE fd.is_on_time = 1)::NUMERIC
            / NULLIF(COUNT(*) FILTER (WHERE fd.status = 'completed'), 0) * 100.0,
            2
        ) AS otd_rate_pct,
        ROUND(AVG(fd.delay_minutes), 2) AS avg_delay_mins,
        ROUND(SUM(fd.revenue_inr), 2) AS total_revenue_inr,
        ROUND(SUM(fd.total_cost_inr), 2) AS total_direct_and_penalty_inr,
        ROUND(SUM(fd.gross_margin_inr), 2) AS gross_margin_inr
    FROM analytics.fact_deliveries fd
    JOIN analytics.dim_date dd ON dd.date_key = fd.date_key
    GROUP BY dd.year_month
)
SELECT
    year_month,
    total_deliveries,
    completed_deliveries,
    failed_deliveries,
    otd_rate_pct,
    ROUND(otd_rate_pct - LAG(otd_rate_pct) OVER (ORDER BY year_month), 2) AS mom_otd_delta_pp,
    avg_delay_mins,
    total_revenue_inr,
    ROUND(
        (total_revenue_inr - LAG(total_revenue_inr) OVER (ORDER BY year_month))
        / NULLIF(LAG(total_revenue_inr) OVER (ORDER BY year_month), 0) * 100.0,
        2
    ) AS mom_revenue_growth_pct,
    SUM(total_revenue_inr) OVER (ORDER BY year_month ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS cumulative_revenue_inr
FROM monthly_metrics
ORDER BY year_month;


-- Q1.2: 7-Day Rolling Moving Average of OTD Rate & Delay Minutes by Hub (Last 90 Days)
WITH daily_hub AS (
    SELECT
        kpi_date,
        hub_city,
        total_deliveries,
        otd_rate_pct,
        avg_delay_mins,
        total_revenue_inr
    FROM analytics.fact_daily_fleet_kpis
    WHERE kpi_date >= (SELECT MAX(kpi_date) - INTERVAL '90 days' FROM analytics.fact_daily_fleet_kpis)
)
SELECT
    hub_city,
    kpi_date,
    total_deliveries,
    otd_rate_pct,
    ROUND(
        AVG(otd_rate_pct) OVER (
            PARTITION BY hub_city
            ORDER BY kpi_date
            ROWS BETWEEN 6 PRECEDING AND CURRENT ROW
        ),
        2
    ) AS rolling_7d_otd_pct,
    ROUND(
        AVG(avg_delay_mins) OVER (
            PARTITION BY hub_city
            ORDER BY kpi_date
            ROWS BETWEEN 6 PRECEDING AND CURRENT ROW
        ),
        2
    ) AS rolling_7d_delay_mins,
    SUM(total_deliveries) OVER (
        PARTITION BY hub_city, DATE_TRUNC('month', kpi_date)
        ORDER BY kpi_date
    ) AS mtd_cumulative_deliveries
FROM daily_hub
ORDER BY hub_city, kpi_date DESC
LIMIT 60;


-- Q1.3: Month-over-Month Hub OTD Variance Diagnosis (Latest Month vs Prior Month)
WITH latest_two AS (
    SELECT DISTINCT year_month
    FROM analytics.dim_date
    ORDER BY year_month DESC
    LIMIT 2
),
hub_month AS (
    SELECT
        fd.hub_city,
        dd.year_month,
        COUNT(*) AS deliveries,
        ROUND(AVG(CASE WHEN fd.is_completed = 1 THEN fd.is_on_time * 100.0 END), 2) AS otd_pct,
        ROUND(AVG(fd.delay_minutes), 2) AS avg_delay_mins,
        ROUND(SUM(fd.is_failed)::NUMERIC / NULLIF(COUNT(*), 0) * 100.0, 2) AS fail_rate_pct,
        ROUND(SUM(fd.penalty_cost_inr), 2) AS penalty_inr
    FROM analytics.fact_deliveries fd
    JOIN analytics.dim_date dd ON dd.date_key = fd.date_key
    WHERE dd.year_month IN (SELECT year_month FROM latest_two)
    GROUP BY fd.hub_city, dd.year_month
),
ranked AS (
    SELECT
        *,
        LAG(otd_pct) OVER (PARTITION BY hub_city ORDER BY year_month) AS prev_otd_pct,
        LAG(avg_delay_mins) OVER (PARTITION BY hub_city ORDER BY year_month) AS prev_avg_delay,
        LAG(penalty_inr) OVER (PARTITION BY hub_city ORDER BY year_month) AS prev_penalty_inr
    FROM hub_month
)
SELECT
    hub_city,
    year_month AS current_month,
    deliveries,
    prev_otd_pct,
    otd_pct AS current_otd_pct,
    ROUND(otd_pct - prev_otd_pct, 2) AS otd_delta_pp,
    ROUND(avg_delay_mins - prev_avg_delay, 2) AS delay_delta_mins,
    ROUND(penalty_inr - prev_penalty_inr, 2) AS penalty_delta_inr
FROM ranked
WHERE prev_otd_pct IS NOT NULL
ORDER BY otd_delta_pp ASC;
