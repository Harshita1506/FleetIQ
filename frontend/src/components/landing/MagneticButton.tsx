"use client";

import Link from "next/link";
import React, { useCallback, useRef } from "react";
import { usePageTransition } from "@/context/PageTransitionContext";

export interface MagneticButtonProps {
  children: React.ReactNode;
  href?: string;
  onClick?: React.MouseEventHandler<HTMLElement>;
  type?: "button" | "submit" | "reset";
  disabled?: boolean;
  variant?: "primary" | "secondary" | "ghost";
  strength?: number;
  morph?: boolean;
  morphLabel?: string;
  className?: string;
  ariaLabel?: string;
}

const VARIANT_CLASSES: Record<NonNullable<MagneticButtonProps["variant"]>, string> = {
  primary: [
    "bg-gradient-to-r from-[#F47716] via-[#FF8A24] to-[#FFB15C]",
    "text-[#050505] border border-[#FFB15C]/50",
    "shadow-[0_10px_30px_-10px_rgba(244,119,22,0.68),inset_0_1px_0_rgba(255,255,255,0.42)]",
    "hover:shadow-[0_16px_42px_-8px_rgba(255,138,36,0.88),inset_0_1px_0_rgba(255,255,255,0.58)]",
  ].join(" "),
  secondary: [
    "bg-[#111111] text-white border border-[#242424]",
    "shadow-[0_10px_28px_-14px_rgba(0,0,0,0.9),inset_0_1px_0_rgba(255,255,255,0.06)]",
    "hover:border-[#F47716]/70 hover:bg-[#171310]",
    "hover:shadow-[0_14px_36px_-12px_rgba(244,119,22,0.52),inset_0_1px_0_rgba(255,177,92,0.22)]",
  ].join(" "),
  ghost: [
    "bg-transparent text-neutral-200 border border-transparent",
    "hover:text-white hover:bg-[#111111]/85 hover:border-[#F47716]/40",
    "hover:shadow-[0_10px_28px_-14px_rgba(244,119,22,0.42)]",
  ].join(" "),
};

function shouldSkipMotion(): boolean {
  if (typeof window === "undefined") return true;
  return (
    window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
    window.matchMedia("(pointer: coarse)").matches
  );
}

function isModifiedClick(event: React.MouseEvent): boolean {
  return (
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  );
}

export function MagneticButton({
  children,
  href,
  onClick,
  type = "button",
  disabled = false,
  variant = "primary",
  strength = 1,
  morph = true,
  morphLabel,
  className = "",
  ariaLabel,
}: MagneticButtonProps) {
  const { morphToRoute, morphToSection } = usePageTransition();
  const hostRef = useRef<HTMLElement | null>(null);
  const lastOffsetRef = useRef<{ tx: number; ty: number }>({ tx: 0, ty: 0 });

  const setRef = useCallback((node: HTMLElement | null) => {
    hostRef.current = node;
  }, []);

  const handleMouseMove = useCallback(
    (event: React.MouseEvent<HTMLElement>) => {
      const el = hostRef.current;
      if (!el || disabled || shouldSkipMotion()) return;

      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;

      const localX = event.clientX - rect.left;
      const localY = event.clientY - rect.top;

      const normX = Math.max(-1, Math.min(1, (localX / rect.width - 0.5) * 2));
      const normY = Math.max(-1, Math.min(1, (localY / rect.height - 0.5) * 2));
      const maxPull = Math.min(Math.max(strength, 0), 2) * 11;

      const tx = normX * maxPull;
      const ty = normY * (maxPull * 0.88);
      lastOffsetRef.current = { tx, ty };

      el.style.transitionTimingFunction = "cubic-bezier(0.22, 1, 0.36, 1)";
      el.style.transitionDuration = "70ms";
      el.style.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) scale(1.02)`;
      el.style.setProperty("--sheen-x", `${localX.toFixed(1)}px`);
      el.style.setProperty("--sheen-y", `${localY.toFixed(1)}px`);
      el.style.setProperty("--sheen-opacity", "1");
    },
    [disabled, strength],
  );

  const handleMouseDown = useCallback(() => {
    const el = hostRef.current;
    if (!el || disabled || shouldSkipMotion()) return;

    const { tx, ty } = lastOffsetRef.current;
    el.style.transitionTimingFunction = "cubic-bezier(0.22, 1, 0.36, 1)";
    el.style.transitionDuration = "80ms";
    el.style.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) scale(0.985)`;
  }, [disabled]);

  const handleMouseUp = useCallback(() => {
    const el = hostRef.current;
    if (!el || disabled || shouldSkipMotion()) return;

    const { tx, ty } = lastOffsetRef.current;
    el.style.transitionTimingFunction = "cubic-bezier(0.22, 1, 0.36, 1)";
    el.style.transitionDuration = "120ms";
    el.style.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) scale(1.02)`;
  }, [disabled]);

  const handleMouseLeave = useCallback(() => {
    const el = hostRef.current;
    if (!el) return;

    lastOffsetRef.current = { tx: 0, ty: 0 };
    el.style.transitionTimingFunction = "cubic-bezier(0.34, 1.56, 0.64, 1)";
    el.style.transitionDuration = "420ms";
    el.style.transform = "translate3d(0px, 0px, 0) scale(1)";
    el.style.setProperty("--sheen-opacity", "0");
  }, []);

  const handleClick = useCallback(
    (event: React.MouseEvent<HTMLElement>) => {
      if (disabled) {
        event.preventDefault();
        return;
      }

      onClick?.(event);
      if (event.defaultPrevented) return;

      if (!href || morph === false) return;

      if (href.startsWith("/")) {
        if (isModifiedClick(event)) return;
        event.preventDefault();
        morphToRoute(href, hostRef.current, {
          accent: variant === "primary" ? "orange" : "dark",
          label: morphLabel,
        });
        return;
      }

      if (href.startsWith("#")) {
        if (isModifiedClick(event)) return;
        event.preventDefault();
        const sectionId = href.slice(1);
        if (sectionId) {
          morphToSection(sectionId, hostRef.current);
        }
      }
    },
    [disabled, onClick, href, morph, morphToRoute, morphToSection, variant, morphLabel],
  );

  const hasCustomPx = /\b(px-|p-)/.test(className);
  const hasCustomPy = /\b(py-|p-)/.test(className);
  const hasCustomTextSize = /\btext-(xs|sm|base|lg|xl|2xl)\b/.test(className);
  const hasCustomRadius = /\brounded(-|\b)/.test(className);

  const defaultSpacing = [
    hasCustomPx ? "" : "px-5",
    hasCustomPy ? "" : "py-2.5",
    hasCustomTextSize ? "" : "text-sm",
    hasCustomRadius ? "" : "rounded-xl",
  ]
    .filter(Boolean)
    .join(" ");

  const hasFullWidth = /\bw-full\b/.test(className);

  const combinedClassName = [
    hasFullWidth ? "flex" : "inline-flex",
    "group relative isolate items-center justify-center gap-2 overflow-hidden font-semibold select-none",
    "transition-[transform,box-shadow,border-color,background-color,color] ease-out will-change-transform",
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF8A24] focus-visible:ring-offset-2 focus-visible:ring-offset-[#050505]",
    disabled ? "pointer-events-none opacity-55 cursor-not-allowed" : "cursor-pointer",
    defaultSpacing,
    VARIANT_CLASSES[variant],
    className,
  ]
    .filter(Boolean)
    .join(" ");

  const sheenBackground =
    variant === "primary"
      ? "radial-gradient(155px circle at var(--sheen-x, 50%) var(--sheen-y, 50%), rgba(255, 255, 255, 0.56) 0%, rgba(255, 226, 178, 0.30) 36%, rgba(244, 119, 22, 0.10) 60%, transparent 76%)"
      : "radial-gradient(170px circle at var(--sheen-x, 50%) var(--sheen-y, 50%), rgba(255, 138, 36, 0.38) 0%, rgba(244, 119, 22, 0.18) 42%, transparent 74%)";

  const rimGlowBackground =
    variant === "primary"
      ? "radial-gradient(130px circle at var(--sheen-x, 50%) var(--sheen-y, 50%), rgba(255, 255, 255, 0.92) 0%, rgba(255, 177, 92, 0.72) 45%, transparent 75%)"
      : "radial-gradient(140px circle at var(--sheen-x, 50%) var(--sheen-y, 50%), rgba(255, 177, 92, 0.95) 0%, rgba(244, 119, 22, 0.75) 45%, transparent 75%)";

  const innerLayers = (
    <>
      {/* Cursor-tracking vibrant orange/amber luminous sheen */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 transition-opacity duration-200"
        style={{
          opacity: "var(--sheen-opacity, 0)",
          background: sheenBackground,
        }}
      />

      {/* Cursor-following glowing border rim */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 transition-opacity duration-200"
        style={{
          borderRadius: "inherit",
          padding: "1px",
          opacity: "var(--sheen-opacity, 0)",
          background: rimGlowBackground,
          WebkitMask: "linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)",
          WebkitMaskComposite: "xor",
          mask: "linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)",
          maskComposite: "exclude",
        }}
      />

      {/* Secondary/ghost animated orange top border highlight on hover */}
      {variant !== "primary" && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-4 top-0 h-px bg-gradient-to-r from-transparent via-[#FF8A24]/85 to-transparent opacity-0 transition-opacity duration-300 group-hover:opacity-100"
        />
      )}

      {/* Content */}
      <span className="relative z-10 inline-flex items-center justify-center gap-2">
        {children}
      </span>
    </>
  );

  const initialStyle = {
    "--sheen-x": "50%",
    "--sheen-y": "50%",
    "--sheen-opacity": "0",
  } as React.CSSProperties;

  if (href && href.startsWith("/")) {
    return (
      <Link
        ref={setRef as React.Ref<HTMLAnchorElement>}
        href={href}
        onClick={handleClick as React.MouseEventHandler<HTMLAnchorElement>}
        onMouseMove={handleMouseMove}
        onMouseDown={handleMouseDown}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseLeave}
        aria-label={ariaLabel}
        aria-disabled={disabled || undefined}
        tabIndex={disabled ? -1 : undefined}
        className={combinedClassName}
        style={initialStyle}
      >
        {innerLayers}
      </Link>
    );
  }

  if (href) {
    return (
      <a
        ref={setRef as React.Ref<HTMLAnchorElement>}
        href={href}
        onClick={handleClick as React.MouseEventHandler<HTMLAnchorElement>}
        onMouseMove={handleMouseMove}
        onMouseDown={handleMouseDown}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseLeave}
        aria-label={ariaLabel}
        aria-disabled={disabled || undefined}
        tabIndex={disabled ? -1 : undefined}
        className={combinedClassName}
        style={initialStyle}
      >
        {innerLayers}
      </a>
    );
  }

  return (
    <button
      ref={setRef as React.Ref<HTMLButtonElement>}
      type={type}
      disabled={disabled}
      onClick={handleClick as React.MouseEventHandler<HTMLButtonElement>}
      onMouseMove={handleMouseMove}
      onMouseDown={handleMouseDown}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseLeave}
      aria-label={ariaLabel}
      className={combinedClassName}
      style={initialStyle}
    >
      {innerLayers}
    </button>
  );
}
