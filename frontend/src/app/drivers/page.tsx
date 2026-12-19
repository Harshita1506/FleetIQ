"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  TrendingUp,
  UserCheck,
  Users,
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
import { DriverDetailDrawer } from "@/components/operations/DriverDetailDrawer";
import {
  apiFetch,
  formatFixed,
  formatIndianNumber,
  formatPercent,
  toFiniteNumber,
} from "@/lib/api";
import { buildQueryString, getPeriodLabel, otdTone } from "@/lib/commandCentre";
import {
  downloadCsv,
  DriverAnalyticsResponse,
  DriverAnalyticsRow,
  getDriverClassTone,
} from "@/lib/operations";

type DriverSortKey =
  | "employee_code"
  | "full_name"
  | "hub_city"
  | "completed_deliveries"
  | "otd_pct"
  | "failed_deliveries"
  | "avg_delay_mins"
  | "performance_classification";

export default function DriversPage() {
  const { hubFilter, periodFilter, isHubScoped } = useAuth();

  const [data, setData] = useState<DriverAnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  // Filters, sorting, pagination
  const [searchQuery, setSearchQuery] = useState("");
  const [classificationFilter, setClassificationFilter] = useState("");
  const [licenseFilter, setLicenseFilter] = useState("");
  const [sortBy, setSortBy] = useState<DriverSortKey>("otd_pct");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [pageSize, setPageSize] = useState(20);
  const [page, setPage] = useState(1);

  const [selectedDriverId, setSelectedDriverId] = useState<number | null>(null);

  const loadDrivers = useCallback(async () => {
    setLoading(true);
    setError(null);
    const qs = buildQueryString({
      hub_city: hubFilter || undefined,
      period: periodFilter,
      license_tier: licenseFilter || undefined,
    });
    try {
      const res = await apiFetch<DriverAnalyticsResponse>(`/api/drivers/analytics${qs}`);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load driver workforce analytics.");
    } finally {
      setLoading(false);
    }
  }, [hubFilter, periodFilter, licenseFilter]);

  useEffect(() => {
    loadDrivers();
  }, [loadDrivers, refreshTick]);

  useEffect(() => {
    setPage(1);
  }, [hubFilter, periodFilter, searchQuery, classificationFilter, licenseFilter, sortBy, sortDir, pageSize]);

  const filteredDrivers = useMemo(() => {
    let rows = data?.drivers ?? [];
    const q = searchQuery.trim().toLowerCase();
    if (q) {
      rows = rows.filter(
        (d) =>
          d.full_name.toLowerCase().includes(q) ||
          d.employee_code.toLowerCase().includes(q) ||
          d.hub_city.toLowerCase().includes(q) ||
          d.license_tier.toLowerCase().includes(q)
      );
    }
    if (classificationFilter) {
      rows = rows.filter((d) => d.performance_classification === classificationFilter);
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
  }, [data, searchQuery, classificationFilter, sortBy, sortDir]);

  const totalFiltered = filteredDrivers.length;
  const totalPages = Math.max(1, Math.ceil(totalFiltered / pageSize));
  const pagedDrivers = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredDrivers.slice(start, start + pageSize);
  }, [filteredDrivers, page, pageSize]);

  const summary = data?.summary;
  const tenureChartData = useMemo(
    () =>
      (data?.tenure_cohorts ?? []).map((t) => ({
        cohort: (t.experience_cohort || "").replace(/^\d+\.\s*/, ""),
        otd_pct: toFiniteNumber(t.otd_pct) ?? 0,
        drivers: toFiniteNumber(t.drivers_in_cohort) ?? 0,
        avg_delay_mins: toFiniteNumber(t.avg_delay_mins) ?? 0,
      })),
    [data]
  );
  const licenseCohorts = data?.license_cohorts ?? [];

  const handleSort = (key: DriverSortKey) => {
    if (sortBy === key) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortBy(key);
      setSortDir(key === "otd_pct" || key === "completed_deliveries" ? "desc" : "asc");
    }
  };

  const renderSortIcon = (col: DriverSortKey) => {
    if (sortBy !== col) return <ArrowUpDown className="w-3 h-3 text-[#525252]" />;
    return sortDir === "asc" ? (
      <ArrowUp className="w-3 h-3 text-[#F47716]" />
    ) : (
      <ArrowDown className="w-3 h-3 text-[#F47716]" />
    );
  };

  const hasFilters = Boolean(searchQuery || classificationFilter || licenseFilter);
  const resetFilters = () => {
    setSearchQuery("");
    setClassificationFilter("");
    setLicenseFilter("");
    setSortBy("otd_pct");
    setSortDir("desc");
    setPage(1);
  };

  const handleExportCsv = () => {
    if (filteredDrivers.length === 0) return;
    const headers = [
      "Driver ID",
      "Driver Name",
      "Assigned Hub",
      "License Tier",
      "Experience (Yrs)",
      "Deliveries Completed",
      "Total Deliveries",
      "On-Time Rate (%)",
      "Failed Deliveries",
      "Avg Delay (mins)",
      "Performance Classification",
    ];
    const rows = filteredDrivers.map((d) => [
      d.employee_code,
      d.full_name,
      d.hub_city,
      d.license_tier,
      d.experience_years ?? "",
      d.completed_deliveries ?? 0,
      d.total_deliveries ?? 0,
      d.otd_pct ?? "",
      d.failed_deliveries ?? 0,
      d.avg_delay_mins ?? "",
      d.performance_classification,
    ]);
    const scopeTag = (hubFilter || "all-india").toLowerCase().replace(/\s+/g, "-");
    downloadCsv(`fleetiq-drivers-${scopeTag}.csv`, headers, rows);
  };

  return (
    <div className="space-y-5 max-w-[1600px] mx-auto">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-xl font-bold tracking-tight text-white">
              Drivers & Workforce Intelligence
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
            Objective delivery SLA execution, tenure & license cohort benchmarks, and individual driver operational profiles.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredDrivers.length === 0 || loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#242424] bg-surface-panel hover:bg-surface-elevated hover:border-[#F47716]/45 text-xs font-medium text-neutral-200 disabled:opacity-40 disabled:cursor-not-allowed transition"
          >
            <Download className="w-3.5 h-3.5 text-[#F47716]" />
            Export CSV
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

      {/* Top 5 Workforce KPIs */}
      {loading && !summary ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
          {Array.from({ length: 5 }).map((_, i) => (
            <SkeletonCard key={i} />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
          <KpiCard
            label="Total Drivers"
            value={formatIndianNumber(summary?.total_drivers ?? data?.total_drivers ?? 0)}
            subtitle={`${formatIndianNumber(summary?.top_performers_count ?? 0)} Top Performers · ${formatIndianNumber(summary?.on_target_count ?? 0)} On Target`}
            accent="orange"
            icon={<Users className="w-4 h-4 text-[#F47716]" />}
            onClick={hasFilters ? resetFilters : undefined}
          />
          <KpiCard
            label="Active Drivers"
            value={formatIndianNumber(summary?.active_drivers ?? 0)}
            subtitle="Active workforce roster in scope"
            accent="emerald"
            icon={<UserCheck className="w-4 h-4 text-[#10B981]" />}
          />
          <KpiCard
            label="Completed Deliveries"
            value={formatIndianNumber(summary?.completed_deliveries ?? 0)}
            subtitle={`${formatIndianNumber(summary?.failed_deliveries ?? 0)} failed · ${formatIndianNumber(summary?.delayed_deliveries ?? 0)} delayed`}
            accent="slate"
            icon={<CheckCircle2 className="w-4 h-4 text-[#A3A3A3]" />}
          />
          <KpiCard
            label="Average Driver OTD"
            value={formatPercent(summary?.avg_driver_otd_pct ?? 0, 2)}
            delta={{
              label:
                (summary?.avg_driver_otd_pct ?? 0) >= 90
                  ? "Strong"
                  : (summary?.avg_driver_otd_pct ?? 0) >= 85
                    ? "Watch"
                    : "Below Target",
              tone: otdTone(summary?.avg_driver_otd_pct),
            }}
            subtitle="Mean on-time rate across scoped drivers"
            accent={otdTone(summary?.avg_driver_otd_pct)}
            icon={<TrendingUp className="w-4 h-4 text-[#F47716]" />}
          />
          <KpiCard
            label="Requiring Attention"
            value={formatIndianNumber(summary?.attention_drivers_count ?? 0)}
            subtitle="OTD < 88% or failure rate ≥ 5%"
            accent={(summary?.attention_drivers_count ?? 0) > 0 ? "rose" : "emerald"}
            icon={<ShieldAlert className="w-4 h-4 text-[#F43F5E]" />}
            onClick={() =>
              setClassificationFilter((prev) =>
                prev === "Requires Attention" ? "" : "Requires Attention"
              )
            }
          />
        </div>
      )}

      {/* Cohort Analytics Strip */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section className="lg:col-span-7 rounded-xl border border-[#242424] bg-surface-panel p-4 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div>
              <h2 className="text-sm font-semibold text-white">OTD % by Driver Tenure Cohort</h2>
              <p className="text-[11px] text-[#737373]">
                Comparing on-time delivery performance across experience bands
              </p>
            </div>
            <span className="font-mono text-[11px] text-[#A3A3A3]">
              {getPeriodLabel(periodFilter)}
            </span>
          </div>
          <div className="h-44 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={tenureChartData}
                margin={{ top: 6, right: 12, left: -16, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#242424" vertical={false} />
                <XAxis
                  dataKey="cohort"
                  tick={{ fill: "#A3A3A3", fontSize: 11 }}
                  axisLine={{ stroke: "#242424" }}
                  tickLine={false}
                />
                <YAxis
                  domain={[65, 100]}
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
                  formatter={(val: number) => [`${val.toFixed(2)}%`, "Cohort OTD %"]}
                />
                <Bar dataKey="otd_pct" fill="#F47716" radius={[5, 5, 0, 0]} maxBarSize={44} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="lg:col-span-5 rounded-xl border border-[#242424] bg-surface-panel p-4 space-y-3">
          <div>
            <h2 className="text-sm font-semibold text-white">License Tier Benchmarks</h2>
            <p className="text-[11px] text-[#737373]">
              Operational throughput and SLA outcomes by certification tier
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-[#242424] text-[10px] uppercase tracking-wider text-[#737373]">
                  <th className="py-2 pr-2">Tier</th>
                  <th className="py-2 pr-2 text-right">Drivers</th>
                  <th className="py-2 pr-2 text-right">Deliveries</th>
                  <th className="py-2 pr-2 text-right">OTD %</th>
                  <th className="py-2 text-right">Fail %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#242424]/70">
                {licenseCohorts.map((c) => (
                  <tr
                    key={c.license_tier}
                    onClick={() =>
                      setLicenseFilter((prev) =>
                        prev === c.license_tier ? "" : c.license_tier || ""
                      )
                    }
                    className={`cursor-pointer transition-colors ${
                      licenseFilter === c.license_tier
                        ? "bg-[#F47716]/12"
                        : "hover:bg-surface-elevated/70"
                    }`}
                  >
                    <td className="py-2.5 pr-2 font-mono font-semibold text-[#FFB15C]">
                      {c.license_tier}
                    </td>
                    <td className="py-2.5 pr-2 text-right font-mono tabular-nums text-white">
                      {formatIndianNumber(c.drivers_in_cohort)}
                    </td>
                    <td className="py-2.5 pr-2 text-right font-mono tabular-nums text-neutral-300">
                      {formatIndianNumber(c.total_deliveries)}
                    </td>
                    <td className="py-2.5 pr-2 text-right">
                      <StatusBadge
                        label={formatPercent(c.otd_pct, 1)}
                        tone={otdTone(c.otd_pct)}
                        mono
                      />
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums text-neutral-300">
                      {formatPercent(c.failure_rate_pct, 2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="text-[11px] text-[#737373] pt-1 border-t border-[#242424]/70">
            Classification rule: <span className="text-[#A3A3A3]">Top Performer (OTD ≥ 92% & fail &lt; 3.5%)</span> ·{" "}
            <span className="text-[#A3A3A3]">On Target (88–91.99%)</span> ·{" "}
            <span className="text-rose-300">Requires Attention (&lt; 88% or fail ≥ 5%)</span>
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
              placeholder="Search driver ID, name, or hub..."
              aria-label="Search drivers"
              className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-surface-canvas border border-[#242424] text-xs text-white placeholder:text-[#737373] focus:outline-none focus:border-[#F47716] transition"
            />
          </div>

          <select
            aria-label="Filter by performance classification"
            value={classificationFilter}
            onChange={(e) => setClassificationFilter(e.target.value)}
            className="bg-surface-canvas border border-[#242424] text-white text-xs rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-[#F47716] transition"
          >
            <option value="">All Classifications</option>
            <option value="Top Performer">Top Performer (≥ 92% OTD)</option>
            <option value="On Target">On Target (88–91.99% OTD)</option>
            <option value="Requires Attention">Requires Attention (&lt; 88% OTD)</option>
          </select>

          <select
            aria-label="Filter by license tier"
            value={licenseFilter}
            onChange={(e) => setLicenseFilter(e.target.value)}
            className="bg-surface-canvas border border-[#242424] text-white text-xs rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-[#F47716] transition"
          >
            <option value="">All License Tiers</option>
            <option value="LMV">LMV</option>
            <option value="HMV">HMV</option>
            <option value="EV_CERT">EV_CERT</option>
          </select>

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

        <div className="flex items-center gap-2">
          <select
            aria-label="Drivers per page"
            value={pageSize}
            onChange={(e) => setPageSize(Number(e.target.value))}
            className="bg-surface-canvas border border-[#242424] text-white text-xs rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-[#F47716] transition"
          >
            <option value={15}>15 / page</option>
            <option value={20}>20 / page</option>
            <option value={50}>50 / page</option>
          </select>
        </div>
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

      {/* Main Drivers Table */}
      {loading && pagedDrivers.length === 0 ? (
        <SkeletonTable rows={10} columns={8} />
      ) : (
        <div className="rounded-xl border border-[#242424] bg-surface-panel overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-surface-inset border-b border-[#242424]">
                <tr>
                  <th className="px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-[#A3A3A3] whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleSort("employee_code")}
                      className="inline-flex items-center gap-1 hover:text-white transition"
                    >
                      Driver ID {renderSortIcon("employee_code")}
                    </button>
                  </th>
                  <th className="px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-[#A3A3A3] whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleSort("full_name")}
                      className="inline-flex items-center gap-1 hover:text-white transition"
                    >
                      Driver Name {renderSortIcon("full_name")}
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
                  <th className="px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-[#A3A3A3] whitespace-nowrap text-right">
                    <button
                      type="button"
                      onClick={() => handleSort("completed_deliveries")}
                      className="inline-flex items-center gap-1 hover:text-white transition flex-row-reverse"
                    >
                      Deliveries Completed {renderSortIcon("completed_deliveries")}
                    </button>
                  </th>
                  <th className="px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-[#A3A3A3] whitespace-nowrap text-right">
                    <button
                      type="button"
                      onClick={() => handleSort("otd_pct")}
                      className="inline-flex items-center gap-1 hover:text-white transition flex-row-reverse"
                    >
                      On-Time Rate {renderSortIcon("otd_pct")}
                    </button>
                  </th>
                  <th className="px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-[#A3A3A3] whitespace-nowrap text-right">
                    <button
                      type="button"
                      onClick={() => handleSort("failed_deliveries")}
                      className="inline-flex items-center gap-1 hover:text-white transition flex-row-reverse"
                    >
                      Failed Deliveries {renderSortIcon("failed_deliveries")}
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
                  <th className="px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-[#A3A3A3] whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleSort("performance_classification")}
                      className="inline-flex items-center gap-1 hover:text-white transition"
                    >
                      Performance Classification {renderSortIcon("performance_classification")}
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#242424]/70 text-xs">
                {pagedDrivers.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-12 text-center">
                      <div className="font-medium text-white">No drivers match these filters</div>
                      <div className="text-[11px] text-[#737373] mt-1">
                        Reset your search or performance filter to see all drivers in scope.
                      </div>
                    </td>
                  </tr>
                ) : (
                  pagedDrivers.map((d: DriverAnalyticsRow) => {
                    const isSelected = selectedDriverId === d.driver_id;
                    return (
                      <tr
                        key={d.driver_id}
                        onClick={() => setSelectedDriverId(d.driver_id)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            setSelectedDriverId(d.driver_id);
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
                          <div className="font-mono font-semibold text-[#FFB15C]">
                            {d.employee_code}
                          </div>
                          <div className="font-mono text-[10px] text-[#737373]">
                            Rank #{d.fleet_otd_rank}
                          </div>
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          <div className="text-white font-medium">{d.full_name}</div>
                          <div className="text-[10px] text-[#737373] font-mono">
                            {d.license_tier} · {formatFixed(d.experience_years, 1)} yrs exp
                          </div>
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap text-neutral-200">
                          {d.hub_city}
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap text-right font-mono tabular-nums">
                          <span className="text-white font-medium">
                            {formatIndianNumber(d.completed_deliveries)}
                          </span>
                          <span className="text-[#737373] text-[10px] ml-1">
                            / {formatIndianNumber(d.total_deliveries)}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap text-right">
                          <StatusBadge
                            label={formatPercent(d.otd_pct, 2)}
                            tone={otdTone(d.otd_pct)}
                            mono
                          />
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap text-right font-mono tabular-nums">
                          <span
                            className={
                              (toFiniteNumber(d.failed_deliveries) ?? 0) > 0
                                ? "text-rose-300 font-medium"
                                : "text-neutral-400"
                            }
                          >
                            {formatIndianNumber(d.failed_deliveries)}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap text-right font-mono tabular-nums text-[#FFB15C]">
                          {formatFixed(d.avg_delay_mins, 1)}m
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          <StatusBadge
                            label={d.performance_classification}
                            tone={getDriverClassTone(d.performance_classification)}
                            dot
                          />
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
                ? "Showing 0 drivers"
                : `Showing ${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, totalFiltered)} of ${formatIndianNumber(totalFiltered)} drivers`}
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

      {/* Driver Profile Drawer */}
      <DriverDetailDrawer
        driverId={selectedDriverId}
        period={periodFilter}
        onClose={() => setSelectedDriverId(null)}
      />
    </div>
  );
}
