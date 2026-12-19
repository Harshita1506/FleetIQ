"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Compass, MapPin } from "lucide-react";
import {
  buildIndiaSvgPath,
  INDIA_HUBS,
  INTER_HUB_CORRIDORS,
  projectIndiaPoint,
} from "./indiaNetworkData";

const SVG_W = 560;
const SVG_H = 600;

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

export function IndiaNetworkSection() {
  const mapPanelRef = useRef<HTMLDivElement>(null);
  const reducedMotion = usePrefersReducedMotion();

  const [activeHubId, setActiveHubId] = useState<string>("mumbai");
  const [waveTick, setWaveTick] = useState(0);
  const [spotlight, setSpotlight] = useState<{
    xPct: number;
    yPct: number;
    svgX: number;
    svgY: number;
    visible: boolean;
  }>({
    xPct: 50,
    yPct: 50,
    svgX: SVG_W / 2,
    svgY: SVG_H / 2,
    visible: false,
  });

  useEffect(() => {
    if (reducedMotion || typeof window === "undefined") return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      if (now - last >= 33) {
        last = now;
        setWaveTick(now * 0.0014);
      }
      raf = window.requestAnimationFrame(tick);
    };
    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, [reducedMotion]);

  const indiaPath = useMemo(() => buildIndiaSvgPath(SVG_W, SVG_H, 34, 24), []);

  const projectedHubs = useMemo(
    () =>
      INDIA_HUBS.map((hub) => ({
        ...hub,
        ...projectIndiaPoint(hub.lon, hub.lat, SVG_W, SVG_H, 34, 24),
      })),
    []
  );

  const hubMap = useMemo(
    () => new Map(projectedHubs.map((h) => [h.id, h])),
    [projectedHubs]
  );

  const activeHub = hubMap.get(activeHubId) ?? projectedHubs[0];

  const connectedHubIds = useMemo(() => {
    const set = new Set<string>();
    for (const [fromId, toId] of INTER_HUB_CORRIDORS) {
      if (fromId === activeHubId) set.add(toId);
      if (toId === activeHubId) set.add(fromId);
    }
    return set;
  }, [activeHubId]);

  // Label offsets so Mumbai and Pune don't overlap on the west coast
  const labelOffsets: Record<
    string,
    { dx: number; dy: number; anchor: "start" | "end" | "middle" }
  > = {
    delhi: { dx: 13, dy: -6, anchor: "start" },
    mumbai: { dx: -13, dy: -6, anchor: "end" },
    pune: { dx: -13, dy: 15, anchor: "end" },
    hyderabad: { dx: 13, dy: 4, anchor: "start" },
    bengaluru: { dx: -13, dy: 13, anchor: "end" },
    chennai: { dx: 13, dy: 6, anchor: "start" },
  };

  const handlePanelMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = mapPanelRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return;
    const relX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const relY = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    setSpotlight({
      xPct: Number((relX * 100).toFixed(2)),
      yPct: Number((relY * 100).toFixed(2)),
      svgX: Number((relX * SVG_W).toFixed(1)),
      svgY: Number((relY * SVG_H).toFixed(1)),
      visible: true,
    });
  };

  const handlePanelMouseLeave = () => {
    setSpotlight((prev) => ({ ...prev, visible: false }));
  };

  return (
    <section
      id="network"
      className="relative py-20 sm:py-28 border-t border-[#1E1915]/80 bg-transparent overflow-hidden"
    >
      {/* Glowing orange gradient divider */}
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#F47716]/60 to-transparent"
        aria-hidden="true"
      />
      {/* Subtle ambient background glow behind the section */}
      <div
        className="pointer-events-none absolute -top-24 left-1/4 w-[520px] h-[360px] rounded-full blur-3xl opacity-40"
        style={{
          background:
            "radial-gradient(ellipse at center, rgba(244,119,22,0.14) 0%, rgba(194,65,12,0.05) 50%, rgba(5,5,5,0) 75%)",
        }}
        aria-hidden="true"
      />

      <div className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="max-w-2xl">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-[#F47716]/30 bg-[#0B0B0B]/65 backdrop-blur-md text-[11px] font-mono uppercase tracking-[0.2em] text-[#FFB15C] shadow-[0_0_20px_-8px_rgba(244,119,22,0.45)] mb-4">
            <span
              className="w-1.5 h-1.5 rounded-full bg-gradient-to-br from-[#FFB15C] to-[#F47716] shadow-[0_0_8px_rgba(255,138,36,0.9)] shrink-0"
              aria-hidden="true"
            />
            <span>National Hub Coverage</span>
          </div>
          <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-white leading-tight">
            One Connected Network.{" "}
            <span className="bg-gradient-to-r from-[#F47716] via-[#FF8A24] to-[#FFB15C] bg-clip-text text-transparent">
              Six Major Hubs.
            </span>
          </h2>
          <p className="mt-4 text-sm sm:text-base text-[#A3A3A3] leading-relaxed">
            Built on genuine Indian metro coordinates and zone boundaries across North, West, and
            South logistics corridors for consistent regional oversight.
          </p>
        </div>

        <div className="mt-12 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          {/* Left: Geographically Projected India Network SVG Panel */}
          <div
            ref={mapPanelRef}
            onMouseMove={handlePanelMouseMove}
            onMouseLeave={handlePanelMouseLeave}
            className="lg:col-span-6 rounded-2xl border border-[#2B2018] bg-[#0B0B0B]/80 backdrop-blur-md p-4 sm:p-6 relative overflow-hidden shadow-[0_20px_60px_rgba(0,0,0,0.75),0_0_32px_rgba(244,119,22,0.07)]"
          >
            {/* Top luminous orange-amber gradient hairline */}
            <div
              className="pointer-events-none absolute inset-x-0 top-0 h-[1.5px] z-20"
              style={{
                background:
                  "linear-gradient(90deg, rgba(194,65,12,0) 0%, rgba(244,119,22,0.7) 30%, rgba(255,177,92,0.95) 50%, rgba(244,119,22,0.7) 70%, rgba(194,65,12,0) 100%)",
              }}
              aria-hidden="true"
            />

            {/* Cursor-reactive orange spotlight sheen */}
            <div
              className="pointer-events-none absolute inset-0 z-10 transition-opacity duration-300 motion-reduce:transition-none"
              style={{
                opacity: spotlight.visible ? 1 : 0,
                background: `radial-gradient(320px circle at ${spotlight.xPct}% ${spotlight.yPct}%, rgba(255,177,92,0.16) 0%, rgba(255,138,36,0.1) 28%, rgba(244,119,22,0.04) 56%, rgba(11,11,11,0) 78%)`,
              }}
              aria-hidden="true"
            />

            {/* Subtle cursor-reactive border rim sheen */}
            <div
              className="pointer-events-none absolute inset-0 rounded-2xl z-10 transition-opacity duration-300 motion-reduce:transition-none"
              style={{
                opacity: spotlight.visible ? 1 : 0,
                boxShadow: "inset 0 0 0 1px rgba(255,138,36,0.22)",
              }}
              aria-hidden="true"
            />

            <div className="relative z-10 flex items-center justify-between text-[11px] font-mono text-[#8A8A8A] mb-2">
              <span className="inline-flex items-center gap-2 text-white/90">
                <span
                  className="w-1.5 h-1.5 rounded-full bg-[#FF8A24] shadow-[0_0_8px_rgba(255,138,36,0.9)]"
                  aria-hidden="true"
                />
                INDIA GEOGRAPHICAL NETWORK
              </span>
              <span className="text-[#FFB15C]/80">WGS84 · EPSG:4326</span>
            </div>

            <div className="relative z-10 w-full max-w-[460px] mx-auto">
              <svg
                viewBox={`0 0 ${SVG_W} ${SVG_H}`}
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                className="w-full h-auto block"
                role="img"
                aria-label="Map of India displaying six connected FleetIQ hubs: Delhi NCR, Mumbai, Pune, Hyderabad, Bengaluru and Chennai"
              >
                <defs>
                  <filter id="india-map-hub-glow" x="-45%" y="-45%" width="190%" height="190%">
                    <feGaussianBlur stdDeviation="4.5" result="blur" />
                    <feMerge>
                      <feMergeNode in="blur" />
                      <feMergeNode in="SourceGraphic" />
                    </feMerge>
                  </filter>

                  <filter id="india-map-rim-glow" x="-25%" y="-25%" width="150%" height="150%">
                    <feGaussianBlur stdDeviation="3.2" result="blur" />
                    <feMerge>
                      <feMergeNode in="blur" />
                      <feMergeNode in="SourceGraphic" />
                    </feMerge>
                  </filter>

                  <radialGradient id="india-map-bg-glow" cx="44%" cy="54%" r="54%">
                    <stop offset="0%" stopColor="#F47716" stopOpacity="0.18" />
                    <stop offset="48%" stopColor="#C2410C" stopOpacity="0.06" />
                    <stop offset="100%" stopColor="#0B0B0B" stopOpacity="0" />
                  </radialGradient>

                  {/* Rich dark-ember gradient fill for India's silhouette */}
                  <linearGradient id="india-map-landmass-grad" x1="15%" y1="5%" x2="85%" y2="95%">
                    <stop offset="0%" stopColor="#22140B" />
                    <stop offset="45%" stopColor="#140D09" />
                    <stop offset="100%" stopColor="#0B0908" />
                  </linearGradient>

                  {/* Illuminated orange-amber edge highlight on India's outline */}
                  <linearGradient id="india-map-edge-grad" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#FFB15C" stopOpacity="0.88" />
                    <stop offset="35%" stopColor="#FF8A24" stopOpacity="0.82" />
                    <stop offset="72%" stopColor="#F47716" stopOpacity="0.72" />
                    <stop offset="100%" stopColor="#C2410C" stopOpacity="0.65" />
                  </linearGradient>

                  {/* Dynamic warm glow inside India silhouette centered on active hub */}
                  <radialGradient
                    id="india-map-hub-bloom"
                    gradientUnits="userSpaceOnUse"
                    cx={activeHub?.x ?? 240}
                    cy={activeHub?.y ?? 340}
                    r="165"
                  >
                    <stop offset="0%" stopColor="#FF8A24" stopOpacity="0.34" />
                    <stop offset="45%" stopColor="#F47716" stopOpacity="0.13" />
                    <stop offset="100%" stopColor="#C2410C" stopOpacity="0" />
                  </radialGradient>

                  {/* Active corridor gradient */}
                  <linearGradient id="india-map-corridor-grad" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#F47716" />
                    <stop offset="50%" stopColor="#FF8A24" />
                    <stop offset="100%" stopColor="#FFB15C" />
                  </linearGradient>

                  {/* Bright energy pulse filament */}
                  <linearGradient id="india-map-pulse-grad" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stopColor="#F47716" stopOpacity="0.3" />
                    <stop offset="55%" stopColor="#FFB15C" stopOpacity="1" />
                    <stop offset="100%" stopColor="#FFF0D9" stopOpacity="1" />
                  </linearGradient>

                  {/* Active hub beacon bloom */}
                  <radialGradient id="india-map-active-halo" cx="50%" cy="50%" r="50%">
                    <stop offset="0%" stopColor="#FFB15C" stopOpacity="0.85" />
                    <stop offset="42%" stopColor="#FF8A24" stopOpacity="0.38" />
                    <stop offset="100%" stopColor="#F47716" stopOpacity="0" />
                  </radialGradient>

                  <clipPath id="india-map-silhouette-clip">
                    <path d={indiaPath} />
                  </clipPath>
                </defs>

                {/* Subtle lat/lon reference grid */}
                <g stroke="#1D1712" strokeWidth="1" opacity="0.85">
                  {[120, 240, 360, 480].map((y) => (
                    <line key={`h-${y}`} x1="20" y1={y} x2={SVG_W - 20} y2={y} />
                  ))}
                  {[120, 240, 360, 480].map((x) => (
                    <line key={`v-${x}`} x1={x} y1="20" x2={x} y2={SVG_H - 20} />
                  ))}
                </g>

                <circle cx="245" cy="330" r="250" fill="url(#india-map-bg-glow)" />

                {/* Geographical India Outline: Rich Gradient Fill + Active Regional Glow */}
                <path d={indiaPath} fill="url(#india-map-landmass-grad)" />

                {/* Warm internal regional glow clipped cleanly inside India's landmass */}
                <g clipPath="url(#india-map-silhouette-clip)">
                  <circle
                    cx={activeHub?.x ?? 240}
                    cy={activeHub?.y ?? 340}
                    r="165"
                    fill="url(#india-map-hub-bloom)"
                  />
                </g>

                {/* Illuminated orange outer aura edge on India's silhouette */}
                <path
                  d={indiaPath}
                  fill="none"
                  stroke="url(#india-map-edge-grad)"
                  strokeWidth="3.6"
                  strokeOpacity="0.32"
                  strokeLinejoin="round"
                  filter="url(#india-map-rim-glow)"
                />

                {/* Crisp luminous orange-amber silhouette border */}
                <path
                  d={indiaPath}
                  fill="none"
                  stroke="url(#india-map-edge-grad)"
                  strokeWidth="1.7"
                  strokeLinejoin="round"
                />

                {/* Inter-Hub Connecting Lines + Animated Energy Pulses on Active Corridors */}
                {INTER_HUB_CORRIDORS.map(([fromId, toId], idx) => {
                  const a = hubMap.get(fromId);
                  const b = hubMap.get(toId);
                  if (!a || !b) return null;
                  const isConnected = fromId === activeHubId || toId === activeHubId;
                  const baseMidX = (a.x + b.x) / 2;
                  const baseMidY = (a.y + b.y) / 2 - 16;
                  let midX = baseMidX;
                  let midY = baseMidY;
                  if (!reducedMotion) {
                    const dxChord = b.x - a.x;
                    const dyChord = b.y - a.y;
                    const len = Math.hypot(dxChord, dyChord) || 1;
                    const sway = Math.sin(waveTick + idx * 0.9) * 6.5;
                    midX += (-dyChord / len) * sway;
                    midY += (dxChord / len) * sway;

                    if (spotlight.visible) {
                      const dx = spotlight.svgX - baseMidX;
                      const dy = spotlight.svgY - baseMidY;
                      const dist = Math.hypot(dx, dy);
                      if (dist < 180) {
                        const strength = (1 - dist / 180) ** 1.3;
                        midX += Math.max(-28, Math.min(28, dx * 0.36 * strength));
                        midY += Math.max(-28, Math.min(28, dy * 0.36 * strength));
                      }
                    }
                  }
                  const d = `M ${a.x} ${a.y} Q ${midX.toFixed(1)} ${midY.toFixed(1)} ${b.x} ${b.y}`;

                  return (
                    <g key={`${fromId}-${toId}`}>
                      {/* Base structural corridor */}
                      <path
                        d={d}
                        stroke={isConnected ? "url(#india-map-corridor-grad)" : "#F47716"}
                        strokeOpacity={isConnected ? 0.88 : 0.22}
                        strokeWidth={isConnected ? 2.4 : 1.2}
                        strokeDasharray={isConnected ? undefined : "4 5"}
                        fill="none"
                        filter={isConnected ? "url(#india-map-hub-glow)" : undefined}
                        className="transition-all duration-300 motion-reduce:transition-none"
                      />

                      {/* Soft ember glow + animated energy pulse lines along active corridors */}
                      {isConnected && (
                        <>
                          <path
                            d={d}
                            stroke="#FF8A24"
                            strokeOpacity="0.32"
                            strokeWidth="6.2"
                            fill="none"
                            filter="url(#india-map-hub-glow)"
                          />
                          <path
                            d={d}
                            stroke="url(#india-map-pulse-grad)"
                            strokeWidth="2.6"
                            strokeLinecap="round"
                            fill="none"
                            className="landing-route-flow"
                            filter="url(#india-map-hub-glow)"
                          />
                          {!reducedMotion && (
                            <path
                              d={d}
                              stroke="#FFF0D9"
                              strokeOpacity="0.92"
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeDasharray="16 164"
                              fill="none"
                              filter="url(#india-map-hub-glow)"
                            >
                              <animate
                                attributeName="stroke-dashoffset"
                                from="180"
                                to="0"
                                dur="2.2s"
                                begin={`${(idx % 4) * 0.45}s`}
                                repeatCount="indefinite"
                              />
                            </path>
                          )}
                        </>
                      )}
                    </g>
                  );
                })}

                {/* 6 Metro Hub Markers with Concentric Pulsing Beacon Rings on Active Hub */}
                {projectedHubs.map((hub) => {
                  const isActive = hub.id === activeHubId;
                  const isConnectedPeer = connectedHubIds.has(hub.id);
                  const offset = labelOffsets[hub.id] ?? {
                    dx: 12,
                    dy: 4,
                    anchor: "start",
                  };

                  return (
                    <g
                      key={hub.id}
                      onMouseEnter={() => setActiveHubId(hub.id)}
                      onClick={() => setActiveHubId(hub.id)}
                      className="cursor-pointer outline-none"
                      role="button"
                      tabIndex={0}
                      aria-label={`Inspect ${hub.name} hub`}
                      aria-pressed={isActive}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setActiveHubId(hub.id);
                        }
                      }}
                    >
                      {/* Generous invisible hit area */}
                      <circle cx={hub.x} cy={hub.y} r="22" fill="transparent" />

                      {/* Concentric pulsing beacon rings on the active hub */}
                      {isActive && !reducedMotion && (
                        <>
                          <circle
                            cx={hub.x}
                            cy={hub.y}
                            r="9"
                            stroke="#FFB15C"
                            strokeWidth="1.8"
                            fill="none"
                          >
                            <animate
                              attributeName="r"
                              from="9"
                              to="34"
                              dur="2.1s"
                              repeatCount="indefinite"
                            />
                            <animate
                              attributeName="opacity"
                              from="0.9"
                              to="0"
                              dur="2.1s"
                              repeatCount="indefinite"
                            />
                          </circle>
                          <circle
                            cx={hub.x}
                            cy={hub.y}
                            r="9"
                            stroke="#FF8A24"
                            strokeWidth="1.4"
                            fill="none"
                          >
                            <animate
                              attributeName="r"
                              from="9"
                              to="46"
                              dur="2.1s"
                              begin="0.7s"
                              repeatCount="indefinite"
                            />
                            <animate
                              attributeName="opacity"
                              from="0.7"
                              to="0"
                              dur="2.1s"
                              begin="0.7s"
                              repeatCount="indefinite"
                            />
                          </circle>
                          <circle
                            cx={hub.x}
                            cy={hub.y}
                            r="9"
                            stroke="#F47716"
                            strokeWidth="1.1"
                            fill="none"
                          >
                            <animate
                              attributeName="r"
                              from="9"
                              to="56"
                              dur="2.1s"
                              begin="1.4s"
                              repeatCount="indefinite"
                            />
                            <animate
                              attributeName="opacity"
                              from="0.48"
                              to="0"
                              dur="2.1s"
                              begin="1.4s"
                              repeatCount="indefinite"
                            />
                          </circle>
                        </>
                      )}

                      {/* Reduced-motion static concentric beacon rings */}
                      {isActive && reducedMotion && (
                        <>
                          <circle
                            cx={hub.x}
                            cy={hub.y}
                            r="18"
                            stroke="#FFB15C"
                            strokeWidth="1.4"
                            strokeOpacity="0.65"
                            fill="none"
                          />
                          <circle
                            cx={hub.x}
                            cy={hub.y}
                            r="28"
                            stroke="#F47716"
                            strokeWidth="1"
                            strokeOpacity="0.35"
                            fill="none"
                          />
                        </>
                      )}

                      {/* Warm radial beacon halo */}
                      {isActive && (
                        <circle
                          cx={hub.x}
                          cy={hub.y}
                          r="24"
                          fill="url(#india-map-active-halo)"
                          className="landing-node-halo"
                        />
                      )}

                      {/* Outer ring */}
                      <circle
                        cx={hub.x}
                        cy={hub.y}
                        r={isActive ? 8.5 : isConnectedPeer ? 6.5 : 5.5}
                        fill="#050505"
                        stroke={
                          isActive
                            ? "#FFB15C"
                            : isConnectedPeer
                            ? "#FF8A24"
                            : "#F47716"
                        }
                        strokeWidth={isActive ? 2.2 : 1.6}
                        filter={isActive ? "url(#india-map-hub-glow)" : undefined}
                      />

                      {/* Inner luminous core */}
                      <circle
                        cx={hub.x}
                        cy={hub.y}
                        r={isActive ? 4 : isConnectedPeer ? 3 : 2.5}
                        fill={isActive ? "#FFF0D9" : isConnectedPeer ? "#FFB15C" : "#F47716"}
                        filter={
                          isActive || isConnectedPeer
                            ? "url(#india-map-hub-glow)"
                            : undefined
                        }
                      />

                      {/* Hub label */}
                      <text
                        x={hub.x + offset.dx}
                        y={hub.y + offset.dy}
                        textAnchor={offset.anchor}
                        fill={
                          isActive
                            ? "#FFB15C"
                            : isConnectedPeer
                            ? "#F5F5F5"
                            : "#A3A3A3"
                        }
                        fontSize={isActive ? "13" : "11"}
                        fontWeight={isActive ? "700" : isConnectedPeer ? "600" : "500"}
                        className="font-mono transition-colors"
                      >
                        {hub.name}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>

            {/* Subtle footer coordinate strip inside map panel */}
            <div className="relative z-10 mt-2 pt-3 border-t border-[#1E1915] flex flex-wrap items-center justify-between gap-2 text-[10.5px] font-mono text-[#7A7A7A]">
              <span className="inline-flex items-center gap-1.5 text-[#D4D4D4]">
                <Compass className="w-3.5 h-3.5 text-[#FF8A24]" />
                <span>
                  {activeHub.name}: {activeHub.lat.toFixed(4)}° N, {activeHub.lon.toFixed(4)}° E
                </span>
              </span>
              <span className="text-[#FF8A24]/90">
                {connectedHubIds.size} Active Corridors
              </span>
            </div>
          </div>

          {/* Right: 6 Interactive Hub Cards + Vibrant Zone Detail Panel */}
          <div className="lg:col-span-6 space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {projectedHubs.map((hub) => {
                const isActive = hub.id === activeHubId;
                const isConnectedPeer = connectedHubIds.has(hub.id);
                return (
                  <button
                    key={hub.id}
                    type="button"
                    onMouseEnter={() => setActiveHubId(hub.id)}
                    onFocus={() => setActiveHubId(hub.id)}
                    onClick={() => setActiveHubId(hub.id)}
                    aria-pressed={isActive}
                    className={`group relative overflow-hidden text-left p-4 rounded-xl border backdrop-blur-md transition-all duration-200 motion-reduce:transition-none focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF8A24] ${
                      isActive
                        ? "bg-gradient-to-br from-[#1C1109]/90 via-[#130C08]/85 to-[#0B0B0B]/80 border-[#FF8A24]/75 shadow-[0_0_26px_rgba(244,119,22,0.18),inset_0_1px_0_rgba(255,177,92,0.25)]"
                        : isConnectedPeer
                        ? "bg-[#0E0B09]/80 border-[#F47716]/30 hover:border-[#FF8A24]/55 hover:bg-[#140E0A]/85"
                        : "bg-[#0B0B0B]/75 border-[#222222] hover:border-[#F47716]/45 hover:bg-[#100C09]/85"
                    }`}
                  >
                    {/* Vibrant orange gradient accent top hairline on active card */}
                    {isActive && (
                      <div
                        className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-[#C2410C] via-[#FF8A24] to-[#FFB15C]"
                        aria-hidden="true"
                      />
                    )}

                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 text-sm font-semibold text-white">
                        <span
                          className={`inline-flex items-center justify-center w-6 h-6 rounded-md border transition-colors ${
                            isActive
                              ? "bg-gradient-to-br from-[#FF8A24]/25 to-[#C2410C]/20 border-[#FF8A24]/50 text-[#FFB15C]"
                              : isConnectedPeer
                              ? "bg-[#18110B] border-[#F47716]/30 text-[#FF8A24]"
                              : "bg-[#121212] border-[#242424] text-[#737373] group-hover:text-[#FF8A24]"
                          }`}
                        >
                          <MapPin className="w-3.5 h-3.5" />
                        </span>
                        <span>{hub.name}</span>
                      </span>
                      <span
                        className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded-md border transition-colors ${
                          isActive
                            ? "text-[#FFB15C] border-[#FF8A24]/50 bg-gradient-to-r from-[#F47716]/25 to-[#FFB15C]/15"
                            : isConnectedPeer
                            ? "text-[#FF8A24]/90 border-[#F47716]/30 bg-[#F47716]/10"
                            : "text-[#A3A3A3] border-[#242424] bg-[#111111]"
                        }`}
                      >
                        {hub.region}
                      </span>
                    </div>

                    <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px] font-mono">
                      <span className={isActive ? "text-[#D9C2AC]" : "text-[#7A7A7A]"}>
                        {hub.lat.toFixed(4)}° N, {hub.lon.toFixed(4)}° E · {hub.state}
                      </span>
                      {isConnectedPeer && !isActive && (
                        <span
                          className="w-1.5 h-1.5 rounded-full bg-[#FF8A24] shadow-[0_0_6px_rgba(255,138,36,0.8)] shrink-0"
                          title="Direct corridor link to selected hub"
                          aria-hidden="true"
                        />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Active Hub Zone Detail Box */}
            {activeHub && (
              <div className="relative overflow-hidden p-5 rounded-xl border border-[#F47716]/40 bg-gradient-to-br from-[#140D08]/85 via-[#0D0A08]/82 to-[#0B0B0B]/80 backdrop-blur-md shadow-[0_14px_40px_rgba(0,0,0,0.6),0_0_24px_rgba(244,119,22,0.1)]">
                {/* Top orange-amber gradient accent bar */}
                <div
                  className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-[#C2410C] via-[#F47716] to-[#FFB15C]"
                  aria-hidden="true"
                />

                <div className="flex flex-wrap items-center justify-between gap-2 mb-3.5">
                  <div>
                    <div className="text-[11px] font-mono uppercase tracking-[0.16em] bg-gradient-to-r from-[#F47716] via-[#FF8A24] to-[#FFB15C] bg-clip-text text-transparent font-semibold">
                      Selected Metro Hub
                    </div>
                    <div className="text-base font-semibold text-white mt-0.5">
                      {activeHub.name} Operational Zones
                    </div>
                  </div>
                  <span className="text-xs font-mono px-2.5 py-1 rounded-md bg-gradient-to-r from-[#F47716]/20 to-[#FFB15C]/10 border border-[#FF8A24]/40 text-[#FFB15C]">
                    {activeHub.shortCode} · {activeHub.state}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {activeHub.zones.map((zone, idx) => (
                    <div
                      key={zone}
                      className="group relative flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg bg-gradient-to-r from-[#19100A] via-[#130D09] to-[#0F0F0F] border border-[#F47716]/28 hover:border-[#FF8A24]/70 hover:from-[#23150C] hover:shadow-[0_0_16px_rgba(244,119,22,0.16)] transition-all duration-200 motion-reduce:transition-none text-xs text-[#EFEFEF]"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2 h-2 rounded-full bg-gradient-to-br from-[#FFB15C] to-[#F47716] shadow-[0_0_8px_rgba(255,138,36,0.8)] shrink-0"
                          aria-hidden="true"
                        />
                        <span className="truncate font-medium">{zone}</span>
                      </div>
                      <span className="text-[10px] font-mono text-[#FF8A24]/80 shrink-0">
                        0{idx + 1}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
