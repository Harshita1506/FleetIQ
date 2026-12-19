"use client";

import { type CSSProperties, useEffect, useRef } from "react";

export interface InteractiveBackgroundProps {
  variant?: "landing" | "login";
  className?: string;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  baseVx: number;
  baseVy: number;
  radius: number;
  depth: number;
  phase: number;
  pulseSpeed: number;
  rgb: readonly [number, number, number];
}

interface EnergyStream {
  startXRatio: number;
  startYRatio: number;
  ctrlXRatio: number;
  ctrlYRatio: number;
  endXRatio: number;
  endYRatio: number;
  progress: number;
  speed: number;
  tailLength: number;
  phase: number;
  amplitude: number;
  width: number;
  offsets: number[];
  vels: number[];
  energy: number;
}

const STREAM_NODES = 21;

interface ClickRipple {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  alpha: number;
  lineWidth: number;
}

const PARTICLE_PALETTE: ReadonlyArray<readonly [number, number, number]> = [
  [244, 119, 22], // #F47716 primary FleetIQ orange
  [244, 119, 22],
  [255, 138, 36], // #FF8A24 vivid amber-orange
  [255, 138, 36],
  [255, 177, 92], // #FFB15C warm amber highlight
  [234, 88, 12],  // #EA580C deep ember
  [255, 241, 223], // soft warm ivory
];

const INTERACTIVE_SELECTOR =
  'a, button, [role="button"], input, select, textarea, summary, [data-magnetic]';

function seededUnit(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

function createParticles(width: number, height: number, isLogin: boolean): Particle[] {
  const isMobile = width < 768;
  const count = isMobile ? 35 : isLogin ? 62 : 76;
  const particles: Particle[] = [];

  for (let i = 0; i < count; i += 1) {
    const r1 = seededUnit(i * 7 + 1);
    const r2 = seededUnit(i * 7 + 2);
    const r3 = seededUnit(i * 7 + 3);
    const r4 = seededUnit(i * 7 + 4);
    const r5 = seededUnit(i * 7 + 5);
    const r6 = seededUnit(i * 7 + 6);

    const depth = 0.35 + r3 * 0.65;
    const angle = r4 * Math.PI * 2;
    const speed = (0.16 + depth * 0.36) * (isMobile ? 0.85 : 1);
    const baseVx = Math.cos(angle) * speed * 0.85 + 0.08 * depth;
    const baseVy = Math.sin(angle) * speed * 0.72 - 0.1 * depth;
    const paletteIdx = Math.floor(r5 * PARTICLE_PALETTE.length) % PARTICLE_PALETTE.length;

    particles.push({
      x: r1 * width,
      y: r2 * height,
      vx: baseVx,
      vy: baseVy,
      baseVx,
      baseVy,
      radius: 1.05 + depth * 1.85,
      depth,
      phase: r6 * Math.PI * 2,
      pulseSpeed: 0.015 + r3 * 0.022,
      rgb: PARTICLE_PALETTE[paletteIdx],
    });
  }

  return particles;
}

function createEnergyStreams(isMobile: boolean): EnergyStream[] {
  const makeNodes = () => new Array<number>(STREAM_NODES).fill(0);

  const allStreams: EnergyStream[] = [
    {
      startXRatio: -0.06,
      startYRatio: 0.72,
      ctrlXRatio: 0.42,
      ctrlYRatio: 0.18,
      endXRatio: 1.08,
      endYRatio: 0.32,
      progress: 0.12,
      speed: 0.0026,
      tailLength: 0.24,
      phase: 0.4,
      amplitude: 34,
      width: 1.9,
      offsets: makeNodes(),
      vels: makeNodes(),
      energy: 0,
    },
    {
      startXRatio: 1.06,
      startYRatio: 0.14,
      ctrlXRatio: 0.56,
      ctrlYRatio: 0.64,
      endXRatio: -0.08,
      endYRatio: 0.46,
      progress: 0.58,
      speed: 0.0021,
      tailLength: 0.22,
      phase: 2.1,
      amplitude: 28,
      width: 1.6,
      offsets: makeNodes(),
      vels: makeNodes(),
      energy: 0,
    },
    {
      startXRatio: 0.08,
      startYRatio: 1.06,
      ctrlXRatio: 0.52,
      ctrlYRatio: 0.48,
      endXRatio: 0.96,
      endYRatio: -0.06,
      progress: 0.34,
      speed: 0.0029,
      tailLength: 0.2,
      phase: 4.0,
      amplitude: 30,
      width: 1.5,
      offsets: makeNodes(),
      vels: makeNodes(),
      energy: 0,
    },
    {
      startXRatio: -0.05,
      startYRatio: 0.24,
      ctrlXRatio: 0.48,
      ctrlYRatio: 0.08,
      endXRatio: 1.05,
      endYRatio: 0.78,
      progress: 0.82,
      speed: 0.0019,
      tailLength: 0.23,
      phase: 5.3,
      amplitude: 26,
      width: 1.4,
      offsets: makeNodes(),
      vels: makeNodes(),
      energy: 0,
    },
  ];

  return isMobile ? allStreams.slice(0, 3) : allStreams;
}

function evalQuadBezier(
  t: number,
  x0: number,
  y0: number,
  cx: number,
  cy: number,
  x1: number,
  y1: number
): [number, number] {
  const inv = 1 - t;
  const x = inv * inv * x0 + 2 * inv * t * cx + t * t * x1;
  const y = inv * inv * y0 + 2 * inv * t * cy + t * t * y1;
  return [x, y];
}

function evalQuadBezierNormal(
  t: number,
  x0: number,
  y0: number,
  cx: number,
  cy: number,
  x1: number,
  y1: number
): [number, number] {
  const tx = 2 * (1 - t) * (cx - x0) + 2 * t * (x1 - cx);
  const ty = 2 * (1 - t) * (cy - y0) + 2 * t * (y1 - cy);
  const len = Math.hypot(tx, ty) || 1;
  return [-ty / len, tx / len];
}

function sampleSplinePoint(
  pts: ReadonlyArray<readonly [number, number]>,
  t: number
): [number, number] {
  const clamped = Math.min(Math.max(t, 0), 1);
  const scaled = clamped * (pts.length - 1);
  const idx = Math.min(Math.floor(scaled), pts.length - 2);
  const frac = scaled - idx;
  const [ax, ay] = pts[idx];
  const [bx, by] = pts[idx + 1];
  return [ax + (bx - ax) * frac, ay + (by - ay) * frac];
}

export function InteractiveBackground({
  variant = "landing",
  className = "",
}: InteractiveBackgroundProps) {
  const layerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const ringRef = useRef<HTMLDivElement>(null);
  const isLogin = variant === "login";

  useEffect(() => {
    const el = layerRef.current;
    const canvas = canvasRef.current;
    const ringEl = ringRef.current;
    if (!el || !canvas || typeof window === "undefined") return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const coarsePointerQuery = window.matchMedia("(pointer: coarse)");

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    let particles = createParticles(width, height, isLogin);
    let streams = createEnergyStreams(width < 768);
    const ripples: ClickRipple[] = [];

    let isPointerActive = false;
    let isHoveringInteractive = false;
    let isPointerPressed = false;

    let targetX = width * 0.5;
    let targetY = height * 0.38;
    let spotX = targetX;
    let spotY = targetY;
    let prevSpotX = targetX;
    let prevSpotY = targetY;
    let cursorVx = 0;
    let cursorVy = 0;
    let ringX = targetX;
    let ringY = targetY;
    let ringScale = 1;
    let targetOpacity = 0;
    let currentOpacity = 0;
    let targetPx = 0;
    let targetPy = 0;
    let currentPx = 0;
    let currentPy = 0;

    let rafId: number | null = null;
    let frameCount = 0;

    const configureCanvasSize = () => {
      const prevWidth = Math.max(width, 1);
      const prevHeight = Math.max(height, 1);
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);

      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const targetCount = width < 768 ? 35 : isLogin ? 62 : 76;
      if (Math.abs(particles.length - targetCount) > 8) {
        particles = createParticles(width, height, isLogin);
        streams = createEnergyStreams(width < 768);
      } else {
        const sx = width / prevWidth;
        const sy = height / prevHeight;
        for (let i = 0; i < particles.length; i += 1) {
          particles[i].x *= sx;
          particles[i].y *= sy;
        }
      }
    };

    const drawFrame = (animate: boolean) => {
      ctx.clearRect(0, 0, width, height);

      const isMobile = width < 768;
      const finePointer = !coarsePointerQuery.matches && !reducedMotionQuery.matches;
      const hasCursorInfluence = finePointer && currentOpacity > 0.04;
      const time = frameCount * 0.016;

      // 1. Elastic, pluckable orange light strings & sweeping kinetic energy arcs
      const stringInfluenceRadius = 195;
      const stringInfluenceRadiusSq = stringInfluenceRadius * stringInfluenceRadius;

      for (let i = 0; i < streams.length; i += 1) {
        const s = streams[i];
        if (animate) {
          s.progress += s.speed;
          if (s.progress > 1 + s.tailLength) {
            s.progress = -0.08;
          }
          s.energy *= 0.94;
        }

        const x0 = s.startXRatio * width;
        const y0 = s.startYRatio * height;
        const cx = s.ctrlXRatio * width + Math.cos(time * 0.65 + s.phase) * s.amplitude;
        const cy = s.ctrlYRatio * height + Math.sin(time * 0.78 + s.phase) * s.amplitude;
        const x1 = s.endXRatio * width;
        const y1 = s.endYRatio * height;

        // Update spring-mass-damper physics along interior string nodes
        if (animate) {
          const prevOffsets = s.offsets.slice();
          let maxDisp = 0;

          for (let k = 1; k < STREAM_NODES - 1; k += 1) {
            const t = k / (STREAM_NODES - 1);
            const [bx, by] = evalQuadBezier(t, x0, y0, cx, cy, x1, y1);
            const [nx, ny] = evalQuadBezierNormal(t, x0, y0, cx, cy, x1, y1);

            // Wave propagation coupling + restoring tension
            const neighborForce = (prevOffsets[k - 1] + prevOffsets[k + 1] - 2 * prevOffsets[k]) * 0.24;
            const restoreForce = -prevOffsets[k] * 0.036;
            let acc = neighborForce + restoreForce;

            // Cursor swipe pluck + elastic bend when cursor moves near the string
            if (hasCursorInfluence) {
              const px = bx + nx * prevOffsets[k];
              const py = by + ny * prevOffsets[k];
              const dx = px - spotX;
              const dy = py - spotY;
              const distSq = dx * dx + dy * dy;

              if (distSq < stringInfluenceRadiusSq) {
                const dist = Math.sqrt(distSq) || 1;
                const falloff = 1 - dist / stringInfluenceRadius;
                const falloffSq = falloff * falloff;

                // Pluck velocity along the string normal when swiping across it
                const vDotN = cursorVx * nx + cursorVy * ny;
                acc += vDotN * falloffSq * 0.42;

                // Gentle elastic bow away from hovering cursor
                const sideSign = dx * nx + dy * ny >= 0 ? 1 : -1;
                const bowStrength = isPointerPressed ? 3.2 : 1.75;
                acc += sideSign * falloffSq * bowStrength;

                s.energy = Math.min(1, s.energy + falloff * 0.14);
              }
            }

            s.vels[k] = (s.vels[k] + acc) * 0.915;
            s.offsets[k] = Math.max(-95, Math.min(95, prevOffsets[k] + s.vels[k]));
            maxDisp = Math.max(maxDisp, Math.abs(s.offsets[k]));
          }

          if (maxDisp > 3) {
            s.energy = Math.min(1, Math.max(s.energy, Math.min(1, maxDisp / 42)));
          }
        }

        // Compute displaced spline points with organic ambient wave undulation
        const pts: Array<[number, number]> = new Array(STREAM_NODES);
        for (let k = 0; k < STREAM_NODES; k += 1) {
          const t = k / (STREAM_NODES - 1);
          const [bx, by] = evalQuadBezier(t, x0, y0, cx, cy, x1, y1);
          const [nx, ny] = evalQuadBezierNormal(t, x0, y0, cx, cy, x1, y1);
          const envelope = Math.sin(t * Math.PI);
          const idleWave = animate
            ? (Math.sin(t * 7.2 - time * 1.45 + s.phase) * 11.5 +
                Math.cos(t * 11.5 + time * 1.05 + s.phase * 1.4) * 5.2) *
              envelope
            : 0;
          const totalOffset = (s.offsets[k] + idleWave) * envelope;
          pts[k] = [bx + nx * totalOffset, by + ny * totalOffset];
        }

        // Draw smooth flexible string spline
        const traceSmoothSpline = () => {
          ctx.beginPath();
          ctx.moveTo(pts[0][0], pts[0][1]);
          for (let k = 1; k < pts.length - 1; k += 1) {
            const midX = (pts[k][0] + pts[k + 1][0]) * 0.5;
            const midY = (pts[k][1] + pts[k + 1][1]) * 0.5;
            ctx.quadraticCurveTo(pts[k][0], pts[k][1], midX, midY);
          }
          ctx.lineTo(pts[pts.length - 1][0], pts[pts.length - 1][1]);
        };

        // Soft glowing aura when string is plucked or flexed
        if (s.energy > 0.04) {
          traceSmoothSpline();
          ctx.strokeStyle = `rgba(255, 138, 36, ${(0.06 + s.energy * 0.2).toFixed(3)})`;
          ctx.lineWidth = 3.2 + s.energy * 3.8;
          ctx.lineCap = "round";
          ctx.stroke();
        }

        // Crisp luminous elastic string filament
        traceSmoothSpline();
        const baseAlpha = isLogin ? 0.1 : 0.135;
        const stringAlpha = Math.min(0.62, baseAlpha + s.energy * 0.38);
        ctx.strokeStyle =
          s.energy > 0.25
            ? `rgba(255, 177, 92, ${stringAlpha.toFixed(3)})`
            : `rgba(244, 119, 22, ${stringAlpha.toFixed(3)})`;
        ctx.lineWidth = 1.15 + s.energy * 0.95;
        ctx.lineCap = "round";
        ctx.stroke();

        // Traveling luminous comet segment riding directly along the flexing string
        const headT = Math.min(Math.max(s.progress, 0), 1);
        const tailT = Math.min(Math.max(s.progress - s.tailLength, 0), 1);

        if (headT > tailT + 0.005) {
          const segments = 16;
          const [tx, ty] = sampleSplinePoint(pts, tailT);
          const [hx, hy] = sampleSplinePoint(pts, headT);

          const grad = ctx.createLinearGradient(tx, ty, hx, hy);
          grad.addColorStop(0, "rgba(234, 88, 12, 0)");
          grad.addColorStop(0.45, "rgba(244, 119, 22, 0.28)");
          grad.addColorStop(0.82, "rgba(255, 138, 36, 0.72)");
          grad.addColorStop(1, "rgba(255, 177, 92, 0.96)");

          ctx.beginPath();
          ctx.moveTo(tx, ty);
          for (let step = 1; step <= segments; step += 1) {
            const sampleT = tailT + ((headT - tailT) * step) / segments;
            const [px, py] = sampleSplinePoint(pts, sampleT);
            ctx.lineTo(px, py);
          }
          ctx.strokeStyle = grad;
          ctx.lineWidth = s.width + s.energy * 0.85;
          ctx.lineCap = "round";
          ctx.stroke();

          // Radiant packet head glow
          if (s.progress > 0 && s.progress < 1) {
            ctx.beginPath();
            ctx.arc(hx, hy, 7.5 + s.energy * 3, 0, Math.PI * 2);
            ctx.fillStyle = "rgba(244, 119, 22, 0.24)";
            ctx.fill();

            ctx.beginPath();
            ctx.arc(hx, hy, 2.5, 0, Math.PI * 2);
            ctx.fillStyle = "rgba(255, 226, 184, 0.95)";
            ctx.fill();
          }
        }
      }

      // 2. Update particle physics (continuous gentle drift + cursor gravitational pull)
      const attractRadius = 225;
      const attractRadiusSq = attractRadius * attractRadius;

      if (animate) {
        for (let i = 0; i < particles.length; i += 1) {
          const p = particles[i];
          p.phase += p.pulseSpeed;

          // Gently relax toward base ambient drift
          p.vx += (p.baseVx - p.vx) * 0.025;
          p.vy += (p.baseVy - p.vy) * 0.025;

          if (hasCursorInfluence) {
            const dx = spotX - p.x;
            const dy = spotY - p.y;
            const distSq = dx * dx + dy * dy;

            if (distSq > 676 && distSq < attractRadiusSq) {
              const dist = Math.sqrt(distSq);
              const pull = (1 - dist / attractRadius) * 0.042 * p.depth * currentOpacity;
              p.vx += (dx / dist) * pull;
              p.vy += (dy / dist) * pull;
            } else if (distSq > 1 && distSq <= 676) {
              // Gentle inner orbit cushion so nodes don't collapse on a single point
              const dist = Math.sqrt(distSq);
              p.vx -= (dx / dist) * 0.03;
              p.vy -= (dy / dist) * 0.03;
            }
          }

          // Clamp max velocity for smooth telemetry motion
          const speedSq = p.vx * p.vx + p.vy * p.vy;
          if (speedSq > 4.4) {
            const inv = 2.1 / Math.sqrt(speedSq);
            p.vx *= inv;
            p.vy *= inv;
          }

          p.x += p.vx;
          p.y += p.vy;

          const margin = 24;
          if (p.x < -margin) p.x = width + margin;
          else if (p.x > width + margin) p.x = -margin;
          if (p.y < -margin) p.y = height + margin;
          else if (p.y > height + margin) p.y = -margin;
        }
      }

      // 3. Particle-to-particle constellation filaments
      const linkDist = isMobile ? 100 : 132;
      const linkDistSq = linkDist * linkDist;
      const cursorBoostDistSq = 250 * 250;

      ctx.lineCap = "round";
      for (let i = 0; i < particles.length; i += 1) {
        const a = particles[i];
        for (let j = i + 1; j < particles.length; j += 1) {
          const b = particles[j];
          const dx = a.x - b.x;
          const dy = a.y - b.y;
          const distSq = dx * dx + dy * dy;
          if (distSq > linkDistSq) continue;

          const dist = Math.sqrt(distSq);
          const factor = 1 - dist / linkDist;

          let boost = 0;
          if (hasCursorInfluence) {
            const midX = (a.x + b.x) * 0.5;
            const midY = (a.y + b.y) * 0.5;
            const cdx = midX - spotX;
            const cdy = midY - spotY;
            const cDistSq = cdx * cdx + cdy * cdy;
            if (cDistSq < cursorBoostDistSq) {
              boost = (1 - Math.sqrt(cDistSq) / 250) * currentOpacity;
            }
          }

          const alpha = factor * (0.17 + boost * 0.36);
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.strokeStyle =
            boost > 0.25
              ? `rgba(255, 166, 78, ${alpha.toFixed(3)})`
              : `rgba(244, 119, 22, ${alpha.toFixed(3)})`;
          ctx.lineWidth = 0.7 + boost * 0.65;
          ctx.stroke();
        }
      }

      // 4. Cursor-to-particle luminous filaments (#F47716 -> #FFB15C)
      if (hasCursorInfluence) {
        const cursorLinkDist = 215;
        const cursorLinkDistSq = cursorLinkDist * cursorLinkDist;

        for (let i = 0; i < particles.length; i += 1) {
          const p = particles[i];
          const dx = p.x - spotX;
          const dy = p.y - spotY;
          const distSq = dx * dx + dy * dy;
          if (distSq > cursorLinkDistSq) continue;

          const dist = Math.sqrt(distSq);
          const factor = (1 - dist / cursorLinkDist) * currentOpacity;

          const grad = ctx.createLinearGradient(spotX, spotY, p.x, p.y);
          grad.addColorStop(0, `rgba(255, 177, 92, ${(factor * 0.64).toFixed(3)})`);
          grad.addColorStop(0.55, `rgba(255, 138, 36, ${(factor * 0.42).toFixed(3)})`);
          grad.addColorStop(1, `rgba(244, 119, 22, ${(factor * 0.16).toFixed(3)})`);

          ctx.beginPath();
          ctx.moveTo(spotX, spotY);
          ctx.lineTo(p.x, p.y);
          ctx.strokeStyle = grad;
          ctx.lineWidth = 0.85 + factor * 0.9;
          ctx.stroke();
        }
      }

      // 5. Render glowing particles with pulsing luminescence
      for (let i = 0; i < particles.length; i += 1) {
        const p = particles[i];
        const pulse = 0.68 + 0.32 * Math.sin(p.phase);

        let proximityGlow = 0;
        if (hasCursorInfluence) {
          const dx = p.x - spotX;
          const dy = p.y - spotY;
          const distSq = dx * dx + dy * dy;
          if (distSq < attractRadiusSq) {
            proximityGlow = (1 - Math.sqrt(distSq) / attractRadius) * currentOpacity;
          }
        }

        const [r, g, b] = p.rgb;
        const coreAlpha = Math.min(1, (0.45 + p.depth * 0.45) * pulse + proximityGlow * 0.35);
        const haloRadius = p.radius * (3.1 + proximityGlow * 1.9);

        // Soft outer ember halo
        ctx.beginPath();
        ctx.arc(p.x, p.y, haloRadius, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${(coreAlpha * 0.18).toFixed(3)})`;
        ctx.fill();

        // Crisp luminous core
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius * (1 + proximityGlow * 0.35), 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${coreAlpha.toFixed(3)})`;
        ctx.fill();
      }

      // 6. Expanding interactive click shockwave ripples
      if (ripples.length > 0) {
        for (let i = ripples.length - 1; i >= 0; i -= 1) {
          const rip = ripples[i];
          if (animate) {
            rip.radius += (rip.maxRadius - rip.radius) * 0.08 + 1.5;
            rip.alpha *= 0.945;
            rip.lineWidth = Math.max(0.5, rip.lineWidth * 0.985);
          }

          if (rip.alpha < 0.015 || rip.radius >= rip.maxRadius) {
            ripples.splice(i, 1);
            continue;
          }

          // Outer warm volumetric ring bloom
          ctx.beginPath();
          ctx.arc(rip.x, rip.y, rip.radius, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(244, 119, 22, ${(rip.alpha * 0.34).toFixed(3)})`;
          ctx.lineWidth = rip.lineWidth * 3.2;
          ctx.stroke();

          // Sharp primary shockwave ring
          ctx.beginPath();
          ctx.arc(rip.x, rip.y, rip.radius, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(255, 177, 92, ${(rip.alpha * 0.88).toFixed(3)})`;
          ctx.lineWidth = rip.lineWidth;
          ctx.stroke();

          // Secondary inner echo wave
          if (rip.radius > 24) {
            ctx.beginPath();
            ctx.arc(rip.x, rip.y, rip.radius * 0.66, 0, Math.PI * 2);
            ctx.strokeStyle = `rgba(255, 138, 36, ${(rip.alpha * 0.42).toFixed(3)})`;
            ctx.lineWidth = Math.max(0.6, rip.lineWidth * 0.65);
            ctx.stroke();
          }
        }
      }
    };

    const updateSpotlightAndRing = () => {
      const finePointer = !coarsePointerQuery.matches && !reducedMotionQuery.matches;
      if (!finePointer) {
        el.style.setProperty("--spot-opacity", "0");
        el.style.setProperty("--px", "0");
        el.style.setProperty("--py", "0");
        if (ringEl) {
          ringEl.style.opacity = "0";
        }
        return;
      }

      prevSpotX = spotX;
      prevSpotY = spotY;
      spotX += (targetX - spotX) * 0.11;
      spotY += (targetY - spotY) * 0.11;
      cursorVx = Math.max(-42, Math.min(42, spotX - prevSpotX));
      cursorVy = Math.max(-42, Math.min(42, spotY - prevSpotY));
      ringX += (targetX - ringX) * 0.145;
      ringY += (targetY - ringY) * 0.145;
      currentOpacity += (targetOpacity - currentOpacity) * 0.1;
      currentPx += (targetPx - currentPx) * 0.065;
      currentPy += (targetPy - currentPy) * 0.065;

      const targetRingScale = isPointerPressed ? 0.82 : isHoveringInteractive ? 1.44 : 1;
      ringScale += (targetRingScale - ringScale) * 0.18;

      el.style.setProperty("--mx", `${spotX.toFixed(1)}px`);
      el.style.setProperty("--my", `${spotY.toFixed(1)}px`);
      el.style.setProperty("--spot-opacity", currentOpacity.toFixed(3));
      el.style.setProperty("--px", currentPx.toFixed(4));
      el.style.setProperty("--py", currentPy.toFixed(4));

      if (ringEl) {
        ringEl.style.opacity = currentOpacity.toFixed(3);
        ringEl.style.transform = `translate3d(${(ringX - 18).toFixed(1)}px, ${(ringY - 18).toFixed(1)}px, 0) scale(${ringScale.toFixed(3)})`;
        ringEl.style.borderColor = isHoveringInteractive
          ? "rgba(255, 177, 92, 0.85)"
          : "rgba(255, 138, 36, 0.55)";
        ringEl.style.backgroundColor = isHoveringInteractive
          ? "rgba(244, 119, 22, 0.1)"
          : "transparent";
      }
    };

    const startLoop = () => {
      if (rafId !== null || reducedMotionQuery.matches || document.hidden) return;
      const loop = () => {
        frameCount += 1;
        updateSpotlightAndRing();
        drawFrame(true);
        rafId = window.requestAnimationFrame(loop);
      };
      rafId = window.requestAnimationFrame(loop);
    };

    const stopLoop = () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    const renderStaticSnapshot = () => {
      stopLoop();
      el.style.setProperty("--spot-opacity", "0");
      el.style.setProperty("--px", "0");
      el.style.setProperty("--py", "0");
      if (ringEl) {
        ringEl.style.opacity = "0";
      }
      drawFrame(false);
    };

    const handlePointerMove = (event: PointerEvent) => {
      if (event.pointerType === "touch" || reducedMotionQuery.matches || coarsePointerQuery.matches) {
        return;
      }

      if (!isPointerActive) {
        spotX = event.clientX;
        spotY = event.clientY;
        prevSpotX = event.clientX;
        prevSpotY = event.clientY;
        ringX = event.clientX;
        ringY = event.clientY;
        isPointerActive = true;
      }

      targetX = event.clientX;
      targetY = event.clientY;
      targetOpacity = 1;

      const vw = Math.max(width, 1);
      const vh = Math.max(height, 1);
      targetPx = (event.clientX / vw - 0.5) * 2;
      targetPy = (event.clientY / vh - 0.5) * 2;

      const targetEl = event.target instanceof Element ? event.target : null;
      isHoveringInteractive = Boolean(targetEl?.closest(INTERACTIVE_SELECTOR));
    };

    const handlePointerDown = (event: PointerEvent) => {
      if (reducedMotionQuery.matches) return;
      isPointerPressed = true;

      const x = event.clientX;
      const y = event.clientY;

      if (ripples.length >= 10) {
        ripples.shift();
      }
      ripples.push({
        x,
        y,
        radius: 6,
        maxRadius: width < 768 ? 145 : 210,
        alpha: 0.88,
        lineWidth: 2.2,
      });

      // Subtle kinetic impulse radiating from click point
      const impulseRadius = 155;
      const impulseRadiusSq = impulseRadius * impulseRadius;
      for (let i = 0; i < particles.length; i += 1) {
        const p = particles[i];
        const dx = p.x - x;
        const dy = p.y - y;
        const distSq = dx * dx + dy * dy;
        if (distSq > 4 && distSq < impulseRadiusSq) {
          const dist = Math.sqrt(distSq);
          const force = (1 - dist / impulseRadius) * 1.45;
          p.vx += (dx / dist) * force;
          p.vy += (dy / dist) * force;
        }
      }

      // Harmonic pluck impulse on nearby elastic light strings
      const time = frameCount * 0.016;
      const pluckRadius = 260;
      const pluckRadiusSq = pluckRadius * pluckRadius;
      for (let i = 0; i < streams.length; i += 1) {
        const s = streams[i];
        const x0 = s.startXRatio * width;
        const y0 = s.startYRatio * height;
        const cx = s.ctrlXRatio * width + Math.cos(time * 0.65 + s.phase) * s.amplitude;
        const cy = s.ctrlYRatio * height + Math.sin(time * 0.78 + s.phase) * s.amplitude;
        const x1 = s.endXRatio * width;
        const y1 = s.endYRatio * height;

        let plucked = false;
        for (let k = 1; k < STREAM_NODES - 1; k += 1) {
          const t = k / (STREAM_NODES - 1);
          const [bx, by] = evalQuadBezier(t, x0, y0, cx, cy, x1, y1);
          const [nx, ny] = evalQuadBezierNormal(t, x0, y0, cx, cy, x1, y1);
          const px = bx + nx * s.offsets[k];
          const py = by + ny * s.offsets[k];
          const dx = px - x;
          const dy = py - y;
          const distSq = dx * dx + dy * dy;

          if (distSq < pluckRadiusSq) {
            const dist = Math.sqrt(distSq) || 1;
            const falloff = 1 - dist / pluckRadius;
            const sign = dx * nx + dy * ny >= 0 ? 1 : -1;
            s.vels[k] += sign * falloff * falloff * 16.5;
            plucked = true;
          }
        }
        if (plucked) {
          s.energy = Math.min(1, s.energy + 0.75);
        }
      }
    };

    const handlePointerUp = () => {
      isPointerPressed = false;
    };

    const handlePointerLeave = () => {
      targetOpacity = 0;
      targetPx = 0;
      targetPy = 0;
      isHoveringInteractive = false;
      isPointerPressed = false;
    };

    const handleResize = () => {
      configureCanvasSize();
      if (reducedMotionQuery.matches) {
        renderStaticSnapshot();
      }
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        stopLoop();
      } else if (reducedMotionQuery.matches) {
        renderStaticSnapshot();
      } else {
        startLoop();
      }
    };

    const handleMediaChange = () => {
      if (reducedMotionQuery.matches) {
        renderStaticSnapshot();
      } else {
        if (coarsePointerQuery.matches) {
          targetOpacity = 0;
          currentOpacity = 0;
          if (ringEl) ringEl.style.opacity = "0";
        }
        startLoop();
      }
    };

    configureCanvasSize();
    if (reducedMotionQuery.matches) {
      renderStaticSnapshot();
    } else {
      startLoop();
    }

    window.addEventListener("pointermove", handlePointerMove, { passive: true });
    window.addEventListener("pointerdown", handlePointerDown, { passive: true });
    window.addEventListener("pointerup", handlePointerUp, { passive: true });
    window.addEventListener("pointercancel", handlePointerUp, { passive: true });
    window.addEventListener("resize", handleResize, { passive: true });
    window.addEventListener("blur", handlePointerLeave);
    document.addEventListener("mouseleave", handlePointerLeave);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    reducedMotionQuery.addEventListener("change", handleMediaChange);
    coarsePointerQuery.addEventListener("change", handleMediaChange);

    return () => {
      stopLoop();
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerUp);
      window.removeEventListener("resize", handleResize);
      window.removeEventListener("blur", handlePointerLeave);
      document.removeEventListener("mouseleave", handlePointerLeave);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      reducedMotionQuery.removeEventListener("change", handleMediaChange);
      coarsePointerQuery.removeEventListener("change", handleMediaChange);
    };
  }, [isLogin]);

  return (
    <>
      <div
        ref={layerRef}
        aria-hidden="true"
        className={`pointer-events-none fixed inset-0 z-0 overflow-hidden select-none ${className}`}
        style={
          {
            "--mx": "-999px",
            "--my": "-999px",
            "--spot-opacity": "0",
            "--px": "0",
            "--py": "0",
          } as CSSProperties
        }
      >
        {/* Top warm amber atmospheric horizon glow */}
        <div
          className="absolute inset-x-0 top-0 h-[48vh]"
          style={{
            background: isLogin
              ? "radial-gradient(ellipse 82% 72% at 50% -10%, rgba(244, 119, 22, 0.22) 0%, rgba(234, 88, 12, 0.09) 45%, transparent 78%)"
              : "radial-gradient(ellipse 86% 68% at 50% -12%, rgba(244, 119, 22, 0.25) 0%, rgba(255, 138, 36, 0.11) 42%, transparent 76%)",
          }}
        />

        {/* Dynamic Volumetric Ember Aurora Beam 1 - Hero Upper-Left Warm Orange */}
        <div
          className={`absolute ${
            isLogin
              ? "-left-32 -top-24 h-[36rem] w-[36rem]"
              : "-left-36 top-[-10%] h-[46rem] w-[46rem]"
          }`}
          style={{
            transform: "translate3d(calc(var(--px, 0) * -32px), calc(var(--py, 0) * -24px), 0)",
          }}
        >
          <div
            className="landing-aurora-1 h-full w-full rounded-full blur-3xl"
            style={{
              background:
                "radial-gradient(circle at 40% 40%, rgba(244, 119, 22, 0.32) 0%, rgba(255, 138, 36, 0.17) 38%, rgba(234, 88, 12, 0.06) 66%, transparent 80%)",
            }}
          />
        </div>

        {/* Dynamic Volumetric Ember Aurora Beam 2 - Hero Right Vivid Amber */}
        <div
          className={`absolute ${
            isLogin
              ? "-right-24 top-[14%] h-[34rem] w-[34rem]"
              : "-right-32 top-[8%] h-[44rem] w-[44rem]"
          }`}
          style={{
            transform: "translate3d(calc(var(--px, 0) * 38px), calc(var(--py, 0) * 26px), 0)",
          }}
        >
          <div
            className="landing-aurora-2 h-full w-full rounded-full blur-3xl"
            style={{
              background:
                "radial-gradient(circle at 55% 45%, rgba(255, 138, 36, 0.28) 0%, rgba(244, 119, 22, 0.16) 42%, rgba(255, 177, 92, 0.07) 68%, transparent 82%)",
            }}
          />
        </div>

        {/* Dynamic Volumetric Ember Aurora Beam 3 - Lower Deep Ember Horizon */}
        <div
          className={`absolute ${
            isLogin
              ? "bottom-[-14%] left-[20%] h-[32rem] w-[32rem]"
              : "bottom-[-16%] left-[24%] h-[42rem] w-[42rem]"
          }`}
          style={{
            transform: "translate3d(calc(var(--px, 0) * -24px), calc(var(--py, 0) * 30px), 0)",
          }}
        >
          <div
            className="landing-aurora-3 h-full w-full rounded-full blur-3xl"
            style={{
              background:
                "radial-gradient(circle at 50% 50%, rgba(234, 88, 12, 0.26) 0%, rgba(244, 119, 22, 0.14) 44%, rgba(255, 177, 92, 0.04) 68%, transparent 78%)",
            }}
          />
        </div>

        {/* Sweeping Volumetric Diagonal Ember Light Beam */}
        <div
          className="landing-ember-beam absolute -inset-y-24 -left-1/3 w-[55%] blur-3xl"
          style={{
            background:
              "linear-gradient(108deg, transparent 0%, rgba(234, 88, 12, 0.04) 30%, rgba(244, 119, 22, 0.13) 50%, rgba(255, 177, 92, 0.05) 68%, transparent 100%)",
          }}
        />

        {/* Base spatial micro-dot grid (subtle charcoal lattice) */}
        <div
          className="absolute inset-0"
          style={{
            backgroundImage:
              "radial-gradient(circle, rgba(255, 255, 255, 0.085) 1px, transparent 1px)",
            backgroundSize: "28px 28px",
            maskImage:
              "radial-gradient(ellipse 88% 78% at 50% 35%, rgba(0, 0, 0, 0.9) 0%, rgba(0, 0, 0, 0.38) 64%, transparent 100%)",
            WebkitMaskImage:
              "radial-gradient(ellipse 88% 78% at 50% 35%, rgba(0, 0, 0, 0.9) 0%, rgba(0, 0, 0, 0.38) 64%, transparent 100%)",
          }}
        />

        {/* Cursor-illuminated warm amber/orange micro-dot grid revealed inside spotlight */}
        <div
          className="absolute inset-0"
          style={{
            opacity: "var(--spot-opacity, 0)",
            backgroundImage:
              "radial-gradient(circle, rgba(255, 177, 92, 0.78) 1.35px, transparent 1.35px)",
            backgroundSize: "28px 28px",
            maskImage:
              "radial-gradient(350px circle at var(--mx, -999px) var(--my, -999px), rgba(0, 0, 0, 1) 0%, rgba(0, 0, 0, 0.58) 46%, transparent 76%)",
            WebkitMaskImage:
              "radial-gradient(350px circle at var(--mx, -999px) var(--my, -999px), rgba(0, 0, 0, 1) 0%, rgba(0, 0, 0, 0.58) 46%, transparent 76%)",
          }}
        />

        {/* Dual-Layer Cursor Spotlight — Layer 1: Wide Volumetric Orange Bloom (520px+) */}
        <div
          className="absolute inset-0"
          style={{
            opacity: "var(--spot-opacity, 0)",
            background: isLogin
              ? "radial-gradient(500px circle at var(--mx, -999px) var(--my, -999px), rgba(244, 119, 22, 0.21) 0%, rgba(234, 88, 12, 0.11) 36%, rgba(194, 65, 12, 0.04) 60%, transparent 78%)"
              : "radial-gradient(540px circle at var(--mx, -999px) var(--my, -999px), rgba(244, 119, 22, 0.24) 0%, rgba(255, 138, 36, 0.13) 34%, rgba(234, 88, 12, 0.05) 58%, transparent 78%)",
          }}
        />

        {/* Dual-Layer Cursor Spotlight — Layer 2: Hot Warm Amber Core */}
        <div
          className="absolute inset-0"
          style={{
            opacity: "var(--spot-opacity, 0)",
            background: isLogin
              ? "radial-gradient(190px circle at var(--mx, -999px) var(--my, -999px), rgba(255, 177, 92, 0.24) 0%, rgba(255, 138, 36, 0.12) 45%, transparent 76%)"
              : "radial-gradient(210px circle at var(--mx, -999px) var(--my, -999px), rgba(255, 177, 92, 0.28) 0%, rgba(255, 138, 36, 0.15) 45%, transparent 76%)",
          }}
        />

        {/* Deep vignette frame to keep #050505 contrast crisp at edges */}
        <div
          className="absolute inset-0"
          style={{
            background:
              "radial-gradient(ellipse 100% 92% at 50% 45%, transparent 54%, rgba(5, 5, 5, 0.62) 100%)",
          }}
        />
      </div>

      {/* Full-viewport 60fps interactive particle constellation, energy streams & click ripples */}
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 h-full w-full select-none"
      />

      {/* Sleek lagging magnetic outer cursor halo ring (fine pointer desktop only) */}
      <div
        ref={ringRef}
        aria-hidden="true"
        className="landing-cursor-ring pointer-events-none fixed left-0 top-0 z-30 flex h-9 w-9 items-center justify-center rounded-full border border-[#FF8A24]/55 select-none"
        style={{
          opacity: 0,
          transform: "translate3d(-999px, -999px, 0) scale(1)",
          boxShadow:
            "0 0 20px rgba(244, 119, 22, 0.34), inset 0 0 10px rgba(255, 177, 92, 0.18)",
        }}
      >
        <span className="h-1 w-1 rounded-full bg-[#FFB15C]/85 shadow-[0_0_6px_rgba(255,177,92,0.9)]" />
      </div>
    </>
  );
}
