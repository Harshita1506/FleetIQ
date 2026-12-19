"use client";

import React from "react";

export interface SkeletonTableProps {
  rows?: number;
  columns?: number;
  className?: string;
}

export function SkeletonTable({
  rows = 6,
  columns = 5,
  className = "",
}: SkeletonTableProps) {
  return (
    <div
      role="status"
      aria-label="Loading table data"
      className={`rounded-xl border border-[#242424] bg-surface-panel overflow-hidden animate-pulse ${className}`}
    >
      <div className="px-4 py-3 border-b border-[#242424] bg-surface-inset flex items-center gap-4">
        {Array.from({ length: columns }).map((_, idx) => (
          <div key={idx} className="h-3 flex-1 rounded bg-[#1C1C1C]" />
        ))}
      </div>
      <div className="divide-y divide-[#242424]/70">
        {Array.from({ length: rows }).map((_, rIdx) => (
          <div key={rIdx} className="px-4 py-3 flex items-center gap-4">
            {Array.from({ length: columns }).map((_, cIdx) => (
              <div
                key={cIdx}
                className={`h-3.5 flex-1 rounded ${
                  cIdx === 0 ? "bg-neutral-800/80" : "bg-[#1C1C1C]/75"
                }`}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
