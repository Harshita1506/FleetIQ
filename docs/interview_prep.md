# FleetIQ — Technical Architecture & Interview Prep Guide

This document summarizes the key engineering concepts, architectural trade-offs, and likely technical interview questions across every FleetIQ layer.

---

## 1. Database Engineering & PostgreSQL + PostGIS

### Why 4 Schemas (`ops`, `analytics`, `ml`, `app`)?
- **OLTP vs. OLAP separation:** `ops.*` enforces strict 3NF write integrity (foreign keys, `CHECK` constraints, generated columns). `analytics.*` materializes a Kimball star schema (`dim_*` & `fact_*`) so Power BI and REST endpoints avoid expensive multi-hop joins.
- **Unified ML serving (`ml.*`):** Storing batch ML predictions and run metadata in SQL means Power BI, FastAPI, and LangGraph AI agents all read the exact same versioned scores.
- **Defense-in-depth security (`app.*`):** Separating RBAC credentials and audit logs into `app.*` allows revoking 100% of `app` privileges from the `fleetiq_readonly` database role used by the AI SQL tool.

### PostGIS Choices (`GEOMETRY` vs. `GEOGRAPHY`)
- Zone boundaries (`ops.zones.boundary_geom`) and route paths (`ops.routes.path_geom`) use `GEOMETRY(..., 4326)` for fast planar containment (`ST_Contains`) and Leaflet GeoJSON export (`ST_AsGeoJSON`), cast to `::geography` when computing exact metric distances (`ST_Length`) and areas (`ST_Area`) in meters/sq km.
- Spatial **GiST** indexes accelerate `ST_DWithin` and `ST_Contains` spatial joins.

### Indexing Strategy
- **Partial index (`idx_deliveries_delayed_partial`):** Indexes *only* `WHERE is_on_time IS FALSE OR status = 'failed'`. Because ~85–90% of deliveries are on time, a partial index is ~6–8x smaller than a full index and dramatically speeds up root-cause delay queries (verified in `sql/queries/06_explain_analyze_index_benchmarks.sql`).

---

## 2. Machine Learning Rigor & Anti-Leakage Design

### Why only 2 deep models instead of 4 shallow models?
Interviewers value **validation rigor** over model count. FleetIQ ships two deeply validated models:
1. **Preventive Maintenance Risk (`HistGradientBoostingClassifier`):**
   - **Temporal Embargo Split:** Train snapshots end `2026-06-30`; a **30-day embargo gap** (`2026-07-01..2026-07-31`) separates train from test (`2026-08-01..2026-10-31`) because each snapshot predicts unplanned failure in `(t, t+30]`. Without an embargo, late-June labels would overlap July/August test windows!
   - **Metric Choice:** Because unplanned 30-day failure rate is ~12% (imbalanced), **Accuracy is misleading** (predicting all 0 gives 88% accuracy). We evaluate on **PR-AUC (`0.403` vs `0.175` baseline — +130% lift)**, **ROC-AUC (`0.756` vs `0.619`)**, **Precision@Top15% Fleet (`0.333` vs `0.154`)**, and **Brier Score (`0.119`)**.
2. **Fuel Anomaly Detection (`IsolationForest` + Peer Residual Directionality):**
   - Unsupervised anomaly detection trained strictly on historical training period features (`eff_ratio_to_rated`, causal trailing 5-refuel median shifted by 1, peer-class cost/km).
   - **Operational Directionality:** Standard Isolation Forest flags *both* abnormally high and abnormally low fuel efficiency; adding a directional excess-burn gate ensures we only alert operations on fuel waste/pilferage/degradation, not unusually efficient highway coasting.
   - Held-out `is_injected_anomaly` label is used **strictly for offline benchmarking**, never as a model input.

---

## 3. LangGraph Multi-Agent AI Architecture & Guardrails

### Why Multi-Agent instead of a single monolithic prompt?
- **Scoped domain responsibilities:** Each specialist (`Delivery`, `Route`, `Vehicle Health`, `Financial`) owns tightly bounded analytical tools and domain KPIs.
- **Parallel fan-out (`langgraph.types.Send`):** When asked a cross-cutting question (*"Why did OTD drop this month?"*), the Coordinator dispatches relevant specialists **concurrently**, cutting end-to-end latency while skipping irrelevant agents for focused questions.
- **RBAC inside the Agent Graph:** Before fanning out, the Coordinator strips `financial_analyst` whenever `user_role == "analyst"`, preventing privilege escalation via natural language!
- **4-Layer SQL Guardrail (`sql_guardrail.py`):**
  1. Regex + `sqlglot` PostgreSQL AST parser allowing strictly a single `SELECT` statement.
  2. Schema/table allowlist (`ops`, `analytics`, `ml`) blocking `app.*`, `pg_catalog`, `information_schema`, and dangerous functions (`pg_sleep`, `pg_read_file`).
  3. Automatic `LIMIT 100` AST rewrite.
  4. Database engine enforcement via `fleetiq_readonly` role (`default_transaction_read_only = on`, `statement_timeout = '5s'`, zero privileges on `app.*`).

---

## 4. Full-Stack, Security & Cloud Architecture

- **Auth & RBAC:** bcrypt password hashing, short-lived JWT access tokens + rotated SHA-256 hashed refresh tokens stored in `app.refresh_tokens`, FastAPI `require_roles(...)` dependency guards, and per-user isolated `app.ai_sessions`.
- **Cost-Smart GCP Cloud Run + Neon Architecture:** FastAPI and Next.js run as scale-to-zero containers (`min_instances = 0`) on Google Cloud Run (`asia-south1`, Mumbai), paired with Neon Free-Tier PostgreSQL + PostGIS, keeping portfolio hosting near ₹0/month while preserving full Docker & Terraform cloud portability (`infra/terraform/main.tf`).
