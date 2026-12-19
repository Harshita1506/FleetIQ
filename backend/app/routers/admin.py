"""Admin & Operations Control Plane (User Management, AI Audit Logs, Analytics Refresh)."""

from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel

from backend.app.core.db import fetch_all, get_db
from backend.app.core.filters import validate_hub_name
from backend.app.core.security import require_roles

router = APIRouter(prefix="/api/admin", tags=["Admin & Governance"])


class UpdateRoleRequest(BaseModel):
    role: Literal["admin", "ops_manager", "analyst"]
    assigned_hub: str | None = None
    is_active: bool = True


@router.get("/users")
def list_users(_user: dict[str, Any] = Depends(require_roles("admin"))) -> dict[str, Any]:
    rows = fetch_all(
        """
        SELECT user_id::text, email, full_name, role, assigned_hub, is_active, created_at
        FROM app.users
        ORDER BY created_at ASC;
        """
    )
    return {"users": rows}


@router.patch("/users/{user_id}/role")
def update_user_role(
    user_id: str,
    body: UpdateRoleRequest,
    current_user: dict[str, Any] = Depends(require_roles("admin")),
) -> dict[str, Any]:
    if user_id == current_user["user_id"]:
        if not body.is_active:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Cannot deactivate your own admin account.",
            )
        if body.role != "admin":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Cannot demote your own admin role.",
            )

    hub_was_specified = "assigned_hub" in body.model_fields_set
    validated_hub = validate_hub_name(body.assigned_hub) if hub_was_specified else None

    if body.role == "admin" and validated_hub is not None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Admin users retain All-India scope; assigned_hub must be None for role 'admin'.",
        )

    with get_db() as conn, conn.cursor() as cur:
        if body.role == "admin":
            cur.execute(
                """
                UPDATE app.users
                SET role = %s, assigned_hub = NULL, is_active = %s, updated_at = NOW()
                WHERE user_id = %s::uuid
                RETURNING user_id::text, email, full_name, role, assigned_hub, is_active;
                """,
                (body.role, body.is_active, user_id),
            )
        elif hub_was_specified:
            cur.execute(
                """
                UPDATE app.users
                SET role = %s, assigned_hub = %s, is_active = %s, updated_at = NOW()
                WHERE user_id = %s::uuid
                RETURNING user_id::text, email, full_name, role, assigned_hub, is_active;
                """,
                (body.role, validated_hub, body.is_active, user_id),
            )
        else:
            cur.execute(
                """
                UPDATE app.users
                SET role = %s, is_active = %s, updated_at = NOW()
                WHERE user_id = %s::uuid
                RETURNING user_id::text, email, full_name, role, assigned_hub, is_active;
                """,
                (body.role, body.is_active, user_id),
            )
        updated = cur.fetchone()
        conn.commit()
    if not updated:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")
    return {"user": updated}


@router.get("/audit-logs")
def list_ai_audit_logs(
    limit: int = Query(default=50, ge=5, le=200),
    _user: dict[str, Any] = Depends(require_roles("admin")),
) -> dict[str, Any]:
    rows = fetch_all(
        """
        SELECT
            a.audit_id,
            u.email AS user_email,
            u.role AS user_role,
            a.prompt,
            a.agents_invoked,
            a.tools_called,
            a.sql_executed,
            a.llm_provider,
            a.llm_model,
            a.latency_ms,
            a.status,
            a.error_message,
            a.created_at
        FROM app.ai_audit_logs a
        LEFT JOIN app.users u ON u.user_id = a.user_id
        ORDER BY a.created_at DESC
        LIMIT %s;
        """,
        (limit,),
    )
    return {"logs": rows}


@router.post("/refresh-analytics")
def refresh_analytics_star_schema(
    _user: dict[str, Any] = Depends(require_roles("admin", "ops_manager")),
) -> dict[str, Any]:
    with get_db() as conn, conn.cursor() as cur:
        cur.execute("SELECT table_name, row_count FROM analytics.refresh_star_schema();")
        rows = list(cur.fetchall())
        conn.commit()
    return {"status": "refreshed", "tables": rows}
