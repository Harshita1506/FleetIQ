"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  Database,
  Loader2,
  MessageSquare,
  Plus,
  Send,
  ShieldAlert,
  Sparkles,
  Table2,
  Terminal,
  Trash2,
  X,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { PERIOD_OPTIONS, useAuth } from "@/context/AuthContext";
import { apiFetch, streamInvestigationSSE } from "@/lib/api";
import { StatusBadge } from "@/components/ui/StatusBadge";

interface StarterPrompt {
  text: string;
  tag: string;
  financialOnly?: boolean;
}

const ALL_STARTER_PROMPTS: StarterPrompt[] = [
  {
    text: "Why did on-time delivery performance decline this month?",
    tag: "Root Cause · MoM OTD",
  },
  {
    text: "Which hubs are underperforming on OTD and delay?",
    tag: "Hub Command · SLA",
  },
  {
    text: "Which routes and PostGIS zones contribute most to delays?",
    tag: "Geospatial · Corridors",
  },
  {
    text: "Which vehicles have high maintenance risk or abnormal fuel consumption?",
    tag: "Vehicle Health · ML",
  },
  {
    text: "Which customers are experiencing SLA breaches?",
    tag: "Customer Accounts · SLA",
  },
  {
    text: "What is driving operating costs and SLA failure penalties?",
    tag: "Financials · Unit Economics",
    financialOnly: true,
  },
];

interface TraceEvent {
  type: string;
  label: string;
  detail?: string;
}

interface SpecialistFinding {
  agent?: string;
  title: string;
  tool_used?: string;
  key_metrics?: Record<string, unknown>;
  highlights?: string[];
  table_preview?: Array<Record<string, unknown>>;
  sql_executed?: string[];
}

interface ChartSpec {
  title: string;
  xKey: string;
  yKey: string;
  data: Array<Record<string, unknown>>;
}

interface StructuredPayload {
  executive_summary?: string;
  root_causes?: string[];
  recommendations?: string[];
  specialist_findings?: SpecialistFinding[];
  chart_spec?: ChartSpec | null;
  hub_filter?: string | null;
  period?: string | null;
  plan_rationale?: string | null;
  grounding_note?: string | null;
}

interface CopilotMessage {
  message_id: string;
  sender: "user" | "assistant";
  content: string;
  structured_payload?: StructuredPayload | null;
  created_at?: string;
}

interface SessionItem {
  session_id: string;
  title: string;
  created_at?: string;
  updated_at?: string;
}

interface SqlSandboxResult {
  sql: string;
  row_count: number;
  rows: Array<Record<string, unknown>>;
}

function formatMetricKey(key: string): string {
  return key
    .replace(/_/g, " ")
    .replace(/\bpct\b/gi, "%")
    .replace(/\binr\b/gi, "₹")
    .replace(/\bpp\b/gi, "pp")
    .replace(/\b\w/g, (m) => m.toUpperCase());
}

function formatMetricValue(val: unknown): string {
  if (val === null || val === undefined || val === "") return "—";
  if (typeof val === "number") {
    if (!Number.isFinite(val)) return "—";
    return Number.isInteger(val)
      ? val.toLocaleString("en-IN")
      : val.toLocaleString("en-IN", { maximumFractionDigits: 2 });
  }
  if (typeof val === "boolean") return val ? "Yes" : "No";
  return String(val);
}

function formatPeriodLabel(periodValue: string | null | undefined): string {
  if (!periodValue) return "Full 18 Months";
  const match = PERIOD_OPTIONS.find((p) => p.value === periodValue);
  return match ? match.label : periodValue;
}

function CopilotInner() {
  const { user, hubFilter, periodFilter, canViewFinancials } = useAuth();
  const searchParams = useSearchParams();

  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<CopilotMessage[]>([]);
  const [question, setQuestion] = useState("");
  const [running, setRunning] = useState(false);
  const [liveTrace, setLiveTrace] = useState<TraceEvent[]>([]);
  const [copilotError, setCopilotError] = useState<string | null>(null);
  const [loadingSessions, setLoadingSessions] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);

  // Saved-thread deletion confirmation state
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingSessionId, setDeletingSessionId] = useState<string | null>(null);

  // Collapsible SQL Evidence & Table Preview state per specialist card
  const [expandedEvidence, setExpandedEvidence] = useState<Record<string, boolean>>({});
  const [copiedSqlKey, setCopiedSqlKey] = useState<string | null>(null);

  // Guarded Read-Only SQL Sandbox state
  const [showSql, setShowSql] = useState(false);
  const [sqlText, setSqlText] = useState(
    "SELECT hub_city, COUNT(*) AS deliveries, ROUND(AVG(delay_minutes), 2) AS avg_delay\nFROM analytics.fact_deliveries\nGROUP BY hub_city\nORDER BY avg_delay DESC;"
  );
  const [sqlRunning, setSqlRunning] = useState(false);
  const [sqlResult, setSqlResult] = useState<SqlSandboxResult | null>(null);
  const [sqlError, setSqlError] = useState<string | null>(null);

  const visibleStarterPrompts = useMemo(
    () => ALL_STARTER_PROMPTS.filter((p) => !p.financialOnly || canViewFinancials),
    [canViewFinancials]
  );

  const turnCount = useMemo(
    () => messages.filter((m) => m.sender === "user").length,
    [messages]
  );

  const activePeriodLabel = useMemo(
    () => formatPeriodLabel(periodFilter),
    [periodFilter]
  );

  const loadSessions = useCallback(() => {
    setLoadingSessions(true);
    setCopilotError(null);
    apiFetch<{ sessions: SessionItem[] }>("/api/ai/sessions")
      .then((res) => setSessions(res.sessions || []))
      .catch((err) => {
        setCopilotError(err instanceof Error ? err.message : "Failed to load saved sessions");
      })
      .finally(() => setLoadingSessions(false));
  }, []);

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  useEffect(() => {
    const initialQ = searchParams.get("q");
    const initialSql = searchParams.get("sql");
    if (initialQ) setQuestion(initialQ);
    if (initialSql) {
      setSqlText(initialSql);
      setShowSql(true);
    }
  }, [searchParams]);

  const selectSession = async (sid: string) => {
    setActiveSessionId(sid);
    setConfirmDeleteId(null);
    setCopilotError(null);
    setLiveTrace([]);
    setLoadingMessages(true);
    try {
      const res = await apiFetch<{ messages: CopilotMessage[] }>(
        `/api/ai/sessions/${sid}/messages`
      );
      setMessages(res.messages || []);
    } catch (err) {
      setCopilotError(
        err instanceof Error ? err.message : "Failed to load conversation messages"
      );
    } finally {
      setLoadingMessages(false);
    }
  };

  const handleDeleteSession = async (sid: string) => {
    setDeletingSessionId(sid);
    setCopilotError(null);
    try {
      await apiFetch(`/api/ai/sessions/${sid}`, { method: "DELETE" });
      setSessions((prev) => prev.filter((s) => s.session_id !== sid));
      if (activeSessionId === sid) {
        setActiveSessionId(null);
        setMessages([]);
        setLiveTrace([]);
      }
      setConfirmDeleteId(null);
    } catch (err) {
      setCopilotError(
        err instanceof Error ? err.message : "Failed to delete conversation thread"
      );
    } finally {
      setDeletingSessionId(null);
    }
  };

  const toggleEvidence = (key: string) => {
    setExpandedEvidence((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleCopySql = async (key: string, sql: string) => {
    try {
      await navigator.clipboard.writeText(sql);
      setCopiedSqlKey(key);
      window.setTimeout(() => {
        setCopiedSqlKey((cur) => (cur === key ? null : cur));
      }, 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const loadSqlIntoSandbox = (sql: string) => {
    setSqlText(sql);
    setShowSql(true);
    setSqlError(null);
    setSqlResult(null);
  };

  const askQuestion = async (promptText?: string) => {
    const q = (promptText ?? question).trim();
    if (!q || running) return;

    setQuestion("");
    setCopilotError(null);
    setRunning(true);
    setLiveTrace([
      {
        type: "start",
        label: `Dispatching to FleetIQ Coordinator Agent (${hubFilter || "All India"} · ${activePeriodLabel})...`,
      },
    ]);
    setMessages((prev) => [
      ...prev,
      { message_id: `tmp-u-${Date.now()}`, sender: "user", content: q },
    ]);

    try {
      await streamInvestigationSSE(
        {
          question: q,
          session_id: activeSessionId,
          hub_filter: hubFilter || null,
          period: periodFilter || null,
        },
        (evName, data) => {
          if (evName === "session" && typeof data.session_id === "string") {
            setActiveSessionId(data.session_id);
          } else if (evName === "plan") {
            const agents = (data.selected_agents as string[]) || [];
            setLiveTrace((prev) => [
              ...prev,
              {
                type: "plan",
                label: `Coordinator fanned out in parallel → ${agents.join(", ")}`,
                detail: String(data.rationale || ""),
              },
            ]);
          } else if (evName === "agent_finding") {
            setLiveTrace((prev) => [
              ...prev,
              {
                type: "finding",
                label: `${String(data.title || "Specialist")} completed (${String(data.tool_used || "sql")})`,
                detail: Array.isArray(data.highlights) ? String(data.highlights[0] || "") : "",
              },
            ]);
          } else if (evName === "error") {
            const errMsg = String(data.error || "Investigation failed");
            setCopilotError(errMsg);
            setLiveTrace((prev) => [
              ...prev,
              {
                type: "error",
                label: `Investigation ${String(data.status || "error")}`,
                detail: errMsg,
              },
            ]);
            setMessages((prev) => [
              ...prev,
              {
                message_id: `err-${Date.now()}`,
                sender: "assistant",
                content: `Investigation error: ${errMsg}`,
              },
            ]);
          } else if (evName === "done") {
            const rep = (data.report as StructuredPayload) || {};
            setLiveTrace((prev) => [
              ...prev,
              {
                type: "done",
                label: `Synthesized grounded report in ${String(data.latency_ms ?? 0)}ms (${String(data.llm_provider || "mock")})`,
              },
            ]);
            setMessages((prev) => [
              ...prev,
              {
                message_id: `tmp-a-${Date.now()}`,
                sender: "assistant",
                content: String(rep.executive_summary || "Investigation completed."),
                structured_payload: {
                  ...rep,
                  hub_filter: rep.hub_filter ?? (hubFilter || null),
                  period: rep.period ?? periodFilter,
                },
              },
            ]);
            loadSessions();
          }
        }
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Unknown error";
      setCopilotError(msg);
      setMessages((prev) => [
        ...prev,
        {
          message_id: `err-${Date.now()}`,
          sender: "assistant",
          content: `Investigation failed: ${msg}`,
        },
      ]);
    } finally {
      setRunning(false);
    }
  };

  const runSqlSandbox = async () => {
    setSqlError(null);
    setSqlResult(null);
    setSqlRunning(true);
    try {
      const res = await apiFetch<SqlSandboxResult>("/api/ai/sql", {
        method: "POST",
        body: JSON.stringify({ sql: sqlText }),
      });
      setSqlResult(res);
    } catch (err) {
      setSqlError(err instanceof Error ? err.message : "SQL error");
    } finally {
      setSqlRunning(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-4 gap-5 lg:h-[calc(100vh-7rem)] min-w-0">
      {/* Left Sessions Sidebar */}
      <div className="rounded-xl border border-[#242424] bg-[#0B0B0B] p-4 flex flex-col min-w-0 max-h-72 lg:max-h-none overflow-hidden">
        <button
          type="button"
          onClick={() => {
            setActiveSessionId(null);
            setMessages([]);
            setLiveTrace([]);
            setConfirmDeleteId(null);
          }}
          className="w-full flex items-center justify-center gap-2 py-2.5 rounded-lg bg-[#F47716] hover:bg-[#FF8A24] text-xs font-semibold text-[#050505] shadow-[0_0_20px_-6px_rgba(244,119,22,0.55)] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF8A24] mb-4 shrink-0"
        >
          <Plus className="w-4 h-4" /> New Investigation
        </button>

        <div className="flex items-center justify-between mb-2 shrink-0">
          <span className="text-[11px] uppercase tracking-wider text-neutral-400 font-semibold">
            Saved Threads
          </span>
          <span className="text-[10px] font-mono text-neutral-500">
            {sessions.length}
          </span>
        </div>

        <div className="flex-1 overflow-y-auto space-y-1.5 pr-0.5">
          {loadingSessions && sessions.length === 0 && (
            <div className="text-xs text-neutral-500 py-2">Loading threads...</div>
          )}
          {!loadingSessions && sessions.length === 0 && (
            <div className="text-xs text-neutral-500 py-2">
              No saved investigations yet.
            </div>
          )}
          {sessions.map((s) => {
            const isActive = activeSessionId === s.session_id;
            const isConfirming = confirmDeleteId === s.session_id;
            const isDeleting = deletingSessionId === s.session_id;

            return (
              <div
                key={s.session_id}
                className={`group flex items-center gap-1 rounded-lg border transition-colors ${
                  isActive
                    ? "bg-[#F47716]/15 border-[#F47716]/40 text-[#FFB15C]"
                    : "border-transparent text-neutral-400 hover:bg-[#141414] hover:border-[#242424] hover:text-neutral-100"
                }`}
              >
                <button
                  type="button"
                  onClick={() => selectSession(s.session_id)}
                  title={s.title}
                  className="flex-1 min-w-0 text-left px-3 py-2 text-xs truncate focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F47716] rounded-l-lg"
                >
                  {s.title}
                </button>

                {isConfirming ? (
                  <div className="flex items-center gap-1 pr-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={isDeleting}
                      onClick={() => handleDeleteSession(s.session_id)}
                      title="Confirm delete"
                      className="p-1 rounded bg-rose-500/20 hover:bg-rose-500/35 text-rose-300 transition-colors"
                    >
                      {isDeleting ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Check className="w-3 h-3" />
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={isDeleting}
                      onClick={() => setConfirmDeleteId(null)}
                      title="Cancel"
                      className="p-1 rounded bg-[#1A1A1A] hover:bg-[#242424] text-neutral-400 hover:text-white transition-colors"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setConfirmDeleteId(s.session_id);
                    }}
                    title="Delete thread"
                    aria-label={`Delete thread ${s.title}`}
                    className="p-1.5 mr-1 rounded text-neutral-500 opacity-70 lg:opacity-0 lg:group-hover:opacity-100 focus:opacity-100 hover:text-rose-400 hover:bg-rose-500/10 transition-all shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => setShowSql((v) => !v)}
          className="mt-4 w-full flex items-center justify-center gap-2 py-2 rounded-lg border border-[#242424] bg-[#141414] hover:border-[#F47716]/50 hover:bg-[#1A1410] text-xs text-neutral-200 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F47716] shrink-0"
        >
          <Terminal className="w-3.5 h-3.5 text-[#FF8A24]" />
          {showSql ? "Hide Read-Only SQL Sandbox" : "Open Read-Only SQL Sandbox"}
        </button>
      </div>

      {/* Main Copilot Workspace */}
      <div className="lg:col-span-3 rounded-xl border border-[#242424] bg-[#0B0B0B] flex flex-col min-w-0 min-h-[560px] lg:min-h-0 overflow-hidden">
        {/* Top Workspace Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-[#242424] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#F47716]/15 border border-[#F47716]/35 flex items-center justify-center shrink-0">
              <Bot className="w-4 h-4 text-[#F47716]" />
            </div>
            <div className="min-w-0">
              <h1 className="text-sm font-bold text-white truncate">
                FleetIQ AI Operations Copilot
              </h1>
              <p className="text-[11px] text-neutral-400 truncate">
                Parallel Fan-Out: Coordinator → Delivery, Route, Vehicle Health
                {canViewFinancials ? " & Financial" : ""} Specialists → Synthesizer
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(activeSessionId || turnCount > 0) && (
              <span className="inline-flex items-center gap-1.5 text-[11px] px-2.5 py-1 rounded-full bg-[#F47716]/12 border border-[#F47716]/35 text-[#FFB15C] font-medium">
                <MessageSquare className="w-3 h-3" />
                Thread · {turnCount} {turnCount === 1 ? "turn" : "turns"}
              </span>
            )}
            <span className="text-[11px] px-2.5 py-1 rounded-full bg-[#141414] border border-[#242424] text-neutral-300">
              Hub: <span className="text-[#FFB15C] font-medium">{hubFilter || "All India"}</span>
            </span>
            <span className="text-[11px] px-2.5 py-1 rounded-full bg-[#141414] border border-[#242424] text-neutral-300">
              Period: <span className="text-[#FF8A24] font-medium">{activePeriodLabel}</span>
            </span>
          </div>
        </div>

        {/* Optional Read-Only SQL Guardrail Sandbox */}
        {showSql && (
          <div className="p-4 border-b border-[#242424] bg-[#080808] space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#FFB15C] flex items-center gap-1.5">
                <Database className="w-3.5 h-3.5 text-[#F47716] shrink-0" />
                <span>
                  AST-Validated Read-Only SQL Sandbox (ops / analytics / ml · LIMIT 100 · 5s timeout)
                </span>
              </span>
              <button
                type="button"
                disabled={sqlRunning || !sqlText.trim()}
                onClick={runSqlSandbox}
                className="px-3 py-1 rounded-md bg-[#F47716] hover:bg-[#FF8A24] disabled:opacity-50 text-xs font-semibold text-[#050505] shadow-[0_0_16px_-6px_rgba(244,119,22,0.55)] inline-flex items-center gap-1.5 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF8A24]"
              >
                {sqlRunning && <Loader2 className="w-3 h-3 animate-spin" />}
                Run SELECT
              </button>
            </div>

            {user?.role === "analyst" && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
                <ShieldAlert className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                <span>
                  RBAC Notice (Analyst): Financial tables (<code className="font-mono text-amber-100">ops.operating_costs</code>) and financial columns (<code className="font-mono text-amber-100">revenue_inr</code>, <code className="font-mono text-amber-100">direct_cost_inr</code>, <code className="font-mono text-amber-100">penalty_cost_inr</code>, <code className="font-mono text-amber-100">gross_margin_inr</code>) are AST-blocked for your role.
                </span>
              </div>
            )}

            <textarea
              rows={3}
              value={sqlText}
              onChange={(e) => setSqlText(e.target.value)}
              className="w-full rounded-lg bg-[#141414] border border-[#242424] p-2.5 font-mono text-xs text-neutral-100 placeholder:text-neutral-500 focus:outline-none focus:border-[#F47716] focus:ring-1 focus:ring-[#F47716]/40 transition-colors"
            />
            {sqlError && (
              <div className="text-xs text-rose-400 font-mono break-words">
                Blocked: {sqlError}
              </div>
            )}
            {sqlResult && (
              <div className="max-h-48 overflow-auto rounded-lg border border-[#242424] bg-[#0B0B0B] p-2.5 text-[11px] font-mono">
                <div className="text-emerald-400 mb-1.5 break-all">
                  Executed ({sqlResult.row_count} rows): {sqlResult.sql}
                </div>
                <pre className="text-neutral-300 whitespace-pre overflow-x-auto">
                  {JSON.stringify(sqlResult.rows.slice(0, 8), null, 2)}
                </pre>
              </div>
            )}
          </div>
        )}

        {/* Messages & Live Agent Trace */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5 min-w-0">
          {copilotError && (
            <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/40 text-rose-200 text-xs flex flex-wrap items-center justify-between gap-3">
              <span className="break-words">{copilotError}</span>
              <button
                type="button"
                onClick={loadSessions}
                className="px-3 py-1 rounded bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/40 text-xs font-semibold text-rose-100 transition-colors"
              >
                Retry
              </button>
            </div>
          )}

          {loadingMessages && (
            <div className="flex items-center gap-2 text-xs text-neutral-400">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#F47716]" />
              Loading conversation history...
            </div>
          )}

          {messages.length === 0 && !loadingMessages && (
            <div className="max-w-3xl mx-auto mt-4 sm:mt-6 space-y-5">
              <div className="text-center space-y-1.5">
                <Sparkles className="w-8 h-8 text-[#F47716] mx-auto" />
                <h2 className="text-base font-bold text-white">
                  Ask a Fleet Operations Question
                </h2>
                <p className="text-xs text-neutral-400 max-w-xl mx-auto">
                  Every finding is computed live from PostgreSQL (<code className="text-[#FFB15C] font-mono">analytics.*</code>, <code className="text-[#FFB15C] font-mono">ops.*</code>, <code className="text-[#FFB15C] font-mono">ml.*</code>) with specialist SQL evidence and full agent trace transparency.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {visibleStarterPrompts.map((p) => (
                  <button
                    key={p.text}
                    type="button"
                    onClick={() => askQuestion(p.text)}
                    className="text-left p-3.5 rounded-xl border border-[#242424] bg-[#141414] hover:border-[#F47716]/55 hover:bg-[#19130E] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F47716] space-y-1.5"
                  >
                    <div className="text-[10px] uppercase tracking-wider font-semibold text-[#FF8A24]">
                      {p.tag}
                    </div>
                    <div className="text-xs text-neutral-200 leading-snug">{p.text}</div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((m) => {
            const payload = m.structured_payload;
            const specialists = Array.isArray(payload?.specialist_findings)
              ? payload.specialist_findings
              : [];

            return (
              <div
                key={m.message_id}
                className={`flex min-w-0 ${m.sender === "user" ? "justify-end" : "justify-start"}`}
              >
                <div
                  className={`rounded-2xl p-4 text-xs leading-relaxed min-w-0 ${
                    m.sender === "user"
                      ? "max-w-xl bg-[#F47716]/15 border border-[#F47716]/40 text-white"
                      : "w-full max-w-4xl bg-[#111111] border border-[#242424] text-neutral-200 space-y-4"
                  }`}
                >
                  {/* 1. Executive Summary + Scope / Period Badges */}
                  <div className="space-y-2">
                    {m.sender === "assistant" && payload && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <StatusBadge
                          label={`Hub: ${payload.hub_filter || "All India"}`}
                          tone="orange"
                          dot
                        />
                        <StatusBadge
                          label={`Period: ${formatPeriodLabel(payload.period || periodFilter)}`}
                          tone="slate"
                        />
                        {specialists.length > 0 && (
                          <StatusBadge
                            label={`${specialists.length} specialist${specialists.length === 1 ? "" : "s"}`}
                            tone="emerald"
                          />
                        )}
                      </div>
                    )}
                    <div className="text-sm font-medium text-white break-words">
                      {m.content}
                    </div>
                    {payload?.plan_rationale && (
                      <div className="text-[11px] text-neutral-400">
                        Routing rationale: {payload.plan_rationale}
                      </div>
                    )}
                  </div>

                  {/* 2. Evidence-Backed Findings (root_causes) */}
                  {payload?.root_causes && payload.root_causes.length > 0 && (
                    <div className="rounded-xl bg-[#141414] border border-[#242424] p-3.5">
                      <div className="text-[11px] uppercase tracking-wider font-semibold text-[#FFB15C] mb-2">
                        Evidence-Backed Findings
                      </div>
                      <ul className="list-disc pl-4 space-y-1.5 text-neutral-300">
                        {payload.root_causes.map((rc, i) => (
                          <li key={i} className="break-words">
                            {rc}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* 3. Specialist Findings Grid with Collapsible SQL Evidence & Table Preview */}
                  {specialists.length > 0 && (
                    <div className="space-y-2.5">
                      <div className="text-[11px] uppercase tracking-wider font-semibold text-[#FF8A24]">
                        Specialist Findings ({specialists.length})
                      </div>
                      <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
                        {specialists.map((sf, idx) => {
                          const evKey = `${m.message_id}-sf-${idx}`;
                          const isExpanded = Boolean(expandedEvidence[evKey]);
                          const metricEntries = Object.entries(sf.key_metrics || {}).filter(
                            ([, v]) => v !== null && v !== undefined && v !== ""
                          );
                          const sqlList = Array.isArray(sf.sql_executed)
                            ? sf.sql_executed.filter(Boolean)
                            : [];
                          const tableRows = Array.isArray(sf.table_preview)
                            ? sf.table_preview
                            : [];
                          const tableCols =
                            tableRows.length > 0 ? Object.keys(tableRows[0]) : [];
                          const hasEvidence = sqlList.length > 0 || tableRows.length > 0;

                          return (
                            <div
                              key={evKey}
                              className="rounded-xl border border-[#242424] bg-[#141414] p-3.5 flex flex-col gap-2.5 min-w-0"
                            >
                              <div className="flex flex-wrap items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="text-xs font-semibold text-white truncate">
                                    {sf.title}
                                  </div>
                                  {sf.tool_used && (
                                    <div className="text-[10px] font-mono text-neutral-400 mt-0.5 truncate">
                                      tool: <span className="text-[#FFB15C]">{sf.tool_used}</span>
                                    </div>
                                  )}
                                </div>
                                {sf.agent && (
                                  <StatusBadge label={sf.agent} tone="slate" mono />
                                )}
                              </div>

                              {/* Key Metrics Badges */}
                              {metricEntries.length > 0 && (
                                <div className="flex flex-wrap gap-1.5">
                                  {metricEntries.slice(0, 6).map(([k, v]) => (
                                    <span
                                      key={k}
                                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#0B0B0B] border border-[#242424] text-[10px] text-neutral-300"
                                    >
                                      <span className="text-neutral-400">
                                        {formatMetricKey(k)}:
                                      </span>
                                      <span className="font-mono font-semibold text-[#FFB15C]">
                                        {formatMetricValue(v)}
                                      </span>
                                    </span>
                                  ))}
                                </div>
                              )}

                              {/* Highlights */}
                              {Array.isArray(sf.highlights) && sf.highlights.length > 0 && (
                                <ul className="list-disc pl-4 space-y-1 text-[11px] text-neutral-300">
                                  {sf.highlights.map((h, hIdx) => (
                                    <li key={hIdx} className="break-words">
                                      {h}
                                    </li>
                                  ))}
                                </ul>
                              )}

                              {/* Collapsible SQL Evidence & Table Preview */}
                              {hasEvidence && (
                                <div className="pt-2 border-t border-[#242424] mt-auto">
                                  <button
                                    type="button"
                                    onClick={() => toggleEvidence(evKey)}
                                    className="w-full flex items-center justify-between gap-2 text-[11px] font-medium text-[#FFB15C] hover:text-[#FF8A24] transition-colors focus:outline-none"
                                  >
                                    <span className="inline-flex items-center gap-1.5">
                                      <Table2 className="w-3.5 h-3.5 text-[#F47716]" />
                                      SQL Evidence &amp; Table Preview
                                      <span className="text-[10px] text-neutral-500 font-mono">
                                        ({sqlList.length} SQL · {tableRows.length} rows)
                                      </span>
                                    </span>
                                    {isExpanded ? (
                                      <ChevronUp className="w-3.5 h-3.5 shrink-0" />
                                    ) : (
                                      <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                                    )}
                                  </button>

                                  {isExpanded && (
                                    <div className="mt-2.5 space-y-2.5 min-w-0">
                                      {sqlList.length > 0 && (
                                        <div className="space-y-1.5">
                                          {sqlList.map((sqlStr, sIdx) => {
                                            const copyId = `${evKey}-sql-${sIdx}`;
                                            return (
                                              <div
                                                key={copyId}
                                                className="rounded-lg border border-[#242424] bg-[#080808] overflow-hidden"
                                              >
                                                <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 border-b border-[#242424] bg-[#0B0B0B]">
                                                  <span className="inline-flex items-center gap-1 text-[10px] font-mono text-neutral-400">
                                                    <Code2 className="w-3 h-3 text-[#F47716]" />
                                                    Executed Read-Only SQL
                                                  </span>
                                                  <div className="flex items-center gap-1.5">
                                                    <button
                                                      type="button"
                                                      onClick={() => handleCopySql(copyId, sqlStr)}
                                                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#141414] hover:bg-[#1E1E1E] border border-[#242424] text-[10px] text-neutral-300"
                                                    >
                                                      {copiedSqlKey === copyId ? (
                                                        <Check className="w-2.5 h-2.5 text-emerald-400" />
                                                      ) : (
                                                        <Copy className="w-2.5 h-2.5" />
                                                      )}
                                                      {copiedSqlKey === copyId ? "Copied" : "Copy"}
                                                    </button>
                                                    <button
                                                      type="button"
                                                      onClick={() => loadSqlIntoSandbox(sqlStr)}
                                                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#F47716]/15 hover:bg-[#F47716]/25 border border-[#F47716]/35 text-[10px] text-[#FFB15C]"
                                                    >
                                                      <Terminal className="w-2.5 h-2.5" />
                                                      Sandbox
                                                    </button>
                                                  </div>
                                                </div>
                                                <pre className="p-2.5 text-[10px] font-mono text-neutral-300 overflow-x-auto whitespace-pre">
                                                  {sqlStr}
                                                </pre>
                                              </div>
                                            );
                                          })}
                                        </div>
                                      )}

                                      {tableRows.length > 0 && tableCols.length > 0 && (
                                        <div className="rounded-lg border border-[#242424] bg-[#080808] overflow-x-auto">
                                          <table className="w-full text-left border-collapse text-[10px]">
                                            <thead>
                                              <tr className="border-b border-[#242424] bg-[#0B0B0B] text-neutral-400">
                                                {tableCols.map((col) => (
                                                  <th
                                                    key={col}
                                                    className="px-2.5 py-1.5 font-mono font-semibold whitespace-nowrap"
                                                  >
                                                    {col}
                                                  </th>
                                                ))}
                                              </tr>
                                            </thead>
                                            <tbody className="divide-y divide-[#1D1D1D]">
                                              {tableRows.slice(0, 6).map((row, rIdx) => (
                                                <tr
                                                  key={rIdx}
                                                  className="hover:bg-[#141414]/80 text-neutral-300"
                                                >
                                                  {tableCols.map((col) => (
                                                    <td
                                                      key={col}
                                                      className="px-2.5 py-1.5 font-mono whitespace-nowrap"
                                                    >
                                                      {formatMetricValue(row[col])}
                                                    </td>
                                                  ))}
                                                </tr>
                                              ))}
                                            </tbody>
                                          </table>
                                        </div>
                                      )}
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* 4. Grounded Chart (chart_spec) */}
                  {payload?.chart_spec?.data && payload.chart_spec.data.length > 0 && (
                    <div className="p-3.5 rounded-xl bg-[#080808] border border-[#242424] min-w-0">
                      <div className="text-[11px] font-semibold text-[#FF8A24] mb-2">
                        {payload.chart_spec.title}
                      </div>
                      <div className="h-48 w-full min-w-0">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={payload.chart_spec.data}>
                            <CartesianGrid strokeDasharray="3 3" stroke="#1F1F1F" />
                            <XAxis
                              dataKey={payload.chart_spec.xKey}
                              stroke="#A3A3A3"
                              tick={{ fill: "#A3A3A3" }}
                              fontSize={10}
                            />
                            <YAxis
                              stroke="#A3A3A3"
                              tick={{ fill: "#A3A3A3" }}
                              fontSize={10}
                            />
                            <Tooltip
                              contentStyle={{
                                backgroundColor: "#0B0B0B",
                                border: "1px solid #242424",
                                borderRadius: 8,
                                color: "#FFFFFF",
                              }}
                              labelStyle={{ color: "#FFB15C", fontWeight: 600 }}
                              itemStyle={{ color: "#FFFFFF" }}
                              cursor={{ fill: "rgba(244, 119, 22, 0.08)" }}
                            />
                            <Bar
                              dataKey={payload.chart_spec.yKey}
                              fill="#F47716"
                              activeBar={{ fill: "#FF8A24" }}
                              radius={[4, 4, 0, 0]}
                            />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </div>
                  )}

                  {/* 5. Recommended Operational Actions */}
                  {payload?.recommendations && payload.recommendations.length > 0 && (
                    <div className="rounded-xl bg-[#141414] border border-[#242424] p-3.5">
                      <div className="text-[11px] uppercase tracking-wider font-semibold text-[#FF8A24] mb-2">
                        Recommended Operational Actions
                      </div>
                      <ol className="list-decimal pl-4 space-y-1.5 text-neutral-300">
                        {payload.recommendations.map((rec, i) => (
                          <li key={i} className="break-words">
                            {rec}
                          </li>
                        ))}
                      </ol>
                    </div>
                  )}

                  {/* 6. Grounding Note */}
                  {payload?.grounding_note && (
                    <div className="pt-2 border-t border-[#242424] text-[10px] text-neutral-500">
                      {payload.grounding_note}
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {/* Live SSE Agent Execution Trace */}
          {liveTrace.length > 0 && (
            <div className="p-3.5 rounded-xl border border-[#242424] bg-[#080808] space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#FF8A24] flex items-center gap-2">
                {running ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#F47716]" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                )}
                LangGraph Live Execution Trace
              </div>
              {liveTrace.map((ev, idx) => (
                <div
                  key={idx}
                  className={`text-xs text-neutral-300 pl-2.5 border-l-2 ${
                    ev.type === "error" ? "border-rose-500/60" : "border-[#F47716]/50"
                  }`}
                >
                  <div className="font-medium text-neutral-100 break-words">{ev.label}</div>
                  {ev.detail && (
                    <div className="text-[11px] text-neutral-400 break-words">{ev.detail}</div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Input Form */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            askQuestion();
          }}
          className="p-3.5 sm:p-4 border-t border-[#242424] bg-[#0B0B0B] flex flex-col sm:flex-row gap-2.5"
        >
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask FleetIQ AI (e.g., Why did on-time delivery performance decline this month?)"
            className="flex-1 min-w-0 rounded-lg bg-[#141414] border border-[#242424] px-3.5 py-2.5 text-sm text-white placeholder:text-neutral-500 focus:outline-none focus:border-[#F47716] focus:ring-1 focus:ring-[#F47716]/40 transition-colors"
          />
          <button
            type="submit"
            disabled={running || !question.trim()}
            className="px-4 py-2.5 rounded-lg bg-[#F47716] hover:bg-[#FF8A24] disabled:opacity-50 text-xs font-semibold text-[#050505] shadow-[0_0_20px_-6px_rgba(244,119,22,0.55)] inline-flex items-center justify-center gap-2 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF8A24] shrink-0"
          >
            {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            Investigate
          </button>
        </form>
      </div>
    </div>
  );
}

export default function CopilotPage() {
  return (
    <Suspense fallback={<div className="text-sm text-neutral-400">Loading FleetIQ AI Copilot...</div>}>
      <CopilotInner />
    </Suspense>
  );
}
