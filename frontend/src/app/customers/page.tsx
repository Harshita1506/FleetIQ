"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Building2,
  ChevronLeft,
  ChevronRight,
  Download,
  Layers,
  Package,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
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
import { useAuth } from "@/context/AuthContext";
import { KpiCard } from "@/components/ui/KpiCard";
import { SkeletonCard } from "@/components/ui/SkeletonCard";
import { SkeletonTable } from "@/components/ui/SkeletonTable";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { CustomerDetailDrawer } from "@/components/operations/CustomerDetailDrawer";
import {
  apiFetch,
  formatFixed,
  formatIndianNumber,
  formatPercent,
  toFiniteNumber,
} from "@/lib/api";
import { buildQueryString, getPeriodLabel, otdTone } from "@/lib/commandCentre";
import {
  CustomerAnalyticsResponse,
  CustomerAnalyticsRow,
  downloadCsv,
  formatIndustryLabel,
  formatTierLabel,
} from "@/lib/operations";

type CustomerSortKey =
  | "company_name"
  | "industry_segment"
  | "hub_city"
  | "account_tier"
  | "total_deliveries"
  | "completed_deliveries"
  | "delayed_deliveries"
  | "otd_pct"
  | "avg_delay_mins";

const INDUSTRY_OPTIONS = [
  { value: "", label: "All Industries" },
  { value: "ecommerce", label: "E-Commerce" },
  { value: "pharma", label: "Pharma" },
  { value: "fmcg", label: "FMCG" },
  { value: "automotive", label: "Automotive" },
  { value: "electronics", label: "Electronics" },
  { value: "industrial", label: "Industrial" },
];

const TIER_OPTIONS = [
  { value: "", label: "All SLA Tiers" },
  { value: "enterprise", label: "Enterprise (4h SLA)" },
  { value: "mid_market", label: "Mid-Market (6h SLA)" },
  { value: "smb", label: "SMB (8h SLA)" },
];

export default function CustomersPage() {
  const { hubFilter, periodFilter, isHubScoped } = useAuth();

  const [data, setData] = useState<CustomerAnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  // Filters, sorting & pagination
  const [searchQuery, setSearchQuery] = useState("");
  const [industryFilter, setIndustryFilter] = useState("");
  const [tierFilter, setTierFilter] = useState("");
  const [onlyExposure, setOnlyExposure] = useState(false);
  const [sortBy, setSortBy] = useState<CustomerSortKey>("otd_pct");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [pageSize, setPageSize] = useState(16);
  const [page, setPage] = useState(1);

  const [selectedCustomerId, setSelectedCustomerId] = useState<number | null>(null);

  const loadCustomers = useCallback(async () => {
    setLoading(true);
    setError(null);
    const qs = buildQueryString({
      hub_city: hubFilter || undefined,
      period: periodFilter,
      industry_segment: industryFilter || undefined,
      account_tier: tierFilter || undefined,
    });
    try {
      const res = await apiFetch<CustomerAnalyticsResponse>(`/api/customers/analytics${qs}`);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load customer SLA analytics.");
    } finally {
      setLoading(false);
    }
  }, [hubFilter, periodFilter, industryFilter, tierFilter]);

  useEffect(() => {
    loadCustomers();
  }, [loadCustomers, refreshTick]);

  useEffect(() => {
    setPage(1);
  }, [hubFilter, periodFilter, searchQuery, industryFilter, tierFilter, onlyExposure, sortBy, sortDir, pageSize]);

  const exposureThreshold = data?.summary?.sla_exposure_threshold_pct ?? 85.0;

  const filteredCustomers = useMemo(() => {
    let rows = data?.customers ?? [];
    const q = searchQuery.trim().toLowerCase();
    if (q) {
      rows = rows.filter(
        (c) =>
          c.company_name.toLowerCase().includes(q) ||
          c.customer_code.toLowerCase().includes(q) ||
          c.hub_city.toLowerCase().includes(q) ||
          c.industry_segment.toLowerCase().includes(q)
      );
    }
    if (onlyExposure) {
      rows = rows.filter((c) => {
        const otd = toFiniteNumber(c.otd_pct);
        return otd !== null && otd < exposureThreshold;
      });
    }

    const sorted = [...rows].sort((a, b) => {
      const av = a[sortBy];
      const bv = b[sortBy];
      const an = toFiniteNumber(av);
      const bn = toFiniteNumber(bv);
      if (an !== null && bn !== null) {
        return sortDir === "asc" ? an - bn : bn - an;
      }
      const cmp = String(av ?? "").localeCompare(String(bv ?? ""), undefined, {
        numeric: true,
        sensitivity: "base",
      });
      return sortDir === "asc" ? cmp : -cmp;
    });
    return sorted;
  }, [data, searchQuery, onlyExposure, exposureThreshold, sortBy, sortDir]);

  const totalFiltered = filteredCustomers.length;
  const totalPages = Math.max(1, Math.ceil(totalFiltered / pageSize));
  const pagedCustomers = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredCustomers.slice(start, start + pageSize);
  }, [filteredCustomers, page, pageSize]);

  const summary = data?.summary;
  const byTier = data?.by_account_tier ?? [];
  const byIndustry = data?.by_industry_segment ?? [];

  const industryChartData = useMemo(
    () =>
      byIndustry.map((seg) => ({
        segment: formatIndustryLabel(seg.industry_segment),
        rawKey: seg.industry_segment,
        accounts: toFiniteNumber(seg.customer_count) ?? 0,
        deliveries: toFiniteNumber(seg.total_deliveries) ?? 0,
        otd_pct: toFiniteNumber(seg.otd_pct) ?? 0,
      })),
    [byIndustry]
  );

  const handleSort = (key: CustomerSortKey) => {
    if (sortBy === key) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortBy(key);
      setSortDir(key === "otd_pct" ? "asc" : "desc");
    }
  };

  const renderSortIcon = (col: CustomerSortKey) => {
    if (sortBy !== col) return <ArrowUpDown className="w-3 h-3 text-[#525252]" />;
    return sortDir === "asc" ? (
      <ArrowUp className="w-3 h-3 text-[#F47716]" />
    ) : (
      <ArrowDown className="w-3 h-3 text-[#F47716]" />
    );
  };

  const hasFilters = Boolean(searchQuery || industryFilter || tierFilter || onlyExposure);
  const resetFilters = () => {
    setSearchQuery("");
    setIndustryFilter("");
    setTierFilter("");
    setOnlyExposure(false);
    setSortBy("otd_pct");
    setSortDir("asc");
    setPage(1);
  };

  const handleExportCsv = () => {
    if (filteredCustomers.length === 0) return;
    // Strictly operational SLA columns — zero financial fields exposed in shared export
    const headers = [
      "Customer Code",
      "Customer Name",
      "Industry",
      "Assigned Hub",
      "Zone",
      "SLA Tier",
      "SLA Window (hrs)",
      "Total Deliveries",
      "Completed Deliveries",
      "Delayed Deliveries",
      "Failed Deliveries",
      "SLA Compliance (%)",
      "Average Delay (mins)",
    ];
    const rows = filteredCustomers.map((c) => [
      c.customer_code,
      c.company_name,
      formatIndustryLabel(c.industry_segment),
      c.hub_city,
      c.zone_code,
      formatTierLabel(c.account_tier),
      c.sla_window_hours ?? "",
      c.total_deliveries ?? 0,
      c.completed_deliveries ?? 0,
      c.delayed_deliveries ?? 0,
      c.failed_deliveries ?? 0,
      c.otd_pct ?? "",
      c.avg_delay_mins ?? "",
    ]);
    const scopeTag = (hubFilter || "all-india").toLowerCase().replace(/\s+/g, "-");
    downloadCsv(`fleetiq-customers-sla-${scopeTag}.csv`, headers, rows);
  };

  const exposureCount =
    summary?.sla_exposure_count ?? summary?.at_risk_accounts_count ?? 0;

  return (
    <div className="space-y-5 max-w-[1600px] mx-auto">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-xl font-bold tracking-tight text-white">
              Customers & SLA Intelligence
            </h1>
            <StatusBadge
              label={hubFilter ? `${hubFilter} Hub` : "All India (6 Hubs)"}
              tone="orange"
              dot
            />
            <StatusBadge label={getPeriodLabel(periodFilter)} tone="slate" />
            {isHubScoped && <StatusBadge label="Assigned Hub Scope" tone="amber" />}
          </div>
          <p className="text-xs text-[#A3A3A3] mt-1">
            B2B contract SLA adherence across account tiers (4h / 6h / 8h windows), industry verticals, and breach exposure watchlists.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredCustomers.length === 0 || loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#242424] bg-surface-panel hover:bg-surface-elevated hover:border-[#F47716]/45 text-xs font-medium text-neutral-200 disabled:opacity-40 disabled:cursor-not-allowed transition"
          >
            <Download className="w-3.5 h-3.5 text-[#F47716]" />
            Export SLA CSV
          </button>
          <button
            type="button"
            onClick={() => setRefreshTick((t) => t + 1)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#242424] bg-surface-panel hover:bg-surface-elevated hover:border-[#F47716]/45 text-xs font-medium text-neutral-200 transition"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#F47716] ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Top 5 Customer SLA KPIs */}
      {loading && !summary ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
          {Array.from({ length: 5 }).map((_, i) => (
            <SkeletonCard key={i} />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
          <KpiCard
            label="Total Customers"
            value={formatIndianNumber(summary?.total_customers ?? 0)}
            subtitle={`${byTier.length} active contract tiers in scope`}
            accent="orange"
            icon={<Building2 className="w-4 h-4 text-[#F47716]" />}
            onClick={hasFilters ? resetFilters : undefined}
          />
          <KpiCard
            label="Total Deliveries"
            value={formatIndianNumber(summary?.total_deliveries ?? 0)}
            subtitle={`${formatIndianNumber(summary?.completed_deliveries ?? 0)} completed · ${formatIndianNumber(summary?.failed_deliveries ?? 0)} failed`}
            accent="slate"
            icon={<Package className="w-4 h-4 text-[#A3A3A3]" />}
          />
          <KpiCard
            label="Avg SLA Compliance"
            value={formatPercent(summary?.overall_otd_pct ?? 0, 2)}
            delta={{
              label: `${formatFixed(summary?.avg_delay_mins, 1)}m avg delay`,
              tone: otdTone(summary?.overall_otd_pct),
            }}
            subtitle={`${formatIndianNumber(summary?.delayed_deliveries ?? 0)} delayed deliveries`}
            accent={otdTone(summary?.overall_otd_pct)}
            icon={<ShieldCheck className="w-4 h-4 text-[#10B981]" />}
          />
          <KpiCard
            label="SLA Exposure"
            value={formatIndianNumber(exposureCount)}
            subtitle={`Accounts below ${exposureThreshold}% OTD threshold`}
            accent={exposureCount > 0 ? "rose" : "emerald"}
            icon={<ShieldAlert className="w-4 h-4 text-[#F43F5E]" />}
            onClick={() => setOnlyExposure((prev) => !prev)}
          />
          <KpiCard
            label="Industry Verticals"
            value={`${byIndustry.length} Sectors`}
            subtitle={
              byIndustry.length > 0
                ? `Lowest: ${formatIndustryLabel(byIndustry[0].industry_segment)} (${formatPercent(byIndustry[0].otd_pct, 1)})`
                : "Industry mix in scope"
            }
            accent="amber"
            icon={<Layers className="w-4 h-4 text-[#F59E0B]" />}
          />
        </div>
      )}

      {/* Industry Distribution & Account Tier Matrix */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section className="lg:col-span-7 rounded-xl border border-[#242424] bg-surface-panel p-4 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div>
              <h2 className="text-sm font-semibold text-white">
                Customer Distribution & SLA Compliance by Industry
              </h2>
              <p className="text-[11px] text-[#737373]">
                Click an industry bar or use the filter below to isolate accounts in that sector
              </p>
            </div>
            <span className="font-mono text-[11px] text-[#A3A3A3]">
              {byIndustry.length} industries
            </span>
          </div>
          <div className="h-44 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={industryChartData}
                margin={{ top: 6, right: 12, left: -16, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#242424" vertical={false} />
                <XAxis
                  dataKey="segment"
                  tick={{ fill: "#A3A3A3", fontSize: 11 }}
                  axisLine={{ stroke: "#242424" }}
                  tickLine={false}
                />
                <YAxis
                  domain={[60, 100]}
                  tick={{ fill: "#A3A3A3", fontSize: 10 }}
                  axisLine={{ stroke: "#242424" }}
                  tickLine={false}
                  tickFormatter={(v) => `${v}%`}
                />
                <Tooltip
                  cursor={{ fill: "rgba(244,119,22,0.08)" }}
                  contentStyle={{
                    backgroundColor: "#111111",
                    borderColor: "#242424",
                    borderRadius: "8px",
                    fontSize: "12px",
                    color: "#ffffff",
                  }}
                  formatter={(val: number, name: string) => [
                    name === "otd_pct" ? `${val.toFixed(2)}%` : formatIndianNumber(val),
                    name === "otd_pct" ? "SLA Compliance" : "Accounts",
                  ]}
                />
                <Bar dataKey="otd_pct" fill="#F47716" radius={[5, 5, 0, 0]} maxBarSize={42} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            {byIndustry.map((seg) => {
              const active = industryFilter === seg.industry_segment;
              return (
                <button
                  key={seg.industry_segment}
                  type="button"
                  onClick={() =>
                    setIndustryFilter((prev) =>
                      prev === seg.industry_segment ? "" : seg.industry_segment
                    )
                  }
                  className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md border text-[11px] transition ${
                    active
                      ? "bg-[#F47716]/15 border-[#F47716]/50 text-[#FFB15C]"
                      : "bg-surface-inset border-[#242424] text-[#A3A3A3] hover:text-white hover:border-[#3A3A3A]"
                  }`}
                >
                  <span>{formatIndustryLabel(seg.industry_segment)}</span>
                  <span className="font-mono text-[10px] text-[#737373]">
                    {formatIndianNumber(seg.customer_count)}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        <section className="lg:col-span-5 rounded-xl border border-[#242424] bg-surface-panel p-4 space-y-3">
          <div>
            <h2 className="text-sm font-semibold text-white">SLA Tier Performance Matrix</h2>
            <p className="text-[11px] text-[#737373]">
              Contract delivery windows (4h Enterprise, 6h Mid-Market, 8h SMB)
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-[#242424] text-[10px] uppercase tracking-wider text-[#737373]">
                  <th className="py-2 pr-2">SLA Tier</th>
                  <th className="py-2 pr-2 text-right">Accounts</th>
                  <th className="py-2 pr-2 text-right">Deliveries</th>
                  <th className="py-2 pr-2 text-right">Compliance</th>
                  <th className="py-2 text-right">Avg Delay</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#242424]/70">
                {byTier.map((t) => (
                  <tr
                    key={t.account_tier}
                    onClick={() =>
                      setTierFilter((prev) => (prev === t.account_tier ? "" : t.account_tier))
                    }
                    className={`cursor-pointer transition-colors ${
                      tierFilter === t.account_tier
                        ? "bg-[#F47716]/12"
                        : "hover:bg-surface-elevated/70"
                    }`}
                  >
                    <td className="py-2.5 pr-2 font-medium text-white">
                      {formatTierLabel(t.account_tier)}
                    </td>
                    <td className="py-2.5 pr-2 text-right font-mono tabular-nums text-neutral-200">
                      {formatIndianNumber(t.customer_count)}
                    </td>
                    <td className="py-2.5 pr-2 text-right font-mono tabular-nums text-neutral-300">
                      {formatIndianNumber(t.total_deliveries)}
                    </td>
                    <td className="py-2.5 pr-2 text-right">
                      <StatusBadge
                        label={formatPercent(t.otd_pct, 1)}
                        tone={otdTone(t.otd_pct)}
                        mono
                      />
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums text-[#FFB15C]">
                      {formatFixed(t.avg_delay_mins, 1)}m
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Filter Bar */}
      <section className="rounded-xl border border-[#242424] bg-surface-panel p-3.5 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <div className="relative min-w-[220px] flex-1 max-w-sm">
            <Search
              className="w-3.5 h-3.5 text-[#737373] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search customer name, code, or hub..."
              aria-label="Search customers"
              className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-surface-canvas border border-[#242424] text-xs text-white placeholder:text-[#737373] focus:outline-none focus:border-[#F47716] transition"
            />
          </div>

          <select
            aria-label="Filter by industry"
            value={industryFilter}
            onChange={(e) => setIndustryFilter(e.target.value)}
            className="bg-surface-canvas border border-[#242424] text-white text-xs rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-[#F47716] transition"
          >
            {INDUSTRY_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by SLA tier"
            value={tierFilter}
            onChange={(e) => setTierFilter(e.target.value)}
            className="bg-surface-canvas border border-[#242424] text-white text-xs rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-[#F47716] transition"
          >
            {TIER_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setOnlyExposure((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition ${
              onlyExposure
                ? "bg-[#F43F5E]/15 border-[#F43F5E]/45 text-rose-200"
                : "bg-surface-canvas border-[#242424] text-[#A3A3A3] hover:text-white hover:border-[#3A3A3A]"
            }`}
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            SLA Exposure (&lt;{exposureThreshold}%)
          </button>

          {hasFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#242424] bg-surface-inset text-xs text-[#FFB15C] hover:bg-surface-elevated transition"
            >
              <RotateCcw className="w-3 h-3" />
              Reset
            </button>
          )}
        </div>

        <select
          aria-label="Customers per page"
          value={pageSize}
          onChange={(e) => setPageSize(Number(e.target.value))}
          className="bg-surface-canvas border border-[#242424] text-white text-xs rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-[#F47716] transition"
        >
          <option value={16}>16 / page</option>
          <option value={32}>32 / page</option>
          <option value={50}>50 / page</option>
        </select>
      </section>

      {/* Error State */}
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-[#F43F5E]/35 bg-[#F43F5E]/10 p-4 flex flex-wrap items-center justify-between gap-3 text-xs text-rose-200"
        >
          <span className="inline-flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-[#F43F5E]" />
            {error}
          </span>
          <button
            type="button"
            onClick={() => setRefreshTick((t) => t + 1)}
            className="px-3 py-1.5 rounded-lg border border-[#F43F5E]/40 bg-[#F43F5E]/15 hover:bg-[#F43F5E]/25 font-semibold text-rose-100 transition"
          >
            Retry
          </button>
        </div>
      )}

      {/* Main Customer Table */}
      {loading && pagedCustomers.length === 0 ? (
        <SkeletonTable rows={10} columns={9} />
      ) : (
        <div className="rounded-xl border border-[#242424] bg-surface-panel overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-surface-inset border-b border-[#242424]">
                <tr>
                  <th className="px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-[#A3A3A3] whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleSort("company_name")}
                      className="inline-flex items-center gap-1 hover:text-white transition"
                    >
                      Customer Name {renderSortIcon("company_name")}
                    </button>
                  </th>
                  <th className="px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-[#A3A3A3] whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleSort("industry_segment")}
                      className="inline-flex items-center gap-1 hover:text-white transition"
                    >
                      Industry {renderSortIcon("industry_segment")}
                    </button>
                  </th>
                  <th className="px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-[#A3A3A3] whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleSort("hub_city")}
                      className="inline-flex items-center gap-1 hover:text-white transition"
                    >
                      Assigned Hub {renderSortIcon("hub_city")}
                    </button>
                  </th>
                  <th className="px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-[#A3A3A3] whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleSort("account_tier")}
                      className="inline-flex items-center gap-1 hover:text-white transition"
                    >
                      SLA Tier {renderSortIcon("account_tier")}
                    </button>
                  </th>
                  <th className="px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-[#A3A3A3] whitespace-nowrap text-right">
                    <button
                      type="button"
                      onClick={() => handleSort("total_deliveries")}
                      className="inline-flex items-center gap-1 hover:text-white transition flex-row-reverse"
                    >
                      Total Deliveries {renderSortIcon("total_deliveries")}
                    </button>
                  </th>
                  <th className="px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-[#A3A3A3] whitespace-nowrap text-right">
                    <button
                      type="button"
                      onClick={() => handleSort("completed_deliveries")}
                      className="inline-flex items-center gap-1 hover:text-white transition flex-row-reverse"
                    >
                      Completed {renderSortIcon("completed_deliveries")}
                    </button>
                  </th>
                  <th className="px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-[#A3A3A3] whitespace-nowrap text-right">
                    <button
                      type="button"
                      onClick={() => handleSort("delayed_deliveries")}
                      className="inline-flex items-center gap-1 hover:text-white transition flex-row-reverse"
                    >
                      Delayed {renderSortIcon("delayed_deliveries")}
                    </button>
                  </th>
                  <th className="px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-[#A3A3A3] whitespace-nowrap text-right">
                    <button
                      type="button"
                      onClick={() => handleSort("otd_pct")}
                      className="inline-flex items-center gap-1 hover:text-white transition flex-row-reverse"
                    >
                      SLA Compliance {renderSortIcon("otd_pct")}
                    </button>
                  </th>
                  <th className="px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-[#A3A3A3] whitespace-nowrap text-right">
                    <button
                      type="button"
                      onClick={() => handleSort("avg_delay_mins")}
                      className="inline-flex items-center gap-1 hover:text-white transition flex-row-reverse"
                    >
                      Average Delay {renderSortIcon("avg_delay_mins")}
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#242424]/70 text-xs">
                {pagedCustomers.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="px-4 py-12 text-center">
                      <div className="font-medium text-white">No customers match these filters</div>
                      <div className="text-[11px] text-[#737373] mt-1">
                        Clear your search, industry, or SLA tier filters to see all customer accounts.
                      </div>
                    </td>
                  </tr>
                ) : (
                  pagedCustomers.map((c: CustomerAnalyticsRow) => {
                    const isSelected = selectedCustomerId === c.customer_id;
                    return (
                      <tr
                        key={c.customer_id}
                        onClick={() => setSelectedCustomerId(c.customer_id)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            setSelectedCustomerId(c.customer_id);
                          }
                        }}
                        tabIndex={0}
                        className={`cursor-pointer transition-colors focus:outline-none focus-visible:bg-surface-elevated ${
                          isSelected
                            ? "bg-[#F47716]/12"
                            : "hover:bg-surface-elevated/85"
                        }`}
                      >
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          <div className="text-white font-medium max-w-[200px] truncate">
                            {c.company_name}
                          </div>
                          <div className="font-mono text-[10px] text-[#737373]">
                            {c.customer_code}
                          </div>
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          <StatusBadge
                            label={formatIndustryLabel(c.industry_segment)}
                            tone="slate"
                          />
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          <div className="text-neutral-200">{c.hub_city}</div>
                          <div className="font-mono text-[10px] text-[#737373]">{c.zone_code}</div>
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          <StatusBadge
                            label={formatTierLabel(c.account_tier)}
                            tone={c.account_tier === "enterprise" ? "orange" : "slate"}
                          />
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap text-right font-mono tabular-nums text-white font-medium">
                          {formatIndianNumber(c.total_deliveries)}
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap text-right font-mono tabular-nums text-neutral-300">
                          {formatIndianNumber(c.completed_deliveries)}
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap text-right font-mono tabular-nums text-[#FFB15C]">
                          {formatIndianNumber(c.delayed_deliveries)}
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap text-right">
                          <StatusBadge
                            label={formatPercent(c.otd_pct, 2)}
                            tone={otdTone(c.otd_pct)}
                            mono
                          />
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap text-right font-mono tabular-nums text-neutral-200">
                          {formatFixed(c.avg_delay_mins, 1)}m
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination Footer */}
          <div className="px-4 py-3 border-t border-[#242424] bg-surface-inset/80 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="font-mono text-[11px] text-[#A3A3A3] tabular-nums">
              {totalFiltered === 0
                ? "Showing 0 customers"
                : `Showing ${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, totalFiltered)} of ${formatIndianNumber(totalFiltered)} customers`}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#242424] bg-surface-panel text-neutral-200 hover:border-[#F47716]/45 disabled:opacity-40 disabled:cursor-not-allowed transition"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                Prev
              </button>
              <span className="font-mono text-[11px] text-neutral-300 tabular-nums px-1">
                Page {page} / {totalPages}
              </span>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#242424] bg-surface-panel text-neutral-200 hover:border-[#F47716]/45 disabled:opacity-40 disabled:cursor-not-allowed transition"
              >
                Next
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Customer Detail Drawer */}
      <CustomerDetailDrawer
        customerId={selectedCustomerId}
        period={periodFilter}
        onClose={() => setSelectedCustomerId(null)}
      />
    </div>
  );
}
