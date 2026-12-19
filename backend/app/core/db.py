"""PostgreSQL Connection Pools — Separate Application Pool & Read-Only AI Pool."""

from __future__ import annotations

import logging
from collections.abc import Iterator
from contextlib import contextmanager
from decimal import Decimal
from typing import Any
from urllib.parse import urlsplit

import psycopg
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool, PoolTimeout

from backend.app.core.config import get_settings

logger = logging.getLogger(__name__)

_app_pool: ConnectionPool | None = None
_ro_pool: ConnectionPool | None = None

POOL_ACQUIRE_TIMEOUT_SECONDS = 15.0
DB_CONNECT_TIMEOUT_SECONDS = 10
POOL_MAX_IDLE_SECONDS = 180.0
POOL_MAX_LIFETIME_SECONDS = 900.0

_POOL_CONN_KWARGS: dict[str, Any] = {
    "row_factory": dict_row,
    "connect_timeout": DB_CONNECT_TIMEOUT_SECONDS,
    "keepalives": 1,
    "keepalives_idle": 30,
    "keepalives_interval": 10,
    "keepalives_count": 3,
}


def _safe_conn_target(conninfo: str) -> str:
    """Return non-sensitive host:port/dbname summary for logs without credentials."""
    try:
        parsed = urlsplit(conninfo)
        host = parsed.hostname or "unknown-host"
        port = f":{parsed.port}" if parsed.port else ""
        db_name = parsed.path.lstrip("/") or "unknown-db"
        return f"{host}{port}/{db_name}"
    except Exception:  # noqa: BLE001
        return "unparsed-target"


def init_pools() -> None:
    global _app_pool, _ro_pool
    settings = get_settings()
    if _app_pool is None:
        _app_pool = ConnectionPool(
            conninfo=settings.DATABASE_URL,
            min_size=0,
            max_size=12,
            timeout=POOL_ACQUIRE_TIMEOUT_SECONDS,
            max_idle=POOL_MAX_IDLE_SECONDS,
            max_lifetime=POOL_MAX_LIFETIME_SECONDS,
            check=ConnectionPool.check_connection,
            kwargs=_POOL_CONN_KWARGS,
            open=True,
        )
    if _ro_pool is None:
        _ro_pool = ConnectionPool(
            conninfo=settings.READONLY_DATABASE_URL,
            min_size=0,
            max_size=6,
            timeout=POOL_ACQUIRE_TIMEOUT_SECONDS,
            max_idle=POOL_MAX_IDLE_SECONDS,
            max_lifetime=POOL_MAX_LIFETIME_SECONDS,
            check=ConnectionPool.check_connection,
            kwargs=_POOL_CONN_KWARGS,
            open=True,
        )


def close_pools() -> None:
    global _app_pool, _ro_pool
    if _app_pool is not None:
        _app_pool.close()
        _app_pool = None
    if _ro_pool is not None:
        _ro_pool.close()
        _ro_pool = None


@contextmanager
def get_db() -> Iterator[psycopg.Connection]:
    if _app_pool is None:
        init_pools()
    assert _app_pool is not None
    try:
        with _app_pool.connection() as conn:
            yield conn
    except (PoolTimeout, psycopg.OperationalError) as exc:
        target = _safe_conn_target(get_settings().DATABASE_URL)
        logger.warning("Primary database pool connection failed (%s) [%s]: %s", target, type(exc).__name__, exc)
        raise


@contextmanager
def get_readonly_db() -> Iterator[psycopg.Connection]:
    if _ro_pool is None:
        init_pools()
    assert _ro_pool is not None
    try:
        with _ro_pool.connection() as conn:
            with conn.cursor() as cur:
                cur.execute("SET LOCAL statement_timeout = '5000ms';")
            yield conn
    except (PoolTimeout, psycopg.OperationalError) as exc:
        target = _safe_conn_target(get_settings().READONLY_DATABASE_URL)
        logger.warning("Read-only AI database pool connection failed (%s) [%s]: %s", target, type(exc).__name__, exc)
        raise


def _normalize_row(row: dict[str, Any]) -> dict[str, Any]:
    """Convert PostgreSQL NUMERIC (decimal.Decimal) values to JSON-native floats.

    FastAPI with Pydantic v2 serializes raw Decimal values inside `dict[str, Any]`
    responses as JSON strings; normalizing at the DB read boundary preserves
    true JSON numbers across all analytical API endpoints while keeping NULLs as None.
    """
    return {k: (float(v) if isinstance(v, Decimal) else v) for k, v in row.items()}


def fetch_all(sql: str, params: tuple[Any, ...] | dict[str, Any] | None = None) -> list[dict[str, Any]]:
    with get_db() as conn, conn.cursor() as cur:
        cur.execute(sql, params)
        return [_normalize_row(row) for row in cur.fetchall()]


def fetch_one(sql: str, params: tuple[Any, ...] | dict[str, Any] | None = None) -> dict[str, Any] | None:
    with get_db() as conn, conn.cursor() as cur:
        cur.execute(sql, params)
        row = cur.fetchone()
        return _normalize_row(row) if row is not None else None
