# FleetIQ — Executive Business Case Study

## Scenario: Diagnosing & Reversing a -10.98 pp On-Time Delivery Decline (November 2026)

### 1. Executive Summary
Across an 18-month operational history (`2025-06` to `2026-11`) spanning **49,249 deliveries**, **80 commercial vehicles**, and **120 drivers** across **6 Indian metro hubs** (Bengaluru, Mumbai, Delhi NCR, Hyderabad, Chennai, Pune), FleetIQ maintained a healthy baseline On-Time Delivery (OTD) rate above **91%**.

In **November 2026**, fleet-wide OTD dropped sharply from **91.79% (Oct 2026)** to **80.81% (Nov 2026)** — a **-10.98 percentage point** decline — driving elevated SLA penalties and pushing up Cost per Successful Delivery.

Traditional descriptive dashboards only show *that* OTD fell. FleetIQ's integrated SQL star schema, PostGIS spatial intelligence, Scikit-learn ML risk models, and LangGraph parallel multi-agent copilot diagnose *why* it fell and prescribe quantified remediation.

---

### 2. Multi-Domain Root-Cause Diagnosis (Grounded in SQL + ML)

When an executive asks FleetIQ's AI Copilot:
> *"Why did on-time delivery performance decline this month?"*

The Coordinator fans out in parallel to four specialized analytical agents:

1. **Delivery Performance Analyst (`analytics.fact_deliveries`):**
   - Pinpoints the steepest MoM OTD drop in **Mumbai**, **Chennai**, and **Bengaluru** during peak festive order volume (+14% seasonal demand).
   - Identifies `monsoon_weather`, `traffic_congestion`, and `vehicle_breakdown` as the top three delay reasons in `2026-11`.
2. **Route Intelligence Analyst (`ops.routes`, `ops.zones`, PostGIS):**
   - Isolates corridor efficiency degradation (`planned_distance_km / actual_distance_km`) and high delay density (`delayed_deliveries / sq_km`) in **5 specific PostGIS zones**: `BOM-SUB` (Andheri/Thane), `BOM-CORE` (Lower Parel/BKC), `MAA-IND` (Sriperumbudur/Oragadam), `MAA-SUB` (OMR/Tambaram), and `BLR-EAST` (Whitefield).
   - Lifecycle `LEAD()` event analysis confirms transit-stage holds (`dispatched -> traffic_hold` & `breakdown_alert`) account for the bulk of P90 latency.
3. **Vehicle Health & ML Analyst (`ops.maintenance_records`, `ml.maintenance_risk`, `ml.fuel_anomalies`):**
   - Surfaces a surge in unplanned roadside breakdowns and workshop downtime hours among aging `2018–2019` heavy and medium commercial trucks.
   - **Preventive Maintenance Risk Model** (`HistGradientBoostingClassifier`, strict 30-day embargo holdout: **PR-AUC 0.403 vs. 0.175 baseline**, **ROC-AUC 0.756**) flags **15 HIGH-risk vehicles** currently overdue on mileage/service intervals with trailing 30-day fuel efficiency drops.
   - **Fuel Anomaly Detector** (`IsolationForest` + peer residual directionality) isolates abnormal excess fuel burn patterns (both sudden pilferage spikes and gradual injector degradation).
4. **Financial Analyst (`analytics.fact_deliveries`, `ops.operating_costs`):**
   - Quantifies the exact INR (₹) cost of failed and delayed orders: SLA penalties + unrecovered direct trip costs inflate **Cost per Successful Delivery** compared to Cost per Attempted Delivery, disproportionately hurting enterprise SLA contracts.

---

### 3. Recommended Operational Action Plan

1. **Corridor-Specific Dynamic Dispatch & SLA Buffering:** Re-allocate overflow capacity and apply weather-adaptive dispatch buffers on `BOM-SUB`, `MAA-IND`, and `BLR-EAST` corridors during heavy rainfall & festive peaks.
2. **Proactive Preventive Maintenance Blitz:** Immediately schedule workshop inspections for the **15 HIGH-risk vehicles** identified by `ml.maintenance_risk` (prioritizing injector, brake, and suspension diagnostics) to eliminate multi-day unplanned breakdowns.
3. **Fuel Governance & Anti-Pilferage Audits:** Audit the top repeat fuel-anomaly vehicles flagged in `ml.fuel_anomalies` (odometer verification + fuel card controls + injector tuning) to recover wasted ₹/km.
4. **Enterprise SLA Protection:** Prioritize veteran drivers (`safety_rating >= 4.4`) and low-risk vehicles on high-penalty `enterprise` customer routes to protect gross contribution margins.
