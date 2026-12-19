"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Bot,
  Building2,
  CalendarClock,
  CheckCircle2,
  Clock,
  MapPin,
  Package,
  Route,
  Truck,
  User,
} from "lucide-react";
import { DetailDrawer } from "@/components/ui/DetailDrawer";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { useAuth } from "@/context/AuthContext";
import {
  apiFetch,
  formatFixed,
  formatINR,
  toFiniteNumber,
} from "@/lib/api";
import {
  DeliveryDetailResponse,
  formatDateTimeIST,
  formatDelayDuration,
  formatIndustryLabel,
  formatShortDate,
  formatSnakeLabel,
  formatTierLabel,
  getDeliverySlaMeta,
  getDeliveryStatusTone,
  getEventTypeTone,
} from "@/lib/operations";

interface DeliveryDetailDrawerProps {
  deliveryId: number | null;
  onClose: () => void;
}

export function DeliveryDetailDrawer({
  deliveryId,
  onClose,
}: DeliveryDetailDrawerProps) {
  const { canViewFinancials } = useAuth();
  const [data, setData] = useState<DeliveryDetailResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (deliveryId === null) {
      setData(null);
      setError(null);
      return;
    }
    let active = true;
    setLoading(true);
    setError(null);
    apiFetch<DeliveryDetailResponse>(`/api/deliveries/${deliveryId}`)
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Failed to load delivery detail");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [deliveryId]);

  const d = data?.delivery;
  const events = data?.events ?? [];
  const slaMeta = d ? getDeliverySlaMeta(d.status, d.is_on_time) : null;
  const hasFinancials = Boolean(
    canViewFinancials && d && d.revenue_inr !== undefined && d.revenue_inr !== null
  );

  return (
    <DetailDrawer
      open={deliveryId !== null}
      onClose={onClose}
      widthClass="max-w-2xl"
      title={d ? d.tracking_no : `Delivery #${deliveryId ?? ""}`}
      subtitle={
        d
          ? `${d.hub_city} · ${d.zone_code} · Order Date ${formatShortDate(d.order_date)}`
          : "Loading operational record & lifecycle events..."
      }
      badge={
        d && slaMeta ? (
          <StatusBadge label={slaMeta.label} tone={slaMeta.tone} dot />
        ) : undefined
      }
      footer={
        d ? (
          <div className="w-full flex flex-wrap items-center justify-between gap-2">
            <Link
              href={`/routes?hub=${encodeURIComponent(d.hub_city)}`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#242424] bg-surface-elevated text-xs font-medium text-[#A3A3A3] hover:text-white hover:border-[#F47716]/45 transition"
            >
              <MapPin className="w-3.5 h-3.5 text-[#F47716]" />
              View {d.hub_city} Corridors
            </Link>
            <Link
              href="/copilot"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F47716] hover:bg-[#FF8A24] text-xs font-semibold text-black transition"
            >
              <Bot className="w-3.5 h-3.5" />
              Investigate in AI Copilot
            </Link>
          </div>
        ) : undefined
      }
    >
      {loading && (
        <div className="space-y-4">
          <div className="h-24 rounded-xl bg-surface-inset border border-[#242424] animate-pulse" />
          <div className="h-32 rounded-xl bg-surface-inset border border-[#242424] animate-pulse" />
          <div className="h-44 rounded-xl bg-surface-inset border border-[#242424] animate-pulse" />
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

      {!loading && d && (
        <div className="space-y-5">
          {/* Scheduled vs Actual Delivery & SLA Compliance */}
          <section className="rounded-xl border border-[#242424] bg-surface-inset/70 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#A3A3A3]">
                <CalendarClock className="w-3.5 h-3.5 text-[#F47716]" />
                SLA & Delivery Schedule
              </div>
              <div className="flex items-center gap-2">
                <StatusBadge
                  label={formatSnakeLabel(d.status)}
                  tone={getDeliveryStatusTone(d.status)}
                />
                {slaMeta && <StatusBadge label={slaMeta.label} tone={slaMeta.tone} dot />}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-lg border border-[#242424] bg-surface-panel p-3">
                <div className="text-[10px] uppercase tracking-wider text-[#737373]">
                  Dispatched At
                </div>
                <div className="mt-1 font-mono text-xs text-white tabular-nums">
                  {formatDateTimeIST(d.dispatched_at)}
                </div>
              </div>
              <div className="rounded-lg border border-[#242424] bg-surface-panel p-3">
                <div className="text-[10px] uppercase tracking-wider text-[#737373]">
                  Scheduled (Promised)
                </div>
                <div className="mt-1 font-mono text-xs text-white tabular-nums">
                  {formatDateTimeIST(d.promised_delivery_at)}
                </div>
              </div>
              <div className="rounded-lg border border-[#242424] bg-surface-panel p-3">
                <div className="text-[10px] uppercase tracking-wider text-[#737373]">
                  Actual Delivery
                </div>
                <div className="mt-1 font-mono text-xs text-white tabular-nums">
                  {d.actual_delivery_at ? formatDateTimeIST(d.actual_delivery_at) : "Not Delivered"}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
              <div>
                <div className="text-[10px] uppercase tracking-wider text-[#737373]">
                  Delay Duration
                </div>
                <div
                  className={`mt-0.5 font-mono text-sm font-semibold tabular-nums ${
                    (toFiniteNumber(d.delay_minutes) ?? 0) > 0
                      ? "text-[#FFB15C]"
                      : "text-emerald-300"
                  }`}
                >
                  {formatDelayDuration(d.delay_minutes)}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-[#737373]">
                  Delay Reason
                </div>
                <div className="mt-0.5 text-xs text-white font-medium">
                  {d.delay_reason ? formatSnakeLabel(d.delay_reason) : "None"}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-[#737373]">
                  Failure Reason
                </div>
                <div className="mt-0.5 text-xs text-rose-300 font-medium">
                  {d.failure_reason ? formatSnakeLabel(d.failure_reason) : "—"}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-[#737373]">
                  Weather
                </div>
                <div className="mt-0.5 text-xs text-neutral-200 font-medium">
                  {formatSnakeLabel(d.weather_condition)}
                </div>
              </div>
            </div>
          </section>

          {/* Customer, Driver & Vehicle Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <section className="rounded-xl border border-[#242424] bg-surface-inset/70 p-4 space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#A3A3A3]">
                <Building2 className="w-3.5 h-3.5 text-[#F47716]" />
                Customer Account
              </div>
              <div>
                <div className="text-sm font-semibold text-white">{d.customer_name}</div>
                <div className="text-[11px] font-mono text-[#A3A3A3] mt-0.5">
                  {d.customer_code} · {formatIndustryLabel(d.industry_segment)}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <StatusBadge label={formatTierLabel(d.account_tier)} tone="orange" />
                {d.sla_window_hours && (
                  <StatusBadge
                    label={`${formatFixed(d.sla_window_hours, 0)}h SLA Window`}
                    tone="slate"
                    mono
                  />
                )}
              </div>
            </section>

            <section className="rounded-xl border border-[#242424] bg-surface-inset/70 p-4 space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#A3A3A3]">
                <Truck className="w-3.5 h-3.5 text-[#F47716]" />
                Assigned Driver & Vehicle
              </div>
              <div className="space-y-1.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#A3A3A3] inline-flex items-center gap-1.5">
                    <User className="w-3 h-3 text-[#737373]" />
                    Driver
                  </span>
                  <span className="text-white font-medium text-right">
                    {d.driver_name}{" "}
                    <span className="font-mono text-[#A3A3A3]">({d.employee_code})</span>
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#A3A3A3]">License Tier</span>
                  <span className="font-mono text-neutral-200">{d.license_tier || "—"}</span>
                </div>
                <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#242424]/70">
                  <span className="text-[#A3A3A3]">Vehicle</span>
                  <span className="font-mono text-[#FFB15C] font-semibold">
                    {d.registration_no}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#A3A3A3]">Class / Model</span>
                  <span className="text-neutral-200 text-right">
                    {formatSnakeLabel(d.vehicle_type)}
                    {d.make_model ? ` · ${d.make_model}` : ""}
                  </span>
                </div>
              </div>
            </section>
          </div>

          {/* Route & Cargo Execution */}
          <section className="rounded-xl border border-[#242424] bg-surface-inset/70 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#A3A3A3]">
                <Route className="w-3.5 h-3.5 text-[#F47716]" />
                Route & Shipment Execution
              </div>
              <span className="font-mono text-[11px] text-[#FFB15C]">
                {d.route_code} · {formatSnakeLabel(d.route_category)}
              </span>
            </div>

            <div className="text-xs text-white font-medium">{d.route_name}</div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="rounded-lg border border-[#242424] bg-surface-panel p-2.5">
                <div className="text-[10px] uppercase tracking-wider text-[#737373]">Origin</div>
                <div className="mt-0.5 text-white font-medium">
                  {d.origin_location_name || d.hub_city}
                </div>
                <div className="font-mono text-[11px] text-[#A3A3A3]">
                  {d.origin_location_code || d.hub_city} · {d.hub_city} Hub
                </div>
              </div>
              <div className="rounded-lg border border-[#242424] bg-surface-panel p-2.5">
                <div className="text-[10px] uppercase tracking-wider text-[#737373]">
                  Destination
                </div>
                <div className="mt-0.5 text-white font-medium">
                  {d.destination_location_name || d.zone_name}
                </div>
                <div className="font-mono text-[11px] text-[#A3A3A3]">
                  {d.destination_location_code || d.zone_code} · {d.zone_name}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3 pt-1 text-xs">
              <div>
                <div className="text-[10px] uppercase tracking-wider text-[#737373]">
                  Distance (Plan / Act)
                </div>
                <div className="mt-0.5 font-mono text-white tabular-nums">
                  {formatFixed(d.planned_distance_km, 1)} / {formatFixed(d.actual_distance_km, 1)} km
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-[#737373]">
                  Duration (Plan / Act)
                </div>
                <div className="mt-0.5 font-mono text-white tabular-nums">
                  {formatFixed(d.planned_duration_mins, 0)} / {formatFixed(d.actual_duration_mins, 0)}{" "}
                  min
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-[#737373]">
                  Cargo Weight
                </div>
                <div className="mt-0.5 font-mono text-white tabular-nums inline-flex items-center gap-1">
                  <Package className="w-3 h-3 text-[#737373]" />
                  {formatFixed(d.cargo_weight_kg, 0)} kg
                </div>
              </div>
            </div>
          </section>

          {/* Restricted Financial Strip (Admin & Ops Manager only; backend strips for Analyst) */}
          {hasFinancials && (
            <section className="rounded-xl border border-[#F47716]/25 bg-[#F47716]/[0.05] p-4 space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#FFB15C]">
                Order Economics (Authorized Roles)
              </div>
              <div className="grid grid-cols-3 gap-3 text-xs">
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-[#A3A3A3]">Revenue</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold text-white tabular-nums">
                    {formatINR(d.revenue_inr)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-[#A3A3A3]">
                    Direct Cost
                  </div>
                  <div className="mt-0.5 font-mono text-sm font-semibold text-neutral-200 tabular-nums">
                    {formatINR(d.direct_cost_inr)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-[#A3A3A3]">
                    SLA Penalty
                  </div>
                  <div
                    className={`mt-0.5 font-mono text-sm font-semibold tabular-nums ${
                      (toFiniteNumber(d.penalty_cost_inr) ?? 0) > 0
                        ? "text-rose-300"
                        : "text-emerald-300"
                    }`}
                  >
                    {formatINR(d.penalty_cost_inr)}
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* Ordered Lifecycle Event Timeline */}
          <section className="rounded-xl border border-[#242424] bg-surface-inset/70 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#A3A3A3]">
                <Clock className="w-3.5 h-3.5 text-[#F47716]" />
                Ordered Delivery Event Timeline
              </div>
              <span className="font-mono text-[11px] text-[#737373]">
                {events.length} {events.length === 1 ? "event" : "events"}
              </span>
            </div>

            {events.length === 0 ? (
              <div className="text-xs text-[#737373] py-4 text-center">
                No lifecycle events recorded for this delivery.
              </div>
            ) : (
              <ol className="relative border-l border-[#2A2A2A] ml-2.5 space-y-4 py-1">
                {events.map((ev, index) => {
                  const deltaMins = toFiniteNumber(ev.delay_delta_mins) ?? 0;
                  const isTerminal = index === events.length - 1;
                  const tone = getEventTypeTone(ev.event_type);
                  return (
                    <li key={ev.event_id} className="pl-5 relative">
                      <span
                        className={`absolute -left-[6.5px] top-1 w-3 h-3 rounded-full border-2 border-[#0B0B0B] ${
                          tone === "emerald"
                            ? "bg-[#10B981]"
                            : tone === "rose"
                              ? "bg-[#F43F5E]"
                              : tone === "amber"
                                ? "bg-[#F59E0B]"
                                : tone === "orange"
                                  ? "bg-[#F47716]"
                                  : "bg-[#737373]"
                        }`}
                        aria-hidden="true"
                      />
                      <div className="rounded-lg border border-[#242424] bg-surface-panel p-3 space-y-1.5">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-2">
                            <StatusBadge label={formatSnakeLabel(ev.event_type)} tone={tone} />
                            {deltaMins > 0 && (
                              <span className="font-mono text-[11px] text-[#FFB15C] tabular-nums">
                                +{formatFixed(deltaMins, 0)}m delay impact
                              </span>
                            )}
                            {isTerminal && ev.event_type === "delivered" && (
                              <CheckCircle2 className="w-3.5 h-3.5 text-[#10B981]" />
                            )}
                          </div>
                          <span className="font-mono text-[11px] text-[#A3A3A3] tabular-nums">
                            {formatDateTimeIST(ev.event_timestamp)}
                          </span>
                        </div>
                        {ev.notes && (
                          <p className="text-xs text-neutral-300 leading-relaxed">{ev.notes}</p>
                        )}
                        {ev.latitude !== null && ev.longitude !== null && (
                          <div className="text-[10px] font-mono text-[#737373]">
                            Event coordinates: {formatFixed(ev.latitude, 4)},{" "}
                            {formatFixed(ev.longitude, 4)}
                          </div>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
        </div>
      )}
    </DetailDrawer>
  );
}
