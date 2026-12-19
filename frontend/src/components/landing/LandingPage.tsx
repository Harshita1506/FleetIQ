"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Activity,
  ArrowRight,
  BarChart3,
  Bot,
  Menu,
  Route,
  X,
} from "lucide-react";
import { usePageTransition } from "@/context/PageTransitionContext";
import { FleetIQLogo } from "./FleetIQLogo";
import { HeroNetworkVisual } from "./HeroNetworkVisual";
import { IndiaNetworkSection } from "./IndiaNetworkSection";
import { InteractiveBackground } from "./InteractiveBackground";
import { MagneticButton } from "./MagneticButton";
import { SpotlightCard } from "./SpotlightCard";

const CAPABILITIES = [
  {
    title: "Fleet Intelligence",
    description:
      "Monitor vehicle health, utilisation, maintenance risks and fleet performance.",
    icon: Activity,
  },
  {
    title: "Route Intelligence",
    description:
      "Understand route efficiency, delivery delays and geographical performance.",
    icon: Route,
  },
  {
    title: "Business Analytics",
    description:
      "Track operational costs, delivery KPIs and financial performance.",
    icon: BarChart3,
  },
  {
    title: "AI Operations Copilot",
    description:
      "Investigate fleet problems and uncover evidence-backed operational insights.",
    icon: Bot,
  },
];

const WORKFLOW_STAGES = [
  {
    step: "01",
    title: "Connect",
    description: "Bring fleet operations and delivery information together.",
  },
  {
    step: "02",
    title: "Analyse",
    description: "Understand routes, delivery performance, vehicle health and costs.",
  },
  {
    step: "03",
    title: "Optimise",
    description: "Identify risks, investigate problems and make informed decisions.",
  },
];

function isModifiedClick(e: React.MouseEvent): boolean {
  return e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0;
}

interface ScrollRevealProps {
  children: React.ReactNode;
  className?: string;
  delayMs?: number;
}

function ScrollReveal({ children, className = "", delayMs = 0 }: ScrollRevealProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ||
      typeof IntersectionObserver === "undefined"
    ) {
      setVisible(true);
      return;
    }

    const node = ref.current;
    if (!node) return;

    const rect = node.getBoundingClientRect();
    if (rect.top < window.innerHeight * 0.96) {
      setVisible(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setVisible(true);
            observer.disconnect();
            break;
          }
        }
      },
      { threshold: 0.06, rootMargin: "0px 0px 32px 0px" }
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      style={delayMs ? { transitionDelay: `${delayMs}ms` } : undefined}
      className={`transition-[opacity,transform] duration-700 ease-out motion-reduce:transition-none motion-reduce:opacity-100 motion-reduce:translate-y-0 ${
        visible ? "opacity-100 translate-y-0" : "opacity-0 translate-y-6"
      } ${className}`}
    >
      {children}
    </div>
  );
}

export function LandingPage() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const { morphToRoute, morphToSection } = usePageTransition();

  const handleSectionLink =
    (sectionId: string, closeMenu = false) =>
    (e: React.MouseEvent<HTMLAnchorElement>) => {
      if (isModifiedClick(e)) return;
      e.preventDefault();
      morphToSection(sectionId, e.currentTarget);
      if (closeMenu) setMobileMenuOpen(false);
    };

  const handleRouteLink =
    (
      href: string,
      opts: { accent?: "orange" | "dark"; label?: string },
      closeMenu = false
    ) =>
    (e: React.MouseEvent<HTMLAnchorElement>) => {
      if (isModifiedClick(e)) return;
      e.preventDefault();
      morphToRoute(href, e.currentTarget, opts);
      if (closeMenu) setMobileMenuOpen(false);
    };

  return (
    <div className="relative min-h-screen bg-[#050505] text-white selection:bg-[#F47716]/30 selection:text-white overflow-x-clip">
      {/* Lively Cursor-Reactive Background Layer */}
      <InteractiveBackground variant="landing" />

      {/* A. Minimal Black Top Navigation */}
      <header className="sticky top-0 z-40 border-b border-[#1E1E1E]/85 bg-[#050505]/70 backdrop-blur-xl">
        <div
          className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-[#F47716]/45 to-transparent"
          aria-hidden="true"
        />
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <a
            href="#home"
            onClick={handleSectionLink("home")}
            className="focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F47716] rounded-lg"
          >
            <FleetIQLogo size="md" />
          </a>

          {/* Centre Navigation Links */}
          <nav
            aria-label="Landing Navigation"
            className="hidden md:flex items-center gap-7 lg:gap-8 text-sm font-medium text-[#A3A3A3]"
          >
            <a
              href="#home"
              onClick={handleSectionLink("home")}
              className="hover:text-white transition-colors focus:outline-none focus-visible:text-[#FF8A24]"
            >
              Home
            </a>
            <a
              href="#features"
              onClick={handleSectionLink("features")}
              className="hover:text-white transition-colors focus:outline-none focus-visible:text-[#FF8A24]"
            >
              Features
            </a>
            <a
              href="#how-it-works"
              onClick={handleSectionLink("how-it-works")}
              className="hover:text-white transition-colors focus:outline-none focus-visible:text-[#FF8A24]"
            >
              How It Works
            </a>
            <a
              href="#network"
              onClick={handleSectionLink("network")}
              className="hover:text-white transition-colors focus:outline-none focus-visible:text-[#FF8A24]"
            >
              Network
            </a>
          </nav>

          {/* Right CTAs */}
          <div className="hidden md:flex items-center gap-5">
            <Link
              href="/login"
              onClick={handleRouteLink("/login", {
                accent: "dark",
                label: "FleetIQ Sign In",
              })}
              className="group inline-flex items-center gap-1.5 text-sm font-medium text-white hover:text-[#FFB15C] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F47716] rounded"
            >
              <span>Log In</span>
              <ArrowRight className="w-4 h-4 text-[#F47716] transition-transform duration-200 group-hover:translate-x-0.5" />
            </Link>
            <MagneticButton
              href="/login"
              variant="primary"
              morphLabel="Opening Workspace Access"
              className="px-4 py-2 text-sm"
            >
              Get Started
            </MagneticButton>
          </div>

          {/* Mobile Compact Menu Toggle */}
          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
            aria-expanded={mobileMenuOpen}
            className="md:hidden p-2 rounded-lg border border-[#242424] bg-[#0B0B0B]/85 text-[#A3A3A3] hover:text-white hover:border-[#F47716]/40 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F47716]"
          >
            {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
        </div>

        {/* Mobile Dropdown Menu */}
        {mobileMenuOpen && (
          <div className="md:hidden border-t border-[#1E1E1E] bg-[#0B0B0B]/92 backdrop-blur-xl px-4 py-4 space-y-3">
            <nav aria-label="Mobile Landing Navigation" className="flex flex-col space-y-1">
              <a
                href="#home"
                onClick={handleSectionLink("home", true)}
                className="px-3 py-2 rounded-lg text-sm font-medium text-[#D4D4D4] hover:bg-[#111111] hover:text-white transition-colors"
              >
                Home
              </a>
              <a
                href="#features"
                onClick={handleSectionLink("features", true)}
                className="px-3 py-2 rounded-lg text-sm font-medium text-[#D4D4D4] hover:bg-[#111111] hover:text-white transition-colors"
              >
                Features
              </a>
              <a
                href="#how-it-works"
                onClick={handleSectionLink("how-it-works", true)}
                className="px-3 py-2 rounded-lg text-sm font-medium text-[#D4D4D4] hover:bg-[#111111] hover:text-white transition-colors"
              >
                How It Works
              </a>
              <a
                href="#network"
                onClick={handleSectionLink("network", true)}
                className="px-3 py-2 rounded-lg text-sm font-medium text-[#D4D4D4] hover:bg-[#111111] hover:text-white transition-colors"
              >
                Network
              </a>
            </nav>
            <div className="pt-3 border-t border-[#242424] flex flex-col gap-2.5">
              <Link
                href="/login"
                onClick={handleRouteLink(
                  "/login",
                  { accent: "orange", label: "Opening Workspace Access" },
                  true
                )}
                className="w-full py-2.5 rounded-lg bg-gradient-to-r from-[#F47716] via-[#FF8A24] to-[#FFB15C] hover:brightness-110 text-center text-sm font-semibold text-[#050505] transition-all"
              >
                Get Started
              </Link>
              <Link
                href="/login"
                onClick={handleRouteLink(
                  "/login",
                  { accent: "dark", label: "FleetIQ Sign In" },
                  true
                )}
                className="w-full py-2.5 rounded-lg border border-[#242424] bg-[#111111] hover:border-[#F47716]/45 text-center text-sm font-medium text-white inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <span>Log In</span>
                <ArrowRight className="w-4 h-4 text-[#F47716]" />
              </Link>
            </div>
          </div>
        )}
      </header>

      <main className="relative z-10">
        {/* B & C. Hero Section + Signature FleetIQ Network Visual */}
        <section
          id="home"
          className="relative bg-transparent pt-16 sm:pt-24 pb-16 sm:pb-24 px-4 sm:px-6 lg:px-8"
        >
          {/* Layered warm ember radial atmosphere */}
          <div
            className="pointer-events-none absolute top-0 left-1/2 -translate-x-1/2 w-[860px] max-w-full h-[380px] blur-3xl opacity-45"
            style={{
              background:
                "radial-gradient(ellipse at 50% 0%, rgba(244,119,22,0.28) 0%, rgba(255,138,36,0.10) 42%, rgba(5,5,5,0) 72%)",
            }}
            aria-hidden="true"
          />

          <div className="relative max-w-4xl mx-auto text-center landing-fade-up">
            <div className="inline-flex items-center gap-2.5 px-4 py-1.5 rounded-full border border-[#F47716]/35 bg-[#0B0B0B]/70 backdrop-blur-md text-[11px] font-mono font-medium uppercase tracking-[0.18em] text-[#FFB15C] shadow-[0_0_28px_-6px_rgba(244,119,22,0.5)] max-w-full">
              <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
                <span className="absolute inline-flex h-full w-full rounded-full bg-[#FF8A24] opacity-75 animate-ping motion-reduce:animate-none" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-gradient-to-r from-[#F47716] to-[#FFB15C]" />
              </span>
              <span className="leading-snug">INTELLIGENT FLEET OPERATIONS PLATFORM</span>
            </div>

            <h1 className="mt-6 text-4xl sm:text-5xl lg:text-6xl font-bold tracking-tight text-white leading-[1.08]">
              Smarter{" "}
              <span className="bg-gradient-to-r from-[#F47716] via-[#FF8A24] to-[#FFB15C] bg-clip-text text-transparent">
                Fleet Operations.
              </span>
              <br />
              Better Business Decisions.
            </h1>

            <p className="mt-6 text-base sm:text-lg text-[#A3A3A3] max-w-2xl mx-auto leading-relaxed">
              One intelligent platform to monitor deliveries, optimise routes, understand fleet
              performance and make data-driven logistics decisions.
            </p>

            <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-3.5">
              <MagneticButton
                href="#features"
                variant="primary"
                className="w-full sm:w-auto px-6 py-3 text-sm"
              >
                <span>Explore Platform</span>
                <ArrowRight className="w-4 h-4 transition-transform duration-200 group-hover:translate-x-0.5" />
              </MagneticButton>
              <MagneticButton
                href="#how-it-works"
                variant="secondary"
                className="w-full sm:w-auto px-6 py-3 text-sm"
              >
                <span>See How It Works</span>
              </MagneticButton>
            </div>
          </div>

          {/* Lower Half: Signature FleetIQ Network Visual */}
          <HeroNetworkVisual />
        </section>

        {/* D. Platform Capabilities Section */}
        <section
          id="features"
          className="relative py-20 sm:py-28 border-t border-[#1B1B1B]/70 bg-[#050505]/25"
        >
          {/* Glowing orange gradient divider */}
          <div
            className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#F47716]/60 to-transparent"
            aria-hidden="true"
          />
          <div
            className="pointer-events-none absolute inset-x-1/4 top-0 h-6 bg-gradient-to-b from-[#F47716]/15 to-transparent blur-xl"
            aria-hidden="true"
          />

          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
            <ScrollReveal className="max-w-2xl">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-[#F47716]/30 bg-[#0B0B0B]/65 backdrop-blur-md text-[11px] font-mono uppercase tracking-[0.2em] text-[#FFB15C] shadow-[0_0_20px_-8px_rgba(244,119,22,0.45)] mb-4">
                <span
                  className="w-1.5 h-1.5 rounded-full shrink-0 bg-gradient-to-r from-[#F47716] to-[#FFB15C] shadow-[0_0_8px_rgba(244,119,22,0.85)]"
                  aria-hidden="true"
                />
                <span>Platform Capabilities</span>
              </div>
              <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-white leading-tight">
                Everything Your Fleet Needs.{" "}
                <span className="bg-gradient-to-r from-[#F47716] via-[#FF8A24] to-[#FFB15C] bg-clip-text text-transparent">
                  One Intelligent Platform.
                </span>
              </h2>
            </ScrollReveal>

            <div className="mt-12 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
              {CAPABILITIES.map((cap, idx) => {
                const Icon = cap.icon;
                return (
                  <ScrollReveal key={cap.title} delayMs={idx * 70} className="h-full">
                    <SpotlightCard className="h-full p-6 from-[#131313]/78 to-[#0B0B0B]/78 backdrop-blur-md">
                      <div className="flex h-full flex-col justify-between">
                        <div>
                          <div className="w-11 h-11 rounded-xl border border-[#262626] bg-gradient-to-br from-[#161616] to-[#0B0B0B] group-hover:border-[#F47716]/55 group-hover:shadow-[0_0_20px_-4px_rgba(244,119,22,0.45)] flex items-center justify-center transition-all duration-300">
                            <Icon className="w-5 h-5 text-[#FF8A24] group-hover:text-[#FFB15C] transition-colors" />
                          </div>
                          <h3 className="mt-5 text-lg font-semibold text-white group-hover:text-white transition-colors">
                            {cap.title}
                          </h3>
                          <p className="mt-2.5 text-sm text-[#A3A3A3] leading-relaxed">
                            {cap.description}
                          </p>
                        </div>
                        <div className="mt-6 h-[2px] w-8 rounded-full bg-[#242424] group-hover:w-16 group-hover:bg-gradient-to-r group-hover:from-[#F47716] group-hover:via-[#FF8A24] group-hover:to-[#FFB15C] transition-all duration-300" />
                      </div>
                    </SpotlightCard>
                  </ScrollReveal>
                );
              })}
            </div>
          </div>
        </section>

        {/* E. How It Works Section */}
        <section
          id="how-it-works"
          className="relative py-20 sm:py-28 border-t border-[#1B1B1B]/70 bg-transparent"
        >
          {/* Glowing orange gradient divider */}
          <div
            className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#F47716]/60 to-transparent"
            aria-hidden="true"
          />

          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
            <ScrollReveal className="max-w-2xl">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-[#F47716]/30 bg-[#0B0B0B]/65 backdrop-blur-md text-[11px] font-mono uppercase tracking-[0.2em] text-[#FFB15C] shadow-[0_0_20px_-8px_rgba(244,119,22,0.45)] mb-4">
                <span
                  className="w-1.5 h-1.5 rounded-full shrink-0 bg-gradient-to-r from-[#F47716] to-[#FFB15C] shadow-[0_0_8px_rgba(244,119,22,0.85)]"
                  aria-hidden="true"
                />
                <span>How It Works</span>
              </div>
              <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-white leading-tight">
                From Operational Data to{" "}
                <span className="bg-gradient-to-r from-[#F47716] via-[#FF8A24] to-[#FFB15C] bg-clip-text text-transparent">
                  Better Decisions.
                </span>
              </h2>
            </ScrollReveal>

            <div className="mt-12 relative grid grid-cols-1 md:grid-cols-3 gap-6">
              {/* Subtle glowing gradient connector on desktop */}
              <div
                className="hidden md:block absolute top-11 left-[16%] right-[16%] h-px bg-gradient-to-r from-[#F47716]/25 via-[#FF8A24]/65 to-[#FFB15C]/25"
                aria-hidden="true"
              />

              {WORKFLOW_STAGES.map((stage, idx) => (
                <ScrollReveal key={stage.step} delayMs={idx * 90} className="h-full">
                  <SpotlightCard className="h-full p-6 sm:p-7 from-[#131313]/78 to-[#0B0B0B]/78 backdrop-blur-md">
                    <div className="flex h-full flex-col justify-between">
                      <div>
                        <div className="inline-flex items-center justify-center w-10 h-10 rounded-xl bg-gradient-to-br from-[#F47716]/20 via-[#151515] to-[#0B0B0B] border border-[#F47716]/45 font-mono text-sm font-bold text-[#FFB15C] shadow-[0_0_18px_-6px_rgba(244,119,22,0.45)] group-hover:border-[#FF8A24] group-hover:shadow-[0_0_24px_-4px_rgba(255,138,36,0.6)] transition-all duration-300">
                          {stage.step}
                        </div>
                        <h3 className="mt-5 text-xl font-semibold text-white">
                          {stage.title}
                        </h3>
                        <p className="mt-2.5 text-sm text-[#A3A3A3] leading-relaxed">
                          {stage.description}
                        </p>
                      </div>
                      <div className="mt-6 h-px w-full bg-gradient-to-r from-[#F47716]/35 via-[#242424] to-transparent opacity-60 group-hover:opacity-100 transition-opacity duration-300" />
                    </div>
                  </SpotlightCard>
                </ScrollReveal>
              ))}
            </div>
          </div>
        </section>

        {/* F. India Network Section */}
        <IndiaNetworkSection />

        {/* G. Final CTA Section */}
        <section className="relative py-20 sm:py-24 border-t border-[#1B1B1B]/70 bg-[#050505]/30 px-4 sm:px-6 lg:px-8">
          <div
            className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#F47716]/60 to-transparent"
            aria-hidden="true"
          />

          <ScrollReveal>
            <div className="max-w-4xl mx-auto rounded-2xl border border-[#F47716]/30 bg-gradient-to-b from-[#140C06]/80 via-[#0B0B0B]/78 to-[#080808]/82 backdrop-blur-md px-6 py-12 sm:px-12 sm:py-16 text-center relative overflow-hidden shadow-[0_24px_80px_-32px_rgba(244,119,22,0.4)]">
              {/* Luminous top orange gradient hairline + ambient glow */}
              <div
                className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-transparent via-[#FF8A24] to-transparent"
                aria-hidden="true"
              />
              <div
                className="pointer-events-none absolute inset-x-10 top-0 h-10 bg-gradient-to-b from-[#F47716]/25 to-transparent blur-xl"
                aria-hidden="true"
              />
              {/* Layered dark-ember radial backdrop */}
              <div
                className="pointer-events-none absolute inset-0"
                style={{
                  background:
                    "radial-gradient(ellipse at 50% 0%, rgba(244,119,22,0.20) 0%, rgba(194,65,12,0.08) 40%, rgba(11,11,11,0) 74%)",
                }}
                aria-hidden="true"
              />
              <div
                className="pointer-events-none absolute -bottom-24 left-1/2 -translate-x-1/2 w-[480px] max-w-full h-48 rounded-full blur-3xl opacity-30"
                style={{
                  background:
                    "radial-gradient(circle, rgba(255,138,36,0.28) 0%, rgba(5,5,5,0) 70%)",
                }}
                aria-hidden="true"
              />

              <div className="relative z-10">
                <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-white">
                  Take Control of Your{" "}
                  <span className="bg-gradient-to-r from-[#F47716] via-[#FF8A24] to-[#FFB15C] bg-clip-text text-transparent">
                    Fleet Operations.
                  </span>
                </h2>
                <p className="mt-4 text-sm sm:text-base text-[#A3A3A3] max-w-xl mx-auto leading-relaxed">
                  Bring your routes, vehicles, deliveries and operational intelligence together.
                </p>
                <div className="mt-8 flex justify-center">
                  <MagneticButton
                    href="/login"
                    variant="primary"
                    morphLabel="Entering FleetIQ"
                    className="px-7 py-3 text-sm"
                  >
                    <span>Get Started</span>
                    <ArrowRight className="w-4 h-4 transition-transform duration-200 group-hover:translate-x-0.5" />
                  </MagneticButton>
                </div>
              </div>
            </div>
          </ScrollReveal>
        </section>
      </main>

      {/* Footer */}
      <footer className="relative z-10 border-t border-[#1E1E1E]/80 bg-[#050505]/70 backdrop-blur-md">
        <div
          className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#F47716]/40 to-transparent"
          aria-hidden="true"
        />
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
          <div className="max-w-sm">
            <FleetIQLogo size="sm" />
            <p className="mt-2.5 text-xs text-[#737373] leading-relaxed">
              Fleet operations, geospatial route analytics, predictive vehicle health, and AI
              operations intelligence for multi-hub logistics networks.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-6 text-xs font-medium text-[#A3A3A3]">
            <a
              href="#features"
              onClick={handleSectionLink("features")}
              className="hover:text-white transition-colors"
            >
              Features
            </a>
            <a
              href="#how-it-works"
              onClick={handleSectionLink("how-it-works")}
              className="hover:text-white transition-colors"
            >
              How It Works
            </a>
            <a
              href="#network"
              onClick={handleSectionLink("network")}
              className="hover:text-white transition-colors"
            >
              Network
            </a>
            <Link
              href="/login"
              onClick={handleRouteLink("/login", {
                accent: "dark",
                label: "FleetIQ Sign In",
              })}
              className="group inline-flex items-center gap-1 text-white hover:text-[#FFB15C] transition-colors"
            >
              <span>Sign In</span>
              <ArrowRight className="w-3.5 h-3.5 text-[#F47716] transition-transform duration-200 group-hover:translate-x-0.5" />
            </Link>
          </div>
        </div>
        <div className="border-t border-[#141414]">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-4 text-[11px] text-[#737373] flex flex-wrap items-center justify-between gap-2">
            <span>© {new Date().getFullYear()} FleetIQ. All rights reserved.</span>
            <span>Fleet Operations &amp; Logistics Intelligence</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
