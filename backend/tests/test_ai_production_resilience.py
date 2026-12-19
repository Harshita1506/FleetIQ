"""Production AI Copilot Resilience Tests (SSE Headers, DB Pool Safety, Gemini Timeout & Logging)."""

from __future__ import annotations

import asyncio
import logging
from unittest.mock import MagicMock, patch

from backend.app.agents.graph import (
    _get_llm,
    _sanitize_llm_error,
    coordinator_node,
    synthesizer_node,
)
from backend.app.core.config import Settings
from backend.app.core.db import (
    DB_CONNECT_TIMEOUT_SECONDS,
    POOL_ACQUIRE_TIMEOUT_SECONDS,
    POOL_MAX_IDLE_SECONDS,
    _safe_conn_target,
    close_pools,
    init_pools,
)
from backend.app.routers.ai import InvestigateRequest, investigate_stream, reset_rate_limiter


def test_sse_stream_response_sets_proxy_safe_headers():
    reset_rate_limiter()
    user = {"user_id": "00000000-0000-0000-0000-000000000001", "role": "admin", "assigned_hub": None}
    req = InvestigateRequest(question="Which hubs are underperforming on OTD?")

    with (
        patch("backend.app.routers.ai._ensure_session", return_value="11111111-1111-1111-1111-111111111111"),
        patch("backend.app.routers.ai._load_conversation_history", return_value=[]),
    ):
        resp = asyncio.run(investigate_stream(req, current_user=user))

    assert resp.headers.get("cache-control") == "no-cache"
    assert resp.headers.get("x-accel-buffering") == "no"


def test_safe_conn_target_redacts_credentials():
    target = _safe_conn_target(
        "postgresql://fleetiq_readonly:SuperSecretPass123@ep-cool-meadow-pooler.ap-southeast-1.aws.neon.tech:5432/neondb?sslmode=require"
    )
    assert target == "ep-cool-meadow-pooler.ap-southeast-1.aws.neon.tech:5432/neondb"
    assert "SuperSecretPass123" not in target
    assert "fleetiq_readonly" not in target
    assert POOL_ACQUIRE_TIMEOUT_SECONDS >= 10.0
    assert DB_CONNECT_TIMEOUT_SECONDS >= 5


def test_gemini_llm_receives_timeout_and_retries_and_sanitizes_warning_logs(caplog):
    settings = Settings(
        LLM_PROVIDER="gemini",
        LLM_MODEL="gemini-2.5-flash",
        LLM_REQUEST_TIMEOUT_SECONDS=25.0,
        LLM_MAX_RETRIES=1,
        GEMINI_API_KEY="AIzaFakeTestKeyForUnitTests1234567890",
    )

    fake_llm = MagicMock()
    fake_llm.invoke.side_effect = RuntimeError(
        "403 key=AIzaFakeTestKeyForUnitTests1234567890 quota exceeded"
    )

    with (
        patch("backend.app.agents.graph.get_settings", return_value=settings),
        patch("langchain_google_genai.ChatGoogleGenerativeAI") as mock_cls,
    ):
        _get_llm()
        mock_cls.assert_called_once()
        kwargs = mock_cls.call_args.kwargs
        assert kwargs["model"] == "gemini-2.5-flash"
        assert kwargs["timeout"] == 25.0
        assert kwargs["max_retries"] == 1

    sanitized = _sanitize_llm_error(fake_llm.invoke.side_effect)
    assert "AIzaFakeTestKeyForUnitTests1234567890" not in sanitized
    assert "[REDACTED]" in sanitized

    caplog.set_level(logging.WARNING)
    state = {
        "question": "Why did OTD drop?",
        "user_role": "admin",
        "hub_filter": None,
        "period": None,
        "conversation_history": [],
        "selected_agents": ["delivery_analyst"],
        "plan_rationale": "Deterministic",
        "findings": [
            {
                "agent": "delivery_analyst",
                "title": "Delivery Performance Analyst",
                "tool_used": "get_delivery_performance_evidence",
                "key_metrics": {"latest_otd_pct": 85.0},
                "highlights": ["Latest month OTD is 85%."],
                "table_preview": [],
                "sql_executed": ["SELECT 1;"],
            }
        ],
        "final_report": {},
    }

    with patch("backend.app.agents.graph._get_llm", return_value=fake_llm):
        coord_out = coordinator_node(state)
        synth_out = synthesizer_node(state)

    assert coord_out["selected_agents"]
    assert "85%" in synth_out["final_report"]["executive_summary"]
    assert any("Coordinator LLM fallback" in rec.message for rec in caplog.records)
    assert any("Synthesizer LLM fallback" in rec.message for rec in caplog.records)
    for rec in caplog.records:
        assert "AIzaFakeTestKeyForUnitTests1234567890" not in rec.message


def test_init_pools_configures_check_connection_and_keepalives():
    from psycopg_pool import ConnectionPool

    settings = Settings(
        DATABASE_URL="postgresql://user1:pass1@host1:5432/db1",
        READONLY_DATABASE_URL="postgresql://user2:pass2@host2:5432/db1",
    )
    close_pools()
    try:
        with (
            patch("backend.app.core.db.get_settings", return_value=settings),
            patch("backend.app.core.db.ConnectionPool") as mock_pool,
        ):
            mock_pool.check_connection = ConnectionPool.check_connection
            init_pools()

        assert mock_pool.call_count == 2
        for call in mock_pool.call_args_list:
            kw = call.kwargs
            assert kw["check"] is ConnectionPool.check_connection
            assert kw["max_idle"] == POOL_MAX_IDLE_SECONDS
            assert kw["kwargs"]["keepalives"] == 1
            assert kw["kwargs"]["connect_timeout"] == DB_CONNECT_TIMEOUT_SECONDS
    finally:
        close_pools()
