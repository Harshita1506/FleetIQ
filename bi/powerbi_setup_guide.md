# Power BI Desktop Setup Guide — FleetIQ Star Schema

This guide connects **Power BI Desktop (Free on Windows)** directly to your local Docker PostgreSQL database (or cloud Neon PostGIS database).

## Step 1: Ensure Database & Star Schema are Populated
```powershell
docker compose up -d postgres
.venv\Scripts\python.exe -m data_pipeline.etl_load
.venv\Scripts\python.exe -m ml.score_and_persist
```

## Step 2: Connect Power BI Desktop to PostgreSQL
1. Open **Power BI Desktop** → **Get Data** → **Database** → **PostgreSQL database**.
2. Enter:
   - **Server:** `localhost:55432` (or your Neon host)
   - **Database:** `fleetiq`
   - **Data Connectivity Mode:** `Import` (recommended for fast local DAX + offline `.pbix` portability)
3. Credentials (Database auth):
   - **User:** `fleetiq_readonly` (least privilege!)
   - **Password:** `fleetiq_readonly_dev_password`
4. Select tables from `analytics` and `ml` schemas:
   - Dimensions: `analytics.dim_date`, `analytics.dim_zone`, `analytics.dim_vehicle`, `analytics.dim_driver`, `analytics.dim_route`, `analytics.dim_customer`
   - Facts: `analytics.fact_deliveries`, `analytics.fact_fuel`, `analytics.fact_maintenance`
   - ML Outputs: `ml.maintenance_risk`, `ml.fuel_anomalies`

## Step 3: Verify Star Schema Relationships (Model View)
Confirm clean **1-to-Many single-direction** relationships from Dimensions → Facts:
- `dim_date[date_key]` → `fact_deliveries[date_key]`, `fact_fuel[date_key]`, `fact_maintenance[date_key]`
- `dim_zone[zone_id]` → `fact_deliveries[zone_id]`, `fact_fuel[zone_id]`
- `dim_vehicle[vehicle_id]` → `fact_deliveries[vehicle_id]`, `fact_fuel[vehicle_id]`, `fact_maintenance[vehicle_id]`, `ml.maintenance_risk[vehicle_id]`, `ml.fuel_anomalies[vehicle_id]`
- `dim_driver[driver_id]` → `fact_deliveries[driver_id]`, `fact_fuel[driver_id]`
- `dim_route[route_id]` → `fact_deliveries[route_id]`
- `dim_customer[customer_id]` → `fact_deliveries[customer_id]`

Right-click `dim_date` → **Mark as date table** → select `full_date`.

## Step 4: Create Dedicated `_Measures` Table & Paste DAX
1. Click **Enter Data**, name the table `_Measures`, click **Load**.
2. Add the measures from [dax_measures.md](./dax_measures.md).

## Step 5: Build the 4 Flagship Report Pages & Export
1. **Executive Fleet Command** — KPI cards (Deliveries, OTD %, MoM OTD Delta, Revenue ₹, SLA Penalties), Monthly OTD vs Volume combo chart, Hub Matrix.
2. **Route & Zone Bottlenecks** — Filled/Bubble Map by Hub/Zone, Route Efficiency vs Avg Delay scatter, Delay Reason Pareto bar chart.
3. **Vehicle Health & Predictive ML** — Downtime trend, Fuel Cost/km by Vehicle Class, ML High-Risk Maintenance Watchlist table, Fuel Anomalies scatter.
4. **Financial & Unit Economics** — Cost/Delivery vs Cost/Successful Delivery trend, Hub Contribution Margin %, Cost of Failures Waterfall/Bar chart.

Save the workbook to `bi/exports/FleetIQ_Executive_Dashboard.pbix` and export high-resolution PDF/PNG screenshots to `bi/exports/` for GitHub README showcasing.
