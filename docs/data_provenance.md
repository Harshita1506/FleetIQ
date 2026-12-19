# FleetIQ Data Provenance & Simulation Assumptions

Transparency and data integrity are core principles of FleetIQ. No simulated record is ever represented as proprietary corporate telemetry. Every operational table includes an explicit `data_source` column distinguishing real geographic reference structures from calibrated synthetic operational data.

---

## 1. Data Sources & Provenance Labels

| `data_source` Value | Tables | Description |
| :--- | :--- | :--- |
| `real_geo_india_v1` | `ops.zones`, `ops.locations`, `ops.routes` | Real-world WGS84 (`EPSG:4326`) coordinates, metro hub locations, bounding operational zone polygons, and Haversine-calibrated road corridor geometries across **6 major Indian logistics hubs** (Bengaluru, Mumbai, Delhi NCR, Hyderabad, Chennai, Pune). |
| `synthetic_calibrated_v1` | `ops.vehicles`, `ops.drivers`, `ops.customers`, `ops.deliveries`, `ops.delivery_events`, `ops.fuel_records`, `ops.maintenance_records`, `ops.operating_costs` | Deterministically generated (`seed = 42`) 18-month operational dataset (`2025-06-01` to `2026-11-30`) calibrated to realistic Indian commercial logistics economics (INR ₹, diesel/CNG/EV commercial vehicles, monsoon/festive seasonality). |

---

## 2. Calibration Assumptions (India Commercial Fleet Economics)

- **Fleet Composition (80 Vehicles):** Commercial models reflecting Indian urban & linehaul fleets (`Tata Ace Gold`, `Mahindra Supro CNG`, `Tata Ace EV`, `Ashok Leyland Dost+`, `Eicher Pro 2059XP`, `BharatBenz 1617R`), with rated efficiency (`4.2 km/kWh` for EV vans, `5.4–17.0 km/L` for diesel/CNG).
- **Fuel Pricing (INR):** Diesel ~₹91.5/L, CNG ~₹78.0/kg, commercial EV charging ~₹11.5/kWh (±3–5% regional/temporal variance).
- **Route Geometry & Distance:** Planned route distances are computed from real PostGIS/Haversine waypoint legs multiplied by a `1.28x` urban road circuity factor. Every location point is verified to lie strictly within its assigned PostGIS zone polygon (`ST_Contains`).
- **Seasonality:**
  - **Monsoon (Jun–Sep):** Elevated rain/heavy-monsoon incidence in Mumbai, Bengaluru, Pune, and Chennai.
  - **Festive Peak (Oct–Nov):** +14% order volume surge reflecting Indian festive e-commerce/retail demand.
  - **Winter Fog (Dec–Jan):** Visibility delays in Delhi NCR.

---

## 3. Documented Causal Scenarios (For BI, ML & Multi-Agent Verification)

To verify that FleetIQ moves beyond descriptive summaries to true diagnostic and predictive intelligence, three realistic causal mechanisms are embedded forward-in-time:

1. **November 2026 MoM On-Time Delivery Decline (Flagship AI Copilot Case Study):**
   - Fleet-wide OTD drops meaningfully in `2026-11` vs. `2026-10`.
   - Driven by three measurable factors: (a) severe weather & corridor congestion in `BOM-SUB`, `BOM-CORE`, `MAA-IND`, `MAA-SUB`, and `BLR-EAST`; (b) elevated unplanned breakdowns among aging `2018–2019` heavy/medium trucks; and (c) increased failed deliveries & SLA penalty costs in those exact corridors.
2. **Fuel Consumption Anomalies (Unsupervised ML Benchmark):**
   - ~3% of refueling logs exhibit injected **fuel pilferage spikes** (sudden 35–55% excess fuel drawn) or **engine/injector degradation** (sustained 18–30% efficiency drop prior to mechanical repair).
   - The `is_injected_anomaly` column is stored **strictly as an evaluation benchmark** and is **never** passed as a model input feature.
3. **Preventive Maintenance Risk (Zero-Leakage Temporal Signal):**
   - Vehicle mechanical wear evolves strictly forward day-by-day. Unplanned breakdown probability rises with vehicle age, cumulative distance/days since last preventive service, and trailing fuel efficiency degradation.
   - All ML features are computed strictly from historical data $\le t$ to predict unplanned repairs in $(t, t+30]$, guaranteeing zero look-ahead leakage.
