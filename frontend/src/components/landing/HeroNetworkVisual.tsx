"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { MapPin, X } from "lucide-react";
import { INDIA_HUBS } from "./indiaNetworkData";

interface ProjectedHeroNode {
  id: string;
  name: string;
  shortCode: string;
  x: number;
  y: number;
  labelX: number;
  labelY: number;
  anchor: "start" | "middle" | "end";
  primary?: boolean;
}

/**
 * Wide-aspect cartographic projection of the 6 Indian metro hubs oriented for
 * a cinematic dark network horizon inside the hero canvas.
 * Preserves relative north-west-south-east hub geography (Delhi NCR north,
 * Mumbai/Pune west, Hyderabad central Deccan, Bengaluru/Chennai south).
 */
const HERO_NODES: ProjectedHeroNode[] = [
  {
    id: "mumbai",
    name: "Mumbai",
    shortCode: "BOM",
    x: 225,
    y: 238,
    labelX: 210,
    labelY: 224,
    anchor: "end",
    primary: true,
  },
  {
    id: "pune",
    name: "Pune",
    shortCode: "PNQ",
    x: 345,
    y: 282,
    labelX: 345,
    labelY: 312,
    anchor: "middle",
  },
  {
    id: "delhi",
    name: "Delhi NCR",
    shortCode: "DEL",
    x: 560,
    y: 112,
    labelX: 560,
    labelY: 88,
    anchor: "middle",
    primary: true,
  },
  {
    id: "hyderabad",
    name: "Hyderabad",
    shortCode: "HYD",
    x: 635,
    y: 248,
    labelX: 654,
    labelY: 235,
    anchor: "start",
    primary: true,
  },
  {
    id: "bengaluru",
    name: "Bengaluru",
    shortCode: "BLR",
    x: 805,
    y: 315,
    labelX: 805,
    labelY: 344,
    anchor: "middle",
    primary: true,
  },
  {
    id: "chennai",
    name: "Chennai",
    shortCode: "MAA",
    x: 995,
    y: 256,
    labelX: 1012,
    labelY: 246,
    anchor: "start",
  },
];

interface CorridorArc {
  id: string;
  from: string;
  to: string;
  x0: number;
  y0: number;
  cx: number;
  cy: number;
  x1: number;
  y1: number;
  d: string;
  phase: number;
  slow?: boolean;
  emphasis?: boolean;
  glintDuration: string;
  glintDelay: string;
}

const CORRIDOR_ARCS: CorridorArc[] = [
  {
    id: "del-bom",
    from: "delhi",
    to: "mumbai",
    x0: 560,
    y0: 112,
    cx: 375,
    cy: 135,
    x1: 225,
    y1: 238,
    d: "M 560 112 Q 375 135 225 238",
    phase: 0.2,
    emphasis: true,
    glintDuration: "4.6s",
    glintDelay: "0s",
  },
  {
    id: "del-hyd",
    from: "delhi",
    to: "hyderabad",
    x0: 560,
    y0: 112,
    cx: 612,
    cy: 172,
    x1: 635,
    y1: 248,
    d: "M 560 112 Q 612 172 635 248",
    phase: 1.1,
    emphasis: true,
    glintDuration: "4.2s",
    glintDelay: "0.7s",
  },
  {
    id: "del-maa",
    from: "delhi",
    to: "chennai",
    x0: 560,
    y0: 112,
    cx: 815,
    cy: 136,
    x1: 995,
    y1: 256,
    d: "M 560 112 Q 815 136 995 256",
    phase: 2.0,
    slow: true,
    glintDuration: "6.4s",
    glintDelay: "1.4s",
  },
  {
    id: "bom-pnq",
    from: "mumbai",
    to: "pune",
    x0: 225,
    y0: 238,
    cx: 282,
    cy: 268,
    x1: 345,
    y1: 282,
    d: "M 225 238 Q 282 268 345 282",
    phase: 2.9,
    emphasis: true,
    glintDuration: "3.4s",
    glintDelay: "0.4s",
  },
  {
    id: "pnq-hyd",
    from: "pune",
    to: "hyderabad",
    x0: 345,
    y0: 282,
    cx: 490,
    cy: 250,
    x1: 635,
    y1: 248,
    d: "M 345 282 Q 490 250 635 248",
    phase: 3.7,
    emphasis: true,
    glintDuration: "4.8s",
    glintDelay: "1.1s",
  },
  {
    id: "pnq-blr",
    from: "pune",
    to: "bengaluru",
    x0: 345,
    y0: 282,
    cx: 565,
    cy: 344,
    x1: 805,
    y1: 315,
    d: "M 345 282 Q 565 344 805 315",
    phase: 4.4,
    slow: true,
    glintDuration: "5.8s",
    glintDelay: "0.2s",
  },
  {
    id: "hyd-blr",
    from: "hyderabad",
    to: "bengaluru",
    x0: 635,
    y0: 248,
    cx: 726,
    cy: 272,
    x1: 805,
    y1: 315,
    d: "M 635 248 Q 726 272 805 315",
    phase: 5.1,
    emphasis: true,
    glintDuration: "3.9s",
    glintDelay: "1.6s",
  },
  {
    id: "hyd-maa",
    from: "hyderabad",
    to: "chennai",
    x0: 635,
    y0: 248,
    cx: 820,
    cy: 222,
    x1: 995,
    y1: 256,
    d: "M 635 248 Q 820 222 995 256",
    phase: 5.8,
    emphasis: true,
    glintDuration: "4.5s",
    glintDelay: "0.9s",
  },
  {
    id: "blr-maa",
    from: "bengaluru",
    to: "chennai",
    x0: 805,
    y0: 315,
    cx: 910,
    cy: 302,
    x1: 995,
    y1: 256,
    d: "M 805 315 Q 910 302 995 256",
    phase: 0.7,
    emphasis: true,
    glintDuration: "3.6s",
    glintDelay: "1.9s",
  },
];

interface FeederPath {
  hubId: string;
  d: string;
}

// Secondary regional feeder corridors radiating from hubs (subtle spatial context)
const FEEDER_PATHS: FeederPath[] = [
  { hubId: "mumbai", d: "M 85 205 Q 155 218 225 238" },
  { hubId: "mumbai", d: "M 145 318 Q 186 276 225 238" },
  { hubId: "delhi", d: "M 445 68 Q 505 86 560 112" },
  { hubId: "delhi", d: "M 695 72 Q 625 90 560 112" },
  { hubId: "chennai", d: "M 1110 218 Q 1054 236 995 256" },
  { hubId: "bengaluru", d: "M 895 365 Q 848 342 805 315" },
  { hubId: "pune", d: "M 255 342 Q 302 312 345 282" },
  { hubId: "hyderabad", d: "M 520 345 Q 585 294 635 248" },
];

const WAYPOINTS: Array<{ arcId: string; hubs: [string, string] }> = [
  { arcId: "del-bom", hubs: ["delhi", "mumbai"] },
  { arcId: "pnq-hyd", hubs: ["pune", "hyderabad"] },
  { arcId: "hyd-blr", hubs: ["hyderabad", "bengaluru"] },
  { arcId: "hyd-maa", hubs: ["hyderabad", "chennai"] },
  { arcId: "bom-pnq", hubs: ["mumbai", "pune"] },
  { arcId: "blr-maa", hubs: ["bengaluru", "chennai"] },
  { arcId: "del-hyd", hubs: ["delhi", "hyderabad"] },
];

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(mq.matches);
    const onChange = (event: MediaQueryListEvent) => setReduced(event.matches);
    if (mq.addEventListener) {
      mq.addEventListener("change", onChange);
      return () => mq.removeEventListener("change", onChange);
    }
    mq.addListener(onChange);
    return () => mq.removeListener(onChange);
  }, []);

  return reduced;
}

export function HeroNetworkVisual() {
  const canvasRef = useRef<HTMLDivElement>(null);
  const reducedMotion = usePrefersReducedMotion();

  const [hoveredHubId, setHoveredHubId] = useState<string | null>(null);
  const [pinnedHubId, setPinnedHubId] = useState<string | null>(null);
  const [spotlight, setSpotlight] = useState<{
    xPct: number;
    yPct: number;
    svgX: number;
    svgY: number;
    visible: boolean;
  }>({
    xPct: 50,
    yPct: 48,
    svgX: 600,
    svgY: 206,
    visible: false,
  });
  const [waveTick, setWaveTick] = useState(0);

  // Subtle living breathing wave for corridor strings (disabled under prefers-reduced-motion)
  useEffect(() => {
    if (reducedMotion || typeof window === "undefined") return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      // ~30fps state cadence keeps SVG corridor strings fluid with minimal React overhead
      if (now - last >= 33) {
        last = now;
        setWaveTick(now * 0.0014);
      }
      raf = window.requestAnimationFrame(tick);
    };
    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, [reducedMotion]);

  const computeFlexibleArc = (
    arc: CorridorArc
  ): { d: string; midX: number; midY: number } => {
    if (reducedMotion) {
      return {
        d: arc.d,
        midX: 0.25 * arc.x0 + 0.5 * arc.cx + 0.25 * arc.x1,
        midY: 0.25 * arc.y0 + 0.5 * arc.cy + 0.25 * arc.y1,
      };
    }

    // Gentle continuous organic wave sway perpendicular to chord
    const dxChord = arc.x1 - arc.x0;
    const dyChord = arc.y1 - arc.y0;
    const len = Math.hypot(dxChord, dyChord) || 1;
    const nx = -dyChord / len;
    const ny = dxChord / len;
    const sway = Math.sin(waveTick + arc.phase) * 11;

    let flexX = arc.cx + nx * sway;
    let flexY = arc.cy + ny * sway;

    // Interactive cursor-driven elastic bend when moving across the corridor stage
    if (spotlight.visible) {
      const restMidX = 0.25 * arc.x0 + 0.5 * arc.cx + 0.25 * arc.x1;
      const restMidY = 0.25 * arc.y0 + 0.5 * arc.cy + 0.25 * arc.y1;
      const dx = spotlight.svgX - restMidX;
      const dy = spotlight.svgY - restMidY;
      const dist = Math.hypot(dx, dy);
      const maxRadius = 280;
      if (dist < maxRadius) {
        const strength = (1 - dist / maxRadius) ** 1.3;
        flexX += Math.max(-48, Math.min(48, dx * 0.42 * strength));
        flexY += Math.max(-48, Math.min(48, dy * 0.42 * strength));
      }
    }

    return {
      d: `M ${arc.x0} ${arc.y0} Q ${flexX.toFixed(1)} ${flexY.toFixed(1)} ${arc.x1} ${arc.y1}`,
      midX: 0.25 * arc.x0 + 0.5 * flexX + 0.25 * arc.x1,
      midY: 0.25 * arc.y0 + 0.5 * flexY + 0.25 * arc.y1,
    };
  };

  const liveArcMap = new Map(
    CORRIDOR_ARCS.map((arc) => [arc.id, computeFlexibleArc(arc)])
  );

  const activeHubId = hoveredHubId ?? pinnedHubId;

  const hubCoordMap = useMemo(
    () => new Map(INDIA_HUBS.map((h) => [h.id, h])),
    []
  );

  const heroNodeMap = useMemo(
    () => new Map(HERO_NODES.map((n) => [n.id, n])),
    []
  );

  const connectedHubIds = useMemo(() => {
    const set = new Set<string>();
    if (!activeHubId) return set;
    for (const arc of CORRIDOR_ARCS) {
      if (arc.from === activeHubId) set.add(arc.to);
      if (arc.to === activeHubId) set.add(arc.from);
    }
    return set;
  }, [activeHubId]);

  const activeHubGeo = activeHubId ? hubCoordMap.get(activeHubId) ?? null : null;
  const activeHeroNode = activeHubId ? heroNodeMap.get(activeHubId) ?? null : null;

  const activeCorridorCount = useMemo(() => {
    if (!activeHubId) return 0;
    return CORRIDOR_ARCS.filter(
      (arc) => arc.from === activeHubId || arc.to === activeHubId
    ).length;
  }, [activeHubId]);

  const handlePointerMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return;
    const relX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const relY = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    setSpotlight({
      xPct: Number((relX * 100).toFixed(2)),
      yPct: Number((relY * 100).toFixed(2)),
      svgX: Number((relX * 1200).toFixed(1)),
      svgY: Number((relY * 430).toFixed(1)),
      visible: true,
    });
  };

  const handlePointerLeave = () => {
    setSpotlight((prev) => ({ ...prev, visible: false }));
    setHoveredHubId(null);
  };

  const togglePinHub = (hubId: string) => {
    setPinnedHubId((prev) => (prev === hubId ? null : hubId));
  };

  // Position desktop floating pill away from the inspected hub so it never obscures the node
  const dockInspectorLeft = activeHeroNode ? activeHeroNode.x > 580 : false;

  return (
    <div
      className="relative w-full max-w-6xl mx-auto mt-10 sm:mt-12 select-none"
      aria-label="Connected Indian logistics network across six operational metro hubs"
    >
      {/* Rich warm amber-orange atmospheric bloom behind the network stage */}
      <div
        className="pointer-events-none absolute -inset-x-4 sm:inset-x-8 -top-4 h-72 rounded-full blur-3xl opacity-85"
        style={{
          background:
            "radial-gradient(ellipse at 50% 45%, rgba(255,138,36,0.22) 0%, rgba(244,119,22,0.12) 38%, rgba(194,65,12,0.06) 62%, rgba(5,5,5,0) 80%)",
        }}
        aria-hidden="true"
      />

      {/* Sunset-amber horizon ambient spill under the base of the stage */}
      <div
        className="pointer-events-none absolute inset-x-10 -bottom-6 h-28 rounded-full blur-3xl opacity-75"
        style={{
          background:
            "radial-gradient(ellipse at 50% 60%, rgba(255,177,92,0.24) 0%, rgba(244,119,22,0.16) 40%, rgba(194,65,12,0.06) 70%, rgba(5,5,5,0) 100%)",
        }}
        aria-hidden="true"
      />

      {/* Framed dark network stage */}
      <div className="relative overflow-hidden rounded-2xl border border-[#2B2018] bg-[#080808] shadow-[0_24px_80px_rgba(0,0,0,0.85),0_0_40px_rgba(244,119,22,0.08)]">
        {/* Top luminous orange-amber gradient hairline */}
        <div
          className="pointer-events-none absolute inset-x-0 top-0 h-[1.5px] z-20"
          style={{
            background:
              "linear-gradient(90deg, rgba(194,65,12,0) 0%, rgba(244,119,22,0.75) 28%, rgba(255,177,92,0.95) 50%, rgba(244,119,22,0.75) 72%, rgba(194,65,12,0) 100%)",
          }}
          aria-hidden="true"
        />

        {/* Top subtle coordinate header bar */}
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 px-4 sm:px-6 py-2.5 border-b border-[#1E1915] bg-[#0B0B0B]/95 text-[11px] font-mono text-[#A3A3A3]">
          <div className="flex items-center gap-2">
            <span
              className="w-2 h-2 rounded-full bg-gradient-to-br from-[#FFB15C] to-[#F47716] shadow-[0_0_8px_rgba(255,138,36,0.9)] shrink-0"
              aria-hidden="true"
            />
            <span className="text-white/95 tracking-wide">INDIA CORRIDOR TOPOLOGY</span>
            <span className="hidden md:inline-block text-[10px] text-[#FF8A24]/85 ml-2">
              {activeHubGeo
                ? `· Inspecting ${activeHubGeo.name}`
                : "· Hover or click any hub"}
            </span>
          </div>
          <div className="hidden sm:flex items-center gap-3 text-[10px] tracking-wider uppercase text-[#8A8A8A]">
            <span className="text-[#FFB15C]/90">6 Metro Hubs</span>
            <span className="text-[#2E241C]">|</span>
            <span>24 Operational Zones</span>
            <span className="text-[#2E241C]">|</span>
            <span>EPSG:4326</span>
          </div>
        </div>

        {/* Interactive SVG Network Canvas */}
        <div
          ref={canvasRef}
          onMouseMove={handlePointerMove}
          onMouseLeave={handlePointerLeave}
          className="relative w-full aspect-[1200/430] min-h-[240px] bg-[#050505] overflow-hidden"
        >
          {/* Cursor-following warm orange radial spotlight */}
          <div
            className="pointer-events-none absolute inset-0 z-10 transition-opacity duration-300 motion-reduce:transition-none"
            style={{
              opacity: spotlight.visible ? 1 : 0,
              background: `radial-gradient(380px circle at ${spotlight.xPct}% ${spotlight.yPct}%, rgba(255,177,92,0.16) 0%, rgba(255,138,36,0.11) 24%, rgba(244,119,22,0.05) 52%, rgba(5,5,5,0) 76%)`,
            }}
            aria-hidden="true"
          />

          <svg
            viewBox="0 0 1200 430"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            className="w-full h-full block relative z-[1]"
            role="img"
            aria-label="Interactive geographical logistics corridor network connecting Delhi NCR, Mumbai, Pune, Hyderabad, Bengaluru and Chennai"
          >
            <defs>
              {/* Soft orange glow filter for corridors & hub markers */}
              <filter id="hero-net-glow" x="-35%" y="-35%" width="170%" height="170%">
                <feGaussianBlur stdDeviation="3.8" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>

              {/* Stronger luminous bloom for active connected corridors & hubs */}
              <filter id="hero-net-glow-strong" x="-45%" y="-45%" width="190%" height="190%">
                <feGaussianBlur stdDeviation="6.5" result="blur1" />
                <feGaussianBlur stdDeviation="2.5" result="blur2" />
                <feMerge>
                  <feMergeNode in="blur1" />
                  <feMergeNode in="blur2" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>

              {/* Stage dark atmospheric backdrop */}
              <radialGradient id="hero-net-stage-radial" cx="50%" cy="46%" r="64%">
                <stop offset="0%" stopColor="#1B1008" stopOpacity="0.92" />
                <stop offset="48%" stopColor="#0C0907" stopOpacity="0.97" />
                <stop offset="100%" stopColor="#050505" stopOpacity="1" />
              </radialGradient>

              {/* Warm sunset-amber horizon gradient glow at the base of the stage */}
              <radialGradient id="hero-net-horizon-glow" cx="50%" cy="100%" r="62%" fx="50%" fy="100%">
                <stop offset="0%" stopColor="#FFB15C" stopOpacity="0.34" />
                <stop offset="26%" stopColor="#FF8A24" stopOpacity="0.22" />
                <stop offset="56%" stopColor="#C2410C" stopOpacity="0.11" />
                <stop offset="100%" stopColor="#050505" stopOpacity="0" />
              </radialGradient>

              {/* Cursor-reactive SVG radial glow over the grid */}
              <radialGradient
                id="hero-net-cursor-glow"
                gradientUnits="userSpaceOnUse"
                cx={spotlight.svgX}
                cy={spotlight.svgY}
                r="230"
              >
                <stop offset="0%" stopColor="#FFB15C" stopOpacity="0.22" />
                <stop offset="40%" stopColor="#F47716" stopOpacity="0.09" />
                <stop offset="100%" stopColor="#F47716" stopOpacity="0" />
              </radialGradient>

              {/* Default animated corridor light trail */}
              <linearGradient id="hero-net-trail-grad" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#C2410C" stopOpacity="0.25" />
                <stop offset="45%" stopColor="#F47716" stopOpacity="0.95" />
                <stop offset="82%" stopColor="#FF8A24" stopOpacity="1" />
                <stop offset="100%" stopColor="#FFB15C" stopOpacity="1" />
              </linearGradient>

              {/* High-luminosity active connected corridor gradient */}
              <linearGradient id="hero-net-active-grad" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#F47716" stopOpacity="0.95" />
                <stop offset="50%" stopColor="#FF8A24" stopOpacity="1" />
                <stop offset="100%" stopColor="#FFB15C" stopOpacity="1" />
              </linearGradient>

              {/* Secondary fast amber-gold glint trail */}
              <linearGradient id="hero-net-glint-grad" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#FF8A24" stopOpacity="0.2" />
                <stop offset="60%" stopColor="#FFB15C" stopOpacity="0.95" />
                <stop offset="100%" stopColor="#FFF0D9" stopOpacity="1" />
              </linearGradient>

              {/* Ambient hub halo */}
              <radialGradient id="hero-net-node-halo" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#FF8A24" stopOpacity="0.72" />
                <stop offset="50%" stopColor="#F47716" stopOpacity="0.24" />
                <stop offset="100%" stopColor="#C2410C" stopOpacity="0" />
              </radialGradient>

              {/* Intense active hub halo */}
              <radialGradient id="hero-net-node-active-halo" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#FFB15C" stopOpacity="0.9" />
                <stop offset="38%" stopColor="#FF8A24" stopOpacity="0.45" />
                <stop offset="72%" stopColor="#C2410C" stopOpacity="0.16" />
                <stop offset="100%" stopColor="#050505" stopOpacity="0" />
              </radialGradient>

              {/* Soft bottom dark edge feather */}
              <linearGradient id="hero-net-edge-fade" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#050505" stopOpacity="0" />
                <stop offset="100%" stopColor="#050505" stopOpacity="0.78" />
              </linearGradient>
            </defs>

            {/* Dark atmospheric background */}
            <rect width="1200" height="430" fill="url(#hero-net-stage-radial)" />

            {/* Warm sunset-amber horizon gradient glow rising from the base of the stage */}
            <rect x="0" y="150" width="1200" height="280" fill="url(#hero-net-horizon-glow)" />

            {/* Subtle cursor-illuminated SVG glow on the canvas */}
            {spotlight.visible && (
              <circle
                cx={spotlight.svgX}
                cy={spotlight.svgY}
                r="230"
                fill="url(#hero-net-cursor-glow)"
                className="pointer-events-none"
              />
            )}

            {/* Subtle perspective cartographic grid */}
            <g stroke="#221912" strokeWidth="1" opacity="0.82">
              <line x1="0" y1="78" x2="1200" y2="78" />
              <line x1="0" y1="142" x2="1200" y2="142" />
              <line x1="0" y1="214" x2="1200" y2="214" />
              <line x1="0" y1="294" x2="1200" y2="294" />
              <line x1="0" y1="378" x2="1200" y2="378" />
              <line x1="160" y1="0" x2="40" y2="430" />
              <line x1="340" y1="0" x2="265" y2="430" />
              <line x1="510" y1="0" x2="490" y2="430" />
              <line x1="690" y1="0" x2="710" y2="430" />
              <line x1="860" y1="0" x2="935" y2="430" />
              <line x1="1040" y1="0" x2="1160" y2="430" />
            </g>

            {/* Subtle dark topographic rings around network centroid */}
            <g stroke="#2C2017" strokeWidth="1" fill="none" opacity="0.65">
              <ellipse cx="600" cy="235" rx="220" ry="96" strokeDasharray="3 6" />
              <ellipse cx="600" cy="235" rx="390" ry="158" strokeDasharray="2 8" />
              <ellipse cx="600" cy="235" rx="545" ry="205" strokeDasharray="2 10" />
            </g>

            {/* Secondary regional feeder corridors radiating from hubs */}
            <g fill="none">
              {FEEDER_PATHS.map((feeder, idx) => {
                const isActiveFeeder = activeHubId === feeder.hubId;
                return (
                  <path
                    key={idx}
                    d={feeder.d}
                    stroke={isActiveFeeder ? "#FF8A24" : "#3A2212"}
                    strokeWidth={isActiveFeeder ? 1.6 : 1.15}
                    strokeOpacity={
                      activeHubId ? (isActiveFeeder ? 0.85 : 0.35) : 0.8
                    }
                    strokeDasharray="3 5"
                    className="transition-all duration-300 motion-reduce:transition-none"
                  />
                );
              })}
            </g>

            {/* Primary inter-hub route network: flexible corridor strings + glowing ember + multi-speed light trails */}
            {CORRIDOR_ARCS.map((arc) => {
              const isConnected =
                activeHubId !== null &&
                (arc.from === activeHubId || arc.to === activeHubId);
              const isDimmed = activeHubId !== null && !isConnected;
              const livePath = liveArcMap.get(arc.id)?.d ?? arc.d;

              return (
                <g key={arc.id} className="transition-opacity duration-300 motion-reduce:transition-none">
                  {/* Structural corridor backbone */}
                  <path
                    d={livePath}
                    stroke={isConnected ? "url(#hero-net-active-grad)" : "#F47716"}
                    strokeOpacity={
                      isConnected ? 0.92 : isDimmed ? 0.1 : arc.emphasis ? 0.32 : 0.18
                    }
                    strokeWidth={isConnected ? 2.8 : arc.emphasis ? 2 : 1.35}
                    fill="none"
                    filter={isConnected ? "url(#hero-net-glow-strong)" : undefined}
                  />

                  {/* Soft blurred ember aura */}
                  <path
                    d={livePath}
                    stroke={isConnected ? "#FF8A24" : "#F47716"}
                    strokeOpacity={
                      isConnected ? 0.55 : isDimmed ? 0.06 : arc.emphasis ? 0.3 : 0.16
                    }
                    strokeWidth={isConnected ? 7 : arc.emphasis ? 4.8 : 3.2}
                    fill="none"
                    filter="url(#hero-net-glow)"
                  />

                  {/* Layer 1: Primary smooth orange-to-amber light trail */}
                  <path
                    d={livePath}
                    stroke={
                      isConnected
                        ? "url(#hero-net-active-grad)"
                        : "url(#hero-net-trail-grad)"
                    }
                    strokeWidth={isConnected ? 3 : arc.emphasis ? 2.2 : 1.6}
                    strokeOpacity={isDimmed ? 0.18 : 1}
                    strokeLinecap="round"
                    fill="none"
                    className={
                      arc.slow ? "landing-route-flow-slow" : "landing-route-flow"
                    }
                    filter={
                      isConnected ? "url(#hero-net-glow-strong)" : "url(#hero-net-glow)"
                    }
                  />

                  {/* Layer 2: Multi-speed secondary warm amber glint pulse */}
                  {!reducedMotion && !isDimmed && (
                    <path
                      d={livePath}
                      stroke="url(#hero-net-glint-grad)"
                      strokeWidth={isConnected ? 2.6 : 1.6}
                      strokeOpacity={isConnected ? 0.98 : 0.72}
                      strokeLinecap="round"
                      strokeDasharray={isConnected ? "34 146" : "14 166"}
                      fill="none"
                      filter="url(#hero-net-glow)"
                    >
                      <animate
                        attributeName="stroke-dashoffset"
                        from="180"
                        to="0"
                        dur={isConnected ? "2.1s" : arc.glintDuration}
                        begin={arc.glintDelay}
                        repeatCount="indefinite"
                      />
                    </path>
                  )}
                </g>
              );
            })}

            {/* Minor waypoint dots riding live along flexible corridors */}
            {WAYPOINTS.map((wp, i) => {
              const liveArc = liveArcMap.get(wp.arcId);
              if (!liveArc) return null;
              const isLit =
                activeHubId !== null &&
                (wp.hubs[0] === activeHubId || wp.hubs[1] === activeHubId);
              const isDimmed = activeHubId !== null && !isLit;
              return (
                <circle
                  key={i}
                  cx={liveArc.midX}
                  cy={liveArc.midY}
                  r={isLit ? 3.2 : 2.2}
                  fill={isLit ? "#FFB15C" : "#FF8A24"}
                  opacity={isLit ? 0.95 : isDimmed ? 0.2 : 0.6}
                  filter={isLit ? "url(#hero-net-glow)" : undefined}
                />
              );
            })}

            {/* Warm luminous horizon rim arc near the bottom of the stage */}
            <path
              d="M 80 426 Q 600 374 1120 426"
              stroke="url(#hero-net-active-grad)"
              strokeOpacity="0.34"
              strokeWidth="1.5"
              fill="none"
              filter="url(#hero-net-glow)"
            />

            {/* Bottom edge feather */}
            <rect
              x="0"
              y="368"
              width="1200"
              height="62"
              fill="url(#hero-net-edge-fade)"
              className="pointer-events-none"
            />

            {/* 6 Interactive Operational Metro Hub Nodes */}
            {HERO_NODES.map((node, idx) => {
              const geo = hubCoordMap.get(node.id);
              const isActive = activeHubId === node.id;
              const isNeighbor = connectedHubIds.has(node.id);
              const isDimmed = activeHubId !== null && !isActive && !isNeighbor;

              return (
                <g
                  key={node.id}
                  onMouseEnter={() => setHoveredHubId(node.id)}
                  onMouseLeave={() => setHoveredHubId(null)}
                  onFocus={() => setHoveredHubId(node.id)}
                  onBlur={() => setHoveredHubId(null)}
                  onClick={() => togglePinHub(node.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      togglePinHub(node.id);
                    }
                  }}
                  role="button"
                  tabIndex={0}
                  aria-label={`Inspect ${node.name} metro hub${geo ? `, ${geo.region} region` : ""}`}
                  aria-pressed={pinnedHubId === node.id}
                  className="cursor-pointer outline-none"
                >
                  {/* Generous transparent hit target for smooth hover & tap */}
                  <circle cx={node.x} cy={node.y} r="36" fill="transparent" />

                  {/* Expanding concentric orange signal ripples when hovered or selected */}
                  {isActive && !reducedMotion && (
                    <>
                      <circle
                        cx={node.x}
                        cy={node.y}
                        r="12"
                        stroke="#FFB15C"
                        strokeWidth="1.8"
                        fill="none"
                      >
                        <animate
                          attributeName="r"
                          from="12"
                          to="48"
                          dur="2s"
                          repeatCount="indefinite"
                        />
                        <animate
                          attributeName="opacity"
                          from="0.88"
                          to="0"
                          dur="2s"
                          repeatCount="indefinite"
                        />
                      </circle>
                      <circle
                        cx={node.x}
                        cy={node.y}
                        r="12"
                        stroke="#FF8A24"
                        strokeWidth="1.4"
                        fill="none"
                      >
                        <animate
                          attributeName="r"
                          from="12"
                          to="60"
                          dur="2s"
                          begin="0.65s"
                          repeatCount="indefinite"
                        />
                        <animate
                          attributeName="opacity"
                          from="0.72"
                          to="0"
                          dur="2s"
                          begin="0.65s"
                          repeatCount="indefinite"
                        />
                      </circle>
                      <circle
                        cx={node.x}
                        cy={node.y}
                        r="12"
                        stroke="#F47716"
                        strokeWidth="1.1"
                        fill="none"
                      >
                        <animate
                          attributeName="r"
                          from="12"
                          to="72"
                          dur="2s"
                          begin="1.3s"
                          repeatCount="indefinite"
                        />
                        <animate
                          attributeName="opacity"
                          from="0.52"
                          to="0"
                          dur="2s"
                          begin="1.3s"
                          repeatCount="indefinite"
                        />
                      </circle>
                    </>
                  )}

                  {/* Static concentric rings when reduced motion is preferred */}
                  {isActive && reducedMotion && (
                    <>
                      <circle
                        cx={node.x}
                        cy={node.y}
                        r="24"
                        stroke="#FFB15C"
                        strokeWidth="1.3"
                        strokeOpacity="0.65"
                        fill="none"
                      />
                      <circle
                        cx={node.x}
                        cy={node.y}
                        r="36"
                        stroke="#F47716"
                        strokeWidth="1"
                        strokeOpacity="0.35"
                        fill="none"
                      />
                    </>
                  )}

                  {/* Ambient radial glow */}
                  <circle
                    cx={node.x}
                    cy={node.y}
                    r={isActive ? 42 : isNeighbor ? 30 : node.primary ? 27 : 21}
                    fill={
                      isActive
                        ? "url(#hero-net-node-active-halo)"
                        : "url(#hero-net-node-halo)"
                    }
                    opacity={isDimmed ? 0.3 : 1}
                    className="landing-node-halo"
                    style={{ animationDelay: `${idx * 0.55}s` }}
                  />

                  {/* Crisp outer hub ring */}
                  <circle
                    cx={node.x}
                    cy={node.y}
                    r={isActive ? 12 : isNeighbor ? 10 : node.primary ? 9.5 : 7.8}
                    fill="#0B0B0B"
                    stroke={isActive ? "#FFB15C" : isNeighbor ? "#FF8A24" : "#F47716"}
                    strokeOpacity={isDimmed ? 0.45 : 1}
                    strokeWidth={isActive ? 2.4 : 1.7}
                    filter={isActive ? "url(#hero-net-glow-strong)" : undefined}
                  />

                  {/* Bright inner core */}
                  <circle
                    cx={node.x}
                    cy={node.y}
                    r={isActive ? 5.2 : node.primary ? 4.2 : 3.4}
                    fill={isActive ? "#FFF0D9" : "#FFB15C"}
                    opacity={isDimmed ? 0.45 : 1}
                    filter={
                      isActive ? "url(#hero-net-glow-strong)" : "url(#hero-net-glow)"
                    }
                  />

                  {/* Crisp Monospace Hub Label */}
                  <text
                    x={node.labelX}
                    y={node.labelY}
                    textAnchor={node.anchor}
                    fill={isActive ? "#FFB15C" : isDimmed ? "#737373" : "#FFFFFF"}
                    fontSize={isActive ? "13" : "12"}
                    fontWeight={isActive ? "700" : "600"}
                    letterSpacing="0.07em"
                    className="font-mono"
                  >
                    {node.name.toUpperCase()}
                  </text>
                  {geo && (
                    <text
                      x={node.labelX}
                      y={node.labelY + 14}
                      textAnchor={node.anchor}
                      fill={isActive ? "#E5C199" : isDimmed ? "#525252" : "#949494"}
                      fontSize="10"
                      className="font-mono"
                    >
                      {geo.lat.toFixed(2)}°N · {geo.lon.toFixed(2)}°E
                    </text>
                  )}
                </g>
              );
            })}
          </svg>

          {/* Floating Glass/Charcoal Hub Inspector Pill (Desktop / Tablet overlay) */}
          {activeHubGeo && (
            <div
              className={`hidden sm:block absolute bottom-4 z-20 w-[332px] max-w-[calc(100%-2rem)] rounded-xl border border-[#F47716]/45 bg-[#0B0B0B]/92 backdrop-blur-md shadow-[0_14px_42px_rgba(0,0,0,0.85),0_0_28px_rgba(244,119,22,0.18)] overflow-hidden transition-all duration-200 motion-reduce:transition-none ${
                dockInspectorLeft ? "left-4" : "right-4"
              }`}
              role="region"
              aria-label={`${activeHubGeo.name} hub details`}
            >
              {/* Luminous top orange-amber gradient accent */}
              <div
                className="h-[2px] w-full bg-gradient-to-r from-[#C2410C] via-[#FF8A24] to-[#FFB15C]"
                aria-hidden="true"
              />
              <div className="p-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <MapPin className="w-3.5 h-3.5 text-[#FF8A24] shrink-0" />
                      <span className="text-sm font-semibold text-white truncate">
                        {activeHubGeo.name}
                      </span>
                      <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded bg-gradient-to-r from-[#F47716]/25 to-[#FFB15C]/15 border border-[#FF8A24]/45 text-[#FFB15C]">
                        {activeHubGeo.shortCode}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] font-mono text-[#A3A3A3]">
                      <span className="text-[#FF8A24]">{activeHubGeo.region} Region</span>
                      <span className="text-[#363636]">·</span>
                      <span>
                        {activeHubGeo.lat.toFixed(4)}° N, {activeHubGeo.lon.toFixed(4)}° E
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-[10px] font-mono text-[#D4D4D4] px-1.5 py-0.5 rounded bg-[#141414] border border-[#2A221C]">
                      {activeCorridorCount} links
                    </span>
                    {pinnedHubId === activeHubGeo.id && (
                      <button
                        type="button"
                        onClick={() => setPinnedHubId(null)}
                        className="p-1 rounded-md text-[#A3A3A3] hover:text-white hover:bg-[#1E1814] transition-colors"
                        aria-label="Close pinned hub inspector"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* 4 Real Operational Zones */}
                <div className="mt-2.5 pt-2.5 border-t border-[#1F1A16]">
                  <div className="text-[9px] font-mono uppercase tracking-[0.14em] text-[#8A8A8A] mb-1.5">
                    4 Operational Zones ({activeHubGeo.state})
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {activeHubGeo.zones.map((zone) => (
                      <div
                        key={zone}
                        className="flex items-center gap-1.5 px-2 py-1 rounded-md bg-[#120D09] border border-[#2C2017] text-[10.5px] text-[#E5E5E5]"
                      >
                        <span
                          className="w-1.5 h-1.5 rounded-full bg-gradient-to-br from-[#FFB15C] to-[#F47716] shrink-0"
                          aria-hidden="true"
                        />
                        <span className="truncate">{zone}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Mobile Hub Inspector Pill (stacks cleanly below canvas on narrow screens) */}
        {activeHubGeo && (
          <div className="sm:hidden border-t border-[#2A1D14] bg-[#0B0B0B] p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <MapPin className="w-3.5 h-3.5 text-[#FF8A24] shrink-0" />
                <span className="text-xs font-semibold text-white truncate">
                  {activeHubGeo.name}
                </span>
                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#F47716]/15 border border-[#FF8A24]/40 text-[#FFB15C]">
                  {activeHubGeo.region}
                </span>
              </div>
              {pinnedHubId === activeHubGeo.id && (
                <button
                  type="button"
                  onClick={() => setPinnedHubId(null)}
                  className="p-1 rounded text-[#A3A3A3] hover:text-white"
                  aria-label="Close pinned hub inspector"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <div className="mt-1 text-[10px] font-mono text-[#8A8A8A]">
              {activeHubGeo.lat.toFixed(4)}° N, {activeHubGeo.lon.toFixed(4)}° E · {activeHubGeo.state}
            </div>
            <div className="mt-2 grid grid-cols-1 gap-1.5">
              {activeHubGeo.zones.map((zone) => (
                <div
                  key={zone}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#120D09] border border-[#2C2017] text-[11px] text-[#E5E5E5]"
                >
                  <span
                    className="w-1.5 h-1.5 rounded-full bg-[#FF8A24] shrink-0"
                    aria-hidden="true"
                  />
                  <span className="truncate">{zone}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Interactive Hub Quick-Inspect Pills + Architectural Legend */}
        <div className="px-4 sm:px-6 py-3 border-t border-[#1E1915] bg-[#080808] flex flex-wrap items-center justify-between gap-3 text-[11px] text-[#8A8A8A]">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <span className="inline-flex items-center gap-1.5">
              <span
                className="w-2 h-2 rounded-full bg-gradient-to-br from-[#FFB15C] to-[#F47716] shadow-[0_0_6px_rgba(244,119,22,0.8)]"
                aria-hidden="true"
              />
              <span>Regional Hub Node</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                className="w-5 h-[2px] rounded-full bg-gradient-to-r from-[#C2410C] via-[#FF8A24] to-[#FFB15C]"
                aria-hidden="true"
              />
              <span>Inter-Hub Corridor</span>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {INDIA_HUBS.map((hub) => {
              const isSelected = activeHubId === hub.id;
              return (
                <button
                  key={hub.id}
                  type="button"
                  onMouseEnter={() => setHoveredHubId(hub.id)}
                  onMouseLeave={() => setHoveredHubId(null)}
                  onClick={() => togglePinHub(hub.id)}
                  className={`px-2 py-0.5 rounded-md text-[10px] font-mono transition-all duration-200 focus:outline-none focus-visible:ring-1 focus-visible:ring-[#FF8A24] ${
                    isSelected
                      ? "bg-gradient-to-r from-[#F47716]/25 via-[#FF8A24]/20 to-[#FFB15C]/15 border border-[#FF8A24]/60 text-[#FFB15C] shadow-[0_0_12px_rgba(244,119,22,0.2)]"
                      : "bg-[#0F0F0F] border border-[#222222] text-[#8A8A8A] hover:text-white hover:border-[#F47716]/40"
                  }`}
                >
                  {hub.shortCode}
                </button>
              );
            })}
          </div>

          <span className="font-mono text-[10px] tracking-wider uppercase text-[#737373]">
            PostGIS Spatial Architecture · Static Hub Coordinates
          </span>
        </div>
      </div>
    </div>
  );
}
