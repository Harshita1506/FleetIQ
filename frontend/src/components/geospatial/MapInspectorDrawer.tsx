"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Bot,
  ExternalLink,
  Flame,
  LayoutDashboard,
  MapPin,
  RefreshCw,
  Wrench,
} from "lucide-react";
import { DetailDrawer } from "@/components/ui/DetailDrawer";
import { StatusBadge } from "@/components/ui/StatusBadge";
import {
  apiFetch,
  formatFixed,
  formatIndianNumber,
  formatPercent,
  NumericValue,
  toFiniteNumber,
} from "@/lib/api";
import {
  buildQueryString,
  getPeriodLabel,
  HubBreakdownRow,
  otdTone,
  resolveRouteOtdPct,
  resolveZoneDeliveries,
  resolveZoneOtdPct,
} from "@/lib/commandCentre";
import {
  EnrichedZoneProperties,
  MapInspectorSelection,
  resolveHubMetric,
} from "@/lib/geospatial";

interface RouteDetailApiResponse {
  period: string;
  route: {
    route_id: number;
    route_code: string;
    route_name: string;
    hub_city: string;
    route_category: string;
    planned_distance_km: NumericValue;
    planned_duration_mins?: NumericValue;
    postgis_corridor_km?: NumericValue;
    origin_location_code?: string;
    origin_location_name?: string;
    destination_zone_code?: string;
    destination_zone_name?: string;
    destination_zone_type?: string;
  };
  stops: Array<{
    route_stop_id?: number;
    stop_sequence: number;
    planned_offset_mins: NumericValue;
    planned_dwell_mins: NumericValue;
    location_code?: string;
    location_name: string;
    location_type: string;
  }>;
  monthly_performance: Array<{
    year_month: string;
    total_trips: NumericValue;
    completed_trips: NumericValue;
    delayed_trips: NumericValue;
    failed_trips: NumericValue;
    otd_pct: NumericValue;
    avg_delay_mins: NumericValue;
    avg_actual_km?: NumericValue;
    route_efficiency_pct?: NumericValue;
    avg_detour_km?: NumericValue;
  }>;
  delay_reasons: Array<{
    delay_reason: string;
    count: NumericValue;
    avg_delay_mins: NumericValue;
  }>;
}

interface MapInspectorDrawerProps {
  selection: MapInspectorSelection;
  activePeriod: string;
  hubsOverview: HubBreakdownRow[];
  zonesList: EnrichedZoneProperties[];
  onClose: () => void;
  onInspectZone: (zone: EnrichedZoneProperties) => void;
}

export function MapInspectorDrawer({
  selection,
  activePeriod,
  hubsOverview,
  zonesList,
  onClose,
  onInspectZone,
}: MapInspectorDrawerProps) {
  const [routeDetail, setRouteDetail] = useState<RouteDetailApiResponse | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const selectedRouteId = selection?.type === "route" ? selection.routeId : null;

  useEffect(() => {
    if (selectedRouteId === null) {
      setRouteDetail(null);
      setRouteError(null);
      setRouteLoading(false);
      return;
    }

    let cancelled = false;
    setRouteLoading(true);
    setRouteError(null);
    const qs = buildQueryString({ period: activePeriod });

    apiFetch<RouteDetailApiResponse>(`/api/routes/${selectedRouteId}/detail${qs}`)
      .then((res) => {
        if (!cancelled) setRouteDetail(res);
      })
      .catch((err) => {
        if (!cancelled) {
          setRouteError(err instanceof Error ? err.message : "Failed to load corridor details");
        }
      })
      .finally(() => {
        if (!cancelled) setRouteLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedRouteId, activePeriod, reloadKey]);

  const routeSummary = useMemo(() => {
    const corridor = selection?.type === "route" ? selection.corridor : undefined;
    const months = routeDetail?.monthly_performance ?? [];

    let totalTrips = 0;
    let completedTrips = 0;
    let delayedTrips = 0;
    let failedTrips = 0;
    let weightedDelay = 0;
    let weightedActualKm = 0;
    let actualKmTrips = 0;
    let weightedEff = 0;
    let effTrips = 0;

    for (const m of months) {
      const t = toFiniteNumber(m.total_trips) ?? 0;
      const c = toFiniteNumber(m.completed_trips) ?? 0;
      const d = toFiniteNumber(m.delayed_trips) ?? 0;
      const f = toFiniteNumber(m.failed_trips) ?? 0;
      const avgD = toFiniteNumber(m.avg_delay_mins) ?? 0;
      const avgKm = toFiniteNumber(m.avg_actual_km);
      const eff = toFiniteNumber(m.route_efficiency_pct);
      totalTrips += t;
      completedTrips += c;
      delayedTrips += d;
      failedTrips += f;
      weightedDelay += avgD * t;
      if (avgKm !== null && t > 0) {
        weightedActualKm += avgKm * t;
        actualKmTrips += t;
      }
      if (eff !== null && t > 0) {
        weightedEff += eff * t;
        effTrips += t;
      }
    }

    const derivedOtd =
      completedTrips > 0 ? ((completedTrips - delayedTrips) / completedTrips) * 100 : null;
    const derivedDelay = totalTrips > 0 ? weightedDelay / totalTrips : null;
    const derivedActualKm = actualKmTrips > 0 ? weightedActualKm / actualKmTrips : null;
    const derivedEff = effTrips > 0 ? weightedEff / effTrips : null;

    return {
      otdPct: derivedOtd ?? resolveRouteOtdPct(corridor),
      avgDelayMins: derivedDelay ?? toFiniteNumber(corridor?.avg_delay_mins),
      totalTrips: months.length > 0 ? totalTrips : toFiniteNumber(corridor?.total_trips),
      failedTrips: months.length > 0 ? failedTrips : toFiniteNumber(corridor?.failed_trips),
      plannedKm: toFiniteNumber(
        routeDetail?.route.planned_distance_km ?? corridor?.planned_distance_km
      ),
      actualKm: derivedActualKm ?? toFiniteNumber(corridor?.avg_actual_km),
      efficiencyPct: derivedEff ?? toFiniteNumber(corridor?.route_efficiency_pct),
    };
  }, [selection, routeDetail]);

  const hubMetric =
    selection?.type === "hub" ? resolveHubMetric(hubsOverview, selection.hubCity) : undefined;

  const matchedHotspotZone = useMemo(() => {
    if (selection?.type !== "hotspot") return null;
    return (
      zonesList.find(
        (z) => z.zone_code.toLowerCase() === selection.hotspot.zone_code.toLowerCase()
      ) ?? null
    );
  }, [selection, zonesList]);

  let title = "Geospatial Inspector";
  let subtitle: string | undefined;
  let badge: React.ReactNode = null;
  let copilotQuery = "Summarize India corridor bottlenecks and delay hotspots.";
  let showCommandCentreLink = false;

  if (selection?.type === "hub") {
    title = `${selection.hubCity} Hub`;
    subtitle = `Metro Hub Operations · ${getPeriodLabel(activePeriod)}`;
    const otd = toFiniteNumber(hubMetric?.overall_otd_pct ?? hubMetric?.latest_month_otd_pct);
    if (otd !== null) {
      badge = <StatusBadge label={`${formatPercent(otd, 1)} OTD`} tone={otdTone(otd)} mono />;
    }
    copilotQuery = `Analyze delivery performance, SLA bottlenecks, and fleet utilisation in ${selection.hubCity} for ${getPeriodLabel(activePeriod)}.`;
    showCommandCentreLink = true;
  } else if (selection?.type === "zone") {
    const z = selection.zone;
    title = `${z.zone_code} — ${z.zone_name}`;
    subtitle = `${z.hub_city} · ${String(z.zone_type || "").replace(/_/g, " ")} · ${getPeriodLabel(activePeriod)}`;
    const zOtd = resolveZoneOtdPct(z);
    if (zOtd !== null) {
      badge = <StatusBadge label={`${formatPercent(zOtd, 1)} OTD`} tone={otdTone(zOtd)} mono />;
    }
    copilotQuery = `Investigate SLA delays and operational bottlenecks in zone ${z.zone_code} (${z.zone_name}, ${z.hub_city}) for ${getPeriodLabel(activePeriod)}.`;
  } else if (selection?.type === "route") {
    const code = routeDetail?.route.route_code ?? selection.corridor?.route_code ?? `Route #${selection.routeId}`;
    const name = routeDetail?.route.route_name ?? selection.corridor?.route_name;
    const city = routeDetail?.route.hub_city ?? selection.corridor?.hub_city;
    title = code;
    subtitle = [name, city].filter(Boolean).join(" · ") || getPeriodLabel(activePeriod);
    if (routeSummary.otdPct !== null) {
      badge = (
        <StatusBadge
          label={`${formatPercent(routeSummary.otdPct, 1)} OTD`}
          tone={otdTone(routeSummary.otdPct)}
          mono
        />
      );
    }
    copilotQuery = `Investigate corridor delays, detour efficiency, and stop bottlenecks on route ${code}${city ? ` in ${city}` : ""} for ${getPeriodLabel(activePeriod)}.`;
  } else if (selection?.type === "hotspot") {
    const h = selection.hotspot;
    title =
      selection.category === "breakdown"
        ? `Breakdown Hotspot · ${h.zone_code}`
        : `Delay Hotspot · ${h.zone_code}`;
    subtitle = `${h.zone_name} · ${h.hub_city} · ${getPeriodLabel(activePeriod)}`;
    badge = (
      <StatusBadge
        label={`${formatIndianNumber(h.incident_count)} events`}
        tone={selection.category === "breakdown" ? "rose" : "amber"}
        dot
        mono
      />
    );
    copilotQuery = `Investigate aggregated ${selection.category === "breakdown" ? "breakdown alerts" : "delivery delay events"} in zone ${h.zone_code} (${h.zone_name}, ${h.hub_city}) for ${getPeriodLabel(activePeriod)}.`;
  }

  return (
    <DetailDrawer
      open={Boolean(selection)}
      onClose={onClose}
      title={title}
      subtitle={subtitle}
      badge={badge}
      footer={
        <div className="flex flex-wrap items-center justify-between w-full gap-2">
          <Link
            href={`/copilot?q=${encodeURIComponent(copilotQuery)}`}
            onClick={onClose}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#F47716]/45 bg-[#F47716]/15 hover:bg-[#F47716]/25 text-xs font-medium text-[#FFB15C] hover:text-white transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F47716]"
          >
            <Bot className="w-3.5 h-3.5" />
            <span>Investigate in Copilot</span>
          </Link>
          {showCommandCentreLink && (
            <Link
              href="/"
              onClick={onClose}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#242424] bg-surface-elevated hover:bg-[#1E1E1E] hover:border-neutral-700 text-xs font-medium text-neutral-100 transition"
            >
              <LayoutDashboard className="w-3.5 h-3.5 text-[#FF8A24]" />
              <span>Open Command Centre</span>
              <ExternalLink className="w-3 h-3 text-neutral-400" />
            </Link>
          )}
        </div>
      }
    >
      {/* 1. Hub Selection */}
      {selection?.type === "hub" && (
        <div className="space-y-4 text-xs">
          {!hubMetric ? (
            <div className="rounded-lg border border-[#242424] bg-surface-inset p-4 text-neutral-400">
              No hub KPIs available for the active filter scope.
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-lg border border-[#242424] bg-surface-inset p-3">
                  <div className="text-[10px] uppercase tracking-wider text-neutral-500">
                    Delivery Volume
                  </div>
                  <div className="font-mono text-base font-semibold text-white mt-1">
                    {formatIndianNumber(hubMetric.total_deliveries)}
                  </div>
                  <div className="text-[11px] text-neutral-400 mt-0.5 font-mono">
                    {formatIndianNumber(hubMetric.failed)} failed
                  </div>
                </div>
                <div className="rounded-lg border border-[#242424] bg-surface-inset p-3">
                  <div className="text-[10px] uppercase tracking-wider text-neutral-500">
                    Period OTD %
                  </div>
                  <div className="font-mono text-base font-semibold text-emerald-300 mt-1">
                    {formatPercent(hubMetric.overall_otd_pct, 2)}
                  </div>
                  <div className="text-[11px] text-neutral-400 mt-0.5 font-mono">
                    Latest month: {formatPercent(hubMetric.latest_month_otd_pct, 1)}
                  </div>
                </div>
                <div className="rounded-lg border border-[#242424] bg-surface-inset p-3">
                  <div className="text-[10px] uppercase tracking-wider text-neutral-500">
                    Delayed Deliveries
                  </div>
                  <div className="font-mono text-base font-semibold text-amber-300 mt-1">
                    {formatIndianNumber(hubMetric.delayed)}
                  </div>
                  <div className="text-[11px] text-neutral-400 mt-0.5 font-mono">
                    Avg delay: {formatFixed(hubMetric.avg_delay_mins, 1)}m
                  </div>
                </div>
                <div className="rounded-lg border border-[#242424] bg-surface-inset p-3">
                  <div className="text-[10px] uppercase tracking-wider text-neutral-500">
                    Fleet Utilisation
                  </div>
                  <div className="font-mono text-base font-semibold text-[#FFB15C] mt-1">
                    {formatPercent(hubMetric.fleet_utilization_pct, 1)}
                  </div>
                  <div className="text-[11px] text-neutral-400 mt-0.5 font-mono">
                    {formatFixed(hubMetric.avg_daily_active_vehicles, 1)}/
                    {formatIndianNumber(hubMetric.fleet_size)} veh/day
                  </div>
                </div>
              </div>

              <div className="rounded-lg border border-[#242424] bg-surface-inset/75 p-3.5 text-neutral-300 leading-relaxed">
                Hub KPIs reflect the active global period (
                <span className="font-mono text-white">{getPeriodLabel(activePeriod)}</span>). Select
                any zone polygon, orange route corridor, or hotspot cluster on the map to drill into
                corridor stops and delay root causes.
              </div>
            </>
          )}
        </div>
      )}

      {/* 2. Zone Selection */}
      {selection?.type === "zone" && (
        <div className="space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-lg border border-[#242424] bg-surface-inset p-3">
              <div className="text-[10px] uppercase tracking-wider text-neutral-500">OTD %</div>
              <div className="font-mono text-base font-semibold text-white mt-1">
                {formatPercent(resolveZoneOtdPct(selection.zone), 2)}
              </div>
              <div className="text-[11px] text-neutral-400 mt-0.5 font-mono">
                Area: {formatFixed(selection.zone.zone_area_sq_km, 1)} km²
              </div>
            </div>
            <div className="rounded-lg border border-[#242424] bg-surface-inset p-3">
              <div className="text-[10px] uppercase tracking-wider text-neutral-500">
                Delivery Volume
              </div>
              <div className="font-mono text-base font-semibold text-white mt-1">
                {formatIndianNumber(resolveZoneDeliveries(selection.zone))}
              </div>
              <div className="text-[11px] text-neutral-400 mt-0.5 font-mono">
                {formatIndianNumber(selection.zone.delayed_deliveries)} delayed
              </div>
            </div>
            <div className="rounded-lg border border-[#242424] bg-surface-inset p-3">
              <div className="text-[10px] uppercase tracking-wider text-neutral-500">
                Average Delay
              </div>
              <div className="font-mono text-base font-semibold text-amber-300 mt-1">
                {formatFixed(selection.zone.avg_delay_mins, 1)} mins
              </div>
              <div className="text-[11px] text-neutral-400 mt-0.5 font-mono">
                {formatFixed(selection.zone.delayed_per_sq_km, 2)} delayed / km²
              </div>
            </div>
            <div className="rounded-lg border border-[#242424] bg-surface-inset p-3">
              <div className="text-[10px] uppercase tracking-wider text-neutral-500">
                Failed Deliveries
              </div>
              <div className="font-mono text-base font-semibold text-rose-400 mt-1">
                {formatIndianNumber(selection.zone.failed_deliveries)}
              </div>
              <div className="text-[11px] text-neutral-400 mt-0.5 capitalize">
                {String(selection.zone.zone_type || "").replace(/_/g, " ")}
              </div>
            </div>
          </div>

          <div>
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400 mb-2">
              Main Delay Reasons
            </h3>
            {selection.zone.top_delay_reasons && selection.zone.top_delay_reasons.length > 0 ? (
              <div className="space-y-1.5">
                {selection.zone.top_delay_reasons.map((r) => (
                  <div
                    key={r.delay_reason}
                    className="rounded-lg border border-[#242424]/80 bg-surface-inset/75 px-3 py-2 flex items-center justify-between gap-2"
                  >
                    <span className="text-neutral-100 capitalize font-medium">
                      {r.delay_reason.replace(/_/g, " ")}
                    </span>
                    <span className="font-mono text-amber-300 shrink-0">
                      {formatIndianNumber(r.count)} orders · {formatFixed(r.avg_delay_mins, 1)}m avg
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-lg border border-[#242424] bg-surface-inset/60 p-3 text-neutral-500">
                No attributed delay reasons recorded in this period.
              </div>
            )}
          </div>
        </div>
      )}

      {/* 3. Route Selection */}
      {selection?.type === "route" && (
        <div className="space-y-4 text-xs">
          {routeError && (
            <div className="rounded-lg border border-[#F43F5E]/40 bg-[#F43F5E]/10 p-3 text-rose-200 flex items-center justify-between gap-3">
              <span>{routeError}</span>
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

          {routeLoading ? (
            <div className="space-y-3 animate-pulse">
              <div className="h-16 rounded-lg bg-[#1A1A1A]" />
              <div className="h-24 rounded-lg bg-[#141414]" />
              <div className="h-32 rounded-lg bg-[#141414]" />
            </div>
          ) : (
            <>
              {(routeDetail?.route.origin_location_name ||
                routeDetail?.route.destination_zone_name) && (
                <div className="rounded-lg border border-[#242424] bg-surface-inset p-3 space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-neutral-500 uppercase text-[10px]">Origin</span>
                    <span className="text-neutral-100 font-medium text-right">
                      {routeDetail.route.origin_location_name}
                      {routeDetail.route.origin_location_code
                        ? ` (${routeDetail.route.origin_location_code})`
                        : ""}
                    </span>
                  </div>
                  <div className="flex items-start justify-between gap-2 pt-1 border-t border-[#242424]/80">
                    <span className="text-neutral-500 uppercase text-[10px]">Destination</span>
                    <span className="text-neutral-100 font-medium text-right">
                      {routeDetail.route.destination_zone_name}
                      {routeDetail.route.destination_zone_code
                        ? ` (${routeDetail.route.destination_zone_code})`
                        : ""}
                    </span>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-lg border border-[#242424] bg-surface-inset p-3">
                  <div className="text-[10px] uppercase tracking-wider text-neutral-500">
                    Period OTD %
                  </div>
                  <div className="font-mono text-base font-semibold text-white mt-1">
                    {formatPercent(routeSummary.otdPct, 2)}
                  </div>
                  <div className="text-[11px] text-neutral-400 mt-0.5 font-mono">
                    Eff: {formatPercent(routeSummary.efficiencyPct, 1)}
                  </div>
                </div>
                <div className="rounded-lg border border-[#242424] bg-surface-inset p-3">
                  <div className="text-[10px] uppercase tracking-wider text-neutral-500">
                    Planned / Actual
                  </div>
                  <div className="font-mono text-sm font-semibold text-white mt-1">
                    {formatFixed(routeSummary.plannedKm, 1)} /{" "}
                    <span className="text-[#FFB15C]">{formatFixed(routeSummary.actualKm, 1)}</span> km
                  </div>
                  <div className="text-[11px] text-neutral-400 mt-0.5 capitalize">
                    {String(
                      routeDetail?.route.route_category ??
                        selection.corridor?.route_category ??
                        "corridor"
                    ).replace(/_/g, " ")}
                  </div>
                </div>
                <div className="rounded-lg border border-[#242424] bg-surface-inset p-3">
                  <div className="text-[10px] uppercase tracking-wider text-neutral-500">
                    Average Delay
                  </div>
                  <div className="font-mono text-base font-semibold text-amber-300 mt-1">
                    {formatFixed(routeSummary.avgDelayMins, 1)} mins
                  </div>
                </div>
                <div className="rounded-lg border border-[#242424] bg-surface-inset p-3">
                  <div className="text-[10px] uppercase tracking-wider text-neutral-500">
                    Trips / Failed
                  </div>
                  <div className="font-mono text-base font-semibold text-neutral-100 mt-1">
                    {formatIndianNumber(routeSummary.totalTrips)} /{" "}
                    <span className="text-rose-400">
                      {formatIndianNumber(routeSummary.failedTrips)}
                    </span>
                  </div>
                </div>
              </div>

              <div>
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400 mb-2">
                  Ordered Route Stops ({routeDetail?.stops.length ?? 0})
                </h3>
                {routeDetail && routeDetail.stops.length > 0 ? (
                  <div className="space-y-1.5">
                    {routeDetail.stops.map((s) => (
                      <div
                        key={`${s.stop_sequence}-${s.location_name}`}
                        className="rounded-lg border border-[#242424]/80 bg-surface-inset/75 px-3 py-2 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <span className="font-mono text-[#FF8A24] font-semibold mr-2">
                            #{s.stop_sequence}
                          </span>
                          <span className="text-neutral-100 font-medium">{s.location_name}</span>
                          <div className="text-[10px] text-neutral-500 ml-6 capitalize">
                            {s.location_type.replace(/_/g, " ")} · Offset +
                            {formatFixed(s.planned_offset_mins, 0)}m
                          </div>
                        </div>
                        <span className="font-mono text-neutral-400 shrink-0">
                          {formatFixed(s.planned_dwell_mins, 0)}m dwell
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-neutral-500">No ordered stops returned for this route.</div>
                )}
              </div>

              {routeDetail && routeDetail.delay_reasons.length > 0 && (
                <div>
                  <h3 className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400 mb-2">
                    Corridor Delay Root Causes
                  </h3>
                  <div className="space-y-1.5">
                    {routeDetail.delay_reasons.slice(0, 4).map((r) => (
                      <div
                        key={r.delay_reason}
                        className="rounded-lg border border-[#242424]/80 bg-surface-inset/75 px-3 py-2 flex items-center justify-between gap-2"
                      >
                        <span className="text-neutral-200 capitalize">
                          {r.delay_reason.replace(/_/g, " ")}
                        </span>
                        <span className="font-mono text-amber-300 shrink-0">
                          {formatIndianNumber(r.count)} · {formatFixed(r.avg_delay_mins, 1)}m avg
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* 4. Delay / Breakdown Hotspot Selection */}
      {selection?.type === "hotspot" && (
        <div className="space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-lg border border-[#242424] bg-surface-inset p-3">
              <div className="text-[10px] uppercase tracking-wider text-neutral-500">
                Aggregated Events
              </div>
              <div className="font-mono text-base font-semibold text-white mt-1">
                {formatIndianNumber(selection.hotspot.incident_count)}
              </div>
              <div className="text-[11px] text-neutral-400 mt-0.5 capitalize">
                Dominant: {String(selection.hotspot.dominant_event_type || "").replace(/_/g, " ")}
              </div>
            </div>
            <div className="rounded-lg border border-[#242424] bg-surface-inset p-3">
              <div className="text-[10px] uppercase tracking-wider text-neutral-500">
                Avg / P90 Delay Delta
              </div>
              <div className="font-mono text-base font-semibold text-amber-300 mt-1">
                +{formatFixed(selection.hotspot.avg_delay_delta_mins, 1)}m
              </div>
              <div className="text-[11px] text-neutral-400 mt-0.5 font-mono">
                P90: +{formatFixed(selection.hotspot.p90_delay_delta_mins, 1)}m
              </div>
            </div>
          </div>

          <div>
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400 mb-2">
              Event Categories in Cluster
            </h3>
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-lg border border-[#242424] bg-surface-inset p-2.5 text-center">
                <Flame className="w-3.5 h-3.5 text-amber-400 mx-auto mb-1" />
                <div className="font-mono text-sm font-semibold text-white">
                  {formatIndianNumber(selection.hotspot.traffic_holds)}
                </div>
                <div className="text-[10px] text-neutral-400">Traffic Holds</div>
              </div>
              <div className="rounded-lg border border-[#242424] bg-surface-inset p-2.5 text-center">
                <Wrench className="w-3.5 h-3.5 text-rose-400 mx-auto mb-1" />
                <div className="font-mono text-sm font-semibold text-white">
                  {formatIndianNumber(selection.hotspot.breakdown_alerts)}
                </div>
                <div className="text-[10px] text-neutral-400">Breakdowns</div>
              </div>
              <div className="rounded-lg border border-[#242424] bg-surface-inset p-2.5 text-center">
                <AlertTriangle className="w-3.5 h-3.5 text-[#FF8A24] mx-auto mb-1" />
                <div className="font-mono text-sm font-semibold text-white">
                  {formatIndianNumber(selection.hotspot.failed_events)}
                </div>
                <div className="text-[10px] text-neutral-400">Failed Events</div>
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-[#242424] bg-surface-inset p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-neutral-500 uppercase text-[10px]">Affected Zone</span>
              <span className="font-mono text-[#FFB15C] font-semibold">
                {selection.hotspot.zone_code}
              </span>
            </div>
            <div className="text-neutral-100 font-medium">
              {selection.hotspot.zone_name} · {selection.hotspot.hub_city}
            </div>
            <div className="text-[11px] text-neutral-400 font-mono">
              Cluster Centroid: {formatFixed(selection.hotspot.latitude, 4)}°N,{" "}
              {formatFixed(selection.hotspot.longitude, 4)}°E
            </div>
            {matchedHotspotZone && (
              <button
                type="button"
                onClick={() => onInspectZone(matchedHotspotZone)}
                className="mt-1 inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#FF8A24] hover:text-[#FFB15C] transition"
              >
                <MapPin className="w-3.5 h-3.5" />
                <span>Inspect full {matchedHotspotZone.zone_code} zone metrics →</span>
              </button>
            )}
          </div>

          <div className="rounded-lg border border-[#242424]/80 bg-[#080808] p-3 text-[11px] text-neutral-400 leading-relaxed">
            Aggregated via PostGIS <code className="text-neutral-300">ST_SnapToGrid</code> from
            recorded delivery lifecycle events — represents spatial incident density rather than
            individual live vehicle positions.
          </div>
        </div>
      )}
    </DetailDrawer>
  );
}
