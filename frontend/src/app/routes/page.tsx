"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import {
  AlertCircle,
  Globe2,
  LayoutDashboard,
  MapPin,
  RefreshCw,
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
import { StatusBadge } from "@/components/ui/StatusBadge";
import { MapInspectorDrawer } from "@/components/geospatial/MapInspectorDrawer";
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
  OverviewResponse,
  resolveRouteOtdPct,
  RoutePerformanceResponse,
  RoutePerformanceRow,
  SIX_METRO_HUBS,
} from "@/lib/commandCentre";
import {
  CorridorProperties,
  EnrichedZoneProperties,
  GeoFeatureCollection,
  MapInspectorSelection,
  MapLayersResponse,
} from "@/lib/geospatial";

const PostGISMap = dynamic(() => import("@/components/PostGISMap"), {
  ssr: false,
  loading: () => (
    <div className="h-[460px] sm:h-[520px] lg:h-[580px] rounded-xl border border-[#242424] bg-[#080808] flex items-center justify-center text-xs text-neutral-400">
      Loading India Geospatial Map...
    </div>
  ),
});

interface DelayReasonRow {
  delay_reason: string;
  count: NumericValue;
  avg_delay_mins: NumericValue;
}

interface TransitionRow {
  transition: string;
  count: NumericValue;
  avg_mins: NumericValue;
  p90_mins: NumericValue;
}

export default function RoutesPage() {
  const { hubFilter, setHubFilter, periodFilter, isHubScoped, isAdmin } = useAuth();

  const [routes, setRoutes] = useState<RoutePerformanceRow[]>([]);
  const [delayReasons, setDelayReasons] = useState<DelayReasonRow[]>([]);
  const [transitions, setTransitions] = useState<TransitionRow[]>([]);
  const [zonesGeo, setZonesGeo] = useState<GeoFeatureCollection<EnrichedZoneProperties> | null>(
    null
  );
  const [corridorsGeo, setCorridorsGeo] =
    useState<GeoFeatureCollection<CorridorProperties> | null>(null);
  const [mapLayers, setMapLayers] = useState<MapLayersResponse | null>(null);
  const [hubsOverview, setHubsOverview] = useState<HubBreakdownRow[]>([]);
  const [selection, setSelection] = useState<MapInspectorSelection>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  // Respect optional ?hub= deep-link on mount for Admin only (never override hub-scoped roles)
  useEffect(() => {
    if (!isAdmin || isHubScoped || typeof window === "undefined") return;
    const hubParam = new URLSearchParams(window.location.search).get("hub");
    if (!hubParam) return;
    const matched = SIX_METRO_HUBS.find(
      (h) => h.toLowerCase() === hubParam.trim().toLowerCase()
    );
    if (matched && matched !== hubFilter) {
      setHubFilter(matched);
    }
    // Run only once when admin context resolves
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin, isHubScoped]);

  const loadGeospatialData = useCallback(async () => {
    setLoading(true);
    setError(null);

    const scopedQs = buildQueryString({
      hub_city: hubFilter || undefined,
      period: periodFilter,
    });
    // Admin keeps all-hub overview metrics for national markers & hub switcher;
    // hub-scoped roles receive server-enforced single-hub overview metrics automatically.
    const overviewQs = buildQueryString({ period: periodFilter });

    try {
      const [perf, zGeo, cGeo, mLayers, ev, ov] = await Promise.all([
        apiFetch<RoutePerformanceResponse & { delay_reasons: DelayReasonRow[] }>(
          `/api/routes/performance${scopedQs}`
        ),
        apiFetch<GeoFeatureCollection<EnrichedZoneProperties>>(
          `/api/routes/zones-geojson${scopedQs}`
        ),
        apiFetch<GeoFeatureCollection<CorridorProperties>>(
          `/api/routes/corridors-geojson${scopedQs}`
        ),
        apiFetch<MapLayersResponse>(`/api/routes/map-layers${scopedQs}`),
        apiFetch<{ transitions: TransitionRow[] }>(`/api/routes/event-bottlenecks${scopedQs}`),
        apiFetch<OverviewResponse>(`/api/fleet/overview${overviewQs}`),
      ]);

      setRoutes(perf.routes || []);
      setDelayReasons(perf.delay_reasons || []);
      setZonesGeo(zGeo);
      setCorridorsGeo(cGeo);
      setMapLayers(mLayers);
      setTransitions(ev.transitions || []);
      setHubsOverview(ov.hub_breakdown || []);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load route and geospatial intelligence"
      );
    } finally {
      setLoading(false);
    }
  }, [hubFilter, periodFilter]);

  useEffect(() => {
    void loadGeospatialData();
  }, [loadGeospatialData, refreshTick]);

  // Keep inspector selection consistent when hub scope changes
  useEffect(() => {
    setSelection((prev) => {
      if (!prev) return null;
      if (prev.type === "hub" && hubFilter && prev.hubCity !== hubFilter) return null;
      if (prev.type === "zone" && hubFilter && prev.zone.hub_city !== hubFilter) return null;
      if (prev.type === "hotspot" && hubFilter && prev.hotspot.hub_city !== hubFilter) return null;
      return prev;
    });
  }, [hubFilter]);

  const zonesList = useMemo(
    () => (zonesGeo?.features ?? []).map((f) => f.properties),
    [zonesGeo]
  );

  const handleSelectHub = useCallback(
    (hubCity: string) => {
      if (!isHubScoped && hubCity !== hubFilter) {
        setHubFilter(hubCity);
      }
      setSelection({ type: "hub", hubCity });
    },
    [isHubScoped, hubFilter, setHubFilter]
  );

  const handleResetToNational = useCallback(() => {
    if (isHubScoped) return;
    setHubFilter("");
    setSelection(null);
  }, [isHubScoped, setHubFilter]);

  const handleSelectRouteRow = useCallback(
    (route: RoutePerformanceRow) => {
      const corridorMatch = corridorsGeo?.features?.find(
        (c) => c.properties.route_id === route.route_id
      )?.properties;
      setSelection({
        type: "route",
        routeId: route.route_id,
        corridor: corridorMatch,
      });
    },
    [corridorsGeo]
  );

  return (
    <div className="space-y-5 max-w-[1600px] mx-auto">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl lg:text-2xl font-bold text-white tracking-tight">
              India Geospatial Map &amp; Route Intelligence
            </h1>
            <StatusBadge
              label={hubFilter ? `${hubFilter} Hub` : "All India · 6 Hubs"}
              tone="orange"
              dot
            />
            <StatusBadge label={getPeriodLabel(periodFilter)} tone="slate" mono />
            {isHubScoped && <StatusBadge label="Hub Scoped" tone="amber" />}
          </div>
          <p className="text-xs text-neutral-400 mt-1">
            PostGIS operational zones, planned delivery corridors, facility locations, route stops
            and aggregated event hotspots across India&apos;s metro hubs.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#242424] bg-surface-panel hover:bg-surface-elevated hover:border-[#F47716]/45 text-xs font-medium text-neutral-200 hover:text-white transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F47716]"
          >
            <LayoutDashboard className="w-3.5 h-3.5 text-[#FF8A24]" />
            <span>Command Centre</span>
          </Link>
          <button
            type="button"
            onClick={() => setRefreshTick((t) => t + 1)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#242424] bg-surface-panel hover:bg-surface-elevated hover:border-neutral-700 text-xs font-medium text-neutral-300 hover:text-white transition disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F47716]"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Retryable Error State */}
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-[#F43F5E]/40 bg-[#F43F5E]/10 px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs text-rose-200"
        >
          <div className="flex items-center gap-2.5">
            <AlertCircle className="w-4 h-4 text-[#F43F5E] shrink-0" />
            <span>Failed to load geospatial intelligence: {error}</span>
          </div>
          <button
            type="button"
            onClick={() => setRefreshTick((t) => t + 1)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#F43F5E]/45 bg-[#F43F5E]/20 hover:bg-[#F43F5E]/30 font-semibold text-rose-100 transition"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Retry
          </button>
        </div>
      )}

      {/* Hub Switcher & KPI Strip */}
      <div className="flex flex-wrap items-center gap-2">
        {!isHubScoped && (
          <button
            type="button"
            onClick={handleResetToNational}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F47716] ${
              !hubFilter
                ? "border-[#F47716]/60 bg-[#F47716]/18 text-[#FFB15C]"
                : "border-[#242424] bg-surface-panel text-neutral-300 hover:border-neutral-700 hover:text-white"
            }`}
          >
            <Globe2 className="w-3.5 h-3.5" />
            <span>All India</span>
          </button>
        )}

        {(isHubScoped && hubFilter ? [hubFilter] : SIX_METRO_HUBS).map((city) => {
          const metric = hubsOverview.find(
            (h) => h.hub_city.toLowerCase() === city.toLowerCase()
          );
          const otd = toFiniteNumber(metric?.overall_otd_pct ?? metric?.latest_month_otd_pct);
          const active = hubFilter.toLowerCase() === city.toLowerCase();
          return (
            <button
              key={city}
              type="button"
              onClick={() => handleSelectHub(city)}
              className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-medium transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F47716] ${
                active
                  ? "border-[#F47716]/60 bg-[#F47716]/15 text-white"
                  : "border-[#242424] bg-surface-panel text-neutral-300 hover:border-neutral-700 hover:text-white"
              }`}
            >
              <MapPin className={`w-3 h-3 ${active ? "text-[#FF8A24]" : "text-neutral-500"}`} />
              <span>{city}</span>
              {otd !== null && (
                <span
                  className={`font-mono text-[11px] ${
                    otd < 78
                      ? "text-rose-400"
                      : otd <= 86
                        ? "text-amber-300"
                        : "text-emerald-400"
                  }`}
                >
                  {otd.toFixed(1)}%
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Main Interactive India Geospatial Map */}
      <div className="rounded-xl border border-[#242424] bg-[#0B0B0B] p-3 sm:p-4 space-y-3">
        <PostGISMap
          zones={zonesGeo}
          corridors={corridorsGeo}
          mapLayers={mapLayers}
          hubsOverview={hubsOverview}
          activeHub={hubFilter}
          isHubScoped={isHubScoped}
          selection={selection}
          onSelectHub={handleSelectHub}
          onResetToNational={handleResetToNational}
          onSelectFeature={setSelection}
        />

        {/* Mobile Compact Legend (visible < sm) */}
        <div className="flex sm:hidden flex-wrap items-center gap-3 pt-1 text-[11px] text-neutral-300">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#F43F5E]" />
            &lt;78% OTD
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#F59E0B]" />
            78–86%
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#10B981]" />
            &gt;86%
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3.5 border-t-2 border-dashed border-[#F47716]" />
            Corridors
          </span>
        </div>
      </div>

      {/* Delay Reasons & Lifecycle Stage Bottlenecks */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="p-5 rounded-xl border border-[#242424] bg-[#0B0B0B] min-w-0">
          <div className="flex items-center justify-between gap-2 mb-4">
            <h2 className="text-sm font-semibold text-white">Delay Root-Cause Breakdown</h2>
            <span className="text-[11px] font-mono text-neutral-500">
              {hubFilter || "All India"} · {getPeriodLabel(periodFilter)}
            </span>
          </div>
          {delayReasons.length === 0 ? (
            <div className="h-64 flex items-center justify-center text-xs text-neutral-500">
              {loading ? "Loading delay reasons..." : "No attributed delay reasons in active scope."}
            </div>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={delayReasons} layout="vertical" margin={{ left: 20, right: 12 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1F1F1F" />
                  <XAxis
                    type="number"
                    stroke="#A3A3A3"
                    tick={{ fill: "#A3A3A3", fontSize: 11 }}
                    axisLine={{ stroke: "#242424" }}
                    tickLine={{ stroke: "#242424" }}
                  />
                  <YAxis
                    type="category"
                    dataKey="delay_reason"
                    stroke="#A3A3A3"
                    tick={{ fill: "#D4D4D4", fontSize: 11 }}
                    axisLine={{ stroke: "#242424" }}
                    tickLine={{ stroke: "#242424" }}
                    width={120}
                  />
                  <Tooltip
                    cursor={{ fill: "rgba(244, 119, 22, 0.08)" }}
                    contentStyle={{
                      backgroundColor: "#0B0B0B",
                      border: "1px solid #242424",
                      borderRadius: 8,
                      color: "#FFFFFF",
                    }}
                    labelStyle={{ color: "#FFB15C", fontWeight: 600 }}
                    itemStyle={{ color: "#E5E5E5" }}
                  />
                  <Bar dataKey="count" name="Delayed Deliveries" fill="#F47716" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="p-5 rounded-xl border border-[#242424] bg-[#0B0B0B] min-w-0">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h2 className="text-sm font-semibold text-white">
              Delivery Event Stage Bottlenecks
            </h2>
            <span className="text-[11px] font-mono text-neutral-500">SQL LEAD Latency</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-[#A3A3A3] border-b border-[#242424]">
                <tr>
                  <th className="py-2 pr-3">Lifecycle Transition</th>
                  <th className="py-2 pr-3 text-right">Events</th>
                  <th className="py-2 pr-3 text-right">Avg Mins</th>
                  <th className="py-2 text-right">P90 Mins</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#242424]/70">
                {transitions.map((t) => (
                  <tr key={t.transition} className="hover:bg-[#141414]/70 transition-colors">
                    <td className="py-2 pr-3 font-mono text-[#FF8A24] whitespace-nowrap">
                      {t.transition}
                    </td>
                    <td className="py-2 pr-3 text-right font-mono text-neutral-300">
                      {formatIndianNumber(t.count)}
                    </td>
                    <td className="py-2 pr-3 text-right font-mono text-white font-semibold">
                      {formatFixed(t.avg_mins, 1)}m
                    </td>
                    <td className="py-2 text-right font-mono text-[#FFB15C]">
                      {formatFixed(t.p90_mins, 1)}m
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Corridor Efficiency & SLA Table (synchronized with Map Inspector) */}
      <div className="p-5 rounded-xl border border-[#242424] bg-[#0B0B0B]">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div>
            <h2 className="text-sm font-semibold text-white">
              Route Efficiency &amp; Corridor SLA Comparison
            </h2>
            <p className="text-xs text-neutral-400">
              Showing {routes.length} planned corridors in active scope · Click any row to highlight
              stops and open the Corridor Inspector
            </p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-[#A3A3A3] border-b border-[#242424]">
              <tr>
                <th className="py-2.5 pr-4">Route</th>
                <th className="py-2.5 pr-4">Hub</th>
                <th className="py-2.5 pr-4 text-right">Planned km</th>
                <th className="py-2.5 pr-4 text-right">Avg Actual km</th>
                <th className="py-2.5 pr-4 text-right">Efficiency</th>
                <th className="py-2.5 pr-4 text-right">Avg Delay</th>
                <th className="py-2.5 pr-4 text-right">Period OTD</th>
                <th className="py-2.5 text-right">Latest Month OTD</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#242424]/70">
              {routes.map((r) => {
                const periodOtd = resolveRouteOtdPct(r);
                const latestOtd = toFiniteNumber(r.latest_month_otd_pct);
                const isSelected = selection?.type === "route" && selection.routeId === r.route_id;
                return (
                  <tr
                    key={r.route_id}
                    onClick={() => handleSelectRouteRow(r)}
                    className={`cursor-pointer transition-colors ${
                      isSelected ? "bg-[#F47716]/12" : "hover:bg-[#141414]/80"
                    }`}
                  >
                    <td className="py-2.5 pr-4 font-medium text-neutral-100">
                      <span className="font-mono text-[#FF8A24] mr-1.5">{r.route_code}</span>
                      <span className="text-neutral-200">{r.route_name}</span>
                    </td>
                    <td className="py-2.5 pr-4 text-neutral-300 whitespace-nowrap">{r.hub_city}</td>
                    <td className="py-2.5 pr-4 text-right font-mono text-neutral-300">
                      {formatFixed(r.planned_distance_km, 1)}
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono text-neutral-300">
                      {formatFixed(r.avg_actual_km, 1)}
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono text-emerald-400">
                      {formatPercent(r.route_efficiency_pct, 1)}
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono text-[#FFB15C]">
                      {formatFixed(r.avg_delay_mins, 1)}m
                    </td>
                    <td className="py-2.5 pr-4 text-right">
                      <StatusBadge
                        label={formatPercent(periodOtd, 1)}
                        tone={otdTone(periodOtd)}
                        mono
                      />
                    </td>
                    <td className="py-2.5 text-right font-mono text-neutral-300">
                      {formatPercent(latestOtd, 1)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Contextual Geospatial Inspector Drawer */}
      <MapInspectorDrawer
        selection={selection}
        activePeriod={periodFilter}
        hubsOverview={hubsOverview}
        zonesList={zonesList}
        onClose={() => setSelection(null)}
        onInspectZone={(zone) => setSelection({ type: "zone", zone })}
      />
    </div>
  );
}
