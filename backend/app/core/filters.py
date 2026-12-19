"""Shared Period Filtering, Validation & Financial Field Masking Helpers."""

from __future__ import annotations

import re
from collections.abc import Iterable
from datetime import date
from typing import Any

from fastapi import HTTPException, status
from fastapi.params import Param

VALID_HUBS: tuple[str, ...] = (
    "Bengaluru",
    "Mumbai",
    "Delhi NCR",
    "Hyderabad",
    "Chennai",
    "Pune",
)
_HUB_LOOKUP: dict[str, str] = {h.lower(): h for h in VALID_HUBS}

VALID_PERIOD_PRESETS: dict[str, int | None] = {
    "1m": 1,
    "3m": 3,
    "6m": 6,
    "18m": None,
}
_YEAR_MONTH_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")

ANALYST_FINANCIAL_FIELDS: frozenset[str] = frozenset(
    {
        "revenue_inr",
        "direct_cost_inr",
        "penalty_cost_inr",
        "total_cost_inr",
        "gross_margin_inr",
        "monthly_salary_inr",
        "purchase_cost_inr",
        "total_revenue_inr",
        "total_direct_cost_inr",
        "total_penalty_inr",
        "total_penalty_cost_inr",
        "net_operating_profit_inr",
        "avg_penalty_per_delivery_inr",
    }
)


def unwrap_param(value: Any) -> Any:
    """Safely unwrap FastAPI Param defaults when router functions are called directly in tests."""
    if isinstance(value, Param):
        return value.default
    return value


def normalize_optional_str(value: Any) -> str | None:
    raw = unwrap_param(value)
    if raw is None:
        return None
    if not isinstance(raw, str):
        return None
    cleaned = raw.strip()
    return cleaned if cleaned else None


def normalize_optional_int(value: Any, default: int | None = None) -> int | None:
    raw = unwrap_param(value)
    if raw is None:
        return default
    return int(raw)


def normalize_optional_bool(value: Any, default: bool | None = None) -> bool | None:
    raw = unwrap_param(value)
    if raw is None:
        return default
    return bool(raw)


def normalize_optional_date(value: Any) -> date | None:
    raw = unwrap_param(value)
    if raw is None:
        return None
    if isinstance(raw, date):
        return raw
    if isinstance(raw, str) and raw.strip():
        try:
            return date.fromisoformat(raw.strip())
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Invalid date format '{raw}'. Expected YYYY-MM-DD.",
            ) from exc
    return None


def validate_hub_name(hub: str | None) -> str | None:
    """Validate an optional hub name against the 6 configured metro hubs (or None for All India)."""
    cleaned = normalize_optional_str(hub)
    if cleaned is None:
        return None
    canonical = _HUB_LOOKUP.get(cleaned.lower())
    if canonical is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid hub '{cleaned}'. Must be one of: {', '.join(VALID_HUBS)} or None for All India.",
        )
    return canonical


def parse_period(period: str | None, *, default: str = "18m") -> str:
    """Validate and normalize a period string (`1m`, `3m`, `6m`, `18m`, or `YYYY-MM`)."""
    cleaned = normalize_optional_str(period)
    if cleaned is None:
        return default
    lowered = cleaned.lower()
    if lowered in VALID_PERIOD_PRESETS:
        return lowered
    if _YEAR_MONTH_RE.match(cleaned):
        return cleaned
    raise HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST,
        detail=f"Invalid period '{cleaned}'. Supported values: 1m, 3m, 6m, 18m, or YYYY-MM.",
    )


def build_period_clause(
    period: str | None,
    column_expr: str,
    *,
    default: str = "18m",
    is_year_month: bool = False,
) -> tuple[str, str, list[Any]]:
    """Return `(effective_period, sql_predicate, params)` anchored to latest `analytics.dim_date`.

    - For `18m` (full available window): returns empty predicate and empty params so queries
      preserve exact backward-compatible defaults.
    - For `1m`, `3m`, `6m`: filters relative to `MAX(full_date)` in `analytics.dim_date` using
      parameterized month offsets.
    - For `YYYY-MM`: filters the exact calendar month with index-friendly date range bounds.
    """
    effective = parse_period(period, default=default)
    if effective == "18m":
        return effective, "", []

    if _YEAR_MONTH_RE.match(effective):
        if is_year_month:
            return effective, f"{column_expr} = %s", [effective]
        month_start = f"{effective}-01"
        return (
            effective,
            f"({column_expr} >= %s::date AND {column_expr} < (%s::date + INTERVAL '1 month'))",
            [month_start, month_start],
        )

    months = VALID_PERIOD_PRESETS[effective]
    assert months is not None
    offset_months = months - 1
    if is_year_month:
        return (
            effective,
            f"{column_expr} >= TO_CHAR((SELECT DATE_TRUNC('month', MAX(full_date))::DATE FROM analytics.dim_date) - (%s * INTERVAL '1 month'), 'YYYY-MM')",
            [offset_months],
        )
    return (
        effective,
        f"{column_expr} >= ((SELECT DATE_TRUNC('month', MAX(full_date))::DATE FROM analytics.dim_date) - (%s * INTERVAL '1 month'))::DATE",
        [offset_months],
    )


def can_view_financials(user_or_role: dict[str, Any] | str | None) -> bool:
    role = user_or_role.get("role") if isinstance(user_or_role, dict) else user_or_role
    return role in ("admin", "ops_manager")


def mask_financial_row(
    row: dict[str, Any] | None,
    user_or_role: dict[str, Any] | str | None,
    extra_keys: Iterable[str] = (),
) -> dict[str, Any] | None:
    if row is None or can_view_financials(user_or_role):
        return row
    blocked = ANALYST_FINANCIAL_FIELDS | set(extra_keys)
    return {k: v for k, v in row.items() if k not in blocked}


def mask_financial_rows(
    rows: list[dict[str, Any]],
    user_or_role: dict[str, Any] | str | None,
    extra_keys: Iterable[str] = (),
) -> list[dict[str, Any]]:
    if can_view_financials(user_or_role):
        return rows
    blocked = ANALYST_FINANCIAL_FIELDS | set(extra_keys)
    return [{k: v for k, v in r.items() if k not in blocked} for r in rows]
