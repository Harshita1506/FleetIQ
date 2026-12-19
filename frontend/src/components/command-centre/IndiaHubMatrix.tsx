"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { ArrowUpRight, Lock, MapPin } from "lucide-react";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { formatFixed, formatIndianNumber, formatPercent, toFiniteNumber } from "@/lib/api";
import { HubBreakdownRow, otdTone, SIX_METRO_HUBS } from "@/lib/commandCentre";

interface IndiaHubMatrixProps {
  hubs: HubBreakdownRow[];
  activeHubFilter: string;
  isHubScoped: boolean;
  loading: boolean;
  onSelectHub: (hubCity: string) => void;
}

export function IndiaHubMatrix({
  hubs,
  activeHubFilter,
  isHubScoped,
  loading,
  onSelectHub,
}: IndiaHubMatrixProps) {
  const router = useRouter();

  const hubMap = new Map(hubs.map((h) => [h.hub_city, h]));

  // For Admin, always display all 6 metro hubs; for hub-scoped users, display their authorized hub first
  // and mark non-assigned hubs clearly as locked/restricted without leaking unauthorized data.
  const orderedHubs = isHubScoped
    ? SIX_METRO_HUBS.filter((h) => h === activeHubFilter).concat(
        SIX_METRO_HUBS.filter((h) => h !== activeHubFilter)
      )
    : [...SIX_METRO_HUBS];

  return (
    <div className="rounded-xl border border-[#242424] bg-surface-panel p-4 lg:p-5 flex flex-col">
      <div className="flex items-start justify-between gap-3 mb-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-white">
              India Hub Performance Matrix
            </h2>
            {isHubScoped && (
              <StatusBadge label="Hub Scoped" tone="orange" />
            )}
          </div>
          <p className="text-xs text-neutral-400 mt-0.5">
            {isHubScoped
              ? `Assigned strictly to ${activeHubFilter} Hub · Click to open corridor map`
              : activeHubFilter
                ? `Filtered to ${activeHubFilter} · Click again to view all 6 hubs`
                : "Click any metro hub to filter the Command Centre"}
          </p>
        </div>

        <button
          type="button"
          onClick={() => router.push("/routes")}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#242424] bg-surface-inset hover:bg-surface-elevated hover:border-[#F47716]/45 text-[11px] font-medium text-neutral-300 hover:text-white transition shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F47716]"
        >
          <MapPin className="w-3 h-3 text-[#F47716]" />
          <span>Routes</span>
          <ArrowUpRight className="w-3 h-3 text-neutral-500" />
        </button>
      </div>

      {loading && hubs.length === 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-[92px] rounded-lg bg-[#141414] animate-pulse" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 flex-1">
          {orderedHubs.map((hubName) => {
            const row = hubMap.get(hubName);
            const isSelected = activeHubFilter === hubName;
            const isRestricted = isHubScoped && hubName !== activeHubFilter;

            if (isRestricted) {
              return (
                <div
                  key={hubName}
                  aria-disabled="true"
                  className="rounded-lg border border-[#242424]/60 bg-surface-inset/40 p-3 flex flex-col justify-between opacity-55 select-none"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-neutral-400">
                      {hubName}
                    </span>
                    <Lock className="w-3 h-3 text-neutral-500" aria-hidden="true" />
                  </div>
                  <div className="text-[11px] text-neutral-500 mt-3">
                    Outside assigned hub scope
                  </div>
                </div>
              );
            }

            const periodOtd = toFiniteNumber(row?.overall_otd_pct);
            const latestOtd = toFiniteNumber(row?.latest_month_otd_pct);
            const displayOtd = periodOtd ?? latestOtd;
            const totalDel = toFiniteNumber(row?.total_deliveries);
            const delayedDel = toFiniteNumber(row?.delayed);
            const avgDelay = toFiniteNumber(row?.avg_delay_mins);
            const utilPct = toFiniteNumber(row?.fleet_utilization_pct);
            const clampedUtil = utilPct !== null ? Math.min(100, Math.max(0, utilPct)) : 0;

            return (
              <button
                key={hubName}
                type="button"
                onClick={() => {
                  if (isHubScoped) {
                    router.push("/routes");
                  } else {
                    onSelectHub(isSelected ? "" : hubName);
                  }
                }}
                className={`rounded-lg border p-3 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F47716] ${
                  isSelected
                    ? "border-[#F47716]/70 bg-[#F47716]/[0.09] shadow-[0_0_16px_rgba(244,119,22,0.12)]"
                    : "border-[#242424] bg-surface-inset/80 hover:bg-surface-elevated hover:border-[#F47716]/35"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-xs font-semibold text-white truncate">
                      {hubName}
                    </span>
                    {isSelected && (
                      <span
                        className="w-1.5 h-1.5 rounded-full bg-[#F47716] shrink-0"
                        aria-hidden="true"
                      />
                    )}
                  </div>
                  <StatusBadge
                    label={displayOtd !== null ? `${formatPercent(displayOtd, 1)} OTD` : "—"}
                    tone={otdTone(displayOtd)}
                    mono
                  />
                </div>

                <div className="mt-2 grid grid-cols-3 gap-1.5 text-[11px]">
                  <div>
                    <div className="text-[10px] text-neutral-500 uppercase">Volume</div>
                    <div className="font-mono tabular-nums text-neutral-200 font-medium">
                      {formatIndianNumber(totalDel)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-neutral-500 uppercase">Delayed</div>
                    <div className="font-mono tabular-nums text-amber-300 font-medium">
                      {formatIndianNumber(delayedDel)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-neutral-500 uppercase">Avg Delay</div>
                    <div className="font-mono tabular-nums text-neutral-300 font-medium">
                      {avgDelay !== null ? `${formatFixed(avgDelay, 1)}m` : "—"}
                    </div>
                  </div>
                </div>

                <div className="mt-2.5">
                  <div className="flex items-center justify-between text-[10px] mb-1">
                    <span className="text-neutral-500 uppercase tracking-wide">
                      Fleet Utilisation
                    </span>
                    <span className="font-mono tabular-nums text-[#FFB15C]">
                      {utilPct !== null ? formatPercent(utilPct, 1) : "—"}
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-[#1E1E1E] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#F47716] to-[#FF8A24] transition-all"
                      style={{ width: `${clampedUtil}%` }}
                    />
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
