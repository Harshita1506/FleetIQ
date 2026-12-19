"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Flame, MapPin, Users, Wrench } from "lucide-react";
import { DataTable, DataTableColumn } from "@/components/ui/DataTable";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { formatFixed, formatIndianNumber, formatPercent, toFiniteNumber } from "@/lib/api";
import {
  DriverAnalyticsResponse,
  DriverAnalyticsRow,
  FuelAnomaliesResponse,
  FuelAnomalyRow,
  MaintenanceRiskRow,
  otdTone,
  resolveRouteOtdPct,
  resolveZoneDeliveries,
  resolveZoneOtdPct,
  riskTierTone,
  RoutePerformanceRow,
  ZoneFeatureProperties,
} from "@/lib/commandCentre";

interface OperationalWatchlistsProps {
  routes: RoutePerformanceRow[];
  zones: ZoneFeatureProperties[];
  maintenanceRisk: MaintenanceRiskRow[];
  fuelAnomalies: FuelAnomaliesResponse | null;
  driverAnalytics: DriverAnalyticsResponse | null;
  loading: boolean;
  onSelectRoute: (routeId: number) => void;
  onSelectVehicle: (vehicleId: number) => void;
  onSelectDriver: (driverId: number) => void;
}

export function OperationalWatchlists({
  routes,
  zones,
  maintenanceRisk,
  fuelAnomalies,
  driverAnalytics,
  loading,
  onSelectRoute,
  onSelectVehicle,
  onSelectDriver,
}: OperationalWatchlistsProps) {
  const [geoTab, setGeoTab] = useState<"routes" | "zones">("routes");
  const [fleetTab, setFleetTab] = useState<"vehicles" | "fuel" | "drivers">("vehicles");
  const [driverMode, setDriverMode] = useState<"underperformers" | "top">("underperformers");

  // At-risk routes (worst period OTD first, explicit total count displayed)
  const atRiskRoutes = useMemo(() => {
    return [...routes]
      .sort(
        (a, b) =>
          (resolveRouteOtdPct(a) ?? Number.POSITIVE_INFINITY) -
          (resolveRouteOtdPct(b) ?? Number.POSITIVE_INFINITY)
      )
      .slice(0, 8);
  }, [routes]);

  // At-risk zones (worst period OTD first, explicit total count displayed)
  const atRiskZones = useMemo(() => {
    return [...zones]
      .sort(
        (a, b) =>
          (resolveZoneOtdPct(a) ?? Number.POSITIVE_INFINITY) -
          (resolveZoneOtdPct(b) ?? Number.POSITIVE_INFINITY)
      )
      .slice(0, 8);
  }, [zones]);

  // High & Medium (elevated-risk) vehicles sorted by 30-day breakdown probability
  const priorityVehicles = useMemo(() => {
    return [...maintenanceRisk]
      .filter((v) => {
        const tier = (v.risk_tier || "").toUpperCase();
        return tier === "HIGH" || tier === "MEDIUM";
      })
      .sort(
        (a, b) =>
          (toFiniteNumber(b.risk_probability) ?? 0) -
          (toFiniteNumber(a.risk_probability) ?? 0)
      );
  }, [maintenanceRisk]);

  const displayedVehicles = priorityVehicles.slice(0, 8);
  const highRiskTotal = maintenanceRisk.filter(
    (v) => (v.risk_tier || "").toUpperCase() === "HIGH"
  ).length;
  const mediumRiskTotal = maintenanceRisk.filter(
    (v) => (v.risk_tier || "").toUpperCase() === "MEDIUM"
  ).length;

  const displayedFuelAnomalies = useMemo(
    () => (fuelAnomalies?.anomalies ?? []).slice(0, 8),
    [fuelAnomalies]
  );

  const displayedDrivers = useMemo<DriverAnalyticsRow[]>(() => {
    if (!driverAnalytics) return [];
    const list =
      driverMode === "top"
        ? driverAnalytics.top_performers
        : driverAnalytics.underperformers;
    return list.slice(0, 8);
  }, [driverAnalytics, driverMode]);

  const routeColumns: Array<DataTableColumn<RoutePerformanceRow>> = [
    {
      key: "route_code",
      header: "Corridor",
      sortable: true,
      render: (r) => (
        <div className="min-w-0">
          <div className="font-medium text-neutral-100 truncate max-w-[190px]">
            {r.route_code}{" "}
            <span className="text-neutral-400 font-normal">· {r.hub_city}</span>
          </div>
          <div className="text-[11px] text-neutral-500 truncate max-w-[210px]">
            {r.route_name}
          </div>
        </div>
      ),
    },
    {
      key: "overall_otd_pct",
      header: "OTD %",
      align: "right",
      mono: true,
      sortable: true,
      sortValue: (r) => resolveRouteOtdPct(r) ?? -1,
      render: (r) => {
        const otd = resolveRouteOtdPct(r);
        return <StatusBadge label={formatPercent(otd, 1)} tone={otdTone(otd)} mono />;
      },
    },
    {
      key: "avg_delay_mins",
      header: "Delay",
      align: "right",
      mono: true,
      sortable: true,
      sortValue: (r) => toFiniteNumber(r.avg_delay_mins) ?? 0,
      render: (r) => (
        <span className="text-amber-300">{formatFixed(r.avg_delay_mins, 1)}m</span>
      ),
    },
    {
      key: "total_trips",
      header: "Trips",
      align: "right",
      mono: true,
      sortable: true,
      sortValue: (r) => toFiniteNumber(r.total_trips) ?? 0,
      render: (r) => formatIndianNumber(r.total_trips),
    },
    {
      key: "failed_trips",
      header: "Failed",
      align: "right",
      mono: true,
      sortable: true,
      sortValue: (r) => toFiniteNumber(r.failed_trips) ?? 0,
      render: (r) => (
        <span className="text-rose-400">{formatIndianNumber(r.failed_trips)}</span>
      ),
    },
  ];

  const zoneColumns: Array<DataTableColumn<ZoneFeatureProperties>> = [
    {
      key: "zone_code",
      header: "PostGIS Zone",
      sortable: true,
      render: (z) => (
        <div className="min-w-0">
          <div className="font-medium text-neutral-100">
            <span className="font-mono text-[#FFB15C]">{z.zone_code}</span>{" "}
            <span className="text-neutral-400 font-normal">· {z.hub_city}</span>
          </div>
          <div className="text-[11px] text-neutral-500 truncate max-w-[200px]">
            {z.zone_name}
          </div>
        </div>
      ),
    },
    {
      key: "otd_pct",
      header: "OTD %",
      align: "right",
      mono: true,
      sortable: true,
      sortValue: (z) => resolveZoneOtdPct(z) ?? -1,
      render: (z) => {
        const otd = resolveZoneOtdPct(z);
        return <StatusBadge label={formatPercent(otd, 1)} tone={otdTone(otd)} mono />;
      },
    },
    {
      key: "avg_delay_mins",
      header: "Delay",
      align: "right",
      mono: true,
      sortable: true,
      sortValue: (z) => toFiniteNumber(z.avg_delay_mins) ?? 0,
      render: (z) => (
        <span className="text-amber-300">{formatFixed(z.avg_delay_mins, 1)}m</span>
      ),
    },
    {
      key: "total_deliveries",
      header: "Orders",
      align: "right",
      mono: true,
      sortable: true,
      sortValue: (z) => resolveZoneDeliveries(z) ?? 0,
      render: (z) => formatIndianNumber(resolveZoneDeliveries(z)),
    },
    {
      key: "failed_deliveries",
      header: "Failed",
      align: "right",
      mono: true,
      sortable: true,
      sortValue: (z) => toFiniteNumber(z.failed_deliveries) ?? 0,
      render: (z) => (
        <span className="text-rose-400">
          {formatIndianNumber(z.failed_deliveries)}
        </span>
      ),
    },
  ];

  const vehicleColumns: Array<DataTableColumn<MaintenanceRiskRow>> = [
    {
      key: "registration_no",
      header: "Vehicle",
      sortable: true,
      render: (v) => (
        <div>
          <div className="font-mono font-semibold text-white">{v.registration_no}</div>
          <div className="text-[11px] text-neutral-500">
            {v.hub_city} · {v.vehicle_type}
          </div>
        </div>
      ),
    },
    {
      key: "risk_tier",
      header: "Risk",
      align: "center",
      sortable: true,
      render: (v) => (
        <StatusBadge
          label={v.risk_tier}
          tone={riskTierTone(v.risk_tier)}
          dot
        />
      ),
    },
    {
      key: "risk_probability",
      header: "30d Prob",
      align: "right",
      mono: true,
      sortable: true,
      sortValue: (v) => toFiniteNumber(v.risk_probability) ?? 0,
      render: (v) => {
        const prob = toFiniteNumber(v.risk_probability);
        return (
          <span className="text-rose-300 font-semibold">
            {prob !== null ? `${(prob * 100).toFixed(1)}%` : "—"}
          </span>
        );
      },
    },
    {
      key: "days_since_service",
      header: "Service Age",
      align: "right",
      mono: true,
      sortable: true,
      sortValue: (v) => toFiniteNumber(v.days_since_service) ?? 0,
      render: (v) => (
        <span className="text-neutral-300">
          {formatIndianNumber(v.days_since_service)}d
        </span>
      ),
    },
  ];

  const fuelColumns: Array<DataTableColumn<FuelAnomalyRow>> = [
    {
      key: "registration_no",
      header: "Vehicle",
      sortable: true,
      render: (f) => (
        <div>
          <div className="font-mono font-semibold text-white">{f.registration_no}</div>
          <div className="text-[11px] text-neutral-500">
            {f.hub_city} · {String(f.refuel_date).slice(0, 10)}
          </div>
        </div>
      ),
    },
    {
      key: "severity",
      header: "Severity",
      align: "center",
      sortable: true,
      render: (f) => (
        <StatusBadge
          label={f.severity}
          tone={riskTierTone(f.severity)}
          dot
        />
      ),
    },
    {
      key: "km_per_unit",
      header: "Actual / Exp",
      align: "right",
      mono: true,
      sortable: true,
      sortValue: (f) => toFiniteNumber(f.km_per_unit) ?? 0,
      render: (f) => (
        <span>
          <span className="text-rose-300">{formatFixed(f.km_per_unit, 1)}</span>
          <span className="text-neutral-500">
            {" "}
            / {formatFixed(f.expected_km_per_unit, 1)}
          </span>
        </span>
      ),
    },
    {
      key: "residual_zscore",
      header: "Z-Score",
      align: "right",
      mono: true,
      sortable: true,
      sortValue: (f) => toFiniteNumber(f.residual_zscore) ?? 0,
      render: (f) => (
        <span className="text-amber-300">{formatFixed(f.residual_zscore, 2)}σ</span>
      ),
    },
  ];

  const driverColumns: Array<DataTableColumn<DriverAnalyticsRow>> = [
    {
      key: "full_name",
      header: "Driver",
      sortable: true,
      render: (d) => (
        <div>
          <div className="font-medium text-neutral-100">
            {d.full_name}{" "}
            <span className="font-mono text-[11px] text-neutral-500">
              {d.employee_code}
            </span>
          </div>
          <div className="text-[11px] text-neutral-500">
            {d.hub_city} · {d.license_tier}
          </div>
        </div>
      ),
    },
    {
      key: "otd_pct",
      header: "OTD %",
      align: "right",
      mono: true,
      sortable: true,
      sortValue: (d) => toFiniteNumber(d.otd_pct) ?? 0,
      render: (d) => (
        <StatusBadge
          label={formatPercent(d.otd_pct, 1)}
          tone={otdTone(d.otd_pct)}
          mono
        />
      ),
    },
    {
      key: "avg_delay_mins",
      header: "Delay",
      align: "right",
      mono: true,
      sortable: true,
      sortValue: (d) => toFiniteNumber(d.avg_delay_mins) ?? 0,
      render: (d) => `${formatFixed(d.avg_delay_mins, 1)}m`,
    },
    {
      key: "total_deliveries",
      header: "Orders",
      align: "right",
      mono: true,
      sortable: true,
      sortValue: (d) => toFiniteNumber(d.total_deliveries) ?? 0,
      render: (d) => formatIndianNumber(d.total_deliveries),
    },
    {
      key: "safety_rating",
      header: "Safety",
      align: "right",
      mono: true,
      sortable: true,
      sortValue: (d) => toFiniteNumber(d.safety_rating) ?? 0,
      render: (d) => (
        <span className="text-amber-300">{formatFixed(d.safety_rating, 1)} ★</span>
      ),
    },
  ];

  return (
    <section
      aria-label="Operational Watchlists"
      className="grid grid-cols-1 xl:grid-cols-2 gap-5"
    >
      {/* Left: At-Risk Routes & Zones */}
      <div className="flex flex-col space-y-2.5 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-white">
              At-Risk Routes &amp; Zones
            </h2>
            <p className="text-xs text-neutral-400">
              {geoTab === "routes"
                ? `Showing lowest ${atRiskRoutes.length} of ${routes.length} corridors · Click row to inspect`
                : `Showing lowest ${atRiskZones.length} of ${zones.length} PostGIS zones`}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-lg border border-[#242424] bg-surface-inset p-0.5">
              <button
                type="button"
                onClick={() => setGeoTab("routes")}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F47716] ${
                  geoTab === "routes"
                    ? "bg-[#F47716]/15 text-[#FFB15C] ring-1 ring-inset ring-[#F47716]/40"
                    : "text-neutral-400 hover:text-neutral-200"
                }`}
              >
                Routes ({routes.length})
              </button>
              <button
                type="button"
                onClick={() => setGeoTab("zones")}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F47716] ${
                  geoTab === "zones"
                    ? "bg-[#F47716]/15 text-[#FFB15C] ring-1 ring-inset ring-[#F47716]/40"
                    : "text-neutral-400 hover:text-neutral-200"
                }`}
              >
                Zones ({zones.length})
              </button>
            </div>
            <Link
              href="/routes"
              className="inline-flex items-center gap-1 text-xs font-medium text-[#FF8A24] hover:text-[#FFB15C] transition"
            >
              <MapPin className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Map</span>
              <ArrowUpRight className="w-3 h-3" />
            </Link>
          </div>
        </div>

        {geoTab === "routes" ? (
          <DataTable
            data={atRiskRoutes}
            columns={routeColumns}
            getRowKey={(r) => r.route_id}
            loading={loading}
            onRowClick={(r) => onSelectRoute(r.route_id)}
            emptyTitle="No corridors in active scope"
            emptyDescription="Adjust hub or time period to view route performance."
            skeletonRows={6}
          />
        ) : (
          <DataTable
            data={atRiskZones}
            columns={zoneColumns}
            getRowKey={(z) => z.zone_id}
            loading={loading}
            emptyTitle="No PostGIS zones in active scope"
            emptyDescription="Adjust hub or time period to view zone SLA performance."
            skeletonRows={6}
          />
        )}
      </div>

      {/* Right: Fleet & Driver Watchlist */}
      <div className="flex flex-col space-y-2.5 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-white">
              Fleet &amp; Driver Watchlist
            </h2>
            <p className="text-xs text-neutral-400">
              {fleetTab === "vehicles"
                ? `Showing top ${displayedVehicles.length} of ${priorityVehicles.length} elevated-risk (${highRiskTotal} HIGH + ${mediumRiskTotal} MED) · ${maintenanceRisk.length} vehicles scored`
                : fleetTab === "fuel"
                  ? `Showing ${displayedFuelAnomalies.length} of ${fuelAnomalies?.total_flagged_count ?? 0} total flagged fuel anomalies`
                  : `Showing ${displayedDrivers.length} ${driverMode === "top" ? "top" : "underperforming"} of ${driverAnalytics?.total_drivers ?? 0} active drivers`}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-lg border border-[#242424] bg-surface-inset p-0.5">
              <button
                type="button"
                onClick={() => setFleetTab("vehicles")}
                title={`${highRiskTotal} HIGH + ${mediumRiskTotal} MEDIUM elevated-risk out of ${maintenanceRisk.length} scored vehicles`}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F47716] ${
                  fleetTab === "vehicles"
                    ? "bg-[#F47716]/15 text-[#FFB15C] ring-1 ring-inset ring-[#F47716]/40"
                    : "text-neutral-400 hover:text-neutral-200"
                }`}
              >
                <Wrench className="w-3 h-3" />
                <span>Risk ({priorityVehicles.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setFleetTab("fuel")}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F47716] ${
                  fleetTab === "fuel"
                    ? "bg-[#F47716]/15 text-[#FFB15C] ring-1 ring-inset ring-[#F47716]/40"
                    : "text-neutral-400 hover:text-neutral-200"
                }`}
              >
                <Flame className="w-3 h-3" />
                <span>Fuel ({fuelAnomalies?.total_flagged_count ?? 0})</span>
              </button>
              <button
                type="button"
                onClick={() => setFleetTab("drivers")}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F47716] ${
                  fleetTab === "drivers"
                    ? "bg-[#F47716]/15 text-[#FFB15C] ring-1 ring-inset ring-[#F47716]/40"
                    : "text-neutral-400 hover:text-neutral-200"
                }`}
              >
                <Users className="w-3 h-3" />
                <span>Drivers</span>
              </button>
            </div>
          </div>
        </div>

        {fleetTab === "vehicles" && (
          <DataTable
            data={displayedVehicles}
            columns={vehicleColumns}
            getRowKey={(v) => v.risk_id}
            loading={loading}
            onRowClick={(v) => onSelectVehicle(v.vehicle_id)}
            emptyTitle="No elevated-risk vehicles"
            emptyDescription="All scored vehicles are currently in the LOW 30-day breakdown risk tier."
            skeletonRows={6}
          />
        )}

        {fleetTab === "fuel" && (
          <DataTable
            data={displayedFuelAnomalies}
            columns={fuelColumns}
            getRowKey={(f) => f.anomaly_id}
            loading={loading}
            onRowClick={(f) => onSelectVehicle(f.vehicle_id)}
            emptyTitle="No fuel anomalies flagged"
            emptyDescription="Isolation Forest detected no abnormal fuel efficiency events in this hub."
            skeletonRows={6}
          />
        )}

        {fleetTab === "drivers" && (
          <DataTable
            data={displayedDrivers}
            columns={driverColumns}
            getRowKey={(d) => d.driver_id}
            loading={loading}
            onRowClick={(d) => onSelectDriver(d.driver_id)}
            toolbarRight={
              <div
                className="inline-flex rounded-lg border border-[#242424] bg-surface-canvas p-0.5"
                role="group"
                aria-label="Driver cohort toggle"
              >
                <button
                  type="button"
                  onClick={() => setDriverMode("underperformers")}
                  className={`px-2 py-1 rounded text-[11px] font-medium transition ${
                    driverMode === "underperformers"
                      ? "bg-[#F47716]/18 text-[#FFB15C] ring-1 ring-inset ring-[#F47716]/35"
                      : "text-neutral-400 hover:text-neutral-200"
                  }`}
                >
                  Needs Attention
                </button>
                <button
                  type="button"
                  onClick={() => setDriverMode("top")}
                  className={`px-2 py-1 rounded text-[11px] font-medium transition ${
                    driverMode === "top"
                      ? "bg-[#10B981]/15 text-emerald-300 ring-1 ring-inset ring-[#10B981]/30"
                      : "text-neutral-400 hover:text-neutral-200"
                  }`}
                >
                  Top Performers
                </button>
              </div>
            }
            emptyTitle="No driver records available"
            emptyDescription="Adjust hub or period filter to view driver cohorts."
            skeletonRows={6}
          />
        )}
      </div>
    </section>
  );
}
