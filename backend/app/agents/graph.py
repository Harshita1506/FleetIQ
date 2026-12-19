"""FleetIQ LangGraph Parallel Fan-Out Multi-Agent System.

Architecture:
  1. coordinator_node: Classifies user question, detects optional hub filter &
     delegates to only the relevant subset of specialist agents via LangGraph `Send`
     parallel fan-out.
  2. Four Domain Specialist Nodes (executed in parallel):
       - delivery_analyst        -> Delivery Performance, MoM OTD & Customer SLA diagnostics
       - route_analyst           -> Route efficiency, PostGIS zones & detour bottlenecks
       - vehicle_health_analyst  -> Breakdowns, downtime, ML fuel anomalies & ML maintenance risk
       - financial_analyst       -> Unit economics, operating cost drivers, SLA penalties & failure cost attribution
     (Respects RBAC: `analyst` users cannot invoke `financial_analyst` profitability tools.)
  3. synthesizer_node: Consolidates all grounded specialist findings into a typed
     executive report (summary, root causes, quantified metrics, dynamic evidence-grounded
     recommendations, chart spec, SQL evidence, trace) without ever fabricating numbers.

LLM Provider Support:
  - Google Gemini API (`langchain-google-genai`) when GEMINI_API_KEY is set
  - OpenAI API (`langchain-openai`) when LLM_PROVIDER=openai and OPENAI_API_KEY is set
  - Deterministic grounded synthesis fallback (`mock`) for CI/tests & offline demos
"""

from __future__ import annotations

import asyncio
import json
import logging
import math
import operator
import re
import threading
import time
from collections.abc import AsyncIterator
from typing import Annotated, Any, TypedDict

from langchain_core.messages import HumanMessage, SystemMessage
from langgraph.graph import END, START, StateGraph
from langgraph.types import Send

from backend.app.agents.sql_guardrail import SQLGuardrailError
from backend.app.agents.tools import (
    get_delivery_performance_evidence,
    get_financial_impact_evidence,
    get_route_intelligence_evidence,
    get_vehicle_health_evidence,
    run_readonly_sql_tool,
)
from backend.app.core.config import get_settings

KNOWN_HUBS = ["Bengaluru", "Mumbai", "Delhi NCR", "Hyderabad", "Chennai", "Pune"]
logger = logging.getLogger(__name__)
ALL_SPECIALISTS = [
    "delivery_analyst",
    "route_analyst",
    "vehicle_health_analyst",
    "financial_analyst",
]


class SpecialistFinding(TypedDict):
    agent: str
    title: str
    tool_used: str
    key_metrics: dict[str, Any]
    highlights: list[str]
    table_preview: list[dict[str, Any]]
    sql_executed: list[str]


class FleetGraphState(TypedDict):
    question: str
    user_role: str
    hub_filter: str | None
    period: str | None
    conversation_history: list[dict[str, str]]
    selected_agents: list[str]
    plan_rationale: str
    findings: Annotated[list[SpecialistFinding], operator.add]
    final_report: dict[str, Any]


class SpecialistInput(TypedDict):
    agent: str
    question: str
    hub_filter: str | None
    period: str | None


def _sanitize_llm_error(exc: Exception) -> str:
    msg = str(exc)
    msg = re.sub(r"(key|api_key|token)=([^&\s]+)", r"\1=[REDACTED]", msg, flags=re.IGNORECASE)
    msg = re.sub(r"AIza[0-9A-Za-z_-]{20,}", "[REDACTED_GEMINI_KEY]", msg)
    msg = re.sub(r"sk-[0-9A-Za-z_-]{20,}", "[REDACTED_OPENAI_KEY]", msg)
    return msg


def _get_llm():
    settings = get_settings()
    prov = settings.effective_llm_provider
    if prov == "gemini":
        from langchain_google_genai import ChatGoogleGenerativeAI

        return ChatGoogleGenerativeAI(
            model=settings.LLM_MODEL,
            google_api_key=settings.GEMINI_API_KEY,
            temperature=0.1,
            timeout=settings.LLM_REQUEST_TIMEOUT_SECONDS,
            max_retries=settings.LLM_MAX_RETRIES,
        )
    if prov == "openai":
        from langchain_openai import ChatOpenAI

        return ChatOpenAI(
            model=settings.LLM_MODEL,
            api_key=settings.OPENAI_API_KEY,
            temperature=0.1,
            timeout=settings.LLM_REQUEST_TIMEOUT_SECONDS,
            max_retries=settings.LLM_MAX_RETRIES,
        )
    return None


def _match_hub_text(text: str) -> str | None:
    q = text.lower()
    aliases = {
        "bengaluru": "Bengaluru",
        "bangalore": "Bengaluru",
        "blr": "Bengaluru",
        "mumbai": "Mumbai",
        "bombay": "Mumbai",
        "bom": "Mumbai",
        "delhi": "Delhi NCR",
        "ncr": "Delhi NCR",
        "gurugram": "Delhi NCR",
        "noida": "Delhi NCR",
        "hyderabad": "Hyderabad",
        "hyd": "Hyderabad",
        "chennai": "Chennai",
        "maa": "Chennai",
        "pune": "Pune",
        "pnq": "Pune",
    }
    for key, hub in aliases.items():
        if key in q:
            return hub
    return None


def _detect_hub(
    question: str,
    conversation_history: list[dict[str, str]] | None = None,
) -> str | None:
    direct = _match_hub_text(question)
    if direct is not None:
        return direct
    if conversation_history:
        for turn in reversed(conversation_history[-4:]):
            content = str(turn.get("content") or "")
            prior_hub = _match_hub_text(content)
            if prior_hub is not None:
                return prior_hub
    return None


def _format_history_context(conversation_history: list[dict[str, str]] | None) -> str:
    if not conversation_history:
        return ""
    lines: list[str] = []
    for turn in conversation_history[-4:]:
        sender = str(turn.get("sender") or "user").strip().upper()
        content = str(turn.get("content") or "").strip()
        if content:
            lines.append(f"- {sender}: {content[:400]}")
    if not lines:
        return ""
    return "Recent Conversation Context (last turns):\n" + "\n".join(lines) + "\n\n"


def _rule_based_routing(question: str, user_role: str) -> tuple[list[str], str]:
    q = question.lower()
    selected: list[str] = []

    if any(k in q for k in ("why", "decline", "drop", "root cause", "overall", "executive", "overview", "this month")):
        selected = ["delivery_analyst", "route_analyst", "vehicle_health_analyst", "financial_analyst"]
        rationale = "Cross-cutting diagnostic query requires parallel investigation across Delivery, Route, Vehicle Health, and Financial domains."
    else:
        if any(
            k in q
            for k in (
                "deliver",
                "otd",
                "on-time",
                "on time",
                "delay",
                "driver",
                "failed",
                "pending",
                "sla",
                "customer",
                "account",
                "breach",
                "client",
                "tier",
            )
        ):
            selected.append("delivery_analyst")
        if any(k in q for k in ("route", "zone", "corridor", "distance", "detour", "geo", "map", "congestion", "monsoon")):
            selected.append("route_analyst")
        if any(k in q for k in ("vehicle", "fuel", "maint", "repair", "breakdown", "downtime", "anomal", "risk", "truck")):
            selected.append("vehicle_health_analyst")
        if any(
            k in q
            for k in (
                "cost",
                "revenue",
                "margin",
                "profit",
                "penalt",
                "spend",
                "expense",
                "inr",
                "financial",
                "budget",
                "operating",
                "overhead",
                "wage",
                "lease",
                "p&l",
                "unit economics",
            )
        ):
            selected.append("financial_analyst")
        if not selected:
            selected = ["delivery_analyst", "route_analyst", "vehicle_health_analyst"]
        rationale = f"Routed to specialist domains matching query intent: {', '.join(selected)}."

    # Enforce RBAC: `analyst` role cannot access confidential financial profitability agent
    if user_role == "analyst" and "financial_analyst" in selected:
        selected = [a for a in selected if a != "financial_analyst"]
        if not selected:
            selected = ["delivery_analyst"]
        rationale += " (Financial Analyst omitted per RBAC policy for analyst role.)"

    return selected, rationale


def coordinator_node(state: FleetGraphState) -> dict[str, Any]:
    question = state["question"]
    user_role = state.get("user_role", "admin")
    history = state.get("conversation_history") or []
    # Explicit server-side hub_filter is never overridden by question or history text
    hub = state.get("hub_filter") or _detect_hub(question, history)

    selected, rationale = _rule_based_routing(question, user_role)

    llm = _get_llm()
    if llm is not None:
        try:
            allowed = [a for a in ALL_SPECIALISTS if not (user_role == "analyst" and a == "financial_analyst")]
            history_block = _format_history_context(history)
            prompt = (
                "You are the FleetIQ Coordinator Agent. Choose which specialist agents should investigate "
                f"this logistics business question. Allowed agents: {allowed}.\n"
                'Return strict JSON: {"agents": [...], "rationale": "one sentence"}.\n'
                f"{history_block}"
                f"Question: {question}"
            )
            resp = llm.invoke([SystemMessage(content="Return valid JSON only."), HumanMessage(content=prompt)])
            raw = str(resp.content).strip().removeprefix("```json").removesuffix("```").strip()
            parsed = json.loads(raw)
            cand = [a for a in parsed.get("agents", []) if a in allowed]
            if cand:
                selected = cand
                rationale = str(parsed.get("rationale") or rationale)
        except Exception as exc:  # noqa: BLE001
            logger.warning(
                "Coordinator LLM fallback to deterministic routing (%s): %s",
                type(exc).__name__,
                _sanitize_llm_error(exc),
            )

    return {
        "hub_filter": hub,
        "selected_agents": selected,
        "plan_rationale": rationale,
    }


def fan_out_specialists(state: FleetGraphState) -> list[Send]:
    return [
        Send(
            agent_name,
            {
                "agent": agent_name,
                "question": state["question"],
                "hub_filter": state.get("hub_filter"),
                "period": state.get("period"),
            },
        )
        for agent_name in state["selected_agents"]
    ]


def _num(value: Any, default: float = 0.0) -> float:
    if value is None or value == "":
        return default
    try:
        num = float(value)
        return num if math.isfinite(num) else default
    except (TypeError, ValueError):
        return default


def _int(value: Any, default: int = 0) -> int:
    if value is None or value == "":
        return default
    try:
        return round(float(value))
    except (TypeError, ValueError):
        return default


def _opt_num(value: Any) -> float | None:
    if value is None or value == "":
        return None
    try:
        num = float(value)
        return num if math.isfinite(num) else None
    except (TypeError, ValueError):
        return None


def _fmt_signed(value: Any, suffix: str = "", fallback: str = "N/A") -> str:
    num = _opt_num(value)
    if num is None:
        return fallback
    return f"{num:+g}{suffix}"


def _fmt_pct(value: Any, fallback: str = "N/A") -> str:
    num = _opt_num(value)
    if num is None:
        return fallback
    return f"{num:g}%"


def delivery_analyst_node(inp: SpecialistInput) -> dict[str, Any]:
    data = get_delivery_performance_evidence(
        inp.get("hub_filter"),
        period=inp.get("period"),
        include_customer_sla=True,
    )
    months = data["recent_months"]
    hubs = data["hub_mom_comparison"]
    reasons = data["latest_month_delay_reasons"]
    sla_breaches = data.get("customer_sla_breaches") or []
    sql_queries = list(data.get("sql_queries") or [])

    latest = months[0] if months else {}
    worst_hub = hubs[0] if hubs else {}
    top_reason = reasons[0] if reasons else {}
    top_sla = sla_breaches[0] if sla_breaches else {}

    highlights = []
    if latest:
        mom_txt = _fmt_signed(latest.get("mom_otd_delta_pp"), " pp MoM", "N/A MoM")
        highlights.append(
            f"Latest month ({latest.get('year_month') or 'N/A'}): OTD is {_fmt_pct(latest.get('otd_pct'))} "
            f"({mom_txt}) across {_int(latest.get('total_deliveries')):,} deliveries, "
            f"with avg delay {_num(latest.get('avg_delay_mins')):.2f} mins and {_int(latest.get('failed'))} failed orders."
        )
    if worst_hub:
        highlights.append(
            f"Steepest MoM OTD drop in {worst_hub.get('hub_city') or 'N/A'}: "
            f"{_fmt_pct(worst_hub.get('prev_otd_pct'))} -> {_fmt_pct(worst_hub.get('current_otd_pct'))} "
            f"({_fmt_signed(worst_hub.get('otd_delta_pp'), ' pp')}), failure rate {_fmt_pct(worst_hub.get('fail_rate_pct'))}."
        )
    if top_reason:
        highlights.append(
            f"Top delay driver in latest month: '{top_reason.get('delay_reason') or 'unspecified'}' "
            f"({_int(top_reason.get('delayed_deliveries'))} delayed deliveries, avg {_num(top_reason.get('avg_delay_mins')):.2f} mins)."
        )
    if top_sla:
        highlights.append(
            f"Top customer SLA exposure: {top_sla.get('company_name') or 'N/A'} "
            f"({top_sla.get('customer_code') or 'N/A'}, {top_sla.get('contract_tier') or 'N/A'} "
            f"{_num(top_sla.get('sla_window_hours')):g}h SLA in {top_sla.get('hub_city') or 'N/A'}) — "
            f"{_int(top_sla.get('sla_breaches'))} SLA breaches, {_fmt_pct(top_sla.get('otd_pct'))} OTD, "
            f"avg delay {_num(top_sla.get('avg_delay_mins')):.2f} mins."
        )

    q_lower = inp["question"].lower()
    is_customer_query = any(k in q_lower for k in ("customer", "account", "client", "sla", "breach"))
    table_preview = sla_breaches[:6] if (is_customer_query and sla_breaches) else hubs[:6]

    finding: SpecialistFinding = {
        "agent": "delivery_analyst",
        "title": "Delivery Performance Analyst",
        "tool_used": data["tool"],
        "key_metrics": {
            "latest_month": latest.get("year_month"),
            "latest_otd_pct": latest.get("otd_pct"),
            "mom_otd_delta_pp": latest.get("mom_otd_delta_pp"),
            "avg_delay_mins": latest.get("avg_delay_mins"),
            "worst_hub": worst_hub.get("hub_city"),
            "worst_hub_delta_pp": worst_hub.get("otd_delta_pp"),
            "top_delay_reason": top_reason.get("delay_reason"),
            "top_sla_breach_customer": top_sla.get("company_name"),
            "top_sla_breach_code": top_sla.get("customer_code"),
            "top_sla_breach_count": top_sla.get("sla_breaches"),
            "top_sla_breach_otd_pct": top_sla.get("otd_pct"),
        },
        "highlights": highlights,
        "table_preview": table_preview,
        "sql_executed": sql_queries,
    }
    return {"findings": [finding]}


def route_analyst_node(inp: SpecialistInput) -> dict[str, Any]:
    data = get_route_intelligence_evidence(inp.get("hub_filter"), period=inp.get("period"))
    zones = data["worst_zones_latest_month"]
    routes = data["worst_routes_latest_month"]
    sql_queries = list(data.get("sql_queries") or [])

    highlights = []
    if zones:
        z0 = zones[0]
        top3 = ", ".join(f"{z.get('zone_code') or 'N/A'} ({_fmt_pct(z.get('otd_pct'))} OTD)" for z in zones[:3])
        highlights.append(f"Lowest-performing PostGIS zones in latest month: {top3}.")
        highlights.append(
            f"Worst zone {z0.get('zone_code') or 'N/A'} ({z0.get('hub_city') or 'N/A'}) averaged "
            f"{_num(z0.get('avg_delay_mins')):.2f} mins delay "
            f"with route distance efficiency {_fmt_pct(z0.get('route_efficiency_pct'))}."
        )
    if routes:
        r0 = routes[0]
        highlights.append(
            f"Most disrupted corridor: {r0.get('route_code') or 'N/A'} ({r0.get('hub_city') or 'N/A'}) — "
            f"actual {_num(r0.get('actual_km')):.2f} km vs planned {_num(r0.get('planned_km')):.2f} km "
            f"({_fmt_pct(r0.get('efficiency_pct'))} efficiency, {_fmt_pct(r0.get('otd_pct'))} OTD)."
        )

    finding: SpecialistFinding = {
        "agent": "route_analyst",
        "title": "Route Intelligence Analyst",
        "tool_used": data["tool"],
        "key_metrics": {
            "worst_zone": zones[0]["zone_code"] if zones else None,
            "worst_zone_hub": zones[0].get("hub_city") if zones else None,
            "worst_zone_otd_pct": zones[0]["otd_pct"] if zones else None,
            "worst_route": routes[0]["route_code"] if routes else None,
            "worst_route_efficiency_pct": routes[0]["efficiency_pct"] if routes else None,
        },
        "highlights": highlights,
        "table_preview": zones[:6],
        "sql_executed": sql_queries,
    }
    return {"findings": [finding]}


def vehicle_health_analyst_node(inp: SpecialistInput) -> dict[str, Any]:
    data = get_vehicle_health_evidence(inp.get("hub_filter"), period=inp.get("period"))
    maint = data["maintenance_monthly_trend"]
    high_risk = data["top_maintenance_risk_vehicles"]
    anoms = data["top_fuel_anomaly_vehicles"]
    sql_queries = list(data.get("sql_queries") or [])

    latest_m = maint[0] if maint else {}
    prev_m = maint[1] if len(maint) > 1 else {}
    high_tier_cnt = sum(1 for v in high_risk if v.get("risk_tier") == "HIGH")

    highlights = []
    if latest_m:
        delta_down = round(_num(latest_m.get("total_downtime_hrs")) - _num(prev_m.get("total_downtime_hrs")), 1) if prev_m else None
        delta_txt = _fmt_signed(delta_down, " hrs MoM", "N/A MoM")
        highlights.append(
            f"Latest month ({latest_m.get('year_month') or 'N/A'}): {_int(latest_m.get('unplanned_breakdowns'))} unplanned breakdowns, "
            f"{_num(latest_m.get('total_downtime_hrs')):.1f} hrs downtime ({delta_txt}), "
            f"₹{_num(latest_m.get('repair_cost_inr')):,.0f} repair spend."
        )
    if high_risk:
        v0 = high_risk[0]
        highlights.append(
            f"ML Preventive Maintenance Risk flags {high_tier_cnt} top HIGH-risk assets — highest risk: "
            f"{v0.get('registration_no') or 'N/A'} ({v0.get('hub_city') or 'N/A'}, {v0.get('vehicle_type') or 'N/A'}, "
            f"{_num(v0.get('risk_probability')) * 100:.1f}% 30-day breakdown probability, "
            f"{_num(v0.get('km_since_service')):,.0f} km since service)."
        )
    if anoms:
        a0 = anoms[0]
        highlights.append(
            f"ML Fuel Anomaly Detector highlights {a0.get('registration_no') or 'N/A'} ({a0.get('hub_city') or 'N/A'}) with "
            f"{_int(a0.get('anomaly_count'))} anomalous refuels (avg {_num(a0.get('avg_anom_km_per_unit')):.2f} vs "
            f"rated {_num(a0.get('rated_km_per_unit')):.2f} km/unit)."
        )

    finding: SpecialistFinding = {
        "agent": "vehicle_health_analyst",
        "title": "Vehicle Health & ML Analyst",
        "tool_used": data["tool"],
        "key_metrics": {
            "latest_unplanned_breakdowns": latest_m.get("unplanned_breakdowns"),
            "latest_downtime_hrs": latest_m.get("total_downtime_hrs"),
            "high_risk_count": high_tier_cnt,
            "top_risk_vehicle": high_risk[0]["registration_no"] if high_risk else None,
            "top_risk_prob": high_risk[0]["risk_probability"] if high_risk else None,
            "top_fuel_anomaly_vehicle": anoms[0]["registration_no"] if anoms else None,
            "top_fuel_anomaly_count": anoms[0].get("anomaly_count") if anoms else None,
        },
        "highlights": highlights,
        "table_preview": high_risk[:6],
        "sql_executed": sql_queries,
    }
    return {"findings": [finding]}


def financial_analyst_node(inp: SpecialistInput) -> dict[str, Any]:
    data = get_financial_impact_evidence(inp.get("hub_filter"), period=inp.get("period"))
    monthly = data["monthly_financials"]
    fail_cost = data["latest_month_failure_delay_cost"]
    op_costs = data.get("operating_cost_breakdown") or []
    sql_queries = list(data.get("sql_queries") or [])

    latest = monthly[0] if monthly else {}
    prev = monthly[1] if len(monthly) > 1 else {}
    top_op_cost = op_costs[0] if op_costs else {}

    highlights = []
    if latest:
        pen_delta = (_num(latest.get("penalty_cost_inr")) - _num(prev.get("penalty_cost_inr"))) if prev else None
        pen_delta_txt = f"{pen_delta:+,.0f} INR MoM" if pen_delta is not None else "N/A MoM"
        net_op_txt = (
            f", Net Operating Profit ₹{_num(latest.get('net_operating_profit_inr')):,.0f}"
            if latest.get("net_operating_profit_inr") is not None
            else ""
        )
        highlights.append(
            f"Latest month ({latest.get('year_month') or 'N/A'}): Revenue ₹{_num(latest.get('revenue_inr')):,.0f}, "
            f"Gross Margin ₹{_num(latest.get('gross_margin_inr')):,.0f}{net_op_txt}, "
            f"Full Cost per Successful Delivery ₹{_num(latest.get('cost_per_successful_delivery_inr')):,.2f}."
        )
        highlights.append(
            f"SLA & Failure Penalties reached ₹{_num(latest.get('penalty_cost_inr')):,.0f} "
            f"({pen_delta_txt}) across {_int(latest.get('failed_deliveries'))} failed deliveries."
        )
    if top_op_cost:
        highlights.append(
            f"Top operating cost driver: '{top_op_cost.get('cost_category') or 'unknown'}' "
            f"(₹{_num(top_op_cost.get('period_total_inr')):,.0f} period total, "
            f"₹{_num(top_op_cost.get('latest_month_inr')):,.0f} latest month, "
            f"{_fmt_pct(top_op_cost.get('share_pct'))} share)."
        )
    if fail_cost:
        fc0 = fail_cost[0]
        highlights.append(
            f"Largest financial leakage category: '{fc0.get('outcome_group') or 'unknown'}' "
            f"(₹{_num(fc0.get('penalty_inr')):,.0f} in SLA penalties across {_int(fc0.get('deliveries'))} orders)."
        )

    q_lower = inp["question"].lower()
    is_op_cost_query = any(k in q_lower for k in ("operating", "cost driver", "driving", "overhead", "wage", "lease", "expense", "spend"))
    table_preview = op_costs[:6] if (is_op_cost_query and op_costs) else fail_cost[:6]

    finding: SpecialistFinding = {
        "agent": "financial_analyst",
        "title": "Financial & Unit Economics Analyst",
        "tool_used": data["tool"],
        "key_metrics": {
            "latest_revenue_inr": latest.get("revenue_inr"),
            "latest_penalty_inr": latest.get("penalty_cost_inr"),
            "cost_per_successful_delivery_inr": latest.get("cost_per_successful_delivery_inr"),
            "latest_gross_margin_inr": latest.get("gross_margin_inr"),
            "latest_net_operating_profit_inr": latest.get("net_operating_profit_inr"),
            "top_operating_cost_category": top_op_cost.get("cost_category"),
            "top_operating_cost_inr": top_op_cost.get("period_total_inr"),
            "top_operating_cost_share_pct": top_op_cost.get("share_pct"),
            "top_leakage_group": fail_cost[0].get("outcome_group") if fail_cost else None,
        },
        "highlights": highlights,
        "table_preview": table_preview,
        "sql_executed": sql_queries,
    }
    return {"findings": [finding]}


def _build_dynamic_recommendations(state: FleetGraphState) -> list[str]:
    """Build recommendations strictly from specialists that actually ran and their grounded metrics."""
    findings = state["findings"]
    by_agent = {f["agent"]: f for f in findings}
    recommendations: list[str] = []

    if "delivery_analyst" in by_agent:
        km = by_agent["delivery_analyst"]["key_metrics"]
        if km.get("top_sla_breach_customer"):
            recommendations.append(
                f"Prioritize SLA remediation for {km['top_sla_breach_customer']} "
                f"({km.get('top_sla_breach_code') or 'account'} — {_int(km.get('top_sla_breach_count'))} breaches, "
                f"{_fmt_pct(km.get('top_sla_breach_otd_pct'))} OTD) with tighter dispatch cutoffs and dedicated standby capacity."
            )
        elif km.get("worst_hub"):
            delta_txt = _fmt_signed(km.get("worst_hub_delta_pp"), " pp MoM", "MoM shift")
            reason_clause = (
                f" targeting '{km['top_delay_reason']}' delays"
                if km.get("top_delay_reason")
                else ""
            )
            recommendations.append(
                f"Rebalance dispatch buffers in {km['worst_hub']} ({delta_txt}){reason_clause} to recover on-time delivery rate."
            )
        elif km.get("latest_otd_pct") is not None:
            recommendations.append(
                f"Address delivery delays (current OTD {_fmt_pct(km.get('latest_otd_pct'))}, "
                f"avg delay {_num(km.get('avg_delay_mins')):.1f} mins) through hub-level wave scheduling."
            )

    if "route_analyst" in by_agent:
        km = by_agent["route_analyst"]["key_metrics"]
        worst_zone = km.get("worst_zone")
        worst_route = km.get("worst_route")
        if worst_zone and worst_route:
            recommendations.append(
                f"Re-route corridor {worst_route} ({_fmt_pct(km.get('worst_route_efficiency_pct'))} distance efficiency) "
                f"and add congestion buffers for zone {worst_zone} ({_fmt_pct(km.get('worst_zone_otd_pct'))} OTD)."
            )
        elif worst_zone:
            recommendations.append(
                f"Apply dynamic congestion buffers and alternate staging in zone {worst_zone} ({_fmt_pct(km.get('worst_zone_otd_pct'))} OTD)."
            )
        elif worst_route:
            recommendations.append(
                f"Audit detour variance on corridor {worst_route} ({_fmt_pct(km.get('worst_route_efficiency_pct'))} distance efficiency)."
            )

    if "vehicle_health_analyst" in by_agent:
        km = by_agent["vehicle_health_analyst"]["key_metrics"]
        if km.get("top_risk_vehicle"):
            prob_txt = (
                f"{_num(km.get('top_risk_prob')) * 100:.1f}%"
                if _opt_num(km.get("top_risk_prob")) is not None
                else "elevated"
            )
            recommendations.append(
                f"Schedule immediate preventive workshop inspection for {km['top_risk_vehicle']} "
                f"({prob_txt} 30-day breakdown probability) to prevent unplanned roadside downtime."
            )
        if km.get("top_fuel_anomaly_vehicle"):
            recommendations.append(
                f"Audit fuel logs and run injector diagnostics on {km['top_fuel_anomaly_vehicle']} "
                f"({_int(km.get('top_fuel_anomaly_count'))} anomalous refuels flagged by Isolation Forest)."
            )

    # Strictly gated: only emit financial recommendations when financial_analyst actually ran
    if "financial_analyst" in by_agent:
        km = by_agent["financial_analyst"]["key_metrics"]
        if km.get("top_operating_cost_category"):
            recommendations.append(
                f"Review '{km['top_operating_cost_category']}' operating spend "
                f"(₹{_num(km.get('top_operating_cost_inr')):,.0f}, {_fmt_pct(km.get('top_operating_cost_share_pct'))} share) "
                f"for hub-level utilization and fixed-cost efficiency."
            )
        if _opt_num(km.get("latest_penalty_inr")) is not None or _opt_num(km.get("cost_per_successful_delivery_inr")) is not None:
            leak_clause = f" starting with '{km['top_leakage_group']}'" if km.get("top_leakage_group") else ""
            recommendations.append(
                f"Target SLA penalty reduction (₹{_num(km.get('latest_penalty_inr')):,.0f} latest month){leak_clause} "
                f"to lower full Cost per Successful Delivery (₹{_num(km.get('cost_per_successful_delivery_inr')):,.2f})."
            )

    if not recommendations:
        hub_scope = state.get("hub_filter") or "active metro hubs"
        recommendations.append(
            f"Continue monitoring operational KPIs across {hub_scope} and expand the selected period if more history is needed."
        )

    return recommendations


def _collect_specialist_sql(findings: list[SpecialistFinding]) -> list[str]:
    seen: set[str] = set()
    ordered: list[str] = []
    for f in findings:
        for q in f.get("sql_executed") or []:
            if q and q not in seen:
                seen.add(q)
                ordered.append(q)
    return ordered


def _deterministic_synthesis(state: FleetGraphState) -> dict[str, Any]:
    findings = state["findings"]
    root_causes: list[str] = []
    for f in findings:
        root_causes.extend(f["highlights"])

    recommendations = _build_dynamic_recommendations(state)

    summary_parts = [f["highlights"][0] for f in findings if f["highlights"]]
    summary = " ".join(summary_parts) if summary_parts else "Investigation completed across selected fleet modules."

    # Build a grounded chart spec from delivery hub MoM / customer SLA breaches or first available numeric table
    chart_spec = None
    for f in findings:
        if f["agent"] == "delivery_analyst" and f["table_preview"]:
            first_row = f["table_preview"][0]
            if "otd_delta_pp" in first_row and "hub_city" in first_row:
                chart_spec = {
                    "title": "Hub Month-over-Month OTD Shift (pp)",
                    "xKey": "hub_city",
                    "yKey": "otd_delta_pp",
                    "data": f["table_preview"],
                }
                break
            if "sla_breaches" in first_row and "company_name" in first_row:
                chart_spec = {
                    "title": "Top Customer SLA Breaches",
                    "xKey": "company_name",
                    "yKey": "sla_breaches",
                    "data": f["table_preview"],
                }
                break
    if chart_spec is None and findings and findings[0]["table_preview"]:
        first_tbl = findings[0]["table_preview"]
        keys = list(first_tbl[0].keys())
        num_key = next((k for k in keys if isinstance(first_tbl[0][k], (int, float))), None)
        if num_key:
            chart_spec = {
                "title": f"{findings[0]['title']} — Key Breakdown",
                "xKey": keys[0],
                "yKey": num_key,
                "data": first_tbl,
            }

    return {
        "executive_summary": summary,
        "root_causes": root_causes,
        "recommendations": recommendations,
        "specialist_findings": findings,
        "sql_executed": _collect_specialist_sql(findings),
        "chart_spec": chart_spec,
        "hub_filter": state.get("hub_filter"),
        "period": state.get("period"),
        "plan_rationale": state.get("plan_rationale"),
        "grounding_note": "All figures are computed directly from PostgreSQL (analytics.*, ops.*, ml.*) via audited read-only tools.",
    }


def synthesizer_node(state: FleetGraphState) -> dict[str, Any]:
    base_report = _deterministic_synthesis(state)
    llm = _get_llm()
    if llm is None:
        return {"final_report": base_report}

    try:
        evidence_blob = json.dumps(
            [
                {
                    "agent": f["title"],
                    "key_metrics": f["key_metrics"],
                    "highlights": f["highlights"],
                    "sample_rows": f["table_preview"][:4],
                }
                for f in state["findings"]
            ],
            indent=2,
        )
        history_block = _format_history_context(state.get("conversation_history"))
        system_msg = (
            "You are the FleetIQ Evidence & Recommendation Synthesizer. "
            "Write a crisp, executive, evidence-backed response strictly grounded in the JSON findings provided. "
            "NEVER invent any numbers, percentages, vehicle IDs, or rupee figures not present in the evidence. "
            "NEVER emit financial figures or financial recommendations if the Financial & Unit Economics Analyst did not run. "
            'Return strict JSON with keys: "executive_summary" (2-4 sentences), '
            '"root_causes" (list of 3-5 concise quantified strings), '
            '"recommendations" (list of 2-4 concrete operational actions grounded in the executed specialists).'
        )
        human_msg = (
            f"{history_block}"
            f"Business Question: {state['question']}\n\n"
            f"Grounded Evidence:\n{evidence_blob}"
        )
        resp = llm.invoke([SystemMessage(content=system_msg), HumanMessage(content=human_msg)])
        raw = str(resp.content).strip().removeprefix("```json").removesuffix("```").strip()
        parsed = json.loads(raw)
        if parsed.get("executive_summary"):
            base_report["executive_summary"] = str(parsed["executive_summary"])
        if isinstance(parsed.get("root_causes"), list) and parsed["root_causes"]:
            base_report["root_causes"] = [str(x) for x in parsed["root_causes"]]
        if isinstance(parsed.get("recommendations"), list) and parsed["recommendations"]:
            base_report["recommendations"] = [str(x) for x in parsed["recommendations"]]
    except Exception as exc:  # noqa: BLE001
        logger.warning(
            "Synthesizer LLM fallback to deterministic synthesis (%s): %s",
            type(exc).__name__,
            _sanitize_llm_error(exc),
        )

    return {"final_report": base_report}


def build_fleetiq_graph():
    builder = StateGraph(FleetGraphState)
    builder.add_node("coordinator", coordinator_node)
    builder.add_node("delivery_analyst", delivery_analyst_node)
    builder.add_node("route_analyst", route_analyst_node)
    builder.add_node("vehicle_health_analyst", vehicle_health_analyst_node)
    builder.add_node("financial_analyst", financial_analyst_node)
    builder.add_node("synthesizer", synthesizer_node)

    builder.add_edge(START, "coordinator")
    builder.add_conditional_edges("coordinator", fan_out_specialists, ALL_SPECIALISTS)
    for sp in ALL_SPECIALISTS:
        builder.add_edge(sp, "synthesizer")
    builder.add_edge("synthesizer", END)
    return builder.compile()


FLEETIQ_GRAPH = build_fleetiq_graph()


def run_investigation(
    question: str,
    user_role: str = "admin",
    hub_filter: str | None = None,
    custom_sql: str | None = None,
    *,
    period: str | None = None,
    conversation_history: list[dict[str, str]] | None = None,
) -> dict[str, Any]:
    t0 = time.perf_counter()
    sql_result = None
    sql_executed: list[str] = []

    if custom_sql:
        try:
            sql_result = run_readonly_sql_tool(custom_sql, user_role=user_role)
            sql_executed.append(sql_result["sql"])
        except SQLGuardrailError as exc:
            return {
                "status": "blocked",
                "error": str(exc),
                "latency_ms": int((time.perf_counter() - t0) * 1000),
            }

    final_state = FLEETIQ_GRAPH.invoke(
        {
            "question": question,
            "user_role": user_role,
            "hub_filter": hub_filter,
            "period": period,
            "conversation_history": list(conversation_history or []),
            "selected_agents": [],
            "plan_rationale": "",
            "findings": [],
            "final_report": {},
        }
    )

    report = final_state["final_report"]
    for q in _collect_specialist_sql(final_state["findings"]):
        if q not in sql_executed:
            sql_executed.append(q)
    report["sql_executed"] = list(sql_executed)
    if sql_result:
        report["custom_sql_result"] = sql_result

    latency_ms = int((time.perf_counter() - t0) * 1000)
    settings = get_settings()
    return {
        "status": "success",
        "report": report,
        "agents_invoked": final_state["selected_agents"],
        "tools_called": [f["tool_used"] for f in final_state["findings"]],
        "sql_executed": sql_executed,
        "llm_provider": settings.effective_llm_provider,
        "llm_model": settings.LLM_MODEL,
        "latency_ms": latency_ms,
    }


async def stream_investigation(
    question: str,
    user_role: str = "admin",
    hub_filter: str | None = None,
    custom_sql: str | None = None,
    *,
    period: str | None = None,
    conversation_history: list[dict[str, str]] | None = None,
) -> AsyncIterator[dict[str, Any]]:
    """Yields real-time SSE events without blocking the FastAPI asyncio event loop."""
    t0 = time.perf_counter()
    settings = get_settings()
    sql_result = None
    sql_executed: list[str] = []

    if custom_sql:
        try:
            sql_result = await asyncio.to_thread(run_readonly_sql_tool, custom_sql, user_role)
            sql_executed.append(sql_result["sql"])
            yield {"event": "sql_result", "data": sql_result}
        except SQLGuardrailError as exc:
            yield {
                "event": "error",
                "data": {
                    "status": "blocked",
                    "error": str(exc),
                    "agents_invoked": [],
                    "tools_called": ["execute_safe_readonly_sql"],
                    "sql_executed": [],
                    "llm_provider": settings.effective_llm_provider,
                    "llm_model": settings.LLM_MODEL,
                    "latency_ms": int((time.perf_counter() - t0) * 1000),
                },
            }
            return
        except Exception as exc:  # noqa: BLE001
            yield {
                "event": "error",
                "data": {
                    "status": "error",
                    "error": f"Custom SQL execution error: {exc}",
                    "agents_invoked": [],
                    "tools_called": ["execute_safe_readonly_sql"],
                    "sql_executed": [],
                    "llm_provider": settings.effective_llm_provider,
                    "llm_model": settings.LLM_MODEL,
                    "latency_ms": int((time.perf_counter() - t0) * 1000),
                },
            }
            return

    yield {
        "event": "status",
        "data": {
            "step": "coordinator",
            "message": "Coordinator analyzing question and selecting domain specialists...",
            "provider": settings.effective_llm_provider,
        },
    }

    init_state: FleetGraphState = {
        "question": question,
        "user_role": user_role,
        "hub_filter": hub_filter,
        "period": period,
        "conversation_history": list(conversation_history or []),
        "selected_agents": [],
        "plan_rationale": "",
        "findings": [],
        "final_report": {},
    }

    agents_invoked: list[str] = []
    tools_called: list[str] = ["execute_safe_readonly_sql"] if sql_result else []
    final_report: dict[str, Any] = {}

    loop = asyncio.get_running_loop()
    queue: asyncio.Queue[tuple[str, Any]] = asyncio.Queue()

    def _run_graph_stream() -> None:
        try:
            for chunk in FLEETIQ_GRAPH.stream(init_state, stream_mode="updates"):
                loop.call_soon_threadsafe(queue.put_nowait, ("chunk", chunk))
            loop.call_soon_threadsafe(queue.put_nowait, ("end", None))
        except Exception as exc:  # noqa: BLE001
            loop.call_soon_threadsafe(queue.put_nowait, ("error", exc))

    worker = threading.Thread(target=_run_graph_stream, daemon=True)
    worker.start()

    try:
        while True:
            kind, payload = await queue.get()
            if kind == "end":
                break
            if kind == "error":
                yield {
                    "event": "error",
                    "data": {
                        "status": "error",
                        "error": str(payload),
                        "agents_invoked": agents_invoked,
                        "tools_called": tools_called,
                        "sql_executed": sql_executed,
                        "llm_provider": settings.effective_llm_provider,
                        "llm_model": settings.LLM_MODEL,
                        "latency_ms": int((time.perf_counter() - t0) * 1000),
                    },
                }
                return

            chunk = payload
            for node_name, update in chunk.items():
                if node_name == "coordinator":
                    agents_invoked = update.get("selected_agents", [])
                    yield {
                        "event": "plan",
                        "data": {
                            "selected_agents": agents_invoked,
                            "hub_filter": update.get("hub_filter"),
                            "period": period,
                            "rationale": update.get("plan_rationale"),
                        },
                    }
                elif node_name in ALL_SPECIALISTS:
                    for f in update.get("findings", []):
                        tools_called.append(f["tool_used"])
                        for q in f.get("sql_executed") or []:
                            if q and q not in sql_executed:
                                sql_executed.append(q)
                        yield {
                            "event": "agent_finding",
                            "data": {
                                "agent": f["agent"],
                                "title": f["title"],
                                "tool_used": f["tool_used"],
                                "key_metrics": f["key_metrics"],
                                "highlights": f["highlights"],
                                "sql_executed": f.get("sql_executed", []),
                            },
                        }
                elif node_name == "synthesizer":
                    final_report = update.get("final_report", {})
                    final_report["sql_executed"] = list(sql_executed)
                    if sql_result:
                        final_report["custom_sql_result"] = sql_result
                    yield {
                        "event": "synthesis",
                        "data": final_report,
                    }
    finally:
        worker.join(timeout=1.0)

    if sql_result and "custom_sql_result" not in final_report:
        final_report["custom_sql_result"] = sql_result
    final_report["sql_executed"] = list(sql_executed)

    latency_ms = int((time.perf_counter() - t0) * 1000)
    yield {
        "event": "done",
        "data": {
            "status": "success",
            "agents_invoked": agents_invoked,
            "tools_called": tools_called,
            "sql_executed": sql_executed,
            "llm_provider": settings.effective_llm_provider,
            "llm_model": settings.LLM_MODEL,
            "latency_ms": latency_ms,
            "report": final_report,
        },
    }
