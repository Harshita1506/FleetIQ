"use client";

import React from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Fuel,
  IndianRupee,
  Package,
  Truck,
} from "lucide-react";
import { KpiCard } from "@/components/ui/KpiCard";
import { SkeletonCard } from "@/components/ui/SkeletonCard";
import {
  formatCompactINR,
  formatFixed,
  formatIndianNumber,
  formatPercent,
  toFiniteNumber,
} from "@/lib/api";
import {
  computeDailyUtilizationMetrics,
  CustomerAnalyticsResponse,
  DailyKpiRow,
  FinancialSummaryResponse,
  FuelAnomaliesResponse,
  MaintenanceRiskRow,
  otdTone,
  OverviewResponse,
} from "@/lib/commandCentre";
import type { StatusTone } from "@/components/ui/StatusBadge";

interface ExecutiveKpiGridProps {
  overview: OverviewResponse | null;
  dailyKpis: DailyKpiRow[];
  maintenanceRisk: MaintenanceRiskRow[];
  fuelAnomalies: FuelAnomaliesResponse | null;
  customerAnalytics: CustomerAnalyticsResponse | null;
  financialSummary: FinancialSummaryResponse | null;
  canViewFinancials: boolean;
  loading: boolean;
  onInspectDelayedOrders: () => void;
}

export function ExecutiveKpiGrid({
  overview,
  dailyKpis,
  maintenanceRisk,
  fuelAnomalies,
  customerAnalytics,
  financialSummary,
  canViewFinancials,
  loading,
  onInspectDelayedOrders,
}: ExecutiveKpiGridProps) {
  const router = useRouter();

  if (loading && !overview) {
    return (
      <section aria-label="Executive KPIs">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3.5">
          {Array.from({ length: 6 }).map((_, i) => (
            <SkeletonCard key={i} lines={2} />
          ))}
        </div>
      </section>
    );
  }

  if (!overview) return null;

  const { kpis, latest_vs_prior: latestVsPrior } = overview;

  // KPI 1: Deliveries & Success Rate
  const totalDeliveries = toFiniteNumber(kpis.total_deliveries);
  const completedDeliveries = toFiniteNumber(kpis.completed_deliveries);
  const failedDeliveries = toFiniteNumber(kpis.failed_deliveries);
  const successRate =
    toFiniteNumber(kpis.delivery_success_rate_pct) ??
    (totalDeliveries && completedDeliveries !== null
      ? (completedDeliveries / totalDeliveries) * 100
      : null);
  const successTone: StatusTone =
    successRate === null
      ? "slate"
      : successRate >= 94
        ? "emerald"
        : successRate >= 90
          ? "amber"
          : "rose";

  // KPI 2: On-Time Delivery
  const latest = latestVsPrior[0];
  const prior = latestVsPrior[1];
  const periodOtd = toFiniteNumber(kpis.overall_otd_pct);
  const latestOtd = toFiniteNumber(latest?.otd_pct);
  const priorOtd = toFiniteNumber(prior?.otd_pct);
  const momDelta = toFiniteNumber(latest?.mom_otd_delta_pp);
  const primaryOtd = periodOtd ?? latestOtd;
  const momTone: StatusTone =
    momDelta === null ? "slate" : momDelta >= 0 ? "emerald" : momDelta <= -4 ? "rose" : "amber";

  // KPI 3: Delayed & Failed Orders
  const delayedCount = toFiniteNumber(kpis.delayed_deliveries);
  const avgDelayMins = toFiniteNumber(kpis.avg_delay_mins);
  const slaBreachCount = customerAnalytics?.sla_breach_watchlist?.length ?? null;
  const delayTone: StatusTone =
    avgDelayMins === null
      ? "slate"
      : avgDelayMins <= 12
        ? "emerald"
        : avgDelayMins <= 18
          ? "amber"
          : "rose";

  // KPI 4: Fleet Utilisation (strictly from analytics.fact_daily_fleet_kpis)
  const dailyUtil = computeDailyUtilizationMetrics(dailyKpis);
  const utilizationPct =
    dailyUtil.avgUtilizationPct ?? toFiniteNumber(kpis.fleet_utilization_pct);
  const avgDailyVehicles =
    dailyUtil.avgActiveVehicles ?? toFiniteNumber(kpis.avg_daily_active_vehicles);
  const totalFleetSize =
    dailyUtil.fleetSize ?? toFiniteNumber(kpis.total_fleet_vehicles);
  const activeDrivers = toFiniteNumber(kpis.active_drivers);
  const utilTone: StatusTone =
    utilizationPct === null
      ? "slate"
      : utilizationPct >= 65
        ? "emerald"
        : utilizationPct >= 50
          ? "amber"
          : "rose";
  const utilDeltaTone: StatusTone =
    dailyUtil.deltaPp === null
      ? "slate"
      : dailyUtil.deltaPp >= 0
        ? "emerald"
        : dailyUtil.deltaPp <= -5
          ? "rose"
          : "amber";

  // KPI 5: Fuel & Operational Spend (strict RBAC split)
  const fuelSpendInr = toFiniteNumber(kpis.fuel_spend_inr);
  const avgFuelPerKm = toFiniteNumber(kpis.avg_fuel_cost_per_km_inr);
  const routeEffPct = toFiniteNumber(kpis.avg_route_efficiency_pct);

  const reconciledOpEx =
    canViewFinancials && financialSummary?.hub_pnl?.length
      ? financialSummary.hub_pnl.reduce((sum, h) => {
          const precomputed = toFiniteNumber(h.total_operating_cost_inr);
          if (precomputed !== null) return sum + precomputed;
          const fixed = toFiniteNumber(h.fixed_operating_cost_inr) ?? 0;
          const direct = toFiniteNumber(h.direct_cost_inr) ?? 0;
          const maint = toFiniteNumber(h.maintenance_spend_inr) ?? 0;
          const pen = toFiniteNumber(h.penalty_cost_inr) ?? 0;
          return sum + fixed + direct + maint + pen;
        }, 0)
      : null;

  const totalRevenue =
    canViewFinancials && financialSummary?.hub_pnl?.length
      ? financialSummary.hub_pnl.reduce(
          (sum, h) => sum + (toFiniteNumber(h.revenue_inr) ?? 0),
          0
        )
      : null;

  // KPI 6: Predictive Fleet Risk (reconciled with /api/fleet/overview & /api/ml/maintenance-risk)
  const highRiskFromApi = toFiniteNumber(kpis.high_risk_vehicles_count);
  const mediumRiskFromApi = toFiniteNumber(kpis.medium_risk_vehicles_count);
  const elevatedRiskFromApi = toFiniteNumber(kpis.elevated_risk_vehicles_count);
  const scoredFromApi = toFiniteNumber(kpis.scored_vehicles_count);

  const highRiskFromList = maintenanceRisk.filter(
    (m) => (m.risk_tier || "").toUpperCase() === "HIGH"
  ).length;
  const mediumRiskFromList = maintenanceRisk.filter(
    (m) => (m.risk_tier || "").toUpperCase() === "MEDIUM"
  ).length;

  const highRiskCount = highRiskFromApi ?? highRiskFromList;
  const mediumRiskCount = mediumRiskFromApi ?? mediumRiskFromList;
  const elevatedRiskCount = elevatedRiskFromApi ?? highRiskCount + mediumRiskCount;
  const scoredVehiclesCount =
    scoredFromApi ?? (maintenanceRisk.length > 0 ? maintenanceRisk.length : totalFleetSize);
  const criticalFuelCount = toFiniteNumber(kpis.critical_fuel_anomalies_count) ?? 0;
  const totalFuelFlags = fuelAnomalies?.total_flagged_count ?? null;
  const riskAccent: StatusTone =
    highRiskCount >= 5 || criticalFuelCount >= 10
      ? "rose"
      : highRiskCount > 0 || criticalFuelCount > 0
        ? "amber"
        : "emerald";

  return (
    <section aria-label="Executive KPIs">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3.5">
        {/* KPI 1: Deliveries & Success Rate */}
        <KpiCard
          label="Deliveries"
          value={formatIndianNumber(totalDeliveries)}
          accent={successTone}
          icon={<Package className="w-4 h-4 text-[#F47716]" />}
          delta={
            successRate !== null
              ? { label: `${formatPercent(successRate, 1)} OK`, tone: successTone }
              : undefined
          }
          subtitle={
            <span className="flex flex-wrap items-center gap-x-1.5 font-mono tabular-nums text-[11px]">
              <span className="text-neutral-300">{formatIndianNumber(completedDeliveries)} done</span>
              <span className="text-neutral-600">·</span>
              <span className="text-rose-400">{formatIndianNumber(failedDeliveries)} failed</span>
            </span>
          }
        />

        {/* KPI 2: On-Time Delivery */}
        <KpiCard
          label="On-Time Delivery"
          value={formatPercent(primaryOtd, 2)}
          accent={otdTone(primaryOtd)}
          icon={<CheckCircle2 className="w-4 h-4 text-[#10B981]" />}
          delta={
            momDelta !== null
              ? {
                  label: `${momDelta >= 0 ? "+" : ""}${formatFixed(momDelta, 2)} pp`,
                  tone: momTone,
                }
              : undefined
          }
          subtitle={
            <span className="font-mono tabular-nums text-[11px] text-neutral-400">
              {latest?.year_month ? `${latest.year_month}: ${formatPercent(latestOtd, 1)}` : "Latest: —"}
              {priorOtd !== null ? ` · Prev: ${formatPercent(priorOtd, 1)}` : ""}
            </span>
          }
        />

        {/* KPI 3: Delayed & Failed Orders (opens real Delayed Orders drawer) */}
        <KpiCard
          label="Delayed & Failed"
          value={formatIndianNumber(delayedCount)}
          accent={delayTone}
          icon={<Clock className="w-4 h-4 text-[#F59E0B]" />}
          delta={
            failedDeliveries !== null
              ? {
                  label: `${formatIndianNumber(failedDeliveries)} failed`,
                  tone: failedDeliveries > 0 ? "rose" : "emerald",
                }
              : undefined
          }
          onClick={onInspectDelayedOrders}
          subtitle={
            <span className="font-mono tabular-nums text-[11px] text-neutral-400">
              Avg {formatFixed(avgDelayMins, 1)}m
              {slaBreachCount !== null ? ` · ${slaBreachCount} SLA risk accts` : ""}
              <span className="text-[#FF8A24] font-medium ml-1">Inspect →</span>
            </span>
          }
        />

        {/* KPI 4: Fleet Utilisation (analytics.fact_daily_fleet_kpis) */}
        <KpiCard
          label="Fleet Utilisation"
          value={formatPercent(utilizationPct, 1)}
          accent={utilTone}
          icon={<Truck className="w-4 h-4 text-[#F47716]" />}
          delta={
            dailyUtil.deltaPp !== null
              ? {
                  label: `${dailyUtil.deltaPp >= 0 ? "+" : ""}${formatFixed(dailyUtil.deltaPp, 1)} pp`,
                  tone: utilDeltaTone,
                }
              : undefined
          }
          subtitle={
            <span className="font-mono tabular-nums text-[11px] text-neutral-400">
              {avgDailyVehicles !== null ? formatFixed(avgDailyVehicles, 1) : "—"}
              {totalFleetSize !== null ? `/${formatIndianNumber(totalFleetSize)}` : ""} veh/day ·{" "}
              {formatIndianNumber(activeDrivers)} drv
            </span>
          }
        />

        {/* KPI 5: Fuel & Operational Spend (RBAC-strict) */}
        {canViewFinancials ? (
          <KpiCard
            label="Fuel & OpEx"
            value={formatCompactINR(fuelSpendInr)}
            accent="orange"
            icon={<IndianRupee className="w-4 h-4 text-[#F47716]" />}
            delta={
              avgFuelPerKm !== null
                ? { label: `₹${formatFixed(avgFuelPerKm, 2)}/km`, tone: "orange" }
                : undefined
            }
            onClick={() => router.push("/financials")}
            subtitle={
              <span className="font-mono tabular-nums text-[11px] text-neutral-400">
                {reconciledOpEx !== null
                  ? `OpEx ${formatCompactINR(reconciledOpEx)}`
                  : "Reconciled P&L"}
                {totalRevenue !== null ? ` · Rev ${formatCompactINR(totalRevenue)}` : ""}
              </span>
            }
          />
        ) : (
          <KpiCard
            label="Fuel Efficiency"
            value={avgFuelPerKm !== null ? `₹${formatFixed(avgFuelPerKm, 2)}/km` : "—"}
            accent="orange"
            icon={<Fuel className="w-4 h-4 text-[#F47716]" />}
            delta={
              routeEffPct !== null
                ? { label: `${formatPercent(routeEffPct, 1)} eff`, tone: "emerald" }
                : undefined
            }
            onClick={() => router.push("/vehicles")}
            subtitle={
              <span className="font-mono tabular-nums text-[11px] text-neutral-400">
                Fuel spend {formatCompactINR(fuelSpendInr)} · Ops metrics
              </span>
            }
          />
        )}

        {/* KPI 6: Predictive Fleet Risk */}
        <KpiCard
          label="Predictive Risk"
          value={formatIndianNumber(highRiskCount)}
          accent={riskAccent}
          icon={<AlertTriangle className="w-4 h-4 text-[#F43F5E]" />}
          delta={{
            label: `${formatIndianNumber(criticalFuelCount)} crit fuel`,
            tone: criticalFuelCount > 0 ? "rose" : "emerald",
          }}
          onClick={() => router.push("/vehicles")}
          subtitle={
            <div
              className="font-mono tabular-nums text-[11px] leading-snug space-y-0.5"
              title={`${formatIndianNumber(highRiskCount)} highest-risk (HIGH) and ${formatIndianNumber(mediumRiskCount)} medium-risk (${formatIndianNumber(elevatedRiskCount)} elevated total) out of ${formatIndianNumber(scoredVehiclesCount)} scored vehicles${totalFuelFlags !== null ? `; ${formatIndianNumber(criticalFuelCount)} critical of ${formatIndianNumber(totalFuelFlags)} flagged fuel anomalies` : ""}`}
            >
              <div className="text-neutral-300">
                HIGH tier · {formatIndianNumber(elevatedRiskCount)} elevated
              </div>
              <div className="text-neutral-400">
                {formatIndianNumber(mediumRiskCount)} med · {formatIndianNumber(scoredVehiclesCount)} scored
              </div>
            </div>
          }
        />
      </div>
    </section>
  );
}
