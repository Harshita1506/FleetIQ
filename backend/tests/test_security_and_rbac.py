"""Tests for JWT Authentication, Password Hashing & 3-Role RBAC Route Guards."""

from __future__ import annotations

import json
from decimal import Decimal
from typing import Any
from unittest.mock import patch

import pytest
from fastapi import HTTPException
from pydantic import TypeAdapter

from backend.app.core.config import Settings
from backend.app.core.db import _normalize_row
from backend.app.core.security import (
    create_access_token,
    decode_access_token,
    hash_password,
    require_roles,
    resolve_hub_scope,
    verify_password,
)
from backend.app.main import create_app


def test_password_hash_and_verify():
    hashed = hash_password("Admin@123")
    assert hashed != "Admin@123"
    assert verify_password("Admin@123", hashed) is True
    assert verify_password("WrongPass", hashed) is False


def test_jwt_roundtrip():
    tok = create_access_token("u-123", "admin@fleetiq.in", "admin", "Aarav Mehta")
    decoded = decode_access_token(tok)
    assert decoded["sub"] == "u-123"
    assert decoded["role"] == "admin"


def test_rbac_guard_enforces_roles():
    fin_guard = require_roles("admin", "ops_manager")
    admin_guard = require_roles("admin")

    analyst_user = {"user_id": "1", "email": "analyst@fleetiq.in", "role": "analyst"}
    ops_user = {"user_id": "2", "email": "ops@fleetiq.in", "role": "ops_manager"}
    admin_user = {"user_id": "3", "email": "admin@fleetiq.in", "role": "admin"}

    # Analyst blocked from Financials & Admin
    with pytest.raises(HTTPException) as exc1:
        fin_guard(analyst_user)
    assert exc1.value.status_code == 403

    with pytest.raises(HTTPException) as exc2:
        admin_guard(analyst_user)
    assert exc2.value.status_code == 403

    # Ops Manager allowed on Financials, blocked on Admin
    assert fin_guard(ops_user)["role"] == "ops_manager"
    with pytest.raises(HTTPException) as exc3:
        admin_guard(ops_user)
    assert exc3.value.status_code == 403

    # Admin allowed on both
    assert fin_guard(admin_user)["role"] == "admin"
    assert admin_guard(admin_user)["role"] == "admin"


def test_fastapi_routes_registered_with_auth():
    app = create_app()
    paths = set(app.openapi()["paths"].keys())
    for expected in (
        "/health",
        "/health/live",
        "/health/ready",
        "/auth/login",
        "/auth/signup",
        "/api/fleet/overview",
        "/api/routes/zones-geojson",
        "/api/routes/event-bottlenecks",
        "/api/vehicles/health",
        "/api/financials/summary",
        "/api/ml/maintenance-risk",
        "/api/ai/investigate/stream",
        "/api/ai/sql",
        "/api/admin/users",
        "/api/admin/audit-logs",
    ):
        assert expected in paths, f"Missing expected route: {expected}"


def test_resolve_hub_scope_enforces_assigned_hub_and_admin_all_india():
    admin = {"user_id": "a1", "role": "admin", "assigned_hub": None}
    ops_mumbai = {"user_id": "o1", "role": "ops_manager", "assigned_hub": "Mumbai"}
    analyst_blr = {"user_id": "an1", "role": "analyst", "assigned_hub": "Bengaluru"}

    assert resolve_hub_scope(admin, None) is None
    assert resolve_hub_scope(admin, "Mumbai") == "Mumbai"
    assert resolve_hub_scope(admin, "Chennai") == "Chennai"

    assert resolve_hub_scope(ops_mumbai, None) == "Mumbai"
    assert resolve_hub_scope(ops_mumbai, "Mumbai") == "Mumbai"
    with pytest.raises(HTTPException) as exc1:
        resolve_hub_scope(ops_mumbai, "Bengaluru")
    assert exc1.value.status_code == 403

    assert resolve_hub_scope(analyst_blr, None) == "Bengaluru"
    assert resolve_hub_scope(analyst_blr, "Bengaluru") == "Bengaluru"
    with pytest.raises(HTTPException) as exc2:
        resolve_hub_scope(analyst_blr, "Mumbai")
    assert exc2.value.status_code == 403


def test_production_jwt_secret_validation():
    Settings(_env_file=None, APP_ENV="development").validate_production_safety()

    with pytest.raises(RuntimeError):
        Settings(_env_file=None, APP_ENV="production").validate_production_safety()

    with pytest.raises(RuntimeError):
        Settings(
            _env_file=None,
            APP_ENV="production",
            JWT_SECRET_KEY="change-this-to-a-long-random-hex-secret-in-production",
        ).validate_production_safety()

    with pytest.raises(RuntimeError):
        Settings(
            _env_file=None,
            APP_ENV="production",
            JWT_SECRET_KEY="too-short-secret",
        ).validate_production_safety()

    Settings(
        _env_file=None,
        APP_ENV="production",
        JWT_SECRET_KEY="fleetiq-prod-signing-secret-9f4c2a18b7e3401189c7f22a",
    ).validate_production_safety()


def test_health_ready_reflects_database_state():
    app = create_app()
    ready_route = next(r for r in app.routes if getattr(r, "path", None) == "/health/ready")

    with patch("backend.app.main.fetch_one", return_value={"ok": 1}):
        resp_ok = ready_route.endpoint()
        assert resp_ok.status_code == 200
        assert json.loads(resp_ok.body)["status"] == "ready"

    with patch("backend.app.main.fetch_one", side_effect=RuntimeError("db down")):
        resp_fail = ready_route.endpoint()
        assert resp_fail.status_code == 503
        assert json.loads(resp_fail.body)["status"] == "not_ready"


def test_db_row_normalization_serializes_decimals_as_json_numbers():
    raw_row = {
        "year_month": "2026-11",
        "otd_pct": Decimal("80.81"),
        "mom_otd_delta_pp": Decimal("-10.98"),
        "nullable_metric": None,
    }
    normalized = _normalize_row(raw_row)
    assert isinstance(normalized["otd_pct"], float)
    assert isinstance(normalized["mom_otd_delta_pp"], float)
    assert normalized["nullable_metric"] is None

    serialized = json.loads(TypeAdapter(dict[str, Any]).dump_json(normalized))
    assert serialized["otd_pct"] == 80.81
    assert serialized["mom_otd_delta_pp"] == -10.98
    assert isinstance(serialized["mom_otd_delta_pp"], float)
    assert serialized["nullable_metric"] is None
