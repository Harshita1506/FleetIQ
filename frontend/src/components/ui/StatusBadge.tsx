"use client";

import React from "react";

export type StatusTone = "orange" | "emerald" | "cyan" | "amber" | "rose" | "slate";

export interface StatusBadgeProps {
  label: string;
  tone?: StatusTone;
  dot?: boolean;
  size?: "xs" | "sm";
  mono?: boolean;
  className?: string;
}

const TONE_CLASSES: Record<StatusTone, string> = {
  orange: "bg-[#F47716]/12 text-[#FFB15C] border-[#F47716]/35",
  emerald: "bg-[#10B981]/12 text-emerald-300 border-[#10B981]/30",
  cyan: "bg-[#F47716]/12 text-[#FFB15C] border-[#F47716]/35",
  amber: "bg-[#F59E0B]/12 text-amber-300 border-[#F59E0B]/30",
  rose: "bg-[#F43F5E]/12 text-rose-300 border-[#F43F5E]/30",
  slate: "bg-[#171717] text-[#A3A3A3] border-[#262626]",
};

const DOT_CLASSES: Record<StatusTone, string> = {
  orange: "bg-[#F47716]",
  emerald: "bg-[#10B981]",
  cyan: "bg-[#FF8A24]",
  amber: "bg-[#F59E0B]",
  rose: "bg-[#F43F5E]",
  slate: "bg-[#A3A3A3]",
};

export function StatusBadge({
  label,
  tone = "slate",
  dot = false,
  size = "xs",
  mono = false,
  className = "",
}: StatusBadgeProps) {
  const sizeClass =
    size === "sm"
      ? "px-2.5 py-1 text-xs"
      : "px-2 py-0.5 text-[11px]";

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border font-medium leading-none whitespace-nowrap ${sizeClass} ${TONE_CLASSES[tone]} ${mono ? "font-mono tabular-nums" : ""} ${className}`}
    >
      {dot && (
        <span
          className={`w-1.5 h-1.5 rounded-full shrink-0 ${DOT_CLASSES[tone]}`}
          aria-hidden="true"
        />
      )}
      <span>{label}</span>
    </span>
  );
}
