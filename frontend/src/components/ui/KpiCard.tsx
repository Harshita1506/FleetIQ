"use client";

import React from "react";
import type { StatusTone } from "./StatusBadge";

export interface KpiCardProps {
  label: string;
  value: string | number;
  subtitle?: React.ReactNode;
  delta?: {
    label: string;
    tone: StatusTone;
  };
  accent?: StatusTone;
  icon?: React.ReactNode;
  onClick?: () => void;
  className?: string;
}

const ACCENT_BAR: Record<StatusTone, string> = {
  orange: "bg-[#F47716]",
  emerald: "bg-[#10B981]",
  cyan: "bg-[#FF8A24]",
  amber: "bg-[#F59E0B]",
  rose: "bg-[#F43F5E]",
  slate: "bg-[#3A3A3A]",
};

const DELTA_TONE: Record<StatusTone, string> = {
  orange: "text-[#FFB15C] bg-[#F47716]/12 border-[#F47716]/35",
  emerald: "text-emerald-300 bg-[#10B981]/12 border-[#10B981]/30",
  cyan: "text-[#FFB15C] bg-[#F47716]/12 border-[#F47716]/35",
  amber: "text-amber-300 bg-[#F59E0B]/12 border-[#F59E0B]/30",
  rose: "text-rose-300 bg-[#F43F5E]/12 border-[#F43F5E]/30",
  slate: "text-[#A3A3A3] bg-[#171717] border-[#262626]",
};

export function KpiCard({
  label,
  value,
  subtitle,
  delta,
  accent = "slate",
  icon,
  onClick,
  className = "",
}: KpiCardProps) {
  const interactive = Boolean(onClick);
  const Wrapper = interactive ? "button" : "div";

  return (
    <Wrapper
      type={interactive ? "button" : undefined}
      onClick={onClick}
      className={`relative overflow-hidden rounded-xl border border-[#242424] bg-surface-panel p-4 text-left transition-colors ${
        interactive
          ? "w-full cursor-pointer hover:bg-surface-elevated hover:border-[#F47716]/45 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F47716]"
          : ""
      } ${className}`}
    >
      <span
        className={`absolute inset-x-0 top-0 h-[2px] ${ACCENT_BAR[accent]}`}
        aria-hidden="true"
      />

      <div className="flex items-start justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-[#A3A3A3]">
          {label}
        </span>
        {icon && (
          <span className="text-[#A3A3A3] shrink-0" aria-hidden="true">
            {icon}
          </span>
        )}
      </div>

      <div className="mt-2.5 flex items-baseline justify-between gap-2 flex-wrap">
        <div className="font-mono tabular-nums text-xl xl:text-[21px] font-semibold tracking-tight text-white whitespace-nowrap">
          {value}
        </div>
        {delta && (
          <span
            className={`inline-flex items-center px-1.5 py-0.5 rounded border text-[11px] font-mono tabular-nums font-medium whitespace-nowrap shrink-0 ${DELTA_TONE[delta.tone]}`}
          >
            {delta.label}
          </span>
        )}
      </div>

      {subtitle && (
        <div className="mt-1.5 text-xs text-[#A3A3A3] leading-snug">
          {subtitle}
        </div>
      )}
    </Wrapper>
  );
}
