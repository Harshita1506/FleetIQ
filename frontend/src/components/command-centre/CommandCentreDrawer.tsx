"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Bot, ExternalLink, RefreshCw } from "lucide-react";
import { DetailDrawer } from "@/components/ui/DetailDrawer";
import { StatusBadge } from "@/components/ui/StatusBadge";
import {
  apiFetch,
  formatCompactINR,
  formatFixed,
  formatIndianNumber,
  formatINR,
  formatPercent,
  toFiniteNumber,
} from "@/lib/api";
import {
  buildQueryString,
  DeliveriesResponse,
  DeliveryDetailResponse,
  DriverDetailResponse,
  otdTone,
  resolveRouteOtdPct,
  riskTierTone,
  RouteDetailResponse,
  VehicleDetailResponse,
} from "@/lib/commandCentre";

export type DrawerSelection =
  | { type: "delayed_orders" }
  | { type: "vehicle"; vehicleId: number }
  | { type: "driver"; driverId: number }
  | { type: "route"; routeId: number }
  | null;

interface CommandCentreDrawerProps {
  selection: DrawerSelection;
  hubFilter: string;
  activePeriod: string;
  canViewFinancials: boolean;
  onClose: () => void;
}

export function CommandCentreDrawer({
  selection,
  hubFilter,
  activePeriod,
  canViewFinancials,
  onClose,
}: CommandCentreDrawerProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [delayedList, setDelayedList] = useState<DeliveriesResponse | null>(null);
  const [selectedDeliveryId, setSelectedDeliveryId] = useState<number | null>(null);
  const [deliveryDetail, setDeliveryDetail] = useState<DeliveryDetailResponse | null>(null);
  const [vehicleDetail, setVehicleDetail] = useState<VehicleDetailResponse | null>(null);
  const [driverDetail, setDriverDetail] = useState<DriverDetailResponse | null>(null);
  const [routeDetail, setRouteDetail] = useState<RouteDetailResponse | null>(null);

  useEffect(() => {
    setSelectedDeliveryId(null);
    setDeliveryDetail(null);
  }, [selection]);

  useEffect(() => {
    if (!selection) return;
    let cancelled = false;
    setLoading(true);
    setError(null);

    const load = async () => {
      try {
        if (selection.type === "delayed_orders") {
          const qs = buildQueryString({
            hub_city: hubFilter || undefined,
            period: activePeriod,
            is_on_time: false,
            limit: 25,
            offset: 0,
          });
          const res = await apiFetch<DeliveriesResponse>(`/api/deliveries${qs}`);
          if (!cancelled) setDelayedList(res);
        } else if (selection.type === "vehicle") {
          const qs = buildQueryString({ period: activePeriod });
          const res = await apiFetch<VehicleDetailResponse>(
            `/api/vehicles/${selection.vehicleId}${qs}`
          );
          if (!cancelled) setVehicleDetail(res);
        } else if (selection.type === "driver") {
          const qs = buildQueryString({ period: activePeriod });
          const res = await apiFetch<DriverDetailResponse>(
            `/api/drivers/${selection.driverId}${qs}`
          );
          if (!cancelled) setDriverDetail(res);
        } else if (selection.type === "route") {
          const qs = buildQueryString({ period: activePeriod });
          const res = await apiFetch<RouteDetailResponse>(
            `/api/routes/${selection.routeId}/detail${qs}`
          );
          if (!cancelled) setRouteDetail(res);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load details");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    load();
    return () => {
      cancelled = true;
    };
  }, [selection, hubFilter, activePeriod, reloadKey]);

  useEffect(() => {
    if (!selectedDeliveryId) {
      setDeliveryDetail(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    apiFetch<DeliveryDetailResponse>(`/api/deliveries/${selectedDeliveryId}`)
      .then((res) => {
        if (!cancelled) setDeliveryDetail(res);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load delivery timeline");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedDeliveryId]);

  const routePeriodSummary = React.useMemo(() => {
    if (!routeDetail) return null;
    const months = routeDetail.monthly_performance ?? [];
    let totalTrips = 0;
    let completedTrips = 0;
    let delayedTrips = 0;
    let failedTrips = 0;
    let weightedDelaySum = 0;
    for (const m of months) {
      const t = toFiniteNumber(m.total_trips) ?? 0;
      const c = toFiniteNumber(m.completed_trips) ?? 0;
      const d = toFiniteNumber(m.delayed_trips) ?? 0;
      const f = toFiniteNumber(m.failed_trips) ?? 0;
      const avgDel = toFiniteNumber(m.avg_delay_mins) ?? 0;
      totalTrips += t;
      completedTrips += c;
      delayedTrips += d;
      failedTrips += f;
      weightedDelaySum += avgDel * t;
    }
    const derivedOtd =
      completedTrips > 0 ? ((completedTrips - delayedTrips) / completedTrips) * 100 : null;
    const derivedDelay = totalTrips > 0 ? weightedDelaySum / totalTrips : null;
    return {
      otdPct: resolveRouteOtdPct(routeDetail.route) ?? derivedOtd,
      avgDelayMins: toFiniteNumber(routeDetail.route.avg_delay_mins) ?? derivedDelay,
      totalTrips: toFiniteNumber(routeDetail.route.total_trips) ?? (months.length > 0 ? totalTrips : null),
      failedTrips: toFiniteNumber(routeDetail.route.failed_trips) ?? (months.length > 0 ? failedTrips : null),
    };
  }, [routeDetail]);

  let title = "Inspector";
  let subtitle: string | undefined;
  let badge: React.ReactNode = null;
  let footerHref: string | null = null;
  let footerLabel = "";
  let copilotQuery = "";

  if (selection?.type === "delayed_orders") {
    title = deliveryDetail
      ? `Delivery ${deliveryDetail.delivery.tracking_no}`
      : "Delayed & SLA Breach Orders";
    subtitle = deliveryDetail
      ? `${deliveryDetail.delivery.hub_city} · ${deliveryDetail.delivery.route_code} · ${deliveryDetail.delivery.zone_code}`
      : `${hubFilter || "All India"} · Window: ${activePeriod}`;
    if (delayedList && !deliveryDetail) {
      badge = (
        <StatusBadge
          label={`${formatIndianNumber(delayedList.total_count)} delayed`}
          tone="amber"
          mono
        />
      );
    }
    footerHref = "/routes";
    footerLabel = "Open Route & Delay Map";
    copilotQuery = `Analyze delayed deliveries and SLA breaches ${hubFilter ? `in ${hubFilter}` : "across hubs"} for period ${activePeriod}.`;
  } else if (selection?.type === "vehicle") {
    title = vehicleDetail ? vehicleDetail.vehicle.registration_no : "Vehicle Diagnostics";
    subtitle = vehicleDetail
      ? `${vehicleDetail.vehicle.make_model} (${vehicleDetail.vehicle.model_year}) · ${vehicleDetail.vehicle.hub_city}`
      : undefined;
    if (vehicleDetail?.maintenance_risk) {
      badge = (
        <StatusBadge
          label={`${vehicleDetail.maintenance_risk.risk_tier} RISK`}
          tone={riskTierTone(vehicleDetail.maintenance_risk.risk_tier)}
          dot
        />
      );
    }
    footerHref = "/vehicles";
    footerLabel = "Open Vehicles & ML Module";
    copilotQuery = vehicleDetail
      ? `Diagnose maintenance risk and fuel anomalies for vehicle ${vehicleDetail.vehicle.registration_no} in ${vehicleDetail.vehicle.hub_city}.`
      : "Diagnose vehicle maintenance risks.";
  } else if (selection?.type === "driver") {
    title = driverDetail ? driverDetail.driver.full_name : "Driver Performance Profile";
    subtitle = driverDetail
      ? `${driverDetail.driver.employee_code} · ${driverDetail.driver.hub_city} · ${driverDetail.driver.license_tier}`
      : undefined;
    if (driverDetail?.summary?.otd_pct !== undefined) {
      badge = (
        <StatusBadge
          label={`${formatPercent(driverDetail.summary.otd_pct, 1)} OTD`}
          tone={otdTone(driverDetail.summary.otd_pct)}
          mono
        />
      );
    }
    copilotQuery = driverDetail
      ? `Review operational delivery performance and delay causes for driver ${driverDetail.driver.full_name} (${driverDetail.driver.employee_code}).`
      : "Analyze driver cohort performance.";
  } else if (selection?.type === "route") {
    title = routeDetail ? `${routeDetail.route.route_code}` : "Corridor Detail";
    subtitle = routeDetail
      ? `${routeDetail.route.route_name} · ${routeDetail.route.hub_city}`
      : undefined;
    if (routePeriodSummary && routePeriodSummary.otdPct !== null) {
      badge = (
        <StatusBadge
          label={`${formatPercent(routePeriodSummary.otdPct, 1)} OTD`}
          tone={otdTone(routePeriodSummary.otdPct)}
          mono
        />
      );
    }
    footerHref = "/routes";
    footerLabel = "Open Geospatial Map";
    copilotQuery = routeDetail
      ? `Investigate corridor bottlenecks and stop delays on route ${routeDetail.route.route_code} (${routeDetail.route.route_name}).`
      : "Investigate route congestion.";
  }

  return (
    <DetailDrawer
      open={Boolean(selection)}
      onClose={onClose}
      title={title}
      subtitle={subtitle}
      badge={badge}
      footer={
        <div className="flex items-center justify-between w-full gap-2">
          <Link
            href={`/copilot?q=${encodeURIComponent(copilotQuery)}`}
            onClick={onClose}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#F47716]/45 bg-[#F47716]/15 hover:bg-[#F47716]/25 text-xs font-medium text-[#FFB15C] hover:text-white transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F47716]"
          >
            <Bot className="w-3.5 h-3.5" />
            <span>Investigate in Copilot</span>
          </Link>
          {footerHref && (
            <Link
              href={footerHref}
              onClick={onClose}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#242424] bg-surface-elevated hover:bg-[#1E1E1E] hover:border-neutral-700 text-xs font-medium text-neutral-100 transition"
            >
              <span>{footerLabel}</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </Link>
          )}
        </div>
      }
    >
      {error && (
        <div className="rounded-lg border border-[#F43F5E]/40 bg-[#F43F5E]/10 p-3.5 text-xs text-rose-200 flex items-center justify-between gap-3 mb-4">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setReloadKey((k) => k + 1)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#F43F5E]/20 hover:bg-[#F43F5E]/30 font-semibold text-rose-100"
          >
            <RefreshCw className="w-3 h-3" />
            Retry
          </button>
        </div>
      )}

      {loading && (
        <div className="space-y-3 animate-pulse">
          <div className="h-16 rounded-lg bg-[#1A1A1A]" />
          <div className="h-32 rounded-lg bg-[#141414]" />
          <div className="h-24 rounded-lg bg-[#141414]" />
        </div>
      )}

      {/* 1. Delayed Orders Quick Inspector + Delivery Event Timeline */}
      {!loading && selection?.type === "delayed_orders" && deliveryDetail && (
        <div className="space-y-4">
          <button
            type="button"
            onClick={() => setSelectedDeliveryId(null)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#FF8A24] hover:text-[#FFB15C] transition"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to delayed orders list
          </button>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="rounded-lg border border-[#242424] bg-surface-inset p-3">
              <div className="text-neutral-500 text-[10px] uppercase">Delay</div>
              <div className="font-mono text-base font-semibold text-amber-300 mt-0.5">
                {formatFixed(deliveryDetail.delivery.delay_minutes, 0)} mins
              </div>
              <div className="text-[11px] text-neutral-400 mt-0.5">
                Reason: {deliveryDetail.delivery.delay_reason || "Unspecified"}
              </div>
            </div>
            <div className="rounded-lg border border-[#242424] bg-surface-inset p-3">
              <div className="text-neutral-500 text-[10px] uppercase">Vehicle &amp; Weather</div>
              <div className="font-mono text-sm font-semibold text-white mt-0.5">
                {deliveryDetail.delivery.registration_no}
              </div>
              <div className="text-[11px] text-neutral-400 mt-0.5">
                Weather: {deliveryDetail.delivery.weather_condition || "Clear"}
              </div>
            </div>
          </div>

          {canViewFinancials && deliveryDetail.delivery.revenue_inr !== undefined && (
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="rounded-lg border border-[#242424] bg-surface-inset p-3">
                <div className="text-neutral-500 text-[10px] uppercase">Order Revenue</div>
                <div className="font-mono text-sm font-semibold text-emerald-300 mt-0.5">
                  {formatINR(deliveryDetail.delivery.revenue_inr)}
                </div>
              </div>
              <div className="rounded-lg border border-[#242424] bg-surface-inset p-3">
                <div className="text-neutral-500 text-[10px] uppercase">SLA Penalty</div>
                <div className="font-mono text-sm font-semibold text-rose-300 mt-0.5">
                  {formatINR(deliveryDetail.delivery.penalty_cost_inr)}
                </div>
              </div>
            </div>
          )}

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-400 mb-2">
              Lifecycle Timeline ({deliveryDetail.events.length} events)
            </h3>
            <div className="space-y-2 border-l border-[#242424] pl-3 ml-1.5">
              {deliveryDetail.events.map((ev) => (
                <div
                  key={ev.event_id}
                  className="rounded-lg border border-[#242424]/80 bg-surface-inset/75 p-2.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-neutral-100 uppercase text-[11px]">
                      {ev.event_type.replace(/_/g, " ")}
                    </span>
                    <span className="font-mono text-[11px] text-neutral-400">
                      {String(ev.event_timestamp).replace("T", " ").slice(0, 16)}
                    </span>
                  </div>
                  {(toFiniteNumber(ev.delay_delta_mins) ?? 0) > 0 && (
                    <div className="font-mono text-[11px] text-amber-300 mt-1">
                      +{formatFixed(ev.delay_delta_mins, 0)}m delay delta
                    </div>
                  )}
                  {ev.notes && (
                    <div className="text-[11px] text-neutral-400 mt-1">{ev.notes}</div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {!loading && selection?.type === "delayed_orders" && !deliveryDetail && delayedList && (
        <div className="space-y-3">
          <div className="text-xs text-neutral-400 flex items-center justify-between">
            <span>
              Showing latest {delayedList.deliveries.length} of{" "}
              <strong className="text-neutral-200 font-mono">
                {formatIndianNumber(delayedList.total_count)}
              </strong>{" "}
              delayed orders · Click any row for lifecycle events
            </span>
          </div>
          <div className="space-y-2">
            {delayedList.deliveries.map((d) => (
              <button
                key={d.delivery_id}
                type="button"
                onClick={() => setSelectedDeliveryId(d.delivery_id)}
                className="w-full text-left rounded-lg border border-[#242424] bg-surface-inset/80 hover:bg-surface-elevated hover:border-[#F47716]/40 p-3 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F47716]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold text-white">
                    {d.tracking_no}
                  </span>
                  <StatusBadge
                    label={`+${formatFixed(d.delay_minutes, 0)}m`}
                    tone="amber"
                    mono
                  />
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-neutral-400">
                  <span>{d.hub_city}</span>
                  <span>·</span>
                  <span className="font-mono text-[#FFB15C]">{d.route_code}</span>
                  <span>·</span>
                  <span>{d.delay_reason || "Delay recorded"}</span>
                  <span>·</span>
                  <span className="font-mono">{String(d.order_date).slice(0, 10)}</span>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* 2. Vehicle Detail Drawer */}
      {!loading && selection?.type === "vehicle" && vehicleDetail && (
        <div className="space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-lg border border-[#242424] bg-surface-inset p-3">
              <div className="text-[10px] uppercase text-neutral-500">Fuel vs Peer Class</div>
              <div className="font-mono text-base font-semibold text-white mt-0.5">
                {formatFixed(vehicleDetail.fuel_efficiency?.avg_km_per_unit, 2)} km/u
              </div>
              <div className="text-[11px] text-neutral-400 mt-0.5 font-mono">
                Peer avg: {formatFixed(vehicleDetail.fuel_efficiency?.peer_avg_km_per_unit, 2)} · ₹
                {formatFixed(vehicleDetail.fuel_efficiency?.avg_cost_per_km_inr, 2)}/km
              </div>
            </div>
            <div className="rounded-lg border border-[#242424] bg-surface-inset p-3">
              <div className="text-[10px] uppercase text-neutral-500">Operations ({activePeriod})</div>
              <div className="font-mono text-base font-semibold text-emerald-300 mt-0.5">
                {formatPercent(vehicleDetail.operational_summary?.otd_pct, 1)} OTD
              </div>
              <div className="text-[11px] text-neutral-400 mt-0.5 font-mono">
                {formatIndianNumber(vehicleDetail.operational_summary?.total_deliveries)} trips ·{" "}
                {formatIndianNumber(vehicleDetail.vehicle.odometer_km)} km odo
              </div>
            </div>
          </div>

          {vehicleDetail.maintenance_risk && (
            <div className="rounded-lg border border-[#F43F5E]/30 bg-[#F43F5E]/[0.06] p-3.5 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-rose-200">30-Day Breakdown Prediction</span>
                <span className="font-mono font-semibold text-rose-300">
                  {formatPercent(
                    (toFiniteNumber(vehicleDetail.maintenance_risk.risk_probability) ?? 0) * 100,
                    1
                  )}
                </span>
              </div>
              <p className="text-neutral-300 leading-relaxed">
                {vehicleDetail.maintenance_risk.recommended_action}
              </p>
              <div className="text-[11px] text-neutral-400 font-mono">
                {formatIndianNumber(vehicleDetail.maintenance_risk.days_since_service)}d /{" "}
                {formatIndianNumber(vehicleDetail.maintenance_risk.km_since_service)} km since service
              </div>
            </div>
          )}

          {canViewFinancials && vehicleDetail.vehicle.purchase_cost_inr !== undefined && (
            <div className="rounded-lg border border-[#242424] bg-surface-inset p-3 flex items-center justify-between">
              <span className="text-neutral-400">Asset Acquisition Value</span>
              <span className="font-mono font-semibold text-neutral-100">
                {formatCompactINR(vehicleDetail.vehicle.purchase_cost_inr)}
              </span>
            </div>
          )}

          <div>
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400 mb-2">
              Recent Maintenance ({vehicleDetail.maintenance_history.length})
            </h3>
            {vehicleDetail.maintenance_history.length === 0 ? (
              <div className="text-neutral-500">No recent service logs in this period.</div>
            ) : (
              <div className="space-y-2">
                {vehicleDetail.maintenance_history.slice(0, 6).map((m) => (
                  <div
                    key={m.maintenance_id}
                    className="rounded-lg border border-[#242424]/80 bg-surface-inset/75 p-2.5 flex items-center justify-between gap-2"
                  >
                    <div>
                      <div className="font-medium text-neutral-200">{m.component}</div>
                      <div className="text-[11px] text-neutral-500">
                        {String(m.service_date).slice(0, 10)} · {m.maintenance_type.replace("_", " ")}
                      </div>
                    </div>
                    <div className="text-right font-mono">
                      <div className="text-neutral-200">{formatINR(m.repair_cost_inr)}</div>
                      <div className="text-[11px] text-amber-300">
                        {formatFixed(m.downtime_hours, 1)}h down
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 3. Driver Detail Drawer */}
      {!loading && selection?.type === "driver" && driverDetail && (
        <div className="space-y-4 text-xs">
          <div className="grid grid-cols-3 gap-2.5">
            <div className="rounded-lg border border-[#242424] bg-surface-inset p-3">
              <div className="text-[10px] uppercase text-neutral-500">OTD %</div>
              <div className="font-mono text-base font-semibold text-emerald-300 mt-0.5">
                {formatPercent(driverDetail.summary?.otd_pct, 1)}
              </div>
            </div>
            <div className="rounded-lg border border-[#242424] bg-surface-inset p-3">
              <div className="text-[10px] uppercase text-neutral-500">Avg Delay</div>
              <div className="font-mono text-base font-semibold text-amber-300 mt-0.5">
                {formatFixed(driverDetail.summary?.avg_delay_mins, 1)}m
              </div>
            </div>
            <div className="rounded-lg border border-[#242424] bg-surface-inset p-3">
              <div className="text-[10px] uppercase text-neutral-500">Safety</div>
              <div className="font-mono text-base font-semibold text-[#FFB15C] mt-0.5">
                {formatFixed(driverDetail.driver.safety_rating, 1)} ★
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-[#242424] bg-surface-inset p-3 space-y-1.5">
            <div className="flex justify-between">
              <span className="text-neutral-400">Home Zone</span>
              <span className="font-mono text-neutral-200">
                {driverDetail.driver.home_zone_code} · {driverDetail.driver.home_zone_name}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-neutral-400">Deliveries / Day</span>
              <span className="font-mono text-neutral-200">
                {formatFixed(driverDetail.summary?.deliveries_per_day, 2)} (
                {formatIndianNumber(driverDetail.summary?.total_deliveries)} total)
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-neutral-400">Fuel Cost / km</span>
              <span className="font-mono text-neutral-200">
                ₹{formatFixed(driverDetail.fuel_summary?.avg_cost_per_km_inr, 2)}/km
              </span>
            </div>
            {canViewFinancials && driverDetail.driver.monthly_salary_inr !== undefined && (
              <div className="flex justify-between pt-1.5 border-t border-[#242424]">
                <span className="text-neutral-400">Monthly Salary</span>
                <span className="font-mono text-emerald-300">
                  {formatINR(driverDetail.driver.monthly_salary_inr)}
                </span>
              </div>
            )}
          </div>

          <div>
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400 mb-2">
              Top Delay Drivers
            </h3>
            {driverDetail.delay_reasons.length === 0 ? (
              <div className="text-neutral-500">No delay reasons recorded in this window.</div>
            ) : (
              <div className="space-y-1.5">
                {driverDetail.delay_reasons.slice(0, 5).map((r) => (
                  <div
                    key={r.delay_reason}
                    className="rounded-lg border border-[#242424]/80 bg-surface-inset/75 px-3 py-2 flex items-center justify-between"
                  >
                    <span className="text-neutral-200 capitalize">
                      {r.delay_reason.replace(/_/g, " ")}
                    </span>
                    <span className="font-mono text-amber-300">
                      {formatIndianNumber(r.count)} trips · {formatFixed(r.avg_delay_mins, 1)}m avg
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 4. Route Corridor Detail Drawer */}
      {!loading && selection?.type === "route" && routeDetail && (
        <div className="space-y-4 text-xs">
          <div className="grid grid-cols-3 gap-2.5">
            <div className="rounded-lg border border-[#242424] bg-surface-inset p-3">
              <div className="text-[10px] uppercase text-neutral-500">Distance</div>
              <div className="font-mono text-sm font-semibold text-white mt-0.5">
                {formatFixed(routeDetail.route.planned_distance_km, 1)} km
              </div>
            </div>
            <div className="rounded-lg border border-[#242424] bg-surface-inset p-3">
              <div className="text-[10px] uppercase text-neutral-500">Avg Delay</div>
              <div className="font-mono text-sm font-semibold text-amber-300 mt-0.5">
                {formatFixed(routePeriodSummary?.avgDelayMins, 1)}m
              </div>
            </div>
            <div className="rounded-lg border border-[#242424] bg-surface-inset p-3">
              <div className="text-[10px] uppercase text-neutral-500">Trips / Failed</div>
              <div className="font-mono text-sm font-semibold text-neutral-200 mt-0.5">
                {formatIndianNumber(routePeriodSummary?.totalTrips)} /{" "}
                <span className="text-rose-400">
                  {formatIndianNumber(routePeriodSummary?.failedTrips)}
                </span>
              </div>
            </div>
          </div>

          <div>
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400 mb-2">
              Corridor Stops ({routeDetail.stops.length})
            </h3>
            <div className="space-y-1.5">
              {routeDetail.stops.map((s) => (
                <div
                  key={`${s.stop_sequence}-${s.location_name}`}
                  className="rounded-lg border border-[#242424]/80 bg-surface-inset/75 px-3 py-2 flex items-center justify-between gap-2"
                >
                  <div>
                    <span className="font-mono text-[#FF8A24] mr-2">#{s.stop_sequence}</span>
                    <span className="text-neutral-100 font-medium">{s.location_name}</span>
                  </div>
                  <span className="font-mono text-neutral-400">
                    {formatFixed(s.planned_dwell_mins, 0)}m dwell
                  </span>
                </div>
              ))}
            </div>
          </div>

          {routeDetail.delay_reasons.length > 0 && (
            <div>
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400 mb-2">
                Delay Root Causes
              </h3>
              <div className="space-y-1.5">
                {routeDetail.delay_reasons.slice(0, 5).map((r) => (
                  <div
                    key={r.delay_reason}
                    className="rounded-lg border border-[#242424]/80 bg-surface-inset/75 px-3 py-2 flex items-center justify-between"
                  >
                    <span className="text-neutral-200 capitalize">
                      {r.delay_reason.replace(/_/g, " ")}
                    </span>
                    <span className="font-mono text-amber-300">
                      {formatIndianNumber(r.count)} · {formatFixed(r.avg_delay_mins, 1)}m
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </DetailDrawer>
  );
}
