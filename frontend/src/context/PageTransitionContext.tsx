"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { usePathname, useRouter } from "next/navigation";

export interface MorphOptions {
  accent?: "orange" | "dark";
  label?: string;
}

export interface PageTransitionContextValue {
  morphToRoute: (href: string, originEl?: HTMLElement | null, opts?: MorphOptions) => void;
  morphToSection: (sectionId: string, originEl?: HTMLElement | null) => void;
  triggerAuthSuccessMorph: (originEl?: HTMLElement | null, targetHref?: string) => void;
  isTransitioning: boolean;
}

type MorphPhase = "initial" | "expanding" | "dissolving";

interface MorphOriginRect {
  left: number;
  top: number;
  width: number;
  height: number;
  borderRadius: string;
}

interface RouteMorphState {
  id: number;
  targetHref: string;
  targetPathname: string;
  initialPathname: string;
  mode: "push" | "replace";
  accent: "orange" | "dark";
  label?: string;
  originRect: MorphOriginRect;
  phase: MorphPhase;
  startedAt: number;
}

interface SectionRippleState {
  id: number;
  cx: number;
  cy: number;
  baseSize: number;
  active: boolean;
}

const EXPAND_DURATION_MS = 380;
const NAVIGATE_DELAY_MS = 240;
const FALLBACK_DISSOLVE_MS = 520;
const DISSOLVE_DURATION_MS = 260;
const RIPPLE_DURATION_MS = 460;
const SECTION_GLOW_DURATION_MS = 950;
const STICKY_HEADER_OFFSET_PX = 72;

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined") return true;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function normalizePathname(href: string): string {
  const withoutHash = href.split("#")[0] || "/";
  const withoutQuery = withoutHash.split("?")[0] || "/";
  return withoutQuery.startsWith("/") ? withoutQuery : `/${withoutQuery}`;
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

const fallbackContextValue: PageTransitionContextValue = {
  morphToRoute: (href) => {
    if (typeof window !== "undefined") {
      window.location.assign(href);
    }
  },
  morphToSection: (sectionId) => {
    if (typeof document === "undefined" || typeof window === "undefined") return;
    const cleanId = sectionId.replace(/^#/, "");
    const el = document.getElementById(cleanId);
    if (el) {
      const top = Math.max(0, el.getBoundingClientRect().top + window.scrollY - STICKY_HEADER_OFFSET_PX);
      window.scrollTo({ top, behavior: "auto" });
    }
  },
  triggerAuthSuccessMorph: (_originEl, targetHref = "/") => {
    if (typeof window !== "undefined") {
      window.location.replace(targetHref);
    }
  },
  isTransitioning: false,
};

const PageTransitionContext = createContext<PageTransitionContextValue>(fallbackContextValue);

export function PageTransitionProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();

  const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(null);
  const [morphState, setMorphState] = useState<RouteMorphState | null>(null);
  const [ripples, setRipples] = useState<SectionRippleState[]>([]);

  const morphIdRef = useRef(0);
  const rippleIdRef = useRef(0);
  const morphStateRef = useRef<RouteMorphState | null>(null);
  const hasNavigatedRef = useRef(false);
  const dissolvingRef = useRef(false);

  const rafExpand1Ref = useRef<number | null>(null);
  const rafExpand2Ref = useRef<number | null>(null);
  const navTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fallbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const minCoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const unmountTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const scrollRafRef = useRef<number | null>(null);
  const scrollCancelCleanupRef = useRef<(() => void) | null>(null);
  const sectionGlowTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sectionGlowElRef = useRef<HTMLElement | null>(null);
  const rippleTimersRef = useRef<Map<number, ReturnType<typeof setTimeout>>>(new Map());

  morphStateRef.current = morphState;

  useEffect(() => {
    setPortalTarget(document.body);
  }, []);

  const clearMorphTimers = useCallback(() => {
    if (rafExpand1Ref.current !== null) {
      window.cancelAnimationFrame(rafExpand1Ref.current);
      rafExpand1Ref.current = null;
    }
    if (rafExpand2Ref.current !== null) {
      window.cancelAnimationFrame(rafExpand2Ref.current);
      rafExpand2Ref.current = null;
    }
    if (navTimerRef.current !== null) {
      clearTimeout(navTimerRef.current);
      navTimerRef.current = null;
    }
    if (fallbackTimerRef.current !== null) {
      clearTimeout(fallbackTimerRef.current);
      fallbackTimerRef.current = null;
    }
    if (minCoverTimerRef.current !== null) {
      clearTimeout(minCoverTimerRef.current);
      minCoverTimerRef.current = null;
    }
    if (unmountTimerRef.current !== null) {
      clearTimeout(unmountTimerRef.current);
      unmountTimerRef.current = null;
    }
  }, []);

  const cancelActiveScroll = useCallback(() => {
    if (scrollRafRef.current !== null) {
      window.cancelAnimationFrame(scrollRafRef.current);
      scrollRafRef.current = null;
    }
    if (scrollCancelCleanupRef.current) {
      scrollCancelCleanupRef.current();
      scrollCancelCleanupRef.current = null;
    }
  }, []);

  useEffect(() => {
    const timersMap = rippleTimersRef.current;
    return () => {
      clearMorphTimers();
      cancelActiveScroll();
      if (sectionGlowTimerRef.current !== null) {
        clearTimeout(sectionGlowTimerRef.current);
        sectionGlowTimerRef.current = null;
      }
      if (sectionGlowElRef.current) {
        sectionGlowElRef.current.classList.remove("section-arrive-glow");
        sectionGlowElRef.current = null;
      }
      timersMap.forEach((timer) => clearTimeout(timer));
      timersMap.clear();
    };
  }, [clearMorphTimers, cancelActiveScroll]);

  const beginDissolve = useCallback((expectedId: number) => {
    const current = morphStateRef.current;
    if (!current || current.id !== expectedId || dissolvingRef.current) {
      return;
    }
    dissolvingRef.current = true;

    if (fallbackTimerRef.current !== null) {
      clearTimeout(fallbackTimerRef.current);
      fallbackTimerRef.current = null;
    }
    if (minCoverTimerRef.current !== null) {
      clearTimeout(minCoverTimerRef.current);
      minCoverTimerRef.current = null;
    }

    setMorphState((prev) =>
      prev && prev.id === expectedId ? { ...prev, phase: "dissolving" } : prev,
    );

    unmountTimerRef.current = setTimeout(() => {
      setMorphState((prev) => (prev && prev.id === expectedId ? null : prev));
      dissolvingRef.current = false;
      unmountTimerRef.current = null;
    }, DISSOLVE_DURATION_MS + 20);
  }, []);

  // Dissolve cleanly when Next.js pathname transitions to the destination route
  useEffect(() => {
    const current = morphStateRef.current;
    if (!current || dissolvingRef.current) return;
    if (!hasNavigatedRef.current) return;

    const routeArrived =
      pathname !== current.initialPathname || pathname === current.targetPathname;

    if (!routeArrived) return;

    const elapsed = performance.now() - current.startedAt;
    const remainingCover = Math.max(0, EXPAND_DURATION_MS - elapsed);

    if (remainingCover <= 16) {
      beginDissolve(current.id);
    } else {
      if (minCoverTimerRef.current !== null) {
        clearTimeout(minCoverTimerRef.current);
      }
      const activeId = current.id;
      minCoverTimerRef.current = setTimeout(() => {
        minCoverTimerRef.current = null;
        beginDissolve(activeId);
      }, remainingCover);
    }
  }, [pathname, beginDissolve]);

  const startRouteMorph = useCallback(
    (
      href: string,
      originEl: HTMLElement | null | undefined,
      opts: MorphOptions | undefined,
      mode: "push" | "replace",
    ) => {
      const navigateNow = () => {
        if (mode === "replace") {
          router.replace(href);
        } else {
          router.push(href);
        }
      };

      if (typeof window === "undefined" || prefersReducedMotion() || !originEl) {
        navigateNow();
        return;
      }

      const rect = originEl.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) {
        navigateNow();
        return;
      }

      const computedStyle = window.getComputedStyle(originEl);
      const borderRadius = computedStyle.borderRadius || "12px";

      clearMorphTimers();
      cancelActiveScroll();

      const nextId = ++morphIdRef.current;
      const now = performance.now();
      hasNavigatedRef.current = false;
      dissolvingRef.current = false;

      const nextMorph: RouteMorphState = {
        id: nextId,
        targetHref: href,
        targetPathname: normalizePathname(href),
        initialPathname: pathname || "/",
        mode,
        accent: opts?.accent ?? "orange",
        label: opts?.label,
        originRect: {
          left: rect.left,
          top: rect.top,
          width: rect.width,
          height: rect.height,
          borderRadius,
        },
        phase: "initial",
        startedAt: now,
      };

      setMorphState(nextMorph);

      // Double rAF guarantees the browser paints the exact button rect before expanding
      rafExpand1Ref.current = window.requestAnimationFrame(() => {
        rafExpand1Ref.current = null;
        rafExpand2Ref.current = window.requestAnimationFrame(() => {
          rafExpand2Ref.current = null;
          setMorphState((prev) =>
            prev && prev.id === nextId && prev.phase === "initial"
              ? { ...prev, phase: "expanding" }
              : prev,
          );
        });
      });

      // Navigate while full-screen veil covers viewport
      navTimerRef.current = setTimeout(() => {
        navTimerRef.current = null;
        hasNavigatedRef.current = true;
        navigateNow();
      }, NAVIGATE_DELAY_MS);

      // Safe fallback timeout guarantees the morph overlay NEVER hangs
      fallbackTimerRef.current = setTimeout(() => {
        fallbackTimerRef.current = null;
        beginDissolve(nextId);
      }, FALLBACK_DISSOLVE_MS);
    },
    [router, pathname, clearMorphTimers, cancelActiveScroll, beginDissolve],
  );

  const morphToRoute = useCallback(
    (href: string, originEl?: HTMLElement | null, opts?: MorphOptions) => {
      startRouteMorph(href, originEl, opts, "push");
    },
    [startRouteMorph],
  );

  const triggerAuthSuccessMorph = useCallback(
    (originEl?: HTMLElement | null, targetHref: string = "/") => {
      startRouteMorph(
        targetHref,
        originEl,
        {
          accent: "orange",
          label: "Entering Command Centre...",
        },
        "replace",
      );
    },
    [startRouteMorph],
  );

  const triggerSectionGlow = useCallback((targetEl: HTMLElement) => {
    if (sectionGlowTimerRef.current !== null) {
      clearTimeout(sectionGlowTimerRef.current);
      sectionGlowTimerRef.current = null;
    }
    if (sectionGlowElRef.current && sectionGlowElRef.current !== targetEl) {
      sectionGlowElRef.current.classList.remove("section-arrive-glow");
    }

    targetEl.classList.remove("section-arrive-glow");
    // Force reflow so re-clicking the same section replays the arrival animation
    void targetEl.offsetWidth;
    targetEl.classList.add("section-arrive-glow");
    sectionGlowElRef.current = targetEl;

    sectionGlowTimerRef.current = setTimeout(() => {
      targetEl.classList.remove("section-arrive-glow");
      if (sectionGlowElRef.current === targetEl) {
        sectionGlowElRef.current = null;
      }
      sectionGlowTimerRef.current = null;
    }, SECTION_GLOW_DURATION_MS);
  }, []);

  const emitSectionRipple = useCallback((originEl: HTMLElement) => {
    const rect = originEl.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const id = ++rippleIdRef.current;
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const baseSize = Math.min(Math.max(Math.max(rect.width, rect.height) * 0.45, 40), 76);

    setRipples((prev) => [...prev, { id, cx, cy, baseSize, active: false }]);

    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        setRipples((prev) =>
          prev.map((item) => (item.id === id ? { ...item, active: true } : item)),
        );
      });
    });

    const cleanupTimer = setTimeout(() => {
      setRipples((prev) => prev.filter((item) => item.id !== id));
      rippleTimersRef.current.delete(id);
    }, RIPPLE_DURATION_MS + 40);
    rippleTimersRef.current.set(id, cleanupTimer);
  }, []);

  const morphToSection = useCallback(
    (sectionId: string, originEl?: HTMLElement | null) => {
      if (typeof window === "undefined" || typeof document === "undefined") return;

      const cleanId = sectionId.replace(/^#/, "");
      if (!cleanId) return;

      const targetEl = document.getElementById(cleanId);
      const reduced = prefersReducedMotion();

      if (!reduced && originEl) {
        emitSectionRipple(originEl);
      }

      if (!targetEl) return;

      cancelActiveScroll();

      const startY = window.scrollY;
      const rawTargetY =
        targetEl.getBoundingClientRect().top + startY - STICKY_HEADER_OFFSET_PX;
      const maxScroll = Math.max(
        0,
        document.documentElement.scrollHeight - window.innerHeight,
      );
      const targetY = Math.min(Math.max(0, rawTargetY), maxScroll);

      try {
        window.history.replaceState(null, "", `#${cleanId}`);
      } catch {
        // Ignore history restrictions in sandboxed iframes
      }

      if (reduced || Math.abs(targetY - startY) < 2) {
        window.scrollTo({ top: targetY, behavior: "auto" });
        triggerSectionGlow(targetEl);
        return;
      }

      const distance = targetY - startY;
      const duration = Math.min(760, Math.max(460, Math.abs(distance) * 0.42));
      const startTime = performance.now();

      const onUserInterrupt = () => {
        cancelActiveScroll();
      };
      window.addEventListener("wheel", onUserInterrupt, { passive: true });
      window.addEventListener("touchstart", onUserInterrupt, { passive: true });
      scrollCancelCleanupRef.current = () => {
        window.removeEventListener("wheel", onUserInterrupt);
        window.removeEventListener("touchstart", onUserInterrupt);
      };

      const step = (now: number) => {
        const elapsed = now - startTime;
        const progress = Math.min(elapsed / duration, 1);
        const eased = easeInOutCubic(progress);
        const nextY = startY + distance * eased;

        window.scrollTo({ top: nextY, behavior: "instant" as ScrollBehavior });

        if (progress < 1) {
          scrollRafRef.current = window.requestAnimationFrame(step);
        } else {
          cancelActiveScroll();
          triggerSectionGlow(targetEl);
        }
      };

      scrollRafRef.current = window.requestAnimationFrame(step);
    },
    [cancelActiveScroll, emitSectionRipple, triggerSectionGlow],
  );

  const contextValue = useMemo<PageTransitionContextValue>(
    () => ({
      morphToRoute,
      morphToSection,
      triggerAuthSuccessMorph,
      isTransitioning: morphState !== null,
    }),
    [morphToRoute, morphToSection, triggerAuthSuccessMorph, morphState],
  );

  const renderMorphPortal = () => {
    if (!portalTarget) return null;

    const isExpanded =
      morphState !== null &&
      (morphState.phase === "expanding" || morphState.phase === "dissolving");
    const isDissolving = morphState?.phase === "dissolving";

    return createPortal(
      <>
        {/* Button-to-Page Shared-Element Morph Surface */}
        {morphState && (
          <div
            aria-hidden="true"
            data-morph-overlay="true"
            data-morph-phase={morphState.phase}
            style={{
              position: "fixed",
              zIndex: 100,
              overflow: "hidden",
              pointerEvents: isDissolving ? "none" : "auto",
              left: isExpanded ? 0 : morphState.originRect.left,
              top: isExpanded ? 0 : morphState.originRect.top,
              width: isExpanded ? "100vw" : morphState.originRect.width,
              height: isExpanded ? "100vh" : morphState.originRect.height,
              borderRadius: isExpanded ? "0px" : morphState.originRect.borderRadius,
              opacity: isDissolving ? 0 : 1,
              transform: isDissolving ? "scale(1.02)" : "scale(1)",
              backgroundColor: "#050505",
              border: isExpanded
                ? "1px solid rgba(244, 119, 22, 0)"
                : morphState.accent === "orange"
                  ? "1px solid rgba(255, 177, 92, 0.75)"
                  : "1px solid rgba(244, 119, 22, 0.85)",
              boxShadow: isExpanded
                ? "0 0 0 rgba(244, 119, 22, 0)"
                : morphState.accent === "orange"
                  ? "0 0 40px rgba(244, 119, 22, 0.78), inset 0 1px 0 rgba(255, 255, 255, 0.45)"
                  : "0 0 34px rgba(244, 119, 22, 0.55), inset 0 0 18px rgba(244, 119, 22, 0.2)",
              transition: isDissolving
                ? `opacity ${DISSOLVE_DURATION_MS}ms cubic-bezier(0.22, 1, 0.36, 1), transform ${DISSOLVE_DURATION_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`
                : [
                    `left ${EXPAND_DURATION_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`,
                    `top ${EXPAND_DURATION_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`,
                    `width ${EXPAND_DURATION_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`,
                    `height ${EXPAND_DURATION_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`,
                    `border-radius ${EXPAND_DURATION_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`,
                    `border-color ${EXPAND_DURATION_MS}ms ease-out`,
                    `box-shadow ${EXPAND_DURATION_MS}ms ease-out`,
                  ].join(", "),
              willChange: "left, top, width, height, border-radius, opacity, transform",
            }}
          >
            {/* Initial Button Accent Layer (fades seamlessly into the dark ember veil) */}
            <div
              style={{
                position: "absolute",
                inset: 0,
                background:
                  morphState.accent === "orange"
                    ? "linear-gradient(115deg, #F47716 0%, #FF8A24 52%, #FFB15C 100%)"
                    : "linear-gradient(135deg, #17120E 0%, #111111 55%, #090909 100%)",
                opacity: isExpanded ? 0 : 1,
                transition: `opacity ${EXPAND_DURATION_MS - 40}ms cubic-bezier(0.22, 1, 0.36, 1)`,
              }}
            />

            {/* Deep Black-and-Ember Command Veil */}
            <div
              style={{
                position: "absolute",
                inset: 0,
                background:
                  "radial-gradient(circle at 50% 44%, rgba(244, 119, 22, 0.22) 0%, rgba(255, 138, 36, 0.08) 26%, rgba(11, 11, 11, 0.96) 58%, #050505 100%)",
                opacity: isExpanded ? 1 : 0,
                transition: `opacity ${EXPAND_DURATION_MS - 60}ms cubic-bezier(0.22, 1, 0.36, 1)`,
              }}
            />

            {/* Subtle Radial Orange Bloom Halo */}
            <div
              style={{
                position: "absolute",
                left: "50%",
                top: "50%",
                pointerEvents: "none",
                borderRadius: "9999px",
                filter: "blur(64px)",
                width: "420px",
                height: "420px",
                background:
                  "radial-gradient(circle, rgba(244, 119, 22, 0.28) 0%, rgba(255, 138, 36, 0.08) 45%, rgba(5, 5, 5, 0) 72%)",
                opacity: isExpanded ? 1 : 0,
                transform: isExpanded
                  ? "translate(-50%, -50%) scale(1)"
                  : "translate(-50%, -50%) scale(0.55)",
                transition: `opacity ${EXPAND_DURATION_MS}ms ease-out, transform ${EXPAND_DURATION_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`,
              }}
            />

            {/* Centered FleetIQ Emblem + Optional Transition Label */}
            <div
              style={{
                position: "absolute",
                inset: 0,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                gap: "16px",
                paddingLeft: "24px",
                paddingRight: "24px",
                textAlign: "center",
                pointerEvents: "none",
                opacity: isExpanded && !isDissolving ? 1 : 0,
                transform:
                  isExpanded && !isDissolving
                    ? "translate3d(0, 0, 0) scale(1)"
                    : "translate3d(0, 8px, 0) scale(0.92)",
                transition: isDissolving
                  ? `opacity ${DISSOLVE_DURATION_MS - 80}ms ease-out, transform ${DISSOLVE_DURATION_MS - 80}ms ease-out`
                  : "opacity 240ms cubic-bezier(0.22, 1, 0.36, 1) 110ms, transform 280ms cubic-bezier(0.22, 1, 0.36, 1) 90ms",
              }}
            >
              <div
                style={{
                  position: "relative",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <span
                  style={{
                    position: "absolute",
                    inset: "-10px",
                    borderRadius: "16px",
                    filter: "blur(24px)",
                    background:
                      "radial-gradient(circle, rgba(244, 119, 22, 0.58) 0%, rgba(255, 138, 36, 0) 70%)",
                  }}
                />
                <div
                  style={{
                    position: "relative",
                    width: "56px",
                    height: "56px",
                    borderRadius: "16px",
                    backgroundColor: "#0D0B09",
                    border: "1px solid rgba(244, 119, 22, 0.55)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    boxShadow:
                      "0 0 32px rgba(244, 119, 22, 0.42), inset 0 1px 0 rgba(255, 177, 92, 0.28)",
                  }}
                >
                  <svg
                    viewBox="0 0 32 32"
                    fill="none"
                    xmlns="http://www.w3.org/2000/svg"
                    style={{ width: "32px", height: "32px" }}
                  >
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
                </div>
              </div>

              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  gap: "6px",
                }}
              >
                <span
                  style={{
                    fontSize: "18px",
                    fontWeight: 700,
                    letterSpacing: "-0.025em",
                    color: "#FFFFFF",
                    lineHeight: 1,
                  }}
                >
                  Fleet<span style={{ color: "#F47716" }}>IQ</span>
                </span>
                {morphState.label && (
                  <span
                    style={{
                      fontSize: "12px",
                      fontFamily:
                        "var(--font-jetbrains-mono), ui-monospace, SFMono-Regular, monospace",
                      textTransform: "uppercase",
                      letterSpacing: "0.2em",
                      color: "rgba(255, 177, 92, 0.92)",
                    }}
                  >
                    {morphState.label}
                  </span>
                )}
              </div>

              <div
                style={{
                  width: "112px",
                  height: "2px",
                  borderRadius: "9999px",
                  backgroundColor: "#1C1612",
                  overflow: "hidden",
                }}
              >
                <div
                  style={{
                    height: "100%",
                    borderRadius: "9999px",
                    background:
                      "linear-gradient(90deg, #F47716 0%, #FF8A24 52%, #FFB15C 100%)",
                    width: isExpanded ? "100%" : "18%",
                    transition: `width ${EXPAND_DURATION_MS}ms cubic-bezier(0.22, 1, 0.36, 1) 60ms`,
                  }}
                />
              </div>
            </div>
          </div>
        )}

        {/* Section Morph Kinetic Orange Radial Ripple Rings */}
        {ripples.map((ripple) => (
          <div
            key={ripple.id}
            aria-hidden="true"
            data-morph-ripple="true"
            style={{
              position: "fixed",
              zIndex: 90,
              pointerEvents: "none",
              left: ripple.cx,
              top: ripple.cy,
              width: ripple.baseSize,
              height: ripple.baseSize,
              transform: ripple.active
                ? "translate(-50%, -50%) scale(5.4)"
                : "translate(-50%, -50%) scale(0.35)",
              opacity: ripple.active ? 0 : 0.95,
              borderRadius: "9999px",
              border: "1.5px solid rgba(255, 138, 36, 0.9)",
              background:
                "radial-gradient(circle, rgba(244, 119, 22, 0.32) 0%, rgba(255, 138, 36, 0.14) 45%, rgba(244, 119, 22, 0) 74%)",
              boxShadow:
                "0 0 34px rgba(244, 119, 22, 0.55), inset 0 0 18px rgba(255, 177, 92, 0.35)",
              transition: `transform ${RIPPLE_DURATION_MS}ms cubic-bezier(0.16, 1, 0.3, 1), opacity ${RIPPLE_DURATION_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`,
              willChange: "transform, opacity",
            }}
          />
        ))}
      </>,
      portalTarget,
    );
  };

  return (
    <PageTransitionContext.Provider value={contextValue}>
      {children}
      {renderMorphPortal()}
    </PageTransitionContext.Provider>
  );
}

export function usePageTransition(): PageTransitionContextValue {
  return useContext(PageTransitionContext);
}
