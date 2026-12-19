-- ============================================================================
-- 05: Financial & Operational Analytics — Profitability & Failure Cost Impact
-- Techniques: Multi-Grain Fact Reconciliation, Unit Economics, Conditional Attribution
-- ============================================================================

-- Q5.1: Hub-Level P&L & Unit Economics (Cost per Delivery vs Cost per Successful Delivery)
WITH del_fin AS (
    SELECT
        hub_city,
        COUNT(*) AS total_deliveries,
        SUM(is_completed) AS successful_deliveries,
        SUM(is_failed) AS failed_deliveries,
        ROUND(SUM(revenue_inr), 2) AS total_revenue_inr,
        ROUND(SUM(direct_cost_inr), 2) AS direct_delivery_cost_inr,
        ROUND(SUM(penalty_cost_inr), 2) AS sla_penalty_inr
    FROM analytics.fact_deliveries
    GROUP BY hub_city
),
fuel_fin AS (
    SELECT hub_city, ROUND(SUM(total_cost_inr), 2) AS fuel_spend_inr
    FROM analytics.fact_fuel
    GROUP BY hub_city
),
maint_fin AS (
    SELECT hub_city, ROUND(SUM(repair_cost_inr), 2) AS maintenance_spend_inr
    FROM analytics.fact_maintenance
    GROUP BY hub_city
),
fixed_fin AS (
    SELECT
        hub_city,
        ROUND(SUM(amount_inr) FILTER (WHERE cost_category <> 'sla_penalties'), 2) AS fixed_overhead_and_wages_inr
    FROM ops.operating_costs
    GROUP BY hub_city
)
SELECT
    d.hub_city,
    d.total_deliveries,
    d.successful_deliveries,
    d.total_revenue_inr,
    d.direct_delivery_cost_inr,
    f.fuel_spend_inr,
    m.maintenance_spend_inr,
    fx.fixed_overhead_and_wages_inr,
    d.sla_penalty_inr,
    ROUND((d.direct_delivery_cost_inr + m.maintenance_spend_inr + fx.fixed_overhead_and_wages_inr + d.sla_penalty_inr) / NULLIF(d.total_deliveries, 0), 2) AS full_cost_per_delivery_inr,
    ROUND((d.direct_delivery_cost_inr + m.maintenance_spend_inr + fx.fixed_overhead_and_wages_inr + d.sla_penalty_inr) / NULLIF(d.successful_deliveries, 0), 2) AS cost_per_successful_delivery_inr,
    ROUND(
        (d.total_revenue_inr - (d.direct_delivery_cost_inr + m.maintenance_spend_inr + d.sla_penalty_inr))
        / NULLIF(d.total_revenue_inr, 0) * 100.0,
        2
    ) AS contribution_margin_pct
FROM del_fin d
JOIN fuel_fin f ON f.hub_city = d.hub_city
JOIN maint_fin m ON m.hub_city = d.hub_city
JOIN fixed_fin fx ON fx.hub_city = d.hub_city
ORDER BY contribution_margin_pct DESC;


-- Q5.2: Financial Impact of Failed & Delayed Deliveries by Root Cause
SELECT
    CASE
        WHEN status = 'failed' THEN 'Failed: ' || COALESCE(failure_reason, 'unknown')
        WHEN is_on_time = 0 THEN 'Delayed: ' || COALESCE(delay_reason, 'unknown')
        ELSE 'On-Time Completed'
    END AS outcome_category,
    COUNT(*) AS deliveries,
    ROUND(AVG(delay_minutes), 2) AS avg_delay_mins,
    ROUND(SUM(direct_cost_inr), 2) AS direct_cost_inr,
    ROUND(SUM(penalty_cost_inr), 2) AS sla_penalty_inr,
    ROUND(SUM(revenue_inr), 2) AS realized_revenue_inr,
    ROUND(SUM(gross_margin_inr), 2) AS net_contribution_inr
FROM analytics.fact_deliveries
WHERE status <> 'pending'
GROUP BY 1
ORDER BY sla_penalty_inr DESC, deliveries DESC;


-- Q5.3: Customer Account Tier SLA Exposure & Profitability
SELECT
    c.account_tier,
    c.industry_segment,
    COUNT(fd.delivery_id) AS deliveries,
    ROUND(AVG(CASE WHEN fd.is_completed = 1 THEN fd.is_on_time * 100.0 END), 2) AS otd_pct,
    ROUND(SUM(fd.revenue_inr), 2) AS revenue_inr,
    ROUND(SUM(fd.penalty_cost_inr), 2) AS sla_penalties_inr,
    ROUND(SUM(fd.penalty_cost_inr) / NULLIF(SUM(fd.revenue_inr), 0) * 100.0, 2) AS penalty_pct_of_revenue,
    ROUND(SUM(fd.gross_margin_inr), 2) AS gross_margin_inr
FROM analytics.fact_deliveries fd
JOIN analytics.dim_customer c ON c.customer_id = fd.customer_id
GROUP BY c.account_tier, c.industry_segment
ORDER BY sla_penalties_inr DESC;
