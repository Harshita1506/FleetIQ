"""Module G: Read-Only Business Intelligence, Star Schema & Power BI Metadata API."""

from __future__ import annotations

import re
from functools import lru_cache
from typing import Any
from urllib.parse import urlparse

from fastapi import APIRouter, Depends, Query

from backend.app.core.config import ROOT_DIR, get_settings
from backend.app.core.db import get_readonly_db
from backend.app.core.filters import can_view_financials
from backend.app.core.security import get_current_user, resolve_hub_scope

router = APIRouter(prefix="/api/bi", tags=["Module G: Business Intelligence & Star Schema"])

_STAR_SCHEMA_TABLES: tuple[tuple[str, str, str], ...] = (
    ("analytics", "dim_date", "dimension"),
    ("analytics", "dim_zone", "dimension"),
    ("analytics", "dim_vehicle", "dimension"),
    ("analytics", "dim_driver", "dimension"),
    ("analytics", "dim_route", "dimension"),
    ("analytics", "dim_customer", "dimension"),
    ("analytics", "fact_deliveries", "fact"),
    ("analytics", "fact_fuel", "fact"),
    ("analytics", "fact_maintenance", "fact"),
    ("analytics", "fact_daily_fleet_kpis", "mart"),
    ("ml", "model_runs", "ml_metadata"),
    ("ml", "fuel_anomalies", "ml_output"),
    ("ml", "maintenance_risk", "ml_output"),
)

_PLAYBOOK_FILES: tuple[tuple[str, str, bool], ...] = (
    ("01_fleet_kpi_and_mom_trends.sql", "Fleet KPIs & MoM Trends", False),
    ("02_route_geospatial_and_delay_diagnostics.sql", "Route & PostGIS Geospatial Diagnostics", False),
    ("03_vehicle_health_fuel_and_downtime.sql", "Vehicle Health, Fuel & Downtime", False),
    ("04_driver_cohorts_and_rankings.sql", "Driver Cohorts & Rankings", False),
    ("05_financial_profitability_and_failure_impact.sql", "Financial Profitability & Failure Impact", True),
)

_KPI_CATALOG: tuple[dict[str, Any], ...] = (
    {
        "id": "otd_rate_pct",
        "name": "On-Time Delivery (OTD) Rate",
        "category": "Delivery Performance",
        "formula": "SUM(is_on_time) / NULLIF(SUM(is_completed), 0) * 100",
        "source_tables": ["analytics.fact_deliveries", "analytics.dim_date"],
        "unit": "%",
        "financial": False,
    },
    {
        "id": "delivery_failure_rate_pct",
        "name": "Delivery Failure Rate",
        "category": "Delivery Performance",
        "formula": "SUM(is_failed) / NULLIF(COUNT(*), 0) * 100",
        "source_tables": ["analytics.fact_deliveries"],
        "unit": "%",
        "financial": False,
    },
    {
        "id": "avg_delay_mins",
        "name": "Average Delivery Delay",
        "category": "Delivery Performance",
        "formula": "AVG(delay_minutes)",
        "source_tables": ["analytics.fact_deliveries"],
        "unit": "mins",
        "financial": False,
    },
    {
        "id": "route_efficiency_pct",
        "name": "Route Distance Efficiency",
        "category": "Route & Geospatial",
        "formula": "SUM(planned_distance_km) / NULLIF(SUM(actual_distance_km), 0) * 100",
        "source_tables": ["analytics.fact_deliveries", "analytics.dim_route"],
        "unit": "%",
        "financial": False,
    },
    {
        "id": "unplanned_breakdown_count",
        "name": "Unplanned Maintenance Breakdowns",
        "category": "Vehicle Health & ML",
        "formula": "SUM(is_unplanned)",
        "source_tables": ["analytics.fact_maintenance", "analytics.dim_vehicle"],
        "unit": "events",
        "financial": False,
    },
    {
        "id": "high_risk_maintenance_vehicles",
        "name": "ML High-Risk Maintenance Vehicles",
        "category": "Vehicle Health & ML",
        "formula": "COUNT(DISTINCT vehicle_id) WHERE risk_tier = 'HIGH'",
        "source_tables": ["ml.maintenance_risk"],
        "unit": "vehicles",
        "financial": False,
    },
    {
        "id": "flagged_fuel_anomalies",
        "name": "ML Flagged Fuel Anomalies",
        "category": "Vehicle Health & ML",
        "formula": "COUNT(*) WHERE is_anomaly IS TRUE",
        "source_tables": ["ml.fuel_anomalies"],
        "unit": "refuels",
        "financial": False,
    },
    {
        "id": "cost_per_successful_delivery_inr",
        "name": "Full Cost per Successful Delivery",
        "category": "Financial & Unit Economics",
        "formula": "(direct_cost_inr + penalty_cost_inr + maintenance_spend_inr + fixed_operating_cost_inr) / NULLIF(successful_deliveries, 0)",
        "source_tables": ["analytics.fact_deliveries", "analytics.fact_maintenance", "ops.operating_costs"],
        "unit": "INR",
        "financial": True,
    },
    {
        "id": "contribution_margin_pct",
        "name": "Contribution Margin %",
        "category": "Financial & Unit Economics",
        "formula": "(revenue_inr - direct_cost_inr - maintenance_spend_inr - penalty_cost_inr) / NULLIF(revenue_inr, 0) * 100",
        "source_tables": ["analytics.fact_deliveries", "analytics.fact_maintenance"],
        "unit": "%",
        "financial": True,
    },
    {
        "id": "sla_penalty_pct_revenue",
        "name": "SLA Penalty % of Revenue",
        "category": "Financial & Unit Economics",
        "formula": "SUM(penalty_cost_inr) / NULLIF(SUM(revenue_inr), 0) * 100",
        "source_tables": ["analytics.fact_deliveries"],
        "unit": "%",
        "financial": True,
    },
)

_REPORT_PAGES: tuple[dict[str, Any], ...] = (
    {
        "page_number": 1,
        "title": "Executive Fleet Command",
        "description": "National and hub-level delivery volume, OTD %, MoM OTD delta, and hub scorecard matrix.",
        "visuals": ["KPI Cards", "Monthly OTD vs Volume Combo Chart", "Hub Performance Matrix"],
        "source_tables": ["analytics.fact_deliveries", "analytics.fact_daily_fleet_kpis", "analytics.dim_date"],
        "financial": False,
    },
    {
        "page_number": 2,
        "title": "Route & Zone Bottlenecks",
        "description": "PostGIS hub/zone delay density, route distance efficiency vs delay scatter, and delay reason Pareto.",
        "visuals": ["Hub/Zone Geo Map", "Route Efficiency vs Avg Delay Scatter", "Delay Reason Pareto Bar"],
        "source_tables": ["analytics.fact_deliveries", "analytics.dim_zone", "analytics.dim_route"],
        "financial": False,
    },
    {
        "page_number": 3,
        "title": "Vehicle Health & Predictive ML",
        "description": "Unplanned breakdown downtime trends, ML 30-day high-risk maintenance watchlist, and Isolation Forest fuel anomalies.",
        "visuals": ["Downtime Trend Line", "ML High-Risk Watchlist Table", "Fuel Anomalies Scatter"],
        "source_tables": ["analytics.fact_maintenance", "analytics.fact_fuel", "ml.maintenance_risk", "ml.fuel_anomalies"],
        "financial": False,
    },
    {
        "page_number": 4,
        "title": "Financial & Unit Economics",
        "description": "Cost per delivery vs cost per successful delivery trend, hub contribution margin %, and failure/SLA penalty attribution.",
        "visuals": ["Unit Economics Trend", "Hub Contribution Margin %", "Failure & Penalty Cost Waterfall"],
        "source_tables": ["analytics.fact_deliveries", "analytics.fact_maintenance", "ops.operating_costs"],
        "financial": True,
    },
)

_QUERY_HEADER_RE = re.compile(r"^--\s*(Q\d+\.\d+):\s*(.+)$")
_FINANCIAL_DAX_TOKENS = ("inr", "revenue", "cost", "spend", "margin", "penalt")


@lru_cache(maxsize=1)
def _load_sql_playbook() -> list[dict[str, Any]]:
    """Parse curated SQL queries from sql/queries/01..05."""
    queries_dir = ROOT_DIR / "sql" / "queries"
    entries: list[dict[str, Any]] = []

    for filename, category, is_financial in _PLAYBOOK_FILES:
        path = queries_dir / filename
        if not path.exists():
            continue
        lines = path.read_text(encoding="utf-8").splitlines()
        techniques = ""
        for line in lines[:8]:
            if "Techniques:" in line:
                techniques = line.split("Techniques:", 1)[1].strip()
                break

        current_id: str | None = None
        current_title: str = ""
        buf: list[str] = []

        for line in lines:
            match = _QUERY_HEADER_RE.match(line.strip())
            if match:
                if current_id and buf:
                    sql_text = "\n".join(buf).strip()
                    if sql_text:
                        entries.append(
                            {
                                "id": current_id,
                                "file": filename,
                                "title": current_title,
                                "category": category,
                                "techniques": techniques,
                                "description": techniques or category,
                                "sql": sql_text,
                                "financial": is_financial,
                            }
                        )
                current_id = match.group(1).strip()
                current_title = match.group(2).strip()
                buf = []
            elif current_id is not None:
                buf.append(line)
        if current_id and buf:
            sql_text = "\n".join(buf).strip()
            if sql_text:
                entries.append(
                    {
                        "id": current_id,
                        "file": filename,
                        "title": current_title,
                        "category": category,
                        "techniques": techniques,
                        "description": techniques or category,
                        "sql": sql_text,
                        "financial": is_financial,
                    }
                )

    return entries


@lru_cache(maxsize=1)
def _load_dax_measures() -> list[dict[str, Any]]:
    """Parse curated copyable DAX measures from bi/dax_measures.md."""
    dax_path = ROOT_DIR / "bi" / "dax_measures.md"
    if not dax_path.exists():
        return []

    measures: list[dict[str, Any]] = []
    current_section = "General"
    in_dax_block = False
    cur_name: str | None = None
    cur_lines: list[str] = []

    def _flush_measure() -> None:
        if cur_name and cur_lines:
            expr = "\n".join(cur_lines).strip()
            section_lower = current_section.lower()
            name_lower = cur_name.lower()
            is_fin = "financial" in section_lower or any(tok in name_lower for tok in _FINANCIAL_DAX_TOKENS)
            measures.append(
                {
                    "name": cur_name,
                    "category": current_section,
                    "description": f"Power BI semantic measure — {current_section}",
                    "expression": expr,
                    "financial": is_fin,
                }
            )

    for raw_line in dax_path.read_text(encoding="utf-8").splitlines():
        stripped = raw_line.strip()
        if stripped.startswith("## "):
            current_section = re.sub(r"^##\s*\d+\.\s*", "", stripped).strip()
            continue
        if stripped.startswith("```dax"):
            in_dax_block = True
            cur_name = None
            cur_lines = []
            continue
        if stripped.startswith("```") and in_dax_block:
            _flush_measure()
            in_dax_block = False
            cur_name = None
            cur_lines = []
            continue
        if not in_dax_block:
            continue

        if raw_line and not raw_line[0].isspace() and "=" in raw_line:
            _flush_measure()
            name_part = raw_line.split("=", 1)[0].strip()
            cur_name = name_part
            cur_lines = [raw_line]
        elif cur_name is not None:
            if stripped == "" and cur_lines and cur_lines[-1] == "":
                continue
            cur_lines.append(raw_line)

    return measures


def _inspect_star_schema_live() -> dict[str, Any]:
    """Query live PostgreSQL via fleetiq_readonly for analytics.* & ml.* row counts and freshness."""
    tables: list[dict[str, Any]] = []
    latest_date_key: int | None = None
    min_date: str | None = None
    max_date: str | None = None
    latest_ml_run_at: str | None = None

    try:
        with get_readonly_db() as conn, conn.cursor() as cur:
            for schema_name, table_name, kind in _STAR_SCHEMA_TABLES:
                cur.execute(f"SELECT COUNT(*) AS cnt FROM {schema_name}.{table_name};")
                row = cur.fetchone()
                tables.append(
                    {
                        "schema": schema_name,
                        "table": table_name,
                        "full_name": f"{schema_name}.{table_name}",
                        "kind": kind,
                        "row_count": int(row["cnt"]) if row and row.get("cnt") is not None else 0,
                    }
                )

            cur.execute(
                """
                SELECT
                    MAX(date_key) AS latest_date_key,
                    MIN(full_date) AS min_date,
                    MAX(full_date) AS max_date
                FROM analytics.dim_date;
                """
            )
            date_row = cur.fetchone() or {}
            if date_row.get("latest_date_key") is not None:
                latest_date_key = int(date_row["latest_date_key"])
            if date_row.get("min_date") is not None:
                min_date = date_row["min_date"].isoformat() if hasattr(date_row["min_date"], "isoformat") else str(date_row["min_date"])
            if date_row.get("max_date") is not None:
                max_date = date_row["max_date"].isoformat() if hasattr(date_row["max_date"], "isoformat") else str(date_row["max_date"])

            cur.execute("SELECT MAX(created_at) AS latest_ml_run_at FROM ml.model_runs;")
            ml_row = cur.fetchone() or {}
            if ml_row.get("latest_ml_run_at") is not None:
                ts = ml_row["latest_ml_run_at"]
                latest_ml_run_at = ts.isoformat() if hasattr(ts, "isoformat") else str(ts)

        return {
            "connected": True,
            "latest_date_key": latest_date_key,
            "date_range": {"start": min_date, "end": max_date},
            "latest_ml_run_at": latest_ml_run_at,
            "tables": tables,
        }
    except Exception:  # noqa: BLE001
        return {
            "connected": False,
            "latest_date_key": None,
            "date_range": {"start": None, "end": None},
            "latest_ml_run_at": None,
            "tables": [],
        }


def _build_powerbi_connection_info(connected: bool) -> dict[str, Any]:
    settings = get_settings()
    parsed = urlparse(settings.READONLY_DATABASE_URL)
    host = parsed.hostname or "localhost"
    port = parsed.port or 55432
    database = (parsed.path or "/fleetiq").lstrip("/") or "fleetiq"
    return {
        "host": host,
        "port": port,
        "server": f"{host}:{port}",
        "database": database,
        "schema": "analytics",
        "readonly_user": parsed.username or "fleetiq_readonly",
        "connectivity_mode": "Import (recommended) or DirectQuery",
        "embed_configured": settings.powerbi_embed_configured,
        "connected": connected,
    }


@router.get("/summary")
def bi_summary(
    hub_city: str | None = Query(default=None),
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Return live star-schema metadata, KPI catalog, SQL playbook, DAX measures & Power BI setup."""
    effective_hub = resolve_hub_scope(current_user, hub_city)
    include_fin = can_view_financials(current_user)

    schema_status = _inspect_star_schema_live()

    kpi_definitions = [
        {
            **k,
            "source": ", ".join(k["source_tables"]),
            "description": f"{k['category']} KPI ({k['unit']})",
        }
        for k in _KPI_CATALOG
        if include_fin or not k["financial"]
    ]
    sql_playbook = [
        q
        for q in _load_sql_playbook()
        if include_fin
        or (not q["financial"] and q["file"] != "05_financial_profitability_and_failure_impact.sql")
    ]
    dax_measures = [
        m for m in _load_dax_measures() if include_fin or not m["financial"]
    ]
    report_pages = [
        {**p, "page": p["page_number"]}
        for p in _REPORT_PAGES
        if include_fin or not p["financial"]
    ]

    return {
        "status": "connected" if schema_status["connected"] else "degraded",
        "hub_city": effective_hub,
        "role": current_user["role"],
        "financials_included": include_fin,
        "star_schema_status": schema_status,
        "star_schema_tables": schema_status["tables"],
        "latest_data_date": schema_status["date_range"]["end"],
        "latest_ml_run_at": schema_status["latest_ml_run_at"],
        "powerbi_connection": _build_powerbi_connection_info(schema_status["connected"]),
        "kpi_definitions": kpi_definitions,
        "sql_playbook": sql_playbook,
        "dax_measures": dax_measures,
        "report_pages": report_pages,
    }
