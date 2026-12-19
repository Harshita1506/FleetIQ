"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  Check,
  Code2,
  Copy,
  Database,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FunctionSquare,
  Layers,
  Loader2,
  RefreshCw,
  Search,
  Terminal,
} from "lucide-react";
import { PERIOD_OPTIONS, useAuth } from "@/context/AuthContext";
import { apiFetch, formatIndianNumber } from "@/lib/api";
import {
  downloadCsv,
  formatDateTimeIST,
  formatShortDate,
} from "@/lib/operations";
import { StatusBadge } from "@/components/ui/StatusBadge";

const EMBED_URL = process.env.NEXT_PUBLIC_POWERBI_EMBED_URL || "";

interface StarSchemaTable {
  table: string;
  schema: string;
  row_count: number;
}

interface PowerBIConnection {
  host: string;
  port: number;
  database: string;
  schema: string;
  embed_configured: boolean;
}

interface KpiDefinition {
  name: string;
  category: string;
  formula: string;
  source: string;
  description: string;
}

interface SqlPlaybookItem {
  id: string;
  title: string;
  file: string;
  category: string;
  description: string;
  sql: string;
}

interface DaxMeasure {
  name: string;
  category: string;
  expression: string;
  description: string;
}

interface ReportPageSpec {
  page: number | string;
  title: string;
  description: string;
  visuals: string[];
}

interface BiSummaryResponse {
  status: string;
  star_schema_tables: StarSchemaTable[];
  latest_data_date: string | null;
  latest_ml_run_at: string | null;
  powerbi_connection: PowerBIConnection;
  kpi_definitions: KpiDefinition[];
  sql_playbook: SqlPlaybookItem[];
  dax_measures: DaxMeasure[];
  report_pages: ReportPageSpec[];
}

const FALLBACK_BI_SUMMARY: BiSummaryResponse = {
  status: "fallback",
  star_schema_tables: [
    { schema: "analytics", table: "dim_date", row_count: 548 },
    { schema: "analytics", table: "dim_zone", row_count: 18 },
    { schema: "analytics", table: "dim_vehicle", row_count: 80 },
    { schema: "analytics", table: "dim_driver", row_count: 120 },
    { schema: "analytics", table: "dim_route", row_count: 36 },
    { schema: "analytics", table: "dim_customer", row_count: 42 },
    { schema: "analytics", table: "fact_deliveries", row_count: 49249 },
    { schema: "analytics", table: "fact_fuel", row_count: 9877 },
    { schema: "analytics", table: "fact_maintenance", row_count: 522 },
    { schema: "analytics", table: "fact_daily_fleet_kpis", row_count: 3288 },
    { schema: "ml", table: "fuel_anomalies", row_count: 9877 },
    { schema: "ml", table: "maintenance_risk", row_count: 80 },
  ],
  latest_data_date: "2026-11-30",
  latest_ml_run_at: null,
  powerbi_connection: {
    host: "localhost",
    port: 55432,
    database: "fleetiq",
    schema: "analytics",
    embed_configured: Boolean(EMBED_URL),
  },
  kpi_definitions: [
    {
      name: "On-Time Delivery Rate (OTD %)",
      category: "Delivery & SLA",
      formula: "SUM(is_on_time) / NULLIF(SUM(is_completed), 0) * 100",
      source: "analytics.fact_deliveries",
      description: "Percentage of completed deliveries handed over within the customer SLA window.",
    },
    {
      name: "Route Efficiency %",
      category: "Route & Geospatial",
      formula: "AVG(planned_distance_km / NULLIF(actual_distance_km, 0)) * 100",
      source: "analytics.fact_deliveries",
      description: "Ratio of planned corridor distance to actual GPS distance traveled.",
    },
    {
      name: "Unplanned Downtime Hours",
      category: "Vehicle Health & ML",
      formula: "SUM(downtime_hours) FILTER (WHERE is_unplanned = 1)",
      source: "analytics.fact_maintenance",
      description: "Total workshop outage hours caused by unscheduled roadside or mechanical breakdowns.",
    },
    {
      name: "Cost per Successful Delivery (₹)",
      category: "Financials",
      formula: "SUM(total_cost_inr) / NULLIF(SUM(is_completed), 0)",
      source: "analytics.fact_deliveries",
      description: "Full direct plus SLA penalty cost amortized across successfully completed deliveries.",
    },
  ],
  sql_playbook: [
    {
      id: "hub-otd",
      title: "Hub-Level OTD & Delay Diagnostics",
      file: "sql/queries/01_fleet_performance.sql",
      category: "Fleet Performance",
      description: "Compares completed deliveries, OTD %, and average delay minutes across India metro hubs.",
      sql: "SELECT hub_city, COUNT(*) AS total_deliveries, ROUND(AVG(CASE WHEN is_completed = 1 THEN is_on_time * 100.0 END), 2) AS otd_pct, ROUND(AVG(delay_minutes), 2) AS avg_delay_mins\nFROM analytics.fact_deliveries\nGROUP BY hub_city\nORDER BY otd_pct ASC;",
    },
    {
      id: "route-bottlenecks",
      title: "Top Delayed Corridors & Detour Variance",
      file: "sql/queries/02_route_geospatial.sql",
      category: "Route & Geospatial",
      description: "Ranks routes with the highest average delay and detour variance across metro zones.",
      sql: "SELECT r.route_code, r.route_name, r.hub_city, ROUND(AVG(fd.delay_minutes), 2) AS avg_delay_mins, ROUND(AVG(fd.distance_efficiency_pct), 2) AS route_efficiency_pct\nFROM analytics.fact_deliveries fd\nJOIN analytics.dim_route r ON r.route_id = fd.route_id\nGROUP BY r.route_code, r.route_name, r.hub_city\nORDER BY avg_delay_mins DESC\nLIMIT 20;",
    },
  ],
  dax_measures: [
    {
      name: "OTD %",
      category: "Delivery & SLA",
      expression: "DIVIDE(SUM(fact_deliveries[is_on_time]), SUM(fact_deliveries[is_completed]), 0)",
      description: "Core On-Time Delivery ratio formatted as percentage.",
    },
    {
      name: "Avg Delay (Mins)",
      category: "Delivery & SLA",
      expression: "AVERAGE(fact_deliveries[delay_minutes])",
      description: "Mean delivery delay across active filter context.",
    },
  ],
  report_pages: [
    {
      page: 1,
      title: "Executive Fleet Command",
      description: "Executive SLA command view tracking India-wide delivery throughput, OTD trend, and hub scorecard.",
      visuals: [
        "Total Deliveries, OTD %, MoM OTD Delta & Active Fleet KPI cards",
        "18-Month OTD % & Avg Delay Dual-Axis Trend",
        "6-Hub Performance & Utilization Matrix",
      ],
    },
    {
      page: 2,
      title: "Route & Zone Bottlenecks",
      description: "PostGIS corridor and metro zone delay diagnostics isolating monsoon and congestion hotspots.",
      visuals: [
        "Route Efficiency % vs Actual Distance Scatter",
        "India Metro Zone Delay Choropleth Map",
        "Delay Reason Pareto & Worst Corridors Table",
      ],
    },
    {
      page: 3,
      title: "Vehicle Health & ML Risk",
      description: "Preventive maintenance risk tiers and Isolation Forest fuel anomaly surveillance.",
      visuals: [
        "Fuel Cost/km vs Peer Class Benchmark",
        "Unplanned Downtime Hours Trend",
        "ML 30-Day Maintenance Risk & Fuel Anomaly Watchlist",
      ],
    },
    {
      page: 4,
      title: "Financial & Unit Economics",
      description: "Hub P&L, operating cost structure, and SLA failure penalty attribution (Admin & Ops Manager).",
      visuals: [
        "Cost per Delivery vs Cost per Successful Delivery",
        "Hub Contribution Margin % Waterfall",
        "SLA Failure & Delay Penalty Attribution Breakdown",
      ],
    },
  ],
};

function isFinancialItem(category?: string, text?: string): boolean {
  const hay = `${category || ""} ${text || ""}`.toLowerCase();
  return /\b(financ|revenue|margin|profit|penalt|cost per|operating cost|p&l|budget|inr|unit econ)\b/.test(
    hay
  );
}

type ActiveTab = "kpis" | "sql" | "dax" | "blueprint";

interface ExportTarget {
  id: string;
  title: string;
  subtitle: string;
  endpoint: string;
  filenamePrefix: string;
  financialOnly?: boolean;
}

const EXPORT_TARGETS: ExportTarget[] = [
  {
    id: "hubs",
    title: "Hub KPIs",
    subtitle: "OTD %, delays, utilization across hubs",
    endpoint: "/api/fleet/overview",
    filenamePrefix: "fleetiq_hub_kpis",
  },
  {
    id: "routes",
    title: "Route Performance",
    subtitle: "Corridor efficiency, detours & OTD %",
    endpoint: "/api/routes/performance",
    filenamePrefix: "fleetiq_route_performance",
  },
  {
    id: "vehicles",
    title: "Vehicle Health & ML Risk",
    subtitle: "Fuel efficiency, breakdowns & risk tier",
    endpoint: "/api/vehicles/health",
    filenamePrefix: "fleetiq_vehicle_health",
  },
  {
    id: "customers",
    title: "Customer SLA Analytics",
    subtitle: "Account tier OTD %, breaches & delays",
    endpoint: "/api/customers/analytics",
    filenamePrefix: "fleetiq_customer_sla",
  },
  {
    id: "financials",
    title: "Financial Hub P&L",
    subtitle: "Revenue, operating costs, margins & penalties",
    endpoint: "/api/financials/summary",
    filenamePrefix: "fleetiq_financial_hub_pnl",
    financialOnly: true,
  },
];

function extractRowsForExport(
  exportId: string,
  data: Record<string, unknown>
): Array<Record<string, unknown>> {
  switch (exportId) {
    case "hubs":
      return Array.isArray(data.hub_breakdown)
        ? (data.hub_breakdown as Array<Record<string, unknown>>)
        : [];
    case "routes":
      return Array.isArray(data.routes)
        ? (data.routes as Array<Record<string, unknown>>)
        : [];
    case "vehicles":
      return Array.isArray(data.vehicles)
        ? (data.vehicles as Array<Record<string, unknown>>)
        : [];
    case "customers":
      return Array.isArray(data.customers)
        ? (data.customers as Array<Record<string, unknown>>)
        : [];
    case "financials":
      return Array.isArray(data.hub_pnl)
        ? (data.hub_pnl as Array<Record<string, unknown>>)
        : [];
    default:
      return [];
  }
}

export default function PowerBIPage() {
  const { hubFilter, periodFilter, canViewFinancials } = useAuth();

  const [summary, setSummary] = useState<BiSummaryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [usingFallback, setUsingFallback] = useState(false);

  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>("kpis");

  // Search & category filter for KPIs / DAX
  const [kpiSearch, setKpiSearch] = useState("");
  const [kpiCategory, setKpiCategory] = useState("ALL");
  const [daxSearch, setDaxSearch] = useState("");

  // CSV Export states
  const [exportingId, setExportingId] = useState<string | null>(null);
  const [exportedId, setExportedId] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const periodLabel = useMemo(() => {
    const match = PERIOD_OPTIONS.find((p) => p.value === periodFilter);
    return match ? match.label : periodFilter;
  }, [periodFilter]);

  const fetchSummary = useCallback(() => {
    setLoading(true);
    setError(null);
    apiFetch<BiSummaryResponse>("/api/bi/summary")
      .then((res) => {
        setSummary(res);
        setUsingFallback(false);
      })
      .catch((err) => {
        setError(
          err instanceof Error
            ? err.message
            : "Power BI summary endpoint is warming up or unavailable."
        );
        setSummary(FALLBACK_BI_SUMMARY);
        setUsingFallback(true);
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    fetchSummary();
  }, [fetchSummary]);

  const data = summary || FALLBACK_BI_SUMMARY;
  const conn = data.powerbi_connection || FALLBACK_BI_SUMMARY.powerbi_connection;
  const connectionString = `Server=${conn.host}:${conn.port};Database=${conn.database};Schema=${conn.schema}`;

  const totalStarRows = useMemo(
    () =>
      (data.star_schema_tables || []).reduce(
        (acc, t) => acc + (Number.isFinite(t.row_count) ? t.row_count : 0),
        0
      ),
    [data.star_schema_tables]
  );

  // Role-filtered KPIs, SQL playbook, DAX measures, Report pages
  const roleKpis = useMemo(() => {
    const raw = data.kpi_definitions || [];
    if (canViewFinancials) return raw;
    return raw.filter((k) => !isFinancialItem(k.category, `${k.name} ${k.formula}`));
  }, [data.kpi_definitions, canViewFinancials]);

  const kpiCategories = useMemo(() => {
    const cats = Array.from(new Set(roleKpis.map((k) => k.category).filter(Boolean)));
    return ["ALL", ...cats];
  }, [roleKpis]);

  const filteredKpis = useMemo(() => {
    const q = kpiSearch.trim().toLowerCase();
    return roleKpis.filter((k) => {
      if (kpiCategory !== "ALL" && k.category !== kpiCategory) return false;
      if (!q) return true;
      return (
        k.name.toLowerCase().includes(q) ||
        k.category.toLowerCase().includes(q) ||
        k.formula.toLowerCase().includes(q) ||
        k.source.toLowerCase().includes(q) ||
        k.description.toLowerCase().includes(q)
      );
    });
  }, [roleKpis, kpiCategory, kpiSearch]);

  const rolePlaybook = useMemo(() => {
    const raw = data.sql_playbook || [];
    if (canViewFinancials) return raw;
    return raw.filter((q) => !isFinancialItem(q.category, `${q.title} ${q.file}`));
  }, [data.sql_playbook, canViewFinancials]);

  const roleDax = useMemo(() => {
    const raw = data.dax_measures || [];
    const base = canViewFinancials
      ? raw
      : raw.filter((m) => !isFinancialItem(m.category, `${m.name} ${m.expression}`));
    const q = daxSearch.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q) ||
        m.expression.toLowerCase().includes(q) ||
        m.description.toLowerCase().includes(q)
    );
  }, [data.dax_measures, canViewFinancials, daxSearch]);

  const visibleExports = useMemo(
    () => EXPORT_TARGETS.filter((t) => !t.financialOnly || canViewFinancials),
    [canViewFinancials]
  );

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((cur) => (cur === key ? null : cur));
      }, 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleCsvExport = async (target: ExportTarget) => {
    setExportingId(target.id);
    setExportError(null);
    try {
      const qs = new URLSearchParams();
      if (hubFilter) qs.set("hub_city", hubFilter);
      if (periodFilter) qs.set("period", periodFilter);
      const queryStr = qs.toString() ? `?${qs.toString()}` : "";

      const res = await apiFetch<Record<string, unknown>>(`${target.endpoint}${queryStr}`);
      const rows = extractRowsForExport(target.id, res);
      if (!rows.length) {
        setExportError(`No rows returned for ${target.title} under current hub/period scope.`);
        return;
      }

      const headers = Object.keys(rows[0]);
      const matrix = rows.map((row) =>
        headers.map((h) => {
          const val = row[h];
          if (val === null || val === undefined) return "";
          if (typeof val === "object") return JSON.stringify(val);
          return val as string | number | boolean;
        })
      );

      const hubSlug = (hubFilter || "all_india").toLowerCase().replace(/\s+/g, "_");
      const filename = `${target.filenamePrefix}_${hubSlug}_${periodFilter}.csv`;
      downloadCsv(filename, headers, matrix);

      setExportedId(target.id);
      window.setTimeout(() => {
        setExportedId((cur) => (cur === target.id ? null : cur));
      }, 2200);
    } catch (err) {
      setExportError(
        err instanceof Error ? err.message : `Failed to export ${target.title} CSV`
      );
    } finally {
      setExportingId(null);
    }
  };

  return (
    <div className="space-y-6 min-w-0">
      {/* Page Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold text-white">
              Power BI &amp; Enterprise Reporting Layer
            </h1>
            <StatusBadge
              label={
                loading
                  ? "Connecting..."
                  : usingFallback
                  ? "Reference Fallback"
                  : "Star Schema Connected"
              }
              tone={loading ? "slate" : usingFallback ? "amber" : "emerald"}
              dot
            />
          </div>
          <p className="text-sm text-neutral-400 mt-1">
            Live Kimball star schema (<code className="text-[#FFB15C] font-mono">analytics.*</code> &amp;{" "}
            <code className="text-[#FFB15C] font-mono">ml.*</code>), direct CSV exports, KPI dictionary, SQL playbook &amp; DAX measures
          </p>
        </div>

        <button
          type="button"
          onClick={fetchSummary}
          disabled={loading}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[#242424] bg-[#141414] hover:border-[#F47716]/50 hover:bg-[#1A1410] text-xs font-medium text-neutral-200 transition-colors disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 text-[#FF8A24] ${loading ? "animate-spin" : ""}`} />
          Refresh Metadata
        </button>
      </div>

      {/* Fallback / Error Banner */}
      {error && (
        <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/35 text-amber-200 text-xs flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <span className="break-words">
              Live BI metadata endpoint returned an error ({error}). Showing documented reference metadata until live schema summary responds.
            </span>
          </div>
          <button
            type="button"
            onClick={fetchSummary}
            className="px-3 py-1.5 rounded-md bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-xs font-semibold text-amber-100 transition-colors shrink-0"
          >
            Retry Live Fetch
          </button>
        </div>
      )}

      {/* Optional Published Power BI Service Embed (ONLY when env URL is explicitly configured) */}
      {EMBED_URL && (
        <div className="rounded-xl border border-[#242424] bg-[#0B0B0B] overflow-hidden">
          <div className="px-4 py-2.5 border-b border-[#242424] flex items-center justify-between text-xs text-neutral-300">
            <span className="font-semibold text-white">Published Power BI Service Report</span>
            <StatusBadge label="Live Embed Configured" tone="emerald" dot />
          </div>
          <iframe
            title="FleetIQ Power BI Report"
            src={EMBED_URL}
            className="w-full h-[640px]"
            allowFullScreen
          />
        </div>
      )}

      {/* Section 1: Live Star-Schema & Power BI Connection Status Panel */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5 min-w-0">
        <div className="xl:col-span-2 p-5 rounded-xl border border-[#242424] bg-[#0B0B0B] space-y-4 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-[#F47716]/15 border border-[#F47716]/35 flex items-center justify-center shrink-0">
                <Database className="w-4 h-4 text-[#F47716]" />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-white">
                  Live Star-Schema Warehouse &amp; ML Tables
                </h2>
                <p className="text-[11px] text-neutral-400">
                  Direct PostgreSQL 16 dimensional layer refreshed via{" "}
                  <code className="text-[#FFB15C] font-mono">analytics.refresh_star_schema()</code>
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge
                label={`Latest Data: ${formatShortDate(data.latest_data_date)}`}
                tone="orange"
                mono
              />
              <StatusBadge
                label={`${formatIndianNumber(totalStarRows)} total rows`}
                tone="slate"
                mono
              />
            </div>
          </div>

          {loading && !summary ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {Array.from({ length: 6 }).map((_, i) => (
                <div
                  key={i}
                  className="h-16 rounded-lg border border-[#242424] bg-[#141414] animate-pulse"
                />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {(data.star_schema_tables || []).map((t) => (
                <div
                  key={`${t.schema}.${t.table}`}
                  className="p-3 rounded-lg border border-[#242424] bg-[#141414] hover:border-[#F47716]/45 transition-colors flex items-center justify-between gap-2 min-w-0"
                >
                  <div className="min-w-0">
                    <div className="text-[10px] font-mono uppercase tracking-wider text-neutral-500">
                      {t.schema}
                    </div>
                    <div className="text-xs font-mono font-medium text-neutral-100 truncate">
                      {t.table}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-xs font-mono font-bold text-[#FFB15C] tabular-nums">
                      {formatIndianNumber(t.row_count)}
                    </div>
                    <div className="text-[10px] text-neutral-500">rows</div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {data.latest_ml_run_at && (
            <div className="text-[11px] text-neutral-400">
              Latest ML scoring run persisted:{" "}
              <span className="font-mono text-neutral-200">
                {formatDateTimeIST(data.latest_ml_run_at)}
              </span>
            </div>
          )}
        </div>

        {/* Power BI Desktop / Service Connection Card */}
        <div className="p-5 rounded-xl border border-[#242424] bg-[#0B0B0B] flex flex-col justify-between gap-4 min-w-0">
          <div className="space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-white">Power BI Connection</h2>
              <StatusBadge
                label={conn.embed_configured || Boolean(EMBED_URL) ? "Embed Active" : "Desktop Direct"}
                tone={conn.embed_configured || Boolean(EMBED_URL) ? "emerald" : "orange"}
              />
            </div>

            <div className="rounded-lg border border-[#242424] bg-[#141414] p-3 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-neutral-400">Server</span>
                <code className="font-mono text-[#FF8A24]">
                  {conn.host}:{conn.port}
                </code>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-neutral-400">Database</span>
                <code className="font-mono text-neutral-100">{conn.database}</code>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-neutral-400">Semantic Schema</span>
                <code className="font-mono text-[#FFB15C]">{conn.schema}</code>
              </div>
            </div>

            <button
              type="button"
              onClick={() => handleCopy("conn-str", connectionString)}
              className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-lg bg-[#F47716] hover:bg-[#FF8A24] text-xs font-semibold text-[#050505] shadow-[0_0_18px_-6px_rgba(244,119,22,0.55)] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF8A24]"
            >
              {copiedKey === "conn-str" ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              {copiedKey === "conn-str" ? "Connection String Copied" : "Copy Connection String"}
            </button>

            <div className="p-3 rounded-lg bg-[#080808] border border-[#242424] text-[11px] text-neutral-400 leading-relaxed space-y-1.5">
              <div className="font-semibold text-neutral-200">
                Power BI Desktop / Service Workflow
              </div>
              <p>
                Connect via <span className="text-neutral-200">Get Data → PostgreSQL database</span>{" "}
                using <code className="font-mono text-[#FFB15C]">{conn.host}:{conn.port}</code> and
                select the <code className="font-mono text-[#FFB15C]">{conn.schema}</code> star-schema
                tables.
              </p>
              <p>
                No placeholder iframe is shown until{" "}
                <code className="font-mono text-[#FFB15C]">NEXT_PUBLIC_POWERBI_EMBED_URL</code> is
                configured with a published Power BI Service URL.
              </p>
            </div>
          </div>

          <div className="text-[11px] text-neutral-400 flex items-center gap-1.5 flex-wrap pt-2 border-t border-[#242424]">
            <ExternalLink className="w-3.5 h-3.5 text-[#F47716] shrink-0" />
            <span>
              Guides: <code className="text-[#FFB15C] font-mono">bi/powerbi_setup_guide.md</code> ·{" "}
              <code className="text-[#FFB15C] font-mono">bi/dax_measures.md</code>
            </span>
          </div>
        </div>
      </div>

      {/* Section 2: Direct Analytics CSV Exports Panel */}
      <div className="p-5 rounded-xl border border-[#242424] bg-[#0B0B0B] space-y-4 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#F47716]/15 border border-[#F47716]/35 flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-4 h-4 text-[#F47716]" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-white">
                Direct Analytics CSV Exports
              </h2>
              <p className="text-[11px] text-neutral-400">
                1-click formula-safe CSV extracts queried live under your active global hub and period filters
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge label={`Hub: ${hubFilter || "All India"}`} tone="orange" dot />
            <StatusBadge label={`Period: ${periodLabel}`} tone="slate" />
          </div>
        </div>

        {exportError && (
          <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/35 text-xs text-rose-200">
            {exportError}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3">
          {visibleExports.map((item) => {
            const isExporting = exportingId === item.id;
            const isDone = exportedId === item.id;

            return (
              <button
                key={item.id}
                type="button"
                disabled={isExporting}
                onClick={() => handleCsvExport(item)}
                className="text-left p-3.5 rounded-xl border border-[#242424] bg-[#141414] hover:border-[#F47716]/55 hover:bg-[#19130E] disabled:opacity-60 transition-colors flex flex-col justify-between gap-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F47716]"
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-white">{item.title}</span>
                    {isExporting ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#F47716] shrink-0" />
                    ) : isDone ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    ) : (
                      <Download className="w-3.5 h-3.5 text-[#FF8A24] shrink-0" />
                    )}
                  </div>
                  <p className="text-[11px] text-neutral-400 leading-snug">
                    {item.subtitle}
                  </p>
                </div>
                <div className="text-[10px] font-mono text-[#FFB15C]">
                  {isExporting ? "Exporting CSV..." : isDone ? "Downloaded CSV" : "Download .csv"}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Section 3: Interactive Tabbed Reference Workspace */}
      <div className="rounded-xl border border-[#242424] bg-[#0B0B0B] overflow-hidden min-w-0">
        {/* Tab Bar */}
        <div className="px-4 pt-3 border-b border-[#242424] flex items-center gap-2 overflow-x-auto">
          {[
            {
              id: "kpis" as ActiveTab,
              label: `KPI Definitions (${roleKpis.length})`,
              icon: BookOpen,
            },
            {
              id: "sql" as ActiveTab,
              label: `SQL Playbook (${rolePlaybook.length})`,
              icon: Code2,
            },
            {
              id: "dax" as ActiveTab,
              label: `DAX Measures (${roleDax.length})`,
              icon: FunctionSquare,
            },
            {
              id: "blueprint" as ActiveTab,
              label: `4-Page Report Blueprint (${(data.report_pages || []).length})`,
              icon: Layers,
            },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-semibold border-b-2 whitespace-nowrap transition-colors focus:outline-none ${
                  active
                    ? "border-[#F47716] text-[#FFB15C]"
                    : "border-transparent text-neutral-400 hover:text-neutral-200"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Tab Content */}
        <div className="p-5 min-w-0">
          {/* Tab 1: KPI Definitions Dictionary */}
          {activeTab === "kpis" && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="relative flex-1 max-w-md">
                  <Search className="w-3.5 h-3.5 text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={kpiSearch}
                    onChange={(e) => setKpiSearch(e.target.value)}
                    placeholder="Search KPI name, formula, or source table..."
                    className="w-full pl-9 pr-3 py-2 rounded-lg bg-[#141414] border border-[#242424] text-xs text-white placeholder:text-neutral-500 focus:outline-none focus:border-[#F47716]"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {kpiCategories.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setKpiCategory(cat)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors ${
                        kpiCategory === cat
                          ? "bg-[#F47716]/15 border-[#F47716]/45 text-[#FFB15C]"
                          : "bg-[#141414] border-[#242424] text-neutral-400 hover:text-neutral-200"
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>

              {filteredKpis.length === 0 ? (
                <div className="text-xs text-neutral-500 py-6 text-center">
                  No KPI definitions match your current search filter.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  {filteredKpis.map((kpi) => (
                    <div
                      key={`${kpi.category}-${kpi.name}`}
                      className="p-4 rounded-xl border border-[#242424] bg-[#141414] space-y-2.5 min-w-0"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="text-xs font-bold text-white">{kpi.name}</div>
                        <StatusBadge label={kpi.category} tone="orange" />
                      </div>
                      <p className="text-xs text-neutral-300 leading-relaxed">
                        {kpi.description}
                      </p>
                      <div className="rounded-lg bg-[#080808] border border-[#242424] p-2.5 overflow-x-auto">
                        <code className="text-[11px] font-mono text-[#FFB15C] whitespace-pre">
                          {kpi.formula}
                        </code>
                      </div>
                      <div className="text-[10px] font-mono text-neutral-500">
                        Source: <span className="text-neutral-300">{kpi.source}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Tab 2: SQL Analytical Playbook */}
          {activeTab === "sql" && (
            <div className="space-y-4">
              {rolePlaybook.length === 0 ? (
                <div className="text-xs text-neutral-500 py-6 text-center">
                  No SQL playbook queries available for your role.
                </div>
              ) : (
                <div className="space-y-3.5">
                  {rolePlaybook.map((item) => {
                    const copyId = `sql-${item.id}`;
                    return (
                      <div
                        key={item.id}
                        className="rounded-xl border border-[#242424] bg-[#141414] overflow-hidden min-w-0"
                      >
                        <div className="p-4 flex flex-wrap items-start justify-between gap-3 border-b border-[#242424]">
                          <div className="space-y-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-xs font-bold text-white">{item.title}</span>
                              <StatusBadge label={item.category} tone="orange" />
                              <StatusBadge label={item.file} tone="slate" mono />
                            </div>
                            <p className="text-xs text-neutral-400">{item.description}</p>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleCopy(copyId, item.sql)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#242424] bg-[#0B0B0B] hover:border-[#F47716]/50 text-[11px] font-medium text-neutral-200 transition-colors"
                            >
                              {copiedKey === copyId ? (
                                <Check className="w-3.5 h-3.5 text-emerald-400" />
                              ) : (
                                <Copy className="w-3.5 h-3.5 text-[#FF8A24]" />
                              )}
                              {copiedKey === copyId ? "Copied" : "Copy SQL"}
                            </button>
                            <Link
                              href={`/copilot?sql=${encodeURIComponent(item.sql)}`}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#F47716]/15 hover:bg-[#F47716]/25 border border-[#F47716]/40 text-[11px] font-semibold text-[#FFB15C] transition-colors"
                            >
                              <Terminal className="w-3.5 h-3.5" />
                              Open in SQL Sandbox
                            </Link>
                          </div>
                        </div>

                        <pre className="p-4 bg-[#080808] text-[11px] font-mono text-neutral-300 overflow-x-auto whitespace-pre leading-relaxed">
                          {item.sql}
                        </pre>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Tab 3: Power BI DAX Measures */}
          {activeTab === "dax" && (
            <div className="space-y-4">
              <div className="relative max-w-md">
                <Search className="w-3.5 h-3.5 text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={daxSearch}
                  onChange={(e) => setDaxSearch(e.target.value)}
                  placeholder="Search DAX measure name, category, or expression..."
                  className="w-full pl-9 pr-3 py-2 rounded-lg bg-[#141414] border border-[#242424] text-xs text-white placeholder:text-neutral-500 focus:outline-none focus:border-[#F47716]"
                />
              </div>

              {roleDax.length === 0 ? (
                <div className="text-xs text-neutral-500 py-6 text-center">
                  No DAX measures match your filter.
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
                  {roleDax.map((m) => {
                    const copyId = `dax-${m.name}`;
                    const fullDax = `${m.name} = ${m.expression}`;
                    return (
                      <div
                        key={`${m.category}-${m.name}`}
                        className="p-4 rounded-xl border border-[#242424] bg-[#141414] space-y-2.5 min-w-0"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 space-y-1">
                            <div className="text-xs font-bold text-white">{m.name}</div>
                            <StatusBadge label={m.category} tone="slate" />
                          </div>
                          <button
                            type="button"
                            onClick={() => handleCopy(copyId, fullDax)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[#242424] bg-[#0B0B0B] hover:border-[#F47716]/50 text-[11px] font-medium text-neutral-200 transition-colors shrink-0"
                          >
                            {copiedKey === copyId ? (
                              <Check className="w-3 h-3 text-emerald-400" />
                            ) : (
                              <Copy className="w-3 h-3 text-[#FF8A24]" />
                            )}
                            {copiedKey === copyId ? "Copied" : "Copy DAX"}
                          </button>
                        </div>

                        <p className="text-xs text-neutral-400 leading-relaxed">
                          {m.description}
                        </p>

                        <pre className="p-3 rounded-lg bg-[#080808] border border-[#242424] text-[11px] font-mono text-[#FFB15C] overflow-x-auto whitespace-pre-wrap break-words">
                          {fullDax}
                        </pre>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Tab 4: 4-Page Power BI Report Blueprint */}
          {activeTab === "blueprint" && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {(data.report_pages || []).map((rp) => (
                <div
                  key={`${rp.page}-${rp.title}`}
                  className="p-4 rounded-xl border border-[#242424] bg-[#141414] hover:border-[#F47716]/45 transition-colors space-y-3 min-w-0"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <StatusBadge label={`Page ${rp.page}`} tone="orange" mono />
                      <h3 className="text-xs font-bold text-white truncate">{rp.title}</h3>
                    </div>
                    <BarChart3 className="w-4 h-4 text-[#FF8A24] shrink-0" />
                  </div>
                  <p className="text-xs text-neutral-300 leading-relaxed">{rp.description}</p>
                  {Array.isArray(rp.visuals) && rp.visuals.length > 0 && (
                    <div className="space-y-1.5 pt-2 border-t border-[#242424]">
                      <div className="text-[10px] uppercase tracking-wider font-semibold text-neutral-400">
                        Visual Specifications
                      </div>
                      <ul className="list-disc pl-4 space-y-1 text-xs text-neutral-300">
                        {rp.visuals.map((v, i) => (
                          <li key={i} className="break-words">
                            {v}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
