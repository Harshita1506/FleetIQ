# FleetIQ Analytical SQL Playbook

This library contains production-grade PostgreSQL 16 + PostGIS analytical queries organized by business domain. Every query is verified directly against the live FleetIQ database and documented with its business question, SQL techniques, and operational interpretation.

## Query Index & SQL Skills Coverage

| File | Business Questions Answered | Key SQL Techniques |
| :--- | :--- | :--- |
| [01_fleet_kpi_and_mom_trends.sql](./01_fleet_kpi_and_mom_trends.sql) | Fleet-wide KPIs, Month-over-Month OTD decline diagnosis, 7-day rolling averages, cumulative revenue/deliveries | Conditional aggregation (`FILTER`), CTEs, `LAG()`, `ROWS BETWEEN 6 PRECEDING AND CURRENT ROW`, running sums |
| [02_route_geospatial_and_delay_diagnostics.sql](./02_route_geospatial_and_delay_diagnostics.sql) | Planned vs. actual route efficiency, high-delay PostGIS zones, stage-to-stage delivery event latency | PostGIS (`ST_Length`, `ST_Distance`, `ST_Contains`, `ST_AsGeoJSON`), `DENSE_RANK()`, `LEAD()` over event timestamps |
| [03_vehicle_health_fuel_and_downtime.sql](./03_vehicle_health_fuel_and_downtime.sql) | Abnormal fuel burn per vehicle class, vehicle downtime & availability, preventive vs. unplanned maintenance cost | Correlated subqueries, **Recursive CTE** calendar spine, `PERCENTILE_CONT`, multi-fact CTE joins |
| [04_driver_cohorts_and_rankings.sql](./04_driver_cohorts_and_rankings.sql) | Top-N & Bottom-N drivers per hub, experience cohort OTD comparison, driver productivity (revenue & deliveries/day) | `ROW_NUMBER()`, `RANK()`, `DENSE_RANK()`, `NTILE(4)`, `PARTITION BY`, cohort bucketing |
| [05_financial_profitability_and_failure_impact.sql](./05_financial_profitability_and_failure_impact.sql) | Cost per delivery vs. cost per successful delivery, regional P&L margin, INR cost of delays & failures, customer SLA exposure | Multi-grain reconciliation (deliveries + fuel + maintenance + monthly operating costs), conditional financial attribution |
| [06_explain_analyze_index_benchmarks.sql](./06_explain_analyze_index_benchmarks.sql) | Query optimization & index effectiveness proof | `EXPLAIN (ANALYZE, BUFFERS)`, B-tree composite vs. partial index vs. PostGIS GiST spatial index comparison |

## How to Run
Use `python sql/queries/run_playbook.py` (or `psql` against the Docker PostgreSQL instance) to execute and verify every query against live data.
