"""FleetIQ FastAPI Application Entrypoint."""

from __future__ import annotations

from contextlib import asynccontextmanager

import psycopg
from fastapi import FastAPI, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from psycopg_pool import PoolTimeout

from backend.app.core.config import get_settings
from backend.app.core.db import close_pools, fetch_one
from backend.app.routers import (
    admin,
    ai,
    auth,
    bi,
    customers,
    deliveries,
    financials,
    fleet,
    ml,
    routes,
    vehicles,
)

SECURITY_HEADERS: tuple[tuple[bytes, bytes], ...] = (
    (b"x-content-type-options", b"nosniff"),
    (b"x-frame-options", b"DENY"),
    (b"referrer-policy", b"strict-origin-when-cross-origin"),
)


class SecurityHeadersMiddleware:
    """Lightweight pure-ASGI middleware adding standard browser security headers (SSE-safe)."""

    def __init__(self, app) -> None:
        self.app = app

    async def __call__(self, scope, receive, send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        async def send_with_security_headers(message):
            if message["type"] == "http.response.start":
                headers = list(message.get("headers", []))
                existing = {k.lower() for k, _ in headers}
                for header_key, header_val in SECURITY_HEADERS:
                    if header_key not in existing:
                        headers.append((header_key, header_val))
                message = {**message, "headers": headers}
            await send(message)

        await self.app(scope, receive, send_with_security_headers)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    yield
    close_pools()


def create_app() -> FastAPI:
    settings = get_settings()
    settings.validate_production_security()
    app = FastAPI(
        title=settings.APP_NAME,
        version=settings.APP_VERSION,
        description="AI-Powered Fleet Operations & Logistics Intelligence Platform API",
        lifespan=lifespan,
    )

    app.add_middleware(SecurityHeadersMiddleware)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.exception_handler(psycopg.OperationalError)
    @app.exception_handler(PoolTimeout)
    async def db_unavailable_handler(_request: Request, _exc: Exception) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            content={
                "detail": "Database is waking up or temporarily unavailable. Please retry in a moment."
            },
        )

    app.include_router(auth.router)
    app.include_router(fleet.router)
    app.include_router(fleet.drivers_router)
    app.include_router(deliveries.router)
    app.include_router(customers.router)
    app.include_router(routes.router)
    app.include_router(vehicles.router)
    app.include_router(financials.router)
    app.include_router(ml.router)
    app.include_router(ai.router)
    app.include_router(bi.router)
    app.include_router(admin.router)

    @app.get("/health", tags=["System"])
    def health() -> dict[str, str]:
        db_status = "disconnected"
        try:
            row = fetch_one("SELECT 1 AS ok;")
            if row and row["ok"] == 1:
                db_status = "connected"
        except Exception:  # noqa: BLE001
            db_status = "disconnected"
        return {
            "status": "ok",
            "database": db_status,
            "llm_provider": settings.effective_llm_provider,
            "version": settings.APP_VERSION,
        }

    @app.get("/health/live", tags=["System"])
    def health_live() -> dict[str, str]:
        return {"status": "alive", "version": settings.APP_VERSION}

    @app.get("/health/ready", tags=["System"])
    def health_ready() -> JSONResponse:
        try:
            row = fetch_one("SELECT 1 AS ok;")
            if not row or row.get("ok") != 1:
                raise RuntimeError("Unexpected database ping result.")
        except Exception:  # noqa: BLE001
            return JSONResponse(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                content={
                    "status": "not_ready",
                    "database": "disconnected",
                    "version": settings.APP_VERSION,
                },
            )
        return JSONResponse(
            status_code=status.HTTP_200_OK,
            content={
                "status": "ready",
                "database": "connected",
                "version": settings.APP_VERSION,
            },
        )

    return app


app = create_app()
