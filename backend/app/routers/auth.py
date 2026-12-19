"""Authentication & RBAC Endpoints (Signup, Login, Refresh, Logout, Me, Demo Accounts)."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, EmailStr, Field

from backend.app.core.db import fetch_one, get_db
from backend.app.core.security import (
    create_access_token,
    generate_refresh_token,
    get_current_user,
    hash_password,
    hash_refresh_token,
    verify_password,
)

router = APIRouter(prefix="/auth", tags=["Authentication & RBAC"])


class SignupRequest(BaseModel):
    email: EmailStr
    full_name: str = Field(min_length=2, max_length=120)
    password: str = Field(min_length=6, max_length=100)
    assigned_hub: str | None = None


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


class RefreshRequest(BaseModel):
    refresh_token: str


def _issue_tokens(user: dict[str, Any]) -> dict[str, Any]:
    access_token = create_access_token(
        user_id=str(user["user_id"]),
        email=user["email"],
        role=user["role"],
        full_name=user["full_name"],
    )
    raw_refresh, hashed_refresh, expires_at = generate_refresh_token()
    with get_db() as conn, conn.cursor() as cur:
        cur.execute(
            """
            INSERT INTO app.refresh_tokens (user_id, token_hash, expires_at)
            VALUES (%s::uuid, %s, %s);
            """,
            (str(user["user_id"]), hashed_refresh, expires_at),
        )
        conn.commit()
    return {
        "access_token": access_token,
        "refresh_token": raw_refresh,
        "token_type": "bearer",
        "user": {
            "user_id": str(user["user_id"]),
            "email": user["email"],
            "full_name": user["full_name"],
            "role": user["role"],
            "assigned_hub": user.get("assigned_hub"),
        },
    }


@router.get("/demo-accounts")
def list_demo_accounts() -> dict[str, Any]:
    """Public helper for the login page 1-click recruiter quick-fill buttons."""
    return {
        "accounts": [
            {
                "role": "admin",
                "label": "Admin (VP Fleet Ops)",
                "email": "admin@fleetiq.in",
                "password_hint": "Admin@123",
                "permissions": "Full platform, Financials, ML/ETL refresh, User Management & AI Audit Logs",
            },
            {
                "role": "ops_manager",
                "label": "Ops Manager (Mumbai Hub)",
                "email": "ops@fleetiq.in",
                "password_hint": "Ops@123",
                "permissions": "All Ops, ML, AI Copilot, Financials & ML/ETL refresh",
            },
            {
                "role": "analyst",
                "label": "Logistics Analyst (Bengaluru)",
                "email": "analyst@fleetiq.in",
                "password_hint": "Analyst@123",
                "permissions": "Fleet, Routes/Map, Vehicle Health, ML & AI Copilot (No Financials/Admin)",
            },
        ]
    }


@router.post("/signup", status_code=status.HTTP_201_CREATED)
def signup(body: SignupRequest) -> dict[str, Any]:
    existing = fetch_one("SELECT user_id FROM app.users WHERE LOWER(email) = LOWER(%s);", (body.email,))
    if existing:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="An account with this email already exists.")

    pw_hash = hash_password(body.password)
    with get_db() as conn, conn.cursor() as cur:
        cur.execute(
            """
            INSERT INTO app.users (email, full_name, password_hash, role, assigned_hub)
            VALUES (%s, %s, %s, 'analyst', %s)
            RETURNING user_id::text, email, full_name, role, assigned_hub;
            """,
            (body.email.lower(), body.full_name.strip(), pw_hash, body.assigned_hub),
        )
        user = cur.fetchone()
        conn.commit()
    assert user is not None
    return _issue_tokens(user)


@router.post("/login")
def login(body: LoginRequest) -> dict[str, Any]:
    user = fetch_one(
        """
        SELECT user_id::text, email, full_name, password_hash, role, assigned_hub, is_active
        FROM app.users
        WHERE LOWER(email) = LOWER(%s);
        """,
        (body.email,),
    )
    if not user or not verify_password(body.password, user["password_hash"]):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password.")
    if not user["is_active"]:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account is deactivated.")
    return _issue_tokens(user)


@router.post("/refresh")
def refresh(body: RefreshRequest) -> dict[str, Any]:
    hashed = hash_refresh_token(body.refresh_token)
    tok = fetch_one(
        """
        SELECT rt.token_id::text, rt.user_id::text, rt.expires_at, rt.revoked_at,
               u.email, u.full_name, u.role, u.assigned_hub, u.is_active
        FROM app.refresh_tokens rt
        JOIN app.users u ON u.user_id = rt.user_id
        WHERE rt.token_hash = %s;
        """,
        (hashed,),
    )
    if not tok or tok["revoked_at"] is not None or tok["expires_at"] < datetime.now(timezone.utc) or not tok["is_active"]:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Refresh token is invalid or expired.")

    # Rotate refresh token
    with get_db() as conn, conn.cursor() as cur:
        cur.execute("UPDATE app.refresh_tokens SET revoked_at = NOW() WHERE token_id = %s::uuid;", (tok["token_id"],))
        conn.commit()
    return _issue_tokens(tok)


@router.post("/logout")
def logout(body: RefreshRequest, _user: dict[str, Any] = Depends(get_current_user)) -> dict[str, str]:
    hashed = hash_refresh_token(body.refresh_token)
    with get_db() as conn, conn.cursor() as cur:
        cur.execute("UPDATE app.refresh_tokens SET revoked_at = NOW() WHERE token_hash = %s;", (hashed,))
        conn.commit()
    return {"status": "logged_out"}


@router.get("/me")
def me(current_user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    return {"user": current_user}
