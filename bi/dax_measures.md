# FleetIQ — Power BI DAX Measures Catalog

Connect Power BI Desktop directly to the `analytics` star schema (`dim_date`, `dim_zone`, `dim_vehicle`, `dim_driver`, `dim_route`, `dim_customer`, `fact_deliveries`, `fact_fuel`, `fact_maintenance`) plus `ml.maintenance_risk` and `ml.fuel_anomalies`.

Mark `analytics dim_date[full_date]` as the official **Date Table** before adding Time Intelligence measures.

---

## 1. Fleet & Delivery Performance Measures

```dax
Total Deliveries =
COUNTROWS ( 'analytics fact_deliveries' )

Completed Deliveries =
SUM ( 'analytics fact_deliveries'[is_completed] )

Failed Deliveries =
SUM ( 'analytics fact_deliveries'[is_failed] )

On-Time Deliveries =
SUM ( 'analytics fact_deliveries'[is_on_time] )

OTD Rate % =
DIVIDE ( [On-Time Deliveries], [Completed Deliveries], 0 )

OTD Rate Prior Month % =
CALCULATE (
    [OTD Rate %],
    DATEADD ( 'analytics dim_date'[full_date], -1, MONTH )
)

MoM OTD Delta (pp) =
( [OTD Rate %] - [OTD Rate Prior Month %] ) * 100

Delivery Failure Rate % =
DIVIDE ( [Failed Deliveries], [Total Deliveries], 0 )

Avg Delay (Mins) =
AVERAGE ( 'analytics fact_deliveries'[delay_minutes] )
```

---

## 2. Route & Efficiency Measures

```dax
Planned Distance (km) =
SUM ( 'analytics fact_deliveries'[planned_distance_km] )

Actual Distance (km) =
SUM ( 'analytics fact_deliveries'[actual_distance_km] )

Route Efficiency % =
DIVIDE ( [Planned Distance (km)], [Actual Distance (km)], 0 )

Excess Detour Distance (km) =
[Actual Distance (km)] - [Planned Distance (km)]
```

---

## 3. Vehicle Health & Predictive ML Measures

```dax
Total Fuel Spend (INR) =
SUM ( 'analytics fact_fuel'[total_cost_inr] )

Avg Fuel Cost per km (INR) =
DIVIDE (
    [Total Fuel Spend (INR)],
    SUM ( 'analytics fact_fuel'[distance_km] ),
    0
)

Total Repair Spend (INR) =
SUM ( 'analytics fact_maintenance'[repair_cost_inr] )

Total Downtime Hours =
SUM ( 'analytics fact_maintenance'[downtime_hours] )

Unplanned Breakdowns =
SUM ( 'analytics fact_maintenance'[is_unplanned] )

Unplanned Repair Cost Share % =
DIVIDE (
    CALCULATE ( [Total Repair Spend (INR)], 'analytics fact_maintenance'[is_unplanned] = 1 ),
    [Total Repair Spend (INR)],
    0
)

High-Risk Maintenance Vehicles =
CALCULATE (
    DISTINCTCOUNT ( 'ml maintenance_risk'[vehicle_id] ),
    'ml maintenance_risk'[risk_tier] = "HIGH"
)

Flagged Fuel Anomalies =
CALCULATE (
    COUNTROWS ( 'ml fuel_anomalies' ),
    'ml fuel_anomalies'[is_anomaly] = TRUE ()
)
```

---

## 4. Financial & Unit Economics Measures (INR ₹)

```dax
Total Revenue (INR) =
SUM ( 'analytics fact_deliveries'[revenue_inr] )

Direct Delivery Cost (INR) =
SUM ( 'analytics fact_deliveries'[direct_cost_inr] )

SLA & Failure Penalties (INR) =
SUM ( 'analytics fact_deliveries'[penalty_cost_inr] )

Total Operating Delivery Cost (INR) =
[Direct Delivery Cost (INR)] + [Total Repair Spend (INR)] + [SLA & Failure Penalties (INR)]

Cost per Delivery (INR) =
DIVIDE ( [Total Operating Delivery Cost (INR)], [Total Deliveries], 0 )

Cost per Successful Delivery (INR) =
DIVIDE ( [Total Operating Delivery Cost (INR)], [Completed Deliveries], 0 )

Gross Contribution Margin (INR) =
SUM ( 'analytics fact_deliveries'[gross_margin_inr] )

Contribution Margin % =
DIVIDE ( [Gross Contribution Margin (INR)], [Total Revenue (INR)], 0 )

Penalty % of Revenue =
DIVIDE ( [SLA & Failure Penalties (INR)], [Total Revenue (INR)], 0 )
```
