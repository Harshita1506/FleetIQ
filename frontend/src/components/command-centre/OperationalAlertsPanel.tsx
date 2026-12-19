"use client";

import React, { useMemo } from "react";
import Link from "next/link";
import {
  AlertOctagon,
  AlertTriangle,
  ArrowRight,
  Bot,
  CheckCircle2,
  ShieldCheck,
} from "lucide-react";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { formatFixed, formatIndianNumber, formatPercent, toFiniteNumber } from "@/lib/api";
import {
  FleetAlert,
  resolveRouteOtdPct,
  resolveZoneDeliveries,
  resolveZoneOtdPct,
  RoutePerformanceRow,
  ZoneFeatureProperties,
} from "@/lib/commandCentre";

interface OperationalAlertsPanelProps {
  backendAlerts: FleetAlert[];
  routes: RoutePerformanceRow[];
  zones: ZoneFeatureProperties[];
  hubFilter: string;
  loading: boolean;
  onInspectDelayedOrders: () => void;
}

interface ResolvedAlert {
  id: string;
  severity: "critical" | "warning";
  categoryLabel: string;
  title: string;
  message: string;
  metricBadge: string;
  copilotPrompt: string;
  actionLabel: string;
  actionHref?: string;
  onAction?: () => void;
}

export function OperationalAlertsPanel({
  backendAlerts,
  routes,
  zones,
  hubFilter,
  loading,
  onInspectDelayedOrders,
}: OperationalAlertsPanelProps) {
  const alerts = useMemo<ResolvedAlert[]>(() => {
    const scopeText = hubFilter ? `in ${hubFilter}` : "across India hubs";
    const items: ResolvedAlert[] = [];

    for (const a of backendAlerts) {
      const severity: "critical" | "warning" =
        a.severity === "critical" ? "critical" : "warning";
      const metricNum = toFiniteNumber(a.metric_value);

      if (a.id === "mom_otd_decline") {
        items.push({
          id: a.id,
          severity,
          categoryLabel: "SLA Decline",
          title: a.title,
          message: a.message,
          metricBadge:
            metricNum !== null ? `${formatFixed(metricNum, 2)} pp` : "MoM Drop",
          copilotPrompt: `Why did on-time delivery performance decline ${scopeText} this month?`,
          actionLabel: "Inspect Delayed Orders",
          onAction: onInspectDelayedOrders,
        });
      } else if (a.id === "high_risk_vehicles") {
        items.push({
          id: a.id,
          severity,
          categoryLabel: "Maintenance ML",
          title: a.title,
          message: a.message,
          metricBadge:
            metricNum !== null ? `${formatIndianNumber(metricNum)} vehicles` : "HIGH",
          copilotPrompt: `Which vehicles ${scopeText} have the highest 30-day breakdown risk and why?`,
          actionLabel: "View Vehicles",
          actionHref: "/vehicles",
        });
      } else if (a.id === "critical_fuel_anomalies") {
        items.push({
          id: a.id,
          severity,
          categoryLabel: "Fuel Anomaly",
          title: a.title,
          message: a.message,
          metricBadge:
            metricNum !== null ? `${formatIndianNumber(metricNum)} critical` : "Anomaly",
          copilotPrompt: `Investigate critical fuel consumption anomalies ${scopeText}.`,
          actionLabel: "Review Fuel ML",
          actionHref: "/vehicles",
        });
      } else if (a.id === "lowest_hub_otd") {
        items.push({
          id: a.id,
          severity,
          categoryLabel: "Hub Variance",
          title: a.title,
          message: a.message,
          metricBadge:
            metricNum !== null ? `${formatPercent(metricNum, 1)} OTD` : "Trailing",
          copilotPrompt: `Why is ${a.hub_city || "the lowest-performing hub"} trailing on on-time delivery?`,
          actionLabel: "Inspect Corridors",
          actionHref: "/routes",
        });
      } else {
        items.push({
          id: a.id,
          severity,
          categoryLabel: a.category.replace("_", " "),
          title: a.title,
          message: a.message,
          metricBadge: metricNum !== null ? formatFixed(metricNum, 1) : "Alert",
          copilotPrompt: `Investigate operational alert: ${a.title} ${scopeText}.`,
          actionLabel: "View Routes",
          actionHref: "/routes",
        });
      }
    }

    // Add real threshold alert for worst-performing PostGIS zone if below 82% OTD
    const worstZone = [...zones]
      .filter((z) => resolveZoneOtdPct(z) !== null && (resolveZoneDeliveries(z) ?? 0) > 0)
      .sort((a, b) => (resolveZoneOtdPct(a) ?? 100) - (resolveZoneOtdPct(b) ?? 100))[0];

    const worstZoneOtd = resolveZoneOtdPct(worstZone);
    if (worstZone && worstZoneOtd !== null && worstZoneOtd < 82) {
      items.push({
        id: `zone_sla_${worstZone.zone_code}`,
        severity: worstZoneOtd < 75 ? "critical" : "warning",
        categoryLabel: "Zone Bottleneck",
        title: `Zone ${worstZone.zone_code} (${worstZone.zone_name}) at ${formatPercent(worstZoneOtd, 1)} OTD`,
        message: `${formatIndianNumber(worstZone.delayed_deliveries)} delayed orders with ${formatFixed(worstZone.avg_delay_mins, 1)} min average delay in ${worstZone.hub_city}.`,
        metricBadge: `${formatFixed(worstZone.avg_delay_mins, 1)}m delay`,
        copilotPrompt: `Which delivery bottlenecks are causing delays in zone ${worstZone.zone_code} (${worstZone.zone_name}, ${worstZone.hub_city})?`,
        actionLabel: "Open Route Map",
        actionHref: "/routes",
      });
    }

    // Add real threshold alert for severely congested corridor if avg_delay_mins >= 22
    const worstRoute = [...routes]
      .filter((r) => toFiniteNumber(r.avg_delay_mins) !== null && (toFiniteNumber(r.total_trips) ?? 0) > 0)
      .sort((a, b) => (toFiniteNumber(b.avg_delay_mins) ?? 0) - (toFiniteNumber(a.avg_delay_mins) ?? 0))[0];

    const worstRouteDelay = worstRoute ? toFiniteNumber(worstRoute.avg_delay_mins) : null;
    const worstRouteOtd = resolveRouteOtdPct(worstRoute);
    if (worstRoute && worstRouteDelay !== null && worstRouteDelay >= 22) {
      items.push({
        id: `route_congestion_${worstRoute.route_code}`,
        severity: worstRouteDelay >= 28 ? "critical" : "warning",
        categoryLabel: "Route Congestion",
        title: `${worstRoute.route_code} averaging ${formatFixed(worstRouteDelay, 1)} min delay`,
        message: `${worstRoute.route_name} (${worstRoute.hub_city}) running at ${formatPercent(worstRouteOtd, 1)} OTD across ${formatIndianNumber(worstRoute.total_trips)} trips.`,
        metricBadge: `${formatPercent(worstRouteOtd, 1)} OTD`,
        copilotPrompt: `Analyze congestion and delay drivers on corridor ${worstRoute.route_code} (${worstRoute.route_name}) in ${worstRoute.hub_city}.`,
        actionLabel: "Inspect Routes",
        actionHref: "/routes",
      });
    }

    return items.sort((a, b) => (a.severity === "critical" ? -1 : 1) - (b.severity === "critical" ? -1 : 1));
  }, [backendAlerts, routes, zones, hubFilter, onInspectDelayedOrders]);

  if (loading && alerts.length === 0) {
    return (
      <section
        aria-label="Operational Alerts"
        className="rounded-xl border border-[#242424] bg-surface-panel p-4 animate-pulse"
      >
        <div className="h-4 w-44 rounded bg-[#1C1C1C] mb-3" />
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          <div className="h-20 rounded-lg bg-[#141414]" />
          <div className="h-20 rounded-lg bg-[#141414]" />
          <div className="h-20 rounded-lg bg-[#141414]" />
        </div>
      </section>
    );
  }

  const criticalCount = alerts.filter((a) => a.severity === "critical").length;
  const warningCount = alerts.length - criticalCount;

  return (
    <section
      aria-label="Operational Alerts"
      className="rounded-xl border border-[#242424] bg-surface-panel p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2.5">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-200">
            Operational Alerts
          </h2>
          {alerts.length > 0 ? (
            <div className="flex items-center gap-1.5">
              {criticalCount > 0 && (
                <StatusBadge
                  label={`${criticalCount} Critical`}
                  tone="rose"
                  dot
                  mono
                />
              )}
              {warningCount > 0 && (
                <StatusBadge
                  label={`${warningCount} Warning`}
                  tone="amber"
                  dot
                  mono
                />
              )}
            </div>
          ) : (
            <StatusBadge label="Nominal" tone="emerald" dot />
          )}
        </div>
        <span className="text-[11px] text-neutral-500">
          Derived from SLA, corridor &amp; predictive ML thresholds
        </span>
      </div>

      {alerts.length === 0 ? (
        <div className="rounded-lg border border-[#10B981]/25 bg-[#10B981]/8 px-4 py-3 flex items-center gap-3">
          <CheckCircle2 className="w-4 h-4 text-[#10B981] shrink-0" />
          <div className="text-xs text-emerald-200/90">
            <span className="font-semibold text-emerald-200">All operational thresholds healthy.</span>{" "}
            No significant MoM OTD drop, critical ML fleet risk, or corridor bottleneck alerts triggered for the active scope.
          </div>
          <ShieldCheck className="w-4 h-4 text-[#10B981]/60 ml-auto hidden sm:block shrink-0" />
        </div>
      ) : (
        <div
          className={`grid grid-cols-1 md:grid-cols-2 ${
            alerts.length === 4 ? "xl:grid-cols-4" : "xl:grid-cols-3"
          } gap-3`}
        >
          {alerts.map((alert) => {
            const isCrit = alert.severity === "critical";
            return (
              <div
                key={alert.id}
                className={`rounded-lg border p-3.5 flex flex-col justify-between gap-2.5 transition-colors ${
                  isCrit
                    ? "border-[#F43F5E]/35 bg-[#F43F5E]/[0.06] hover:border-[#F43F5E]/55"
                    : "border-[#F59E0B]/30 bg-[#F59E0B]/[0.05] hover:border-[#F59E0B]/50"
                }`}
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      {isCrit ? (
                        <AlertOctagon className="w-3.5 h-3.5 text-[#F43F5E] shrink-0" />
                      ) : (
                        <AlertTriangle className="w-3.5 h-3.5 text-[#F59E0B] shrink-0" />
                      )}
                      <StatusBadge
                        label={alert.categoryLabel}
                        tone={isCrit ? "rose" : "amber"}
                      />
                    </div>
                    <span
                      className={`font-mono tabular-nums text-[11px] font-semibold shrink-0 ${
                        isCrit ? "text-rose-300" : "text-amber-300"
                      }`}
                    >
                      {alert.metricBadge}
                    </span>
                  </div>
                  <div className="text-xs font-semibold text-neutral-100 leading-snug">
                    {alert.title}
                  </div>
                  <p className="text-[11px] text-neutral-400 leading-relaxed">
                    {alert.message}
                  </p>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#242424]/80">
                  {alert.onAction ? (
                    <button
                      type="button"
                      onClick={alert.onAction}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-neutral-200 hover:text-white transition focus:outline-none focus-visible:underline"
                    >
                      <span>{alert.actionLabel}</span>
                      <ArrowRight className="w-3 h-3 text-[#FF8A24]" />
                    </button>
                  ) : alert.actionHref ? (
                    <Link
                      href={alert.actionHref}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-neutral-200 hover:text-white transition focus:outline-none focus-visible:underline"
                    >
                      <span>{alert.actionLabel}</span>
                      <ArrowRight className="w-3 h-3 text-[#FF8A24]" />
                    </Link>
                  ) : null}

                  <Link
                    href={`/copilot?q=${encodeURIComponent(alert.copilotPrompt)}`}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[#F47716]/35 bg-[#F47716]/10 hover:bg-[#F47716]/20 hover:border-[#F47716]/60 text-[11px] font-medium text-[#FFB15C] hover:text-white transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F47716]"
                  >
                    <Bot className="w-3 h-3" />
                    <span>Copilot</span>
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
