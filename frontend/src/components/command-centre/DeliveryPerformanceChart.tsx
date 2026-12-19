"use client";

import React, { useMemo, useState } from "react";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { BarChart3, CalendarDays, RotateCcw } from "lucide-react";
import { formatFixed, formatIndianNumber, formatPercent, toFiniteNumber } from "@/lib/api";
import type { DailyKpiRow, MonthlyTrendRow } from "@/lib/commandCentre";
import { getPeriodLabel } from "@/lib/commandCentre";

interface DeliveryPerformanceChartProps {
  monthlyTrends: MonthlyTrendRow[];
  dailyKpis: DailyKpiRow[];
  activePeriod: string;
  focusedMonth: string | null;
  loading: boolean;
  onSelectMonth: (yearMonth: string) => void;
  onClearFocusedMonth: () => void;
}

interface ChartDatum {
  label: string;
  rawKey: string;
  total_deliveries: number;
  delayed_deliveries: number;
  otd_pct: number;
  avg_delay_mins: number;
}

function CustomChartTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: Array<{ payload?: ChartDatum }>;
  label?: string;
}) {
  if (!active || !payload || payload.length === 0 || !payload[0]?.payload) {
    return null;
  }
  const d = payload[0].payload;
  return (
    <div className="rounded-lg border border-[#242424] bg-[#0B0B0B]/95 px-3 py-2.5 shadow-xl text-xs space-y-1.5 backdrop-blur">
      <div className="font-mono font-semibold text-white border-b border-[#242424] pb-1">
        {label}
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="text-neutral-400">On-Time Delivery</span>
        <span className="font-mono tabular-nums font-semibold text-[#10B981]">
          {formatPercent(d.otd_pct, 2)}
        </span>
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="text-neutral-400">Total Deliveries</span>
        <span className="font-mono tabular-nums text-[#FF8A24]">
          {formatIndianNumber(d.total_deliveries)}
        </span>
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="text-neutral-400">Delayed Orders</span>
        <span className="font-mono tabular-nums text-[#FFB15C]">
          {formatIndianNumber(d.delayed_deliveries)}
        </span>
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="text-neutral-400">Avg Delay</span>
        <span className="font-mono tabular-nums text-neutral-200">
          {formatFixed(d.avg_delay_mins, 1)} mins
        </span>
      </div>
    </div>
  );
}

export function DeliveryPerformanceChart({
  monthlyTrends,
  dailyKpis,
  activePeriod,
  focusedMonth,
  loading,
  onSelectMonth,
  onClearFocusedMonth,
}: DeliveryPerformanceChartProps) {
  const [granularity, setGranularity] = useState<"monthly" | "daily">("monthly");

  // Auto-prefer daily view when looking at a single month (1m or YYYY-MM) if user hasn't forced monthly,
  // while still letting user switch freely between Monthly and Daily.
  const effectiveGranularity =
    granularity === "monthly" && monthlyTrends.length <= 1 && dailyKpis.length > 1
      ? "daily"
      : granularity;

  const chartData = useMemo<ChartDatum[]>(() => {
    if (effectiveGranularity === "daily") {
      return dailyKpis.map((r) => ({
        label: String(r.kpi_date).slice(5), // MM-DD
        rawKey: String(r.kpi_date),
        total_deliveries: toFiniteNumber(r.total_deliveries) ?? 0,
        delayed_deliveries: toFiniteNumber(r.delayed_deliveries) ?? 0,
        otd_pct: toFiniteNumber(r.otd_rate_pct) ?? 0,
        avg_delay_mins: toFiniteNumber(r.avg_delay_mins) ?? 0,
      }));
    }

    return monthlyTrends.map((t) => {
      const total = toFiniteNumber(t.total_deliveries) ?? 0;
      const completed = toFiniteNumber(t.completed);
      const otd = toFiniteNumber(t.otd_pct) ?? 0;
      const explicitDelayed = toFiniteNumber(t.delayed);
      const fallbackDelayed =
        completed !== null ? Math.max(0, Math.round(completed * (1 - otd / 100))) : 0;

      return {
        label: t.year_month,
        rawKey: t.year_month,
        total_deliveries: total,
        delayed_deliveries: explicitDelayed ?? fallbackDelayed,
        otd_pct: otd,
        avg_delay_mins: toFiniteNumber(t.avg_delay_mins) ?? 0,
      };
    });
  }, [effectiveGranularity, monthlyTrends, dailyKpis]);

  const yDomain = useMemo<[number, number]>(() => {
    if (!chartData.length) return [60, 100];
    const minOtd = Math.min(...chartData.map((d) => d.otd_pct));
    const lower = Math.max(0, Math.floor((minOtd - 5) / 5) * 5);
    return [Math.min(lower, 70), 100];
  }, [chartData]);

  return (
    <div className="rounded-xl border border-[#242424] bg-surface-panel p-4 lg:p-5 flex flex-col">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-sm font-semibold text-white">
              Delivery Performance &amp; Delay Trend
            </h2>
            <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-surface-inset border border-[#242424] text-neutral-300">
              {getPeriodLabel(activePeriod)}
            </span>
            {focusedMonth && (
              <button
                type="button"
                onClick={onClearFocusedMonth}
                className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded bg-[#F47716]/15 border border-[#F47716]/45 text-[#FFB15C] hover:bg-[#F47716]/25 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F47716]"
              >
                <RotateCcw className="w-3 h-3" />
                Reset {focusedMonth}
              </button>
            )}
          </div>
          <p className="text-xs text-neutral-400 mt-0.5">
            {effectiveGranularity === "monthly"
              ? "Click any month bar to focus Command Centre telemetry on that month"
              : "Daily execution from analytics.fact_daily_fleet_kpis (OTD %, volume & delayed orders)"}
          </p>
        </div>

        {/* Monthly / Daily Toggle */}
        <div
          className="inline-flex rounded-lg border border-[#242424] bg-surface-inset p-0.5 shrink-0"
          role="group"
          aria-label="Chart granularity"
        >
          <button
            type="button"
            onClick={() => setGranularity("monthly")}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F47716] ${
              effectiveGranularity === "monthly"
                ? "bg-[#F47716]/15 text-[#FFB15C] ring-1 ring-inset ring-[#F47716]/40 shadow-sm"
                : "text-neutral-400 hover:text-neutral-200"
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" />
            Monthly
          </button>
          <button
            type="button"
            onClick={() => setGranularity("daily")}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F47716] ${
              effectiveGranularity === "daily"
                ? "bg-[#F47716]/15 text-[#FFB15C] ring-1 ring-inset ring-[#F47716]/40 shadow-sm"
                : "text-neutral-400 hover:text-neutral-200"
            }`}
          >
            <CalendarDays className="w-3.5 h-3.5" />
            Daily
          </button>
        </div>
      </div>

      {loading && chartData.length === 0 ? (
        <div className="h-[290px] rounded-lg bg-[#141414] animate-pulse" />
      ) : chartData.length === 0 ? (
        <div className="h-[290px] rounded-lg border border-dashed border-[#242424] flex flex-col items-center justify-center text-center p-6">
          <div className="text-xs font-medium text-neutral-300">
            No delivery trend records for the selected filter
          </div>
          <div className="text-[11px] text-neutral-500 mt-1">
            Switch the time window or hub filter to inspect historical execution.
          </div>
        </div>
      ) : (
        <div className="h-[290px] w-full min-w-0">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart
              data={chartData}
              margin={{ top: 8, right: 8, left: -12, bottom: 0 }}
              onClick={(state) => {
                if (
                  effectiveGranularity === "monthly" &&
                  state &&
                  typeof state.activeLabel === "string" &&
                  /^\d{4}-\d{2}$/.test(state.activeLabel)
                ) {
                  onSelectMonth(state.activeLabel);
                }
              }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#1F1F1F" vertical={false} />
              <XAxis
                dataKey="label"
                stroke="#737373"
                tick={{ fill: "#A3A3A3", fontSize: 11 }}
                tickLine={false}
                axisLine={{ stroke: "#242424" }}
                minTickGap={16}
              />
              <YAxis
                yAxisId="left"
                domain={yDomain}
                stroke="#737373"
                tick={{ fill: "#A3A3A3", fontSize: 11 }}
                tickLine={false}
                axisLine={false}
                unit="%"
              />
              <YAxis
                yAxisId="right"
                orientation="right"
                stroke="#737373"
                tick={{ fill: "#737373", fontSize: 11 }}
                tickLine={false}
                axisLine={false}
                tickFormatter={(val: number) =>
                  val >= 1000 ? `${(val / 1000).toFixed(1)}k` : String(val)
                }
              />
              <Tooltip content={<CustomChartTooltip />} />
              <Legend
                wrapperStyle={{ fontSize: "11px", paddingTop: "8px", color: "#A3A3A3" }}
                iconType="circle"
              />
              <Bar
                yAxisId="right"
                dataKey="total_deliveries"
                name="Total Deliveries"
                fill="#F47716"
                fillOpacity={0.35}
                stroke="#FF8A24"
                strokeOpacity={0.75}
                radius={[3, 3, 0, 0]}
                maxBarSize={28}
                className={effectiveGranularity === "monthly" ? "cursor-pointer" : ""}
              />
              <Bar
                yAxisId="right"
                dataKey="delayed_deliveries"
                name="Delayed Orders"
                fill="#F59E0B"
                fillOpacity={0.85}
                radius={[3, 3, 0, 0]}
                maxBarSize={18}
                className={effectiveGranularity === "monthly" ? "cursor-pointer" : ""}
              />
              <Line
                yAxisId="left"
                type="monotone"
                dataKey="otd_pct"
                name="OTD %"
                stroke="#10B981"
                strokeWidth={2.25}
                dot={effectiveGranularity === "monthly" ? { r: 3, fill: "#10B981" } : false}
                activeDot={{ r: 5, fill: "#10B981", stroke: "#0B0B0B", strokeWidth: 2 }}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
