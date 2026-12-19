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
  Clock,
  Download,
  Package,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  XCircle,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { KpiCard } from "@/components/ui/KpiCard";
import { SkeletonCard } from "@/components/ui/SkeletonCard";
import { SkeletonTable } from "@/components/ui/SkeletonTable";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { DeliveryDetailDrawer } from "@/components/operations/DeliveryDetailDrawer";
import {
  apiFetch,
  formatFixed,
  formatIndianNumber,
  formatPercent,
  toFiniteNumber,
} from "@/lib/api";
import { buildQueryString, getPeriodLabel } from "@/lib/commandCentre";
import {
  DeliveryListResponse,
  DeliveryRow,
  downloadCsv,
  formatDateTimeIST,
  formatDelayDuration,
  formatSnakeLabel,
  getDeliverySlaMeta,
  getDeliveryStatusTone,
} from "@/lib/operations";

const DELAY_REASON_OPTIONS = [
  { value: "", label: "All Delay Reasons" },
  { value: "traffic_congestion", label: "Traffic Congestion" },
  { value: "monsoon_weather", label: "Monsoon Weather" },
  { value: "vehicle_breakdown", label: "Vehicle Breakdown" },
  { value: "hub_bottleneck", label: "Hub Bottleneck" },
  { value: "customer_unavailable", label: "Customer Unavailable" },
  { value: "route_detour", label: "Route Detour" },
];

type SortColumnKey =
  | "order_date"
  | "tracking_no"
  | "customer_name"
  | "hub_city"
  | "status"
  | "promised_delivery_at"
  | "actual_delivery_at"
  | "delay_minutes";

export default function DeliveriesPage() {
  const { hubFilter, periodFilter, isHubScoped, canViewFinancials } = useAuth();

  // Filters (initialized from URL query params when linked from Command Centre / Map)
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [slaFilter, setSlaFilter] = useState<"" | "breached" | "on_time">("");
  const [delayReason, setDelayReason] = useState("");
  const [zoneCodeFilter, setZoneCodeFilter] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  // Server-side sorting & pagination
  const [sortBy, setSortBy] = useState<SortColumnKey>("order_date");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [pageSize, setPageSize] = useState(25);
  const [page, setPage] = useState(1);

  // Data state
  const [response, setResponse] = useState<DeliveryListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedDeliveryId, setSelectedDeliveryId] = useState<number | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  // Read initial query parameters on mount (e.g. /deliveries?is_on_time=false)
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const isOnTime = params.get("is_on_time");
    if (isOnTime === "false") setSlaFilter("breached");
    else if (isOnTime === "true") setSlaFilter("on_time");

    const st = params.get("status");
    if (st && ["completed", "failed", "pending"].includes(st.toLowerCase())) {
      setStatusFilter(st.toLowerCase());
    }
    const q = params.get("search");
    if (q) {
      setSearchInput(q);
      setDebouncedSearch(q.trim());
    }
    const zone = params.get("zone") || params.get("zone_code");
    if (zone) setZoneCodeFilter(zone.toUpperCase());
  }, []);

  // Debounce search input to avoid flooding the backend
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  // Reset pagination whenever filters or global scope change
  useEffect(() => {
    setPage(1);
  }, [hubFilter, periodFilter, statusFilter, slaFilter, delayReason, zoneCodeFilter, dateFrom, dateTo, pageSize, sortBy, sortDir]);

  const loadDeliveries = useCallback(async () => {
    setLoading(true);
    setError(null);
    const offset = (page - 1) * pageSize;
    const qs = buildQueryString({
      hub_city: hubFilter || undefined,
      period: periodFilter,
      search: debouncedSearch || undefined,
      status: statusFilter || undefined,
      is_on_time: slaFilter === "breached" ? "false" : slaFilter === "on_time" ? "true" : undefined,
      delay_reason: delayReason || undefined,
      zone_code: zoneCodeFilter || undefined,
      date_from: dateFrom || undefined,
      date_to: dateTo || undefined,
      sort_by: sortBy,
      sort_dir: sortDir,
      limit: pageSize,
      offset,
    });
    try {
      const data = await apiFetch<DeliveryListResponse>(`/api/deliveries${qs}`);
      setResponse(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load deliveries.");
    } finally {
      setLoading(false);
    }
  }, [
    hubFilter,
    periodFilter,
    debouncedSearch,
    statusFilter,
    slaFilter,
    delayReason,
    zoneCodeFilter,
    dateFrom,
    dateTo,
    sortBy,
    sortDir,
    page,
    pageSize,
  ]);

  useEffect(() => {
    loadDeliveries();
  }, [loadDeliveries, refreshTick]);

  const rows = response?.deliveries ?? [];
  const totalCount = response?.total_count ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const summary = response?.summary;

  const hasActiveFilters = Boolean(
    debouncedSearch || statusFilter || slaFilter || delayReason || zoneCodeFilter || dateFrom || dateTo
  );

  const resetFilters = () => {
    setSearchInput("");
    setDebouncedSearch("");
    setStatusFilter("");
    setSlaFilter("");
    setDelayReason("");
    setZoneCodeFilter("");
    setDateFrom("");
    setDateTo("");
    setSortBy("order_date");
    setSortDir("desc");
    setPage(1);
  };

  const handleSort = (col: SortColumnKey) => {
    if (sortBy === col) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortBy(col);
      setSortDir("desc");
    }
  };

  const handleExportCsv = () => {
    if (rows.length === 0) return;
    const includeFinancialCols = Boolean(
      canViewFinancials && rows.some((r) => r.revenue_inr !== undefined)
    );
    const headers = [
      "Delivery ID",
      "Tracking No",
      "Customer",
      "Account Tier",
      "Origin Hub",
      "Destination",
      "Zone",
      "Assigned Driver",
      "Vehicle",
      "Status",
      "Scheduled Delivery",
      "Actual Delivery",
      "Delay (mins)",
      "SLA Status",
      "Delay Reason",
      ...(includeFinancialCols ? ["Revenue (INR)", "Direct Cost (INR)", "Penalty (INR)"] : []),
    ];
    const csvRows = rows.map((r) => [
      r.delivery_id,
      r.tracking_no,
      r.customer_name,
      r.account_tier,
      r.hub_city,
      r.destination_location_name || r.zone_name,
      r.zone_code,
      `${r.driver_name} (${r.employee_code})`,
      r.registration_no,
      r.status,
      r.promised_delivery_at || "",
      r.actual_delivery_at || "",
      r.delay_minutes ?? 0,
      getDeliverySlaMeta(r.status, r.is_on_time).label,
      r.delay_reason || "",
      ...(includeFinancialCols
        ? [r.revenue_inr ?? "", r.direct_cost_inr ?? "", r.penalty_cost_inr ?? ""]
        : []),
    ]);
    const scopeTag = (hubFilter || "all-india").toLowerCase().replace(/\s+/g, "-");
    downloadCsv(`fleetiq-deliveries-${scopeTag}-page${page}.csv`, headers, csvRows);
  };

  const pageRangeText = useMemo(() => {
    if (totalCount === 0) return "Showing 0 deliveries";
    const start = (page - 1) * pageSize + 1;
    const end = Math.min(page * pageSize, totalCount);
    return `Showing ${formatIndianNumber(start)}–${formatIndianNumber(end)} of ${formatIndianNumber(totalCount)} deliveries`;
  }, [page, pageSize, totalCount]);

  const completionPct = useMemo(() => {
    if (!summary || !summary.total_deliveries) return null;
    return (summary.completed_deliveries / summary.total_deliveries) * 100;
  }, [summary]);

  const renderSortIcon = (col: SortColumnKey) => {
    if (sortBy !== col) return <ArrowUpDown className="w-3 h-3 text-[#525252]" />;
    return sortDir === "asc" ? (
      <ArrowUp className="w-3 h-3 text-[#F47716]" />
    ) : (
      <ArrowDown className="w-3 h-3 text-[#F47716]" />
    );
  };

  return (
    <div className="space-y-5 max-w-[1600px] mx-auto">
      {/* Page Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-xl font-bold tracking-tight text-white">
              Deliveries & SLA Operations
            </h1>
            <StatusBadge
              label={hubFilter ? `${hubFilter} Hub` : "All India (6 Hubs)"}
              tone="orange"
              dot
            />
            <StatusBadge label={getPeriodLabel(periodFilter)} tone="slate" />
            {isHubScoped && (
              <StatusBadge label="Assigned Hub Scope" tone="amber" />
            )}
          </div>
          <p className="text-xs text-[#A3A3A3] mt-1">
            Server-paginated shipment ledger, SLA breach tracking, and chronological delivery event timelines.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={rows.length === 0 || loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#242424] bg-surface-panel hover:bg-surface-elevated hover:border-[#F47716]/45 text-xs font-medium text-neutral-200 disabled:opacity-40 disabled:cursor-not-allowed transition"
          >
            <Download className="w-3.5 h-3.5 text-[#F47716]" />
            Export Page CSV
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

      {/* Top 5 Operational KPI Cards */}
      {loading && !summary ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
          {Array.from({ length: 5 }).map((_, i) => (
            <SkeletonCard key={i} />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
          <KpiCard
            label="Total Deliveries"
            value={formatIndianNumber(summary?.total_deliveries ?? totalCount)}
            subtitle={
              summary?.pending_deliveries
                ? `${formatIndianNumber(summary.pending_deliveries)} pending dispatch/transit`
                : `Window: ${getPeriodLabel(periodFilter)}`
            }
            accent="orange"
            icon={<Package className="w-4 h-4 text-[#F47716]" />}
            onClick={hasActiveFilters ? resetFilters : undefined}
          />
          <KpiCard
            label="Successfully Completed"
            value={formatIndianNumber(summary?.completed_deliveries ?? 0)}
            delta={
              completionPct !== null
                ? { label: formatPercent(completionPct, 1), tone: "emerald" }
                : undefined
            }
            subtitle={`${formatIndianNumber(summary?.on_time_deliveries ?? 0)} on-time deliveries`}
            accent="emerald"
            icon={<CheckCircle2 className="w-4 h-4 text-[#10B981]" />}
            onClick={() => {
              setStatusFilter("completed");
              setSlaFilter("");
            }}
          />
          <KpiCard
            label="Delayed Deliveries"
            value={formatIndianNumber(summary?.delayed_deliveries ?? 0)}
            subtitle={`Avg delay ${formatFixed(summary?.avg_delay_mins, 1)} mins across scope`}
            accent="amber"
            icon={<Clock className="w-4 h-4 text-[#F59E0B]" />}
            onClick={() => {
              setStatusFilter("completed");
              setSlaFilter("breached");
            }}
          />
          <KpiCard
            label="Failed Deliveries"
            value={formatIndianNumber(summary?.failed_deliveries ?? 0)}
            subtitle="Undelivered / cancelled exceptions"
            accent="rose"
            icon={<XCircle className="w-4 h-4 text-[#F43F5E]" />}
            onClick={() => {
              setStatusFilter("failed");
              setSlaFilter("");
            }}
          />
          <KpiCard
            label="SLA Breach Rate"
            value={formatPercent(summary?.sla_breach_rate_pct ?? 0, 2)}
            delta={{
              label: `OTD ${formatPercent(summary?.otd_rate_pct ?? 0, 1)}`,
              tone:
                (summary?.otd_rate_pct ?? 0) >= 88
                  ? "emerald"
                  : (summary?.otd_rate_pct ?? 0) >= 82
                    ? "amber"
                    : "rose",
            }}
            subtitle={`${formatIndianNumber(summary?.sla_breach_count ?? 0)} delayed + failed breaches`}
            accent={(summary?.sla_breach_rate_pct ?? 0) > 15 ? "rose" : "amber"}
            icon={<ShieldAlert className="w-4 h-4 text-[#F59E0B]" />}
            onClick={() => {
              setStatusFilter("");
              setSlaFilter("breached");
            }}
          />
        </div>
      )}

      {/* Filter & Search Toolbar */}
      <section className="rounded-xl border border-[#242424] bg-surface-panel p-3.5 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-12 gap-2.5">
          {/* Search by Delivery ID & Customer */}
          <div className="relative xl:col-span-4">
            <Search
              className="w-3.5 h-3.5 text-[#737373] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search Delivery ID, tracking no, or customer..."
              aria-label="Search deliveries by ID or customer"
              className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-surface-canvas border border-[#242424] text-xs text-white placeholder:text-[#737373] focus:outline-none focus:border-[#F47716] transition"
            />
          </div>

          {/* Status Filter */}
          <div className="xl:col-span-2">
            <select
              aria-label="Filter by delivery status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full bg-surface-canvas border border-[#242424] text-white text-xs rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-[#F47716] transition"
            >
              <option value="">All Statuses</option>
              <option value="completed">Completed</option>
              <option value="failed">Failed</option>
              <option value="pending">Pending</option>
            </select>
          </div>

          {/* SLA Breach Filter */}
          <div className="xl:col-span-2">
            <select
              aria-label="Filter by SLA compliance"
              value={slaFilter}
              onChange={(e) => setSlaFilter(e.target.value as "" | "breached" | "on_time")}
              className="w-full bg-surface-canvas border border-[#242424] text-white text-xs rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-[#F47716] transition"
            >
              <option value="">All SLA States</option>
              <option value="breached">SLA Breaches Only</option>
              <option value="on_time">On-Time Only</option>
            </select>
          </div>

          {/* Delay Reason Filter */}
          <div className="xl:col-span-2">
            <select
              aria-label="Filter by delay reason"
              value={delayReason}
              onChange={(e) => setDelayReason(e.target.value)}
              className="w-full bg-surface-canvas border border-[#242424] text-white text-xs rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-[#F47716] transition"
            >
              {DELAY_REASON_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {/* Page Size */}
          <div className="xl:col-span-2 flex items-center gap-2">
            <select
              aria-label="Rows per page"
              value={pageSize}
              onChange={(e) => setPageSize(Number(e.target.value))}
              className="flex-1 bg-surface-canvas border border-[#242424] text-white text-xs rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-[#F47716] transition"
            >
              <option value={25}>25 / page</option>
              <option value={50}>50 / page</option>
              <option value={100}>100 / page</option>
            </select>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                title="Reset filters"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#242424] bg-surface-inset text-xs text-[#FFB15C] hover:bg-surface-elevated transition shrink-0"
              >
                <RotateCcw className="w-3 h-3" />
                Reset
              </button>
            )}
          </div>
        </div>

        {/* Optional Fine-Grained Date Range Row */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#242424]/70 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] text-[#737373] font-medium">Custom Order Dates:</span>
            <input
              type="date"
              aria-label="Date from"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="bg-surface-canvas border border-[#242424] text-neutral-200 text-[11px] rounded-md px-2 py-1 font-mono focus:outline-none focus:border-[#F47716]"
            />
            <span className="text-[#737373]">to</span>
            <input
              type="date"
              aria-label="Date to"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="bg-surface-canvas border border-[#242424] text-neutral-200 text-[11px] rounded-md px-2 py-1 font-mono focus:outline-none focus:border-[#F47716]"
            />
            {zoneCodeFilter && (
              <button
                type="button"
                onClick={() => setZoneCodeFilter("")}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#F47716]/15 border border-[#F47716]/35 text-[11px] font-mono text-[#FFB15C]"
              >
                Zone: {zoneCodeFilter} ×
              </button>
            )}
          </div>
          <div className="font-mono text-[11px] text-[#A3A3A3] tabular-nums">{pageRangeText}</div>
        </div>
      </section>

      {/* Error State */}
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-[#F43F5E]/35 bg-[#F43F5E]/10 p-4 flex flex-wrap items-center justify-between gap-3 text-xs text-rose-200"
        >
          <span className="inline-flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-[#F43F5E] shrink-0" />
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

      {/* Main Server-Paginated Deliveries Table */}
      {loading && rows.length === 0 ? (
        <SkeletonTable rows={10} columns={11} />
      ) : (
        <div className="rounded-xl border border-[#242424] bg-surface-panel overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-surface-inset border-b border-[#242424]">
                <tr>
                  <th className="px-3.5 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-[#A3A3A3] whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleSort("tracking_no")}
                      className="inline-flex items-center gap-1 hover:text-white transition"
                    >
                      Delivery ID {renderSortIcon("tracking_no")}
                    </button>
                  </th>
                  <th className="px-3.5 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-[#A3A3A3] whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleSort("customer_name")}
                      className="inline-flex items-center gap-1 hover:text-white transition"
                    >
                      Customer {renderSortIcon("customer_name")}
                    </button>
                  </th>
                  <th className="px-3.5 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-[#A3A3A3] whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleSort("hub_city")}
                      className="inline-flex items-center gap-1 hover:text-white transition"
                    >
                      Origin Hub {renderSortIcon("hub_city")}
                    </button>
                  </th>
                  <th className="px-3.5 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-[#A3A3A3] whitespace-nowrap">
                    Destination
                  </th>
                  <th className="px-3.5 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-[#A3A3A3] whitespace-nowrap">
                    Assigned Driver
                  </th>
                  <th className="px-3.5 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-[#A3A3A3] whitespace-nowrap">
                    Vehicle
                  </th>
                  <th className="px-3.5 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-[#A3A3A3] whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleSort("status")}
                      className="inline-flex items-center gap-1 hover:text-white transition"
                    >
                      Status {renderSortIcon("status")}
                    </button>
                  </th>
                  <th className="px-3.5 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-[#A3A3A3] whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleSort("promised_delivery_at")}
                      className="inline-flex items-center gap-1 hover:text-white transition"
                    >
                      Scheduled Delivery {renderSortIcon("promised_delivery_at")}
                    </button>
                  </th>
                  <th className="px-3.5 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-[#A3A3A3] whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleSort("actual_delivery_at")}
                      className="inline-flex items-center gap-1 hover:text-white transition"
                    >
                      Actual Delivery {renderSortIcon("actual_delivery_at")}
                    </button>
                  </th>
                  <th className="px-3.5 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-[#A3A3A3] whitespace-nowrap text-right">
                    <button
                      type="button"
                      onClick={() => handleSort("delay_minutes")}
                      className="inline-flex items-center gap-1 hover:text-white transition flex-row-reverse"
                    >
                      Delay {renderSortIcon("delay_minutes")}
                    </button>
                  </th>
                  <th className="px-3.5 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-[#A3A3A3] whitespace-nowrap">
                    SLA Status
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#242424]/70 text-xs">
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={11} className="px-4 py-12 text-center">
                      <div className="font-medium text-white">No deliveries match these filters</div>
                      <div className="text-[11px] text-[#737373] mt-1">
                        Broaden your search term, date range, or SLA status filter to inspect shipments.
                      </div>
                    </td>
                  </tr>
                ) : (
                  rows.map((row: DeliveryRow) => {
                    const sla = getDeliverySlaMeta(row.status, row.is_on_time);
                    const delayVal = toFiniteNumber(row.delay_minutes) ?? 0;
                    const isSelected = selectedDeliveryId === row.delivery_id;
                    return (
                      <tr
                        key={row.delivery_id}
                        onClick={() => setSelectedDeliveryId(row.delivery_id)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            setSelectedDeliveryId(row.delivery_id);
                          }
                        }}
                        tabIndex={0}
                        className={`cursor-pointer transition-colors focus:outline-none focus-visible:bg-surface-elevated ${
                          isSelected
                            ? "bg-[#F47716]/12"
                            : "hover:bg-surface-elevated/85"
                        }`}
                      >
                        <td className="px-3.5 py-2.5 whitespace-nowrap">
                          <div className="font-mono font-semibold text-[#FFB15C]">
                            {row.tracking_no}
                          </div>
                          <div className="font-mono text-[10px] text-[#737373]">
                            #{row.delivery_id} · {row.route_code}
                          </div>
                        </td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap">
                          <div className="text-white font-medium max-w-[180px] truncate">
                            {row.customer_name}
                          </div>
                          <div className="text-[10px] text-[#737373] font-mono">
                            {row.customer_code} · {formatSnakeLabel(row.account_tier)}
                          </div>
                        </td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap">
                          <div className="text-neutral-200 font-medium">{row.hub_city}</div>
                          <div className="text-[10px] text-[#737373] max-w-[150px] truncate">
                            {row.origin_location_name || row.hub_city}
                          </div>
                        </td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap">
                          <div className="text-neutral-200 max-w-[170px] truncate">
                            {row.destination_location_name || row.zone_name}
                          </div>
                          <div className="text-[10px] text-[#737373] font-mono">
                            {row.zone_code}
                          </div>
                        </td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap">
                          <div className="text-neutral-200">{row.driver_name}</div>
                          <div className="text-[10px] font-mono text-[#737373]">
                            {row.employee_code}
                          </div>
                        </td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap">
                          <div className="font-mono text-neutral-200">{row.registration_no}</div>
                          <div className="text-[10px] text-[#737373]">
                            {formatSnakeLabel(row.vehicle_type)}
                          </div>
                        </td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap">
                          <StatusBadge
                            label={formatSnakeLabel(row.status)}
                            tone={getDeliveryStatusTone(row.status)}
                          />
                        </td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap font-mono text-[11px] text-neutral-300 tabular-nums">
                          {formatDateTimeIST(row.promised_delivery_at)}
                        </td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap font-mono text-[11px] text-neutral-300 tabular-nums">
                          {row.actual_delivery_at
                            ? formatDateTimeIST(row.actual_delivery_at)
                            : "—"}
                        </td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap text-right font-mono tabular-nums">
                          <span
                            className={
                              delayVal > 0
                                ? "text-[#FFB15C] font-semibold"
                                : "text-emerald-300/90"
                            }
                          >
                            {formatDelayDuration(row.delay_minutes)}
                          </span>
                        </td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap">
                          <StatusBadge label={sla.label} tone={sla.tone} dot />
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Server-Side Pagination Footer */}
          <div className="px-4 py-3 border-t border-[#242424] bg-surface-inset/80 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="text-[#A3A3A3] font-mono text-[11px] tabular-nums">
              {pageRangeText}
              {loading && <span className="ml-2 text-[#F47716]">Updating...</span>}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1 || loading}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#242424] bg-surface-panel text-neutral-200 hover:border-[#F47716]/45 disabled:opacity-40 disabled:cursor-not-allowed transition"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                Prev
              </button>
              <span className="font-mono text-[11px] text-neutral-300 tabular-nums px-1">
                Page {formatIndianNumber(page)} / {formatIndianNumber(totalPages)}
              </span>
              <button
                type="button"
                disabled={page >= totalPages || !response?.has_more || loading}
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

      {/* Delivery Detail & Lifecycle Timeline Drawer */}
      <DeliveryDetailDrawer
        deliveryId={selectedDeliveryId}
        onClose={() => setSelectedDeliveryId(null)}
      />
    </div>
  );
}
