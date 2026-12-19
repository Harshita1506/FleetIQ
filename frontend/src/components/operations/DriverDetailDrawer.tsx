"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Bot,
  Calendar,
  CheckCircle2,
  Clock,
  MapPin,
  Package,
  Truck,
  User,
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
  formatFixed,
  formatIndianNumber,
  formatINR,
  formatPercent,
  toFiniteNumber,
} from "@/lib/api";
import { buildQueryString, getPeriodLabel, otdTone } from "@/lib/commandCentre";
import {
  DriverDetailResponse,
  formatDelayDuration,
  formatShortDate,
  formatSnakeLabel,
  getDeliverySlaMeta,
  getDriverClassTone,
} from "@/lib/operations";

interface DriverDetailDrawerProps {
  driverId: number | null;
  period: string;
  onClose: () => void;
}

export function DriverDetailDrawer({
  driverId,
  period,
  onClose,
}: DriverDetailDrawerProps) {
  const { canViewFinancials } = useAuth();
  const [data, setData] = useState<DriverDetailResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (driverId === null) {
      setData(null);
      setError(null);
      return;
    }
    let active = true;
    setLoading(true);
    setError(null);
    const qs = buildQueryString({ period });
    apiFetch<DriverDetailResponse>(`/api/drivers/${driverId}${qs}`)
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Failed to load driver profile");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [driverId, period]);

  const driver = data?.driver;
  const summary = data?.summary;
  const monthly = (data?.monthly_history ?? []).map((m) => ({
    year_month: m.year_month,
    otd_pct: toFiniteNumber(m.otd_pct) ?? 0,
    total_deliveries: toFiniteNumber(m.total_deliveries) ?? 0,
    avg_delay_mins: toFiniteNumber(m.avg_delay_mins) ?? 0,
  }));
  const vehicles = data?.assigned_vehicles ?? [];
  const delayReasons = data?.delay_reasons ?? [];
  const failureReasons = data?.failure_reasons ?? [];
  const recent = data?.recent_deliveries ?? [];
  const hasSalary = Boolean(
    canViewFinancials &&
      driver &&
      driver.monthly_salary_inr !== undefined &&
      driver.monthly_salary_inr !== null
  );

  return (
    <DetailDrawer
      open={driverId !== null}
      onClose={onClose}
      widthClass="max-w-2xl"
      title={driver ? driver.full_name : `Driver #${driverId ?? ""}`}
      subtitle={
        driver
          ? `${driver.employee_code} · ${driver.hub_city} (${driver.home_zone_code}) · ${getPeriodLabel(period)}`
          : "Loading driver operational profile..."
      }
      badge={
        summary?.performance_classification ? (
          <StatusBadge
            label={summary.performance_classification}
            tone={getDriverClassTone(summary.performance_classification)}
            dot
          />
        ) : undefined
      }
      footer={
        driver ? (
          <div className="w-full flex flex-wrap items-center justify-between gap-2">
            <Link
              href={`/deliveries?search=${encodeURIComponent(driver.hub_city)}`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#242424] bg-surface-elevated text-xs font-medium text-[#A3A3A3] hover:text-white hover:border-[#F47716]/45 transition"
            >
              <Package className="w-3.5 h-3.5 text-[#F47716]" />
              Open Deliveries Explorer
            </Link>
            <Link
              href="/copilot"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F47716] hover:bg-[#FF8A24] text-xs font-semibold text-black transition"
            >
              <Bot className="w-3.5 h-3.5" />
              Ask Copilot About Driver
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

      {!loading && driver && summary && (
        <div className="space-y-5">
          {/* Driver Profile Details */}
          <section className="rounded-xl border border-[#242424] bg-surface-inset/70 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#A3A3A3]">
                <User className="w-3.5 h-3.5 text-[#F47716]" />
                Driver Profile
              </div>
              <StatusBadge
                label={formatSnakeLabel(driver.status)}
                tone={driver.status === "active" ? "emerald" : "slate"}
                dot
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div>
                <div className="text-[10px] uppercase tracking-wider text-[#737373]">
                  Employee ID
                </div>
                <div className="mt-0.5 font-mono text-white font-semibold">
                  {driver.employee_code}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-[#737373]">
                  License Tier
                </div>
                <div className="mt-0.5 font-mono text-[#FFB15C] font-semibold">
                  {driver.license_tier}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-[#737373]">
                  Experience
                </div>
                <div className="mt-0.5 font-mono text-white">
                  {formatFixed(driver.experience_years, 1)} yrs
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-[#737373]">
                  Hire Date
                </div>
                <div className="mt-0.5 font-mono text-neutral-200 inline-flex items-center gap-1">
                  <Calendar className="w-3 h-3 text-[#737373]" />
                  {formatShortDate(driver.hire_date)}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#242424]/70 text-xs">
              <span className="inline-flex items-center gap-1.5 text-[#A3A3A3]">
                <MapPin className="w-3.5 h-3.5 text-[#F47716]" />
                Home Zone:{" "}
                <strong className="text-white">
                  {driver.home_zone_name} ({driver.home_zone_code})
                </strong>
              </span>
              {hasSalary && (
                <span className="font-mono text-[11px] text-[#FFB15C]">
                  Monthly Salary: {formatINR(driver.monthly_salary_inr)}
                </span>
              )}
            </div>
          </section>

          {/* Delivery Performance Scorecard */}
          <section className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-xl border border-[#242424] bg-surface-inset/70 p-3">
              <div className="text-[10px] uppercase tracking-wider text-[#737373]">On-Time Rate</div>
              <div className="mt-1 font-mono text-lg font-semibold text-white tabular-nums">
                {formatPercent(summary.otd_pct, 2)}
              </div>
              <div className="text-[11px] text-[#A3A3A3] mt-0.5">
                {formatIndianNumber(summary.completed_deliveries)} completed
              </div>
            </div>
            <div className="rounded-xl border border-[#242424] bg-surface-inset/70 p-3">
              <div className="text-[10px] uppercase tracking-wider text-[#737373]">Avg Delay</div>
              <div className="mt-1 font-mono text-lg font-semibold text-[#FFB15C] tabular-nums">
                {formatFixed(summary.avg_delay_mins, 1)}m
              </div>
              <div className="text-[11px] text-[#A3A3A3] mt-0.5">
                {formatIndianNumber(summary.delayed_deliveries)} delayed
              </div>
            </div>
            <div className="rounded-xl border border-[#242424] bg-surface-inset/70 p-3">
              <div className="text-[10px] uppercase tracking-wider text-[#737373]">
                Failed Trips
              </div>
              <div className="mt-1 font-mono text-lg font-semibold text-rose-300 tabular-nums">
                {formatIndianNumber(summary.failed_deliveries)}
              </div>
              <div className="text-[11px] text-[#A3A3A3] mt-0.5">
                of {formatIndianNumber(summary.total_deliveries)} total
              </div>
            </div>
            <div className="rounded-xl border border-[#242424] bg-surface-inset/70 p-3">
              <div className="text-[10px] uppercase tracking-wider text-[#737373]">Productivity</div>
              <div className="mt-1 font-mono text-lg font-semibold text-white tabular-nums">
                {formatFixed(summary.deliveries_per_day, 2)}/d
              </div>
              <div className="text-[11px] text-[#A3A3A3] mt-0.5">
                {formatIndianNumber(summary.active_days)} active days
              </div>
            </div>
          </section>

          {/* Monthly Performance Trend */}
          <section className="rounded-xl border border-[#242424] bg-surface-inset/70 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-semibold uppercase tracking-wider text-[#A3A3A3]">
                Monthly On-Time Delivery Trend
              </div>
              <span className="font-mono text-[11px] text-[#737373]">
                {monthly.length} months
              </span>
            </div>
            {monthly.length === 0 ? (
              <div className="text-xs text-[#737373] py-6 text-center">
                No monthly delivery history available in this window.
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
                      domain={[50, 100]}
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
                        name === "otd_pct" ? "OTD %" : "Deliveries",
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

          {/* Assigned Vehicles (Historical Operational Assignments) */}
          <section className="rounded-xl border border-[#242424] bg-surface-inset/70 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#A3A3A3]">
                <Truck className="w-3.5 h-3.5 text-[#F47716]" />
                Operated Vehicles ({vehicles.length})
              </div>
              <span className="text-[11px] text-[#737373]">Derived from delivery assignments</span>
            </div>
            {vehicles.length === 0 ? (
              <div className="text-xs text-[#737373] py-3">No vehicle assignments in this period.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-[#242424] text-[10px] uppercase tracking-wider text-[#737373]">
                      <th className="py-1.5 pr-3">Registration</th>
                      <th className="py-1.5 pr-3">Class / Model</th>
                      <th className="py-1.5 pr-3 text-right">Trips</th>
                      <th className="py-1.5 pr-3 text-right">OTD %</th>
                      <th className="py-1.5 text-right">Last Trip</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#242424]/60">
                    {vehicles.map((v) => (
                      <tr key={v.vehicle_id}>
                        <td className="py-2 pr-3 font-mono font-semibold text-[#FFB15C]">
                          {v.registration_no}
                        </td>
                        <td className="py-2 pr-3 text-neutral-200">
                          {formatSnakeLabel(v.vehicle_type)}
                          {v.make_model ? ` · ${v.make_model}` : ""}
                        </td>
                        <td className="py-2 pr-3 text-right font-mono tabular-nums text-white">
                          {formatIndianNumber(v.trips_count)}
                        </td>
                        <td className="py-2 pr-3 text-right">
                          <StatusBadge
                            label={formatPercent(v.otd_pct, 1)}
                            tone={otdTone(v.otd_pct)}
                            mono
                          />
                        </td>
                        <td className="py-2 text-right font-mono text-[11px] text-[#A3A3A3]">
                          {formatShortDate(v.last_trip_date)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Delay & Failure Root-Cause Analysis */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <section className="rounded-xl border border-[#242424] bg-surface-inset/70 p-4 space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#A3A3A3]">
                <Clock className="w-3.5 h-3.5 text-[#F59E0B]" />
                Delay Reasons
              </div>
              {delayReasons.length === 0 ? (
                <div className="text-xs text-[#737373]">No delay reasons recorded.</div>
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
                Failure Analysis
              </div>
              {failureReasons.length === 0 ? (
                <div className="text-xs text-emerald-300/90 inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Zero failed deliveries in this window.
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

          {/* Recent Delivery History */}
          <section className="rounded-xl border border-[#242424] bg-surface-inset/70 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-semibold uppercase tracking-wider text-[#A3A3A3]">
                Recent Delivery History ({recent.length})
              </div>
              <span className="text-[11px] text-[#737373]">Latest trips in selected window</span>
            </div>
            {recent.length === 0 ? (
              <div className="text-xs text-[#737373]">No recent deliveries found.</div>
            ) : (
              <div className="overflow-x-auto max-h-64 overflow-y-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="sticky top-0 bg-surface-inset">
                    <tr className="border-b border-[#242424] text-[10px] uppercase tracking-wider text-[#737373]">
                      <th className="py-1.5 pr-3">Tracking</th>
                      <th className="py-1.5 pr-3">Date</th>
                      <th className="py-1.5 pr-3">Customer</th>
                      <th className="py-1.5 pr-3">Vehicle</th>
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
                          <td className="py-2 pr-3 text-neutral-200 max-w-[140px] truncate">
                            {r.company_name}
                          </td>
                          <td className="py-2 pr-3 font-mono text-[11px] text-neutral-300 whitespace-nowrap">
                            {r.registration_no}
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
