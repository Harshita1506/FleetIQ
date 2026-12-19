"""Module E: FleetIQ LangGraph Multi-Agent Copilot API (Sessions, Sync, SSE Stream & SQL Tool)."""

from __future__ import annotations

import asyncio
import json
import threading
import time
from collections import defaultdict, deque
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sse_starlette.sse import EventSourceResponse

from backend.app.agents.graph import run_investigation, stream_investigation
from backend.app.agents.sql_guardrail import SQLGuardrailError, execute_safe_readonly_sql
from backend.app.core.db import fetch_all, fetch_one, get_db
from backend.app.core.security import get_current_user, resolve_hub_scope

router = APIRouter(prefix="/api/ai", tags=["Module E: Multi-Agent AI Copilot"])


class _SlidingWindowRateLimiter:
    """Thread-safe in-memory sliding-window rate limiter keyed by user_id."""

    def __init__(self, max_requests: int = 30, window_seconds: float = 60.0) -> None:
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self._lock = threading.Lock()
        self._buckets: dict[str, deque[float]] = defaultdict(deque)

    def check(self, key: str, *, now: float | None = None) -> None:
        ts = time.monotonic() if now is None else now
        cutoff = ts - self.window_seconds
        with self._lock:
            bucket = self._buckets[key]
            while bucket and bucket[0] <= cutoff:
                bucket.popleft()
            if len(bucket) >= self.max_requests:
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail=f"AI Copilot rate limit exceeded ({self.max_requests} requests per {int(self.window_seconds)}s). Please retry shortly.",
                )
            bucket.append(ts)

    def reset(self) -> None:
        with self._lock:
            self._buckets.clear()


_ai_rate_limiter = _SlidingWindowRateLimiter(max_requests=30, window_seconds=60.0)


def reset_rate_limiter() -> None:
    """Reset in-memory AI rate limiter buckets (used in unit tests)."""
    _ai_rate_limiter.reset()


def _enforce_rate_limit(user_id: str) -> None:
    _ai_rate_limiter.check(user_id)


class CreateSessionRequest(BaseModel):
    title: str = Field(default="New Fleet Investigation", max_length=200)


class InvestigateRequest(BaseModel):
    question: str = Field(min_length=3, max_length=1500)
    session_id: str | None = None
    hub_filter: str | None = None
    period: str | None = None
    custom_sql: str | None = None


class ReadonlySQLRequest(BaseModel):
    sql: str = Field(min_length=6, max_length=3000)


def _ensure_session(user_id: str, session_id: str | None, fallback_title: str) -> str:
    if session_id:
        row = fetch_one(
            "SELECT session_id::text FROM app.ai_sessions WHERE session_id = %s::uuid AND user_id = %s::uuid;",
            (session_id, user_id),
        )
        if not row:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Chat session not found.")
        return row["session_id"]

    title = (fallback_title[:72] + "...") if len(fallback_title) > 75 else fallback_title
    with get_db() as conn, conn.cursor() as cur:
        cur.execute(
            "INSERT INTO app.ai_sessions (user_id, title) VALUES (%s::uuid, %s) RETURNING session_id::text;",
            (user_id, title),
        )
        new_id = cur.fetchone()["session_id"]
        conn.commit()
    return new_id


def _load_conversation_history(
    session_id: str | None,
    user_id: str,
    limit: int = 4,
) -> list[dict[str, str]]:
    """Load up to `limit` most recent messages for an existing session in chronological order."""
    if not session_id:
        return []
    rows = fetch_all(
        """
        SELECT sender, content
        FROM app.ai_messages
        WHERE session_id = %s::uuid AND user_id = %s::uuid
        ORDER BY created_at DESC
        LIMIT %s;
        """,
        (session_id, user_id, limit),
    )
    return [
        {"sender": str(r.get("sender") or "user"), "content": str(r.get("content") or "")[:500]}
        for r in reversed(rows)
    ]


def _save_interaction(
    user_id: str,
    session_id: str,
    question: str,
    assistant_text: str,
    structured_payload: dict[str, Any],
    audit: dict[str, Any],
) -> None:
    with get_db() as conn, conn.cursor() as cur:
        cur.execute(
            """
            INSERT INTO app.ai_messages (session_id, user_id, sender, content)
            VALUES (%s::uuid, %s::uuid, 'user', %s);
            """,
            (session_id, user_id, question),
        )
        cur.execute(
            """
            INSERT INTO app.ai_messages (session_id, user_id, sender, content, structured_payload)
            VALUES (%s::uuid, %s::uuid, 'assistant', %s, %s::jsonb);
            """,
            (session_id, user_id, assistant_text, json.dumps(structured_payload)),
        )
        cur.execute("UPDATE app.ai_sessions SET updated_at = NOW() WHERE session_id = %s::uuid;", (session_id,))
        cur.execute(
            """
            INSERT INTO app.ai_audit_logs (
                user_id, session_id, prompt, agents_invoked, tools_called,
                sql_executed, llm_provider, llm_model, latency_ms, status, error_message
            ) VALUES (
                %s::uuid, %s::uuid, %s, %s, %s::jsonb, %s, %s, %s, %s, %s, %s
            );
            """,
            (
                user_id,
                session_id,
                question,
                audit.get("agents_invoked", []),
                json.dumps(audit.get("tools_called", [])),
                audit.get("sql_executed", []),
                audit.get("llm_provider", "mock"),
                audit.get("llm_model", "gemini-2.5-flash"),
                int(audit.get("latency_ms", 0)),
                audit.get("status", "success"),
                audit.get("error"),
            ),
        )
        conn.commit()


@router.get("/sessions")
def list_sessions(current_user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    rows = fetch_all(
        """
        SELECT session_id::text, title, created_at, updated_at
        FROM app.ai_sessions
        WHERE user_id = %s::uuid
        ORDER BY updated_at DESC
        LIMIT 30;
        """,
        (current_user["user_id"],),
    )
    return {"sessions": rows}


@router.post("/sessions", status_code=status.HTTP_201_CREATED)
def create_session(
    body: CreateSessionRequest,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    sid = _ensure_session(current_user["user_id"], None, body.title)
    return {"session_id": sid, "title": body.title}


@router.get("/sessions/{session_id}/messages")
def get_session_messages(
    session_id: str,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    owner = fetch_one(
        "SELECT session_id::text, title FROM app.ai_sessions WHERE session_id = %s::uuid AND user_id = %s::uuid;",
        (session_id, current_user["user_id"]),
    )
    if not owner:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Chat session not found.")

    msgs = fetch_all(
        """
        SELECT message_id::text, sender, content, structured_payload, created_at
        FROM app.ai_messages
        WHERE session_id = %s::uuid
        ORDER BY created_at ASC;
        """,
        (session_id,),
    )
    return {"session": owner, "messages": msgs}


@router.delete("/sessions/{session_id}")
def delete_session(
    session_id: str,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, str]:
    with get_db() as conn, conn.cursor() as cur:
        cur.execute(
            "DELETE FROM app.ai_sessions WHERE session_id = %s::uuid AND user_id = %s::uuid;",
            (session_id, current_user["user_id"]),
        )
        conn.commit()
    return {"status": "deleted"}


@router.post("/investigate")
def investigate_sync(
    body: InvestigateRequest,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    _enforce_rate_limit(current_user["user_id"])
    effective_hub = resolve_hub_scope(current_user, body.hub_filter)
    sid = _ensure_session(current_user["user_id"], body.session_id, body.question)
    history = _load_conversation_history(body.session_id, current_user["user_id"], limit=4)
    try:
        res = run_investigation(
            question=body.question,
            user_role=current_user["role"],
            hub_filter=effective_hub,
            custom_sql=body.custom_sql,
            period=body.period,
            conversation_history=history,
        )
    except Exception as exc:
        _save_interaction(
            current_user["user_id"],
            sid,
            body.question,
            f"Investigation failed: {exc}",
            {"error": str(exc)},
            {"status": "error", "error": str(exc)},
        )
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Investigation execution failed.",
        ) from exc

    if res["status"] == "blocked":
        _save_interaction(
            current_user["user_id"],
            sid,
            body.question,
            f"Query blocked by SQL safety guardrail: {res['error']}",
            {"error": res["error"]},
            res,
        )
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=res["error"])

    summary = res["report"].get("executive_summary", "")
    _save_interaction(current_user["user_id"], sid, body.question, summary, res["report"], res)
    return {"session_id": sid, **res}


@router.post("/investigate/stream")
async def investigate_stream(
    body: InvestigateRequest,
    current_user: dict[str, Any] = Depends(get_current_user),
):
    _enforce_rate_limit(current_user["user_id"])
    effective_hub = resolve_hub_scope(current_user, body.hub_filter)
    sid = await asyncio.to_thread(_ensure_session, current_user["user_id"], body.session_id, body.question)
    history = (
        await asyncio.to_thread(_load_conversation_history, body.session_id, current_user["user_id"], 4)
        if body.session_id
        else []
    )

    async def event_generator():
        yield {"event": "session", "data": json.dumps({"session_id": sid})}
        recorded = False
        try:
            async for ev in stream_investigation(
                question=body.question,
                user_role=current_user["role"],
                hub_filter=effective_hub,
                custom_sql=body.custom_sql,
                period=body.period,
                conversation_history=history,
            ):
                if ev["event"] == "done":
                    done_data = ev["data"]
                    report = done_data.get("report", {})
                    await asyncio.to_thread(
                        _save_interaction,
                        current_user["user_id"],
                        sid,
                        body.question,
                        report.get("executive_summary", ""),
                        report,
                        done_data,
                    )
                    recorded = True
                elif ev["event"] == "error":
                    err_data = ev["data"]
                    err_msg = str(err_data.get("error") or "Investigation error")
                    err_status = str(err_data.get("status") or "error")
                    await asyncio.to_thread(
                        _save_interaction,
                        current_user["user_id"],
                        sid,
                        body.question,
                        f"Investigation {err_status}: {err_msg}",
                        {"error": err_msg},
                        err_data,
                    )
                    recorded = True
                yield {"event": ev["event"], "data": json.dumps(ev["data"])}
        except Exception as exc:  # noqa: BLE001
            if not recorded:
                await asyncio.to_thread(
                    _save_interaction,
                    current_user["user_id"],
                    sid,
                    body.question,
                    f"Investigation error: {exc}",
                    {"error": str(exc)},
                    {"status": "error", "error": str(exc)},
                )
            yield {
                "event": "error",
                "data": json.dumps({"status": "error", "error": str(exc)}),
            }

    return EventSourceResponse(
        event_generator(),
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )


@router.post("/sql")
def execute_guarded_sql(
    body: ReadonlySQLRequest,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Direct access to the AST-validated read-only SQL sandbox (ops/analytics/ml only)."""
    _enforce_rate_limit(current_user["user_id"])
    try:
        res = execute_safe_readonly_sql(body.sql, max_rows=100, user_role=current_user["role"])
    except SQLGuardrailError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"SQL execution error: {exc}") from exc

    with get_db() as conn, conn.cursor() as cur:
        cur.execute(
            """
            INSERT INTO app.ai_audit_logs (
                user_id, prompt, agents_invoked, tools_called, sql_executed,
                llm_provider, llm_model, latency_ms, status
            ) VALUES (%s::uuid, %s, %s, %s::jsonb, %s, 'sql_sandbox', 'readonly_ast', 0, 'success');
            """,
            (current_user["user_id"], "Direct SQL Sandbox Query", ["sql_sandbox"], '["execute_safe_readonly_sql"]', [res["sql"]]),
        )
        conn.commit()
    return res
