"use client";

import React from "react";

interface FleetIQLogoProps {
  size?: "sm" | "md" | "lg";
  showSubtitle?: boolean;
  className?: string;
}

export function FleetIQLogo({
  size = "md",
  showSubtitle = false,
  className = "",
}: FleetIQLogoProps) {
  const iconDim = size === "lg" ? "w-10 h-10" : size === "sm" ? "w-7 h-7" : "w-8 h-8";
  const textSize = size === "lg" ? "text-xl" : size === "sm" ? "text-base" : "text-lg";

  return (
    <span className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <span
        className={`${iconDim} rounded-lg bg-[#111111] border border-[#242424] flex items-center justify-center shrink-0 shadow-[0_0_20px_rgba(244,119,22,0.12)]`}
        aria-hidden="true"
      >
        <svg
          viewBox="0 0 32 32"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="w-5 h-5"
        >
          {/* Original FleetIQ corridor-node emblem */}
          <path
            d="M7 22.5L13.5 16L18.5 19.5L25 9.5"
            stroke="#F47716"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M19.5 9.5H25V15"
            stroke="#FF8A24"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="7" cy="22.5" r="2.4" fill="#FFFFFF" />
          <circle cx="13.5" cy="16" r="2" fill="#FFB15C" />
          <circle cx="25" cy="9.5" r="2.2" fill="#F47716" />
        </svg>
      </span>
      <span className="flex flex-col">
        <span className={`${textSize} font-bold tracking-tight leading-none text-white`}>
          Fleet<span className="text-[#F47716]">IQ</span>
        </span>
        {showSubtitle && (
          <span className="text-[11px] text-[#A3A3A3] mt-1 leading-none">
            Logistics Intelligence
          </span>
        )}
      </span>
    </span>
  );
}
