-- ============================================================================
-- FleetIQ Database Initialization — Step 04: ML Schema (ml.*) & App RBAC Schema (app.*)
-- ============================================================================

-- ============================================================================
-- ML Schema: Model Runs, Fuel Anomalies & Preventive Maintenance Risk Scores
-- ============================================================================
CREATE TABLE IF NOT EXISTS ml.model_runs (
    run_id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    model_name          VARCHAR(64) NOT NULL CHECK (model_name IN ('fuel_anomaly_detector', 'maintenance_risk_classifier')),
    model_version       VARCHAR(32) NOT NULL,
    algorithm           VARCHAR(64) NOT NULL,
    train_start_date    DATE NOT NULL,
    train_end_date      DATE NOT NULL,
    test_start_date     DATE NOT NULL,
    test_end_date       DATE NOT NULL,
    baseline_metrics    JSONB NOT NULL,
    model_metrics       JSONB NOT NULL,
    feature_importance  JSONB NOT NULL,
    notes               TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ml.fuel_anomalies (
    anomaly_id          BIGSERIAL PRIMARY KEY,
    run_id              UUID NOT NULL REFERENCES ml.model_runs(run_id) ON DELETE CASCADE,
    fuel_record_id      BIGINT NOT NULL REFERENCES ops.fuel_records(fuel_record_id) ON DELETE CASCADE,
    vehicle_id          INTEGER NOT NULL REFERENCES ops.vehicles(vehicle_id),
    refuel_date         DATE NOT NULL,
    km_per_unit         NUMERIC(7,3) NOT NULL,
    expected_km_per_unit NUMERIC(7,3) NOT NULL,
    residual_zscore     NUMERIC(8,4) NOT NULL,
    isolation_score     NUMERIC(8,4) NOT NULL,
    is_anomaly          BOOLEAN NOT NULL,
    severity            VARCHAR(16) NOT NULL CHECK (severity IN ('normal', 'warning', 'critical')),
    explanation         TEXT NOT NULL,
    scored_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (run_id, fuel_record_id)
);

CREATE TABLE IF NOT EXISTS ml.maintenance_risk (
    risk_id             BIGSERIAL PRIMARY KEY,
    run_id              UUID NOT NULL REFERENCES ml.model_runs(run_id) ON DELETE CASCADE,
    vehicle_id          INTEGER NOT NULL REFERENCES ops.vehicles(vehicle_id),
    as_of_date          DATE NOT NULL,
    risk_probability    NUMERIC(6,4) NOT NULL CHECK (risk_probability BETWEEN 0.0 AND 1.0),
    risk_tier           VARCHAR(16) NOT NULL CHECK (risk_tier IN ('LOW', 'MEDIUM', 'HIGH')),
    days_since_service  INTEGER NOT NULL,
    km_since_service    NUMERIC(10,2) NOT NULL,
    recent_fuel_drop_pct NUMERIC(7,2) NOT NULL,
    top_risk_factors    JSONB NOT NULL,
    recommended_action  TEXT NOT NULL,
    scored_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (run_id, vehicle_id, as_of_date)
);

-- ============================================================================
-- App Schema: RBAC Users, Refresh Tokens, Per-User AI Chat History & Audit Logs
-- NOTE: fleetiq_readonly role explicitly has ZERO permissions on app.*
-- ============================================================================
CREATE TABLE IF NOT EXISTS app.users (
    user_id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email               VARCHAR(160) NOT NULL UNIQUE,
    full_name           VARCHAR(120) NOT NULL,
    password_hash       TEXT NOT NULL,
    role                VARCHAR(24) NOT NULL CHECK (role IN ('admin', 'ops_manager', 'analyst')),
    assigned_hub        VARCHAR(50),
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS app.refresh_tokens (
    token_id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id             UUID NOT NULL REFERENCES app.users(user_id) ON DELETE CASCADE,
    token_hash          VARCHAR(128) NOT NULL UNIQUE,
    expires_at          TIMESTAMPTZ NOT NULL,
    revoked_at          TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS app.ai_sessions (
    session_id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id             UUID NOT NULL REFERENCES app.users(user_id) ON DELETE CASCADE,
    title               VARCHAR(200) NOT NULL DEFAULT 'New Investigation',
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS app.ai_messages (
    message_id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id          UUID NOT NULL REFERENCES app.ai_sessions(session_id) ON DELETE CASCADE,
    user_id             UUID NOT NULL REFERENCES app.users(user_id) ON DELETE CASCADE,
    sender              VARCHAR(16) NOT NULL CHECK (sender IN ('user', 'assistant')),
    content             TEXT NOT NULL,
    structured_payload  JSONB, -- Evidence metrics, specialist findings, chart specs, recommendations
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS app.ai_audit_logs (
    audit_id            BIGSERIAL PRIMARY KEY,
    user_id             UUID REFERENCES app.users(user_id) ON DELETE SET NULL,
    session_id          UUID REFERENCES app.ai_sessions(session_id) ON DELETE SET NULL,
    prompt              TEXT NOT NULL,
    agents_invoked      TEXT[] NOT NULL DEFAULT '{}',
    tools_called        JSONB NOT NULL DEFAULT '[]'::jsonb,
    sql_executed        TEXT[] NOT NULL DEFAULT '{}',
    llm_provider        VARCHAR(32) NOT NULL,
    llm_model           VARCHAR(64) NOT NULL,
    latency_ms          INTEGER NOT NULL DEFAULT 0,
    status              VARCHAR(24) NOT NULL CHECK (status IN ('success', 'partial', 'blocked', 'error')),
    error_message       TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
