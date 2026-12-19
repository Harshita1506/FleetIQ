"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Bot,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  MapPin,
  Package,
  ShieldCheck,
} from "lucide-react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { DetailDrawer } from "@/components/ui/DetailDrawer";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { useAuth } from "@/context/AuthContext";
import {
  apiFetch,
  formatCompactINR,
  formatFixed,
  formatIndianNumber,
  formatPercent,
  toFiniteNumber,
} from "@/lib/api";
import { buildQueryString, getPeriodLabel, otdTone } from "@/lib/commandCentre";
import {
  CustomerDetailResponse,
  formatDelayDuration,
  formatIndustryLabel,
  formatShortDate,
  formatSnakeLabel,
  formatTierLabel,
  getDeliverySlaMeta,
} from "@/lib/operations";

interface CustomerDetailDrawerProps {
  customerId: number | null;
  period: string;
  onClose: () => void;
}

export function CustomerDetailDrawer({
  customerId,
  period,
  onClose,
}: CustomerDetailDrawerProps) {
  const { canViewFinancials } = useAuth();
  const [data, setData] = useState<CustomerDetailResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (customerId === null) {
      setData(null);
      setError(null);
      return;
    }
    let active = true;
    setLoading(true);
    setError(null);
    const qs = buildQueryString({ period });
    apiFetch<CustomerDetailResponse>(`/api/customers/${customerId}${qs}`)
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Failed to load customer scorecard");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [customerId, period]);

  const customer = data?.customer;
  const summary = data?.summary;
  const monthly = (data?.monthly_trend ?? []).map((m) => ({
    year_month: m.year_month,
    otd_pct: toFiniteNumber(m.otd_pct) ?? 0,
    total_deliveries: toFiniteNumber(m.total_deliveries) ?? 0,
    delayed: toFiniteNumber(m.delayed) ?? 0,
  }));
  const delayReasons = data?.delay_reasons ?? [];
  const failureReasons = data?.failure_reasons ?? [];
  const recent = data?.recent_deliveries ?? [];
  const hasFinancials = Boolean(
    canViewFinancials &&
      summary &&
      summary.revenue_inr !== undefined &&
      summary.revenue_inr !== null
  );

  return (
    <DetailDrawer
      open={customerId !== null}
      onClose={onClose}
      widthClass="max-w-2xl"
      title={customer ? customer.company_name : `Customer #${customerId ?? ""}`}
      subtitle={
        customer
          ? `${customer.customer_code} · ${formatIndustryLabel(customer.industry_segment)} · ${customer.hub_city} · ${getPeriodLabel(period)}`
          : "Loading B2B customer SLA scorecard..."
      }
      badge={
        customer ? (
          <StatusBadge label={formatTierLabel(customer.account_tier)} tone="orange" />
        ) : undefined
      }
      footer={
        customer ? (
          <div className="w-full flex flex-wrap items-center justify-between gap-2">
            <Link
              href={`/deliveries?search=${encodeURIComponent(customer.company_name)}`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#242424] bg-surface-elevated text-xs font-medium text-[#A3A3A3] hover:text-white hover:border-[#F47716]/45 transition"
            >
              <Package className="w-3.5 h-3.5 text-[#F47716]" />
              Filter Customer Deliveries
            </Link>
            <Link
              href="/copilot"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F47716] hover:bg-[#FF8A24] text-xs font-semibold text-black transition"
            >
              <Bot className="w-3.5 h-3.5" />
              Diagnose SLA in Copilot
            </Link>
          </div>
        ) : undefined
      }
    >
      {loading && (
        <div className="space-y-4">
          <div className="h-24 rounded-xl bg-surface-inset border border-[#242424] animate-pulse" />
          <div className="h-44 rounded-xl bg-surface-inset border border-[#242424] animate-pulse" />
          <div className="h-40 rounded-xl bg-surface-inset border border-[#242424] animate-pulse" />
        </div>
      )}

      {!loading && error && (
        <div
          role="alert"
          className="rounded-xl border border-[#F43F5E]/35 bg-[#F43F5E]/10 p-4 text-xs text-rose-200 flex items-center gap-2"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 text-[#F43F5E]" />
          <span>{error}</span>
        </div>
      )}

      {!loading && customer && summary && (
        <div className="space-y-5">
          {/* Customer Profile Information */}
          <section className="rounded-xl border border-[#242424] bg-surface-inset/70 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#A3A3A3]">
                <Building2 className="w-3.5 h-3.5 text-[#F47716]" />
                Account Profile
              </div>
              <StatusBadge
                label={customer.is_active ? "Active Contract" : "Inactive"}
                tone={customer.is_active ? "emerald" : "slate"}
                dot
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div>
                <div className="text-[10px] uppercase tracking-wider text-[#737373]">
                  Account Code
                </div>
                <div className="mt-0.5 font-mono text-white font-semibold">
                  {customer.customer_code}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-[#737373]">Industry</div>
                <div className="mt-0.5 text-white font-medium">
                  {formatIndustryLabel(customer.industry_segment)}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-[#737373]">SLA Window</div>
                <div className="mt-0.5 font-mono text-[#FFB15C] font-semibold">
                  {formatFixed(customer.sla_window_hours, 0)} hours
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-[#737373]">
                  Contract Since
                </div>
                <div className="mt-0.5 font-mono text-neutral-200 inline-flex items-center gap-1">
                  <Calendar className="w-3 h-3 text-[#737373]" />
                  {formatShortDate(customer.contract_start_date)}
                </div>
              </div>
            </div>

            <div className="pt-2 border-t border-[#242424]/70 text-xs text-[#A3A3A3] flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-[#F47716] shrink-0" />
              <span>
                {customer.location_name} · {customer.zone_name} ({customer.zone_code}) ·{" "}
                {customer.city}, {customer.state} {customer.pincode}
              </span>
            </div>
          </section>

          {/* SLA Performance & Operational Service Quality */}
          <section className="rounded-xl border border-[#242424] bg-surface-inset/70 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#A3A3A3]">
                <ShieldCheck className="w-3.5 h-3.5 text-[#F47716]" />
                SLA Performance & Operational Service Quality
              </div>
              <StatusBadge
                label={`OTD ${formatPercent(summary.otd_pct, 2)}`}
                tone={otdTone(summary.otd_pct)}
                mono
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-lg border border-[#242424] bg-surface-panel p-3">
                <div className="text-[10px] uppercase tracking-wider text-[#737373]">
                  Total / Completed
                </div>
                <div className="mt-1 font-mono text-sm font-semibold text-white tabular-nums">
                  {formatIndianNumber(summary.total_deliveries)} /{" "}
                  {formatIndianNumber(summary.completed_deliveries)}
                </div>
                <div className="text-[10px] text-[#A3A3A3] mt-0.5">
                  Success: {formatPercent(summary.delivery_success_rate_pct, 1)}
                </div>
              </div>
              <div className="rounded-lg border border-[#242424] bg-surface-panel p-3">
                <div className="text-[10px] uppercase tracking-wider text-[#737373]">
                  Delayed / Failed
                </div>
                <div className="mt-1 font-mono text-sm font-semibold text-[#FFB15C] tabular-nums">
                  {formatIndianNumber(summary.delayed_deliveries)} /{" "}
                  <span className="text-rose-300">
                    {formatIndianNumber(summary.failed_deliveries)}
                  </span>
                </div>
                <div className="text-[10px] text-[#A3A3A3] mt-0.5">
                  Breach rate: {formatPercent(summary.sla_breach_rate_pct, 2)}
                </div>
              </div>
              <div className="rounded-lg border border-[#242424] bg-surface-panel p-3">
                <div className="text-[10px] uppercase tracking-wider text-[#737373]">Avg Delay</div>
                <div className="mt-1 font-mono text-sm font-semibold text-white tabular-nums">
                  {formatFixed(summary.avg_delay_mins, 1)} mins
                </div>
                <div className="text-[10px] text-[#A3A3A3] mt-0.5">
                  Avg transit: {formatFixed(summary.avg_duration_mins, 0)}m
                </div>
              </div>
              <div className="rounded-lg border border-[#242424] bg-surface-panel p-3">
                <div className="text-[10px] uppercase tracking-wider text-[#737373]">
                  Route Efficiency
                </div>
                <div className="mt-1 font-mono text-sm font-semibold text-emerald-300 tabular-nums">
                  {formatPercent(summary.avg_route_efficiency_pct, 1)}
                </div>
                <div className="text-[10px] text-[#A3A3A3] mt-0.5">Planned vs actual km</div>
              </div>
            </div>
          </section>

          {/* Authorized Commercial Summary (Admin & Ops Manager only; backend strips for Analyst) */}
          {hasFinancials && (
            <section className="rounded-xl border border-[#F47716]/25 bg-[#F47716]/[0.05] p-4 space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#FFB15C]">
                Account Commercials (Authorized Roles)
              </div>
              <div className="grid grid-cols-3 gap-3 text-xs">
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-[#A3A3A3]">
                    Period Revenue
                  </div>
                  <div className="mt-0.5 font-mono text-sm font-semibold text-white tabular-nums">
                    {formatCompactINR(summary.revenue_inr)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-[#A3A3A3]">
                    Gross Margin
                  </div>
                  <div className="mt-0.5 font-mono text-sm font-semibold text-emerald-300 tabular-nums">
                    {formatCompactINR(summary.gross_margin_inr)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-[#A3A3A3]">
                    SLA Penalties
                  </div>
                  <div className="mt-0.5 font-mono text-sm font-semibold text-rose-300 tabular-nums">
                    {formatCompactINR(summary.penalty_cost_inr)}
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* Monthly Delivery & SLA Trend */}
          <section className="rounded-xl border border-[#242424] bg-surface-inset/70 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-semibold uppercase tracking-wider text-[#A3A3A3]">
                Monthly SLA Compliance Trend
              </div>
              <span className="font-mono text-[11px] text-[#737373]">
                {monthly.length} months
              </span>
            </div>
            {monthly.length === 0 ? (
              <div className="text-xs text-[#737373] py-6 text-center">
                No monthly records found in this window.
              </div>
            ) : (
              <div className="h-44 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={monthly} margin={{ top: 6, right: 12, left: -16, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#242424" />
                    <XAxis
                      dataKey="year_month"
                      tick={{ fill: "#A3A3A3", fontSize: 10 }}
                      axisLine={{ stroke: "#242424" }}
                      tickLine={false}
                    />
                    <YAxis
                      domain={[40, 100]}
                      tick={{ fill: "#A3A3A3", fontSize: 10 }}
                      axisLine={{ stroke: "#242424" }}
                      tickLine={false}
                      tickFormatter={(v) => `${v}%`}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "#111111",
                        borderColor: "#242424",
                        borderRadius: "8px",
                        fontSize: "12px",
                        color: "#ffffff",
                      }}
                      formatter={(val: number, name: string) => [
                        name === "otd_pct" ? `${val.toFixed(2)}%` : val,
                        name === "otd_pct" ? "SLA Compliance" : "Deliveries",
                      ]}
                    />
                    <Line
                      type="monotone"
                      dataKey="otd_pct"
                      stroke="#F47716"
                      strokeWidth={2.2}
                      dot={{ r: 3, fill: "#F47716", strokeWidth: 0 }}
                      activeDot={{ r: 5, fill: "#FFB15C" }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </section>

          {/* Delay & Failure Reasons */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <section className="rounded-xl border border-[#242424] bg-surface-inset/70 p-4 space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#A3A3A3]">
                <Clock className="w-3.5 h-3.5 text-[#F59E0B]" />
                Delay Reasons
              </div>
              {delayReasons.length === 0 ? (
                <div className="text-xs text-[#737373]">No delay causes logged.</div>
              ) : (
                <ul className="space-y-2 text-xs">
                  {delayReasons.map((dr) => (
                    <li
                      key={dr.delay_reason}
                      className="flex items-center justify-between gap-2 border-b border-[#242424]/50 pb-1.5 last:border-0 last:pb-0"
                    >
                      <span className="text-neutral-200">{formatSnakeLabel(dr.delay_reason)}</span>
                      <span className="font-mono text-[11px] text-[#FFB15C] tabular-nums">
                        {formatIndianNumber(dr.count)} · {formatFixed(dr.avg_delay_mins, 1)}m
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="rounded-xl border border-[#242424] bg-surface-inset/70 p-4 space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#A3A3A3]">
                <AlertTriangle className="w-3.5 h-3.5 text-[#F43F5E]" />
                Failure Reasons
              </div>
              {failureReasons.length === 0 ? (
                <div className="text-xs text-emerald-300/90 inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Zero failed shipments in this period.
                </div>
              ) : (
                <ul className="space-y-2 text-xs">
                  {failureReasons.map((fr) => (
                    <li
                      key={fr.failure_reason}
                      className="flex items-center justify-between gap-2 border-b border-[#242424]/50 pb-1.5 last:border-0 last:pb-0"
                    >
                      <span className="text-neutral-200">{formatSnakeLabel(fr.failure_reason)}</span>
                      <span className="font-mono text-[11px] text-rose-300 tabular-nums">
                        {formatIndianNumber(fr.count)} failed
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          {/* Delivery History */}
          <section className="rounded-xl border border-[#242424] bg-surface-inset/70 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-semibold uppercase tracking-wider text-[#A3A3A3]">
                Delivery History ({recent.length})
              </div>
              <span className="text-[11px] text-[#737373]">Latest orders in selected window</span>
            </div>
            {recent.length === 0 ? (
              <div className="text-xs text-[#737373]">No orders found in this window.</div>
            ) : (
              <div className="overflow-x-auto max-h-64 overflow-y-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="sticky top-0 bg-surface-inset">
                    <tr className="border-b border-[#242424] text-[10px] uppercase tracking-wider text-[#737373]">
                      <th className="py-1.5 pr-3">Tracking</th>
                      <th className="py-1.5 pr-3">Date</th>
                      <th className="py-1.5 pr-3">Route</th>
                      <th className="py-1.5 pr-3">Driver</th>
                      <th className="py-1.5 pr-3 text-right">Delay</th>
                      <th className="py-1.5">SLA</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#242424]/60">
                    {recent.map((r) => {
                      const sla = getDeliverySlaMeta(r.status, r.is_on_time);
                      return (
                        <tr key={r.delivery_id}>
                          <td className="py-2 pr-3 font-mono text-[#FFB15C] whitespace-nowrap">
                            {r.tracking_no}
                          </td>
                          <td className="py-2 pr-3 font-mono text-[11px] text-[#A3A3A3] whitespace-nowrap">
                            {formatShortDate(r.order_date)}
                          </td>
                          <td className="py-2 pr-3 font-mono text-[11px] text-neutral-300 whitespace-nowrap">
                            {r.route_code}
                          </td>
                          <td className="py-2 pr-3 text-neutral-200 max-w-[130px] truncate">
                            {r.driver_name}
                          </td>
                          <td className="py-2 pr-3 text-right font-mono tabular-nums text-neutral-200 whitespace-nowrap">
                            {formatDelayDuration(r.delay_minutes)}
                          </td>
                          <td className="py-2 whitespace-nowrap">
                            <StatusBadge label={sla.label} tone={sla.tone} />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}
    </DetailDrawer>
  );
}
