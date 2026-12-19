"use client";

import React from "react";

export interface SkeletonCardProps {
  lines?: number;
  className?: string;
}

export function SkeletonCard({ lines = 2, className = "" }: SkeletonCardProps) {
  return (
    <div
      role="status"
      aria-label="Loading metric"
      className={`rounded-xl border border-[#242424] bg-surface-panel p-4 animate-pulse ${className}`}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="h-3 w-24 rounded bg-[#1C1C1C]" />
        <div className="h-4 w-4 rounded bg-[#1C1C1C]" />
      </div>
      <div className="mt-3 h-7 w-32 rounded bg-neutral-800/80" />
      {Array.from({ length: Math.max(0, lines - 1) }).map((_, idx) => (
        <div
          key={idx}
          className="mt-2.5 h-3 w-3/4 rounded bg-[#1C1C1C]/80"
        />
      ))}
    </div>
  );
}
