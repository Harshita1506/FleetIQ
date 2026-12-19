"use client";

import React, { useCallback, useRef } from "react";

export interface SpotlightCardProps {
  children: React.ReactNode;
  className?: string;
  active?: boolean;
  as?: "div" | "button";
  onClick?: React.MouseEventHandler<HTMLElement>;
  type?: "button" | "submit";
  ariaPressed?: boolean;
}

function shouldSkipPointerEffects(): boolean {
  if (typeof window === "undefined") return true;
  return (
    window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
    window.matchMedia("(pointer: coarse)").matches
  );
}

export function SpotlightCard({
  children,
  className = "",
  active = false,
  as = "div",
  onClick,
  type = "button",
  ariaPressed,
}: SpotlightCardProps) {
  const cardRef = useRef<HTMLElement | null>(null);

  const setRef = useCallback((node: HTMLElement | null) => {
    cardRef.current = node;
  }, []);

  const handleMouseMove = useCallback((event: React.MouseEvent<HTMLElement>) => {
    const el = cardRef.current;
    if (!el || shouldSkipPointerEffects()) return;

    const rect = el.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;

    el.style.setProperty("--spot-x", `${x.toFixed(1)}px`);
    el.style.setProperty("--spot-y", `${y.toFixed(1)}px`);
    el.style.setProperty("--card-spot-opacity", "1");
  }, []);

  const handleMouseLeave = useCallback(() => {
    const el = cardRef.current;
    if (!el) return;

    el.style.setProperty("--card-spot-opacity", "0");
  }, []);

  const hasCustomRadius = /\brounded(-|\b)/.test(className);
  const radiusClass = hasCustomRadius ? "" : "rounded-2xl";

  const baseClasses = [
    "group relative isolate overflow-hidden border",
    radiusClass,
    "transition-[transform,border-color,box-shadow,background-color] duration-300 ease-out",
    "motion-safe:hover:-translate-y-0.5",
    active
      ? "bg-gradient-to-br from-[#19120D] via-[#111111] to-[#0B0B0B] border-[#F47716]/75 shadow-[0_14px_38px_-14px_rgba(244,119,22,0.5),inset_0_1px_0_rgba(255,177,92,0.22)]"
      : "bg-gradient-to-b from-[#131313]/95 to-[#0B0B0B]/95 border-[#242424] hover:border-[#F47716]/45 shadow-[0_12px_32px_-18px_rgba(0,0,0,0.85)] hover:shadow-[0_18px_40px_-18px_rgba(244,119,22,0.32)]",
    as === "button"
      ? "w-full text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF8A24] focus-visible:ring-offset-2 focus-visible:ring-offset-[#050505]"
      : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  const initialStyle = {
    "--spot-x": "50%",
    "--spot-y": "50%",
    "--card-spot-opacity": "0",
  } as React.CSSProperties;

  const overlays = (
    <>
      {/* Cursor-following warm orange radial surface spotlight (behind children) */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 transition-opacity duration-300"
        style={{
          opacity: "var(--card-spot-opacity, 0)",
          background:
            "radial-gradient(340px circle at var(--spot-x, 50%) var(--spot-y, 50%), rgba(244, 119, 22, 0.16) 0%, rgba(255, 138, 36, 0.08) 38%, rgba(194, 65, 12, 0.03) 62%, transparent 78%)",
        }}
      />

      {/* Luminous 1px cursor-lit border highlight ring (interior masked out) */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-20 rounded-[inherit] p-px transition-opacity duration-300"
        style={{
          opacity: "var(--card-spot-opacity, 0)",
          background:
            "radial-gradient(240px circle at var(--spot-x, 50%) var(--spot-y, 50%), rgba(255, 177, 92, 0.9) 0%, rgba(244, 119, 22, 0.55) 40%, transparent 74%)",
          mask: "linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)",
          WebkitMask: "linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)",
          maskComposite: "exclude",
          WebkitMaskComposite: "xor",
        }}
      />

      {/* Top warm hairline highlight when active or hovered */}
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute inset-x-6 top-0 z-20 h-px bg-gradient-to-r from-transparent via-[#FF8A24]/85 to-transparent transition-opacity duration-300 ${
          active ? "opacity-100" : "opacity-0 group-hover:opacity-80"
        }`}
      />
    </>
  );

  if (as === "button") {
    return (
      <button
        ref={setRef as React.Ref<HTMLButtonElement>}
        type={type}
        onClick={onClick as React.MouseEventHandler<HTMLButtonElement> | undefined}
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
        aria-pressed={ariaPressed}
        className={baseClasses}
        style={initialStyle}
      >
        {overlays}
        {children}
      </button>
    );
  }

  return (
    <div
      ref={setRef as React.Ref<HTMLDivElement>}
      onClick={onClick as React.MouseEventHandler<HTMLDivElement> | undefined}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      className={baseClasses}
      style={initialStyle}
    >
      {overlays}
      {children}
    </div>
  );
}
