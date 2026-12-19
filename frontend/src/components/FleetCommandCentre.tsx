"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AlertCircle, Bot, RefreshCw, RotateCcw } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { apiFetch } from "@/lib/api";
import { StatusBadge } from "@/components/ui/StatusBadge";
import {
  buildQueryString,
  CustomerAnalyticsResponse,
  DailyKpiRow,
  DailyKpisResponse,
  DriverAnalyticsResponse,
  FinancialSummaryResponse,
  FuelAnomaliesResponse,
  getPeriodLabel,
  HubBreakdownRow,
  MaintenanceRiskResponse,
  MaintenanceRiskRow,
  MonthlyTrendRow,
  MonthlyTrendsResponse,
  OverviewResponse,
  RoutePerformanceResponse,
  RoutePerformanceRow,
  ZoneFeatureProperties,
  ZonesGeoJsonResponse,
} from "@/lib/commandCentre";
import { ExecutiveKpiGrid } from "./command-centre/ExecutiveKpiGrid";
import { OperationalAlertsPanel } from "./command-centre/OperationalAlertsPanel";
import { DeliveryPerformanceChart } from "./command-centre/DeliveryPerformanceChart";
import { IndiaHubMatrix } from "./command-centre/IndiaHubMatrix";
import { OperationalWatchlists } from "./command-centre/OperationalWatchlists";
import {
  CommandCentreDrawer,
  DrawerSelection,
} from "./command-centre/CommandCentreDrawer";

export function FleetCommandCentre() {
  const {
    hubFilter,
    setHubFilter,
    periodFilter,
    isHubScoped,
    canViewFinancials,
    isAdmin,
  } = useAuth();

  // Optional month drill-down clicked directly on the Delivery Performance chart (YYYY-MM)
  const [focusedMonth, setFocusedMonth] = useState<string | null>(null);
  const [drawerSelection, setDrawerSelection] = useState<DrawerSelection>(null);

  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [networkHubs, setNetworkHubs] = useState<HubBreakdownRow[]>([]);
  const [dailyKpis, setDailyKpis] = useState<DailyKpiRow[]>([]);
  const [monthlyTrends, setMonthlyTrends] = useState<MonthlyTrendRow[]>([]);
  const [routes, setRoutes] = useState<RoutePerformanceRow[]>([]);
  const [zones, setZones] = useState<ZoneFeatureProperties[]>([]);
  const [maintenanceRisk, setMaintenanceRisk] = useState<MaintenanceRiskRow[]>([]);
  const [fuelAnomalies, setFuelAnomalies] = useState<FuelAnomaliesResponse | null>(null);
  const [driverAnalytics, setDriverAnalytics] = useState<DriverAnalyticsResponse | null>(null);
  const [customerAnalytics, setCustomerAnalytics] =
    useState<CustomerAnalyticsResponse | null>(null);
  const [financialSummary, setFinancialSummary] =
    useState<FinancialSummaryResponse | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  // Changing the global Period selector resets any chart-clicked YYYY-MM override
  useEffect(() => {
    setFocusedMonth(null);
  }, [periodFilter]);

  const activePeriod = focusedMonth || periodFilter;

  const loadCommandCentre = useCallback(async () => {
    setLoading(true);
    setError(null);

    const scopedQs = buildQueryString({
      hub_city: hubFilter || undefined,
      period: activePeriod,
    });
    const hubOnlyQs = buildQueryString({
      hub_city: hubFilter || undefined,
    });
    const fuelAnomQs = buildQueryString({
      hub_city: hubFilter || undefined,
      limit: 25,
    });
    const trendsQs = buildQueryString({
      hub_city: hubFilter || undefined,
      // Keep multi-month trend context when a single month is focused from the chart
      period: focusedMonth ? periodFilter : activePeriod,
    });

    try {
      const coreRequests = [
        apiFetch<OverviewResponse>(`/api/fleet/overview${scopedQs}`),
        apiFetch<DailyKpisResponse>(`/api/fleet/daily-kpis${scopedQs}`),
        apiFetch<MonthlyTrendsResponse>(`/api/fleet/monthly-trends${trendsQs}`),
        apiFetch<RoutePerformanceResponse>(`/api/routes/performance${scopedQs}`),
        apiFetch<ZonesGeoJsonResponse>(`/api/routes/zones-geojson${scopedQs}`),
        apiFetch<MaintenanceRiskResponse>(`/api/ml/maintenance-risk${hubOnlyQs}`),
        apiFetch<FuelAnomaliesResponse>(`/api/ml/fuel-anomalies${fuelAnomQs}`),
        apiFetch<DriverAnalyticsResponse>(`/api/drivers/analytics${scopedQs}`),
        apiFetch<CustomerAnalyticsResponse>(`/api/customers/analytics${scopedQs}`),
      ] as const;

      const [
        ovRes,
        dailyRes,
        trendsRes,
        routesRes,
        zonesRes,
        riskRes,
        fuelRes,
        driversRes,
        customersRes,
        finRes,
        allHubsOverview,
      ] = await Promise.all([
        ...coreRequests,
        canViewFinancials
          ? apiFetch<FinancialSummaryResponse>(`/api/financials/summary${scopedQs}`)
          : Promise.resolve(null),
        isAdmin && hubFilter
          ? apiFetch<OverviewResponse>(
              `/api/fleet/overview${buildQueryString({ period: activePeriod })}`
            )
          : Promise.resolve(null),
      ]);

      setOverview(ovRes);
      setNetworkHubs(allHubsOverview ? allHubsOverview.hub_breakdown : ovRes.hub_breakdown);
      setDailyKpis(dailyRes.daily_kpis || []);
      setMonthlyTrends(trendsRes.trends || []);
      setRoutes(routesRes.routes || []);
      setZones((zonesRes.features || []).map((f) => f.properties));
      setMaintenanceRisk(riskRes.predictions || []);
      setFuelAnomalies(fuelRes);
      setDriverAnalytics(driversRes);
      setCustomerAnalytics(customersRes);
      setFinancialSummary(canViewFinancials ? finRes : null);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to load Fleet Command Centre telemetry"
      );
    } finally {
      setLoading(false);
    }
  }, [hubFilter, activePeriod, focusedMonth, periodFilter, canViewFinancials, isAdmin]);

  useEffect(() => {
    let active = true;
    if (active) {
      void loadCommandCentre();
    }
    return () => {
      active = false;
    };
  }, [loadCommandCentre, refreshTick]);

  const copilotHeaderQuery = useMemo(() => {
    const scope = hubFilter ? `in ${hubFilter}` : "across India hubs";
    return `Summarize fleet performance, OTD drivers, and high-risk vehicles ${scope} for ${getPeriodLabel(activePeriod)}.`;
  }, [hubFilter, activePeriod]);

  return (
    <div className="space-y-5 max-w-[1600px] mx-auto">
      {/* Command Centre Header Bar */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl lg:text-2xl font-bold text-white tracking-tight">
              Fleet Operations Command Centre
            </h1>
            <StatusBadge
              label={hubFilter ? `${hubFilter} Hub` : "All India · 6 Hubs"}
              tone="orange"
              dot
            />
            <StatusBadge
              label={getPeriodLabel(activePeriod)}
              tone="slate"
              mono
            />
            {focusedMonth && (
              <button
                type="button"
                onClick={() => setFocusedMonth(null)}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-[#F47716]/45 bg-[#F47716]/15 text-[11px] font-medium text-[#FFB15C] hover:bg-[#F47716]/25 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F47716]"
              >
                <RotateCcw className="w-3 h-3" />
                Clear month focus
              </button>
            )}
          </div>
          <p className="text-xs text-neutral-400 mt-1">
            Fleet-wide SLA compliance, daily utilisation, corridor risk and predictive fleet intelligence.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setRefreshTick((t) => t + 1)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#242424] bg-surface-panel hover:bg-surface-elevated hover:border-neutral-700 text-xs font-medium text-neutral-300 hover:text-white transition disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F47716]"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </button>
          <Link
            href={`/copilot?q=${encodeURIComponent(copilotHeaderQuery)}`}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#F47716] hover:bg-[#FF8A24] text-xs font-semibold text-black shadow-[0_0_20px_rgba(244,119,22,0.28)] hover:shadow-[0_0_24px_rgba(255,138,36,0.4)] transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF8A24]"
          >
            <Bot className="w-4 h-4" />
            <span>Ask AI Copilot</span>
          </Link>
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
            <span>Failed to load Command Centre data: {error}</span>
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

      {/* Row 1: Six Executive KPI Cards */}
      <ExecutiveKpiGrid
        overview={overview}
        dailyKpis={dailyKpis}
        maintenanceRisk={maintenanceRisk}
        fuelAnomalies={fuelAnomalies}
        customerAnalytics={customerAnalytics}
        financialSummary={canViewFinancials ? financialSummary : null}
        canViewFinancials={canViewFinancials}
        loading={loading}
        onInspectDelayedOrders={() => setDrawerSelection({ type: "delayed_orders" })}
      />

      {/* Row 2: Operational Alerts */}
      <OperationalAlertsPanel
        backendAlerts={overview?.alerts ?? []}
        routes={routes}
        zones={zones}
        hubFilter={hubFilter}
        loading={loading}
        onInspectDelayedOrders={() => setDrawerSelection({ type: "delayed_orders" })}
      />

      {/* Row 3: Delivery Performance Chart + 6-Hub India Performance Matrix */}
      <section
        aria-label="Core Fleet Analytics"
        className="grid grid-cols-1 xl:grid-cols-12 gap-5"
      >
        <div className="xl:col-span-7 min-w-0">
          <DeliveryPerformanceChart
            monthlyTrends={monthlyTrends}
            dailyKpis={dailyKpis}
            activePeriod={activePeriod}
            focusedMonth={focusedMonth}
            loading={loading}
            onSelectMonth={(ym) => setFocusedMonth(ym)}
            onClearFocusedMonth={() => setFocusedMonth(null)}
          />
        </div>
        <div className="xl:col-span-5 min-w-0">
          <IndiaHubMatrix
            hubs={networkHubs}
            activeHubFilter={hubFilter}
            isHubScoped={isHubScoped}
            loading={loading}
            onSelectHub={(hub) => {
              if (!isHubScoped) setHubFilter(hub);
            }}
          />
        </div>
      </section>

      {/* Row 4: At-Risk Routes & Zones + Fleet & Driver Watchlist */}
      <OperationalWatchlists
        routes={routes}
        zones={zones}
        maintenanceRisk={maintenanceRisk}
        fuelAnomalies={fuelAnomalies}
        driverAnalytics={driverAnalytics}
        loading={loading}
        onSelectRoute={(routeId) => setDrawerSelection({ type: "route", routeId })}
        onSelectVehicle={(vehicleId) => setDrawerSelection({ type: "vehicle", vehicleId })}
        onSelectDriver={(driverId) => setDrawerSelection({ type: "driver", driverId })}
      />

      {/* Contextual Drill-Down Drawer */}
      <CommandCentreDrawer
        selection={drawerSelection}
        hubFilter={hubFilter}
        activePeriod={activePeriod}
        canViewFinancials={canViewFinancials}
        onClose={() => setDrawerSelection(null)}
      />
    </div>
  );
}
