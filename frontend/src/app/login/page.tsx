"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  Eye,
  EyeOff,
  Shield,
  UserCheck,
  Wrench,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { usePageTransition } from "@/context/PageTransitionContext";
import { warmUpBackend } from "@/lib/api";
import { FleetIQLogo } from "@/components/landing/FleetIQLogo";
import { InteractiveBackground } from "@/components/landing/InteractiveBackground";
import { MagneticButton } from "@/components/landing/MagneticButton";
import { SpotlightCard } from "@/components/landing/SpotlightCard";

interface RolePreset {
  role: "admin" | "ops_manager" | "analyst";
  label: string;
  scope: string;
  email: string;
  pass: string;
  desc: string;
  icon: React.ComponentType<{ className?: string }>;
}

const ROLE_ACCESS_PRESETS: RolePreset[] = [
  {
    role: "admin",
    label: "VP Fleet Operations",
    scope: "All India",
    email: "admin@fleetiq.in",
    pass: "Admin@123",
    desc: "All-India operations command, financial analytics, model refresh, user governance, and audit oversight.",
    icon: Shield,
  },
  {
    role: "ops_manager",
    label: "Hub Operations Manager",
    scope: "Mumbai Hub",
    email: "ops@fleetiq.in",
    pass: "Ops@123",
    desc: "Mumbai hub fleet oversight, route intelligence, vehicle health models, AI Copilot, and hub financials.",
    icon: Wrench,
  },
  {
    role: "analyst",
    label: "Logistics Analyst",
    scope: "Bengaluru Hub",
    email: "analyst@fleetiq.in",
    pass: "Analyst@123",
    desc: "Bengaluru hub operations, route diagnostics, vehicle health monitoring, and operational AI Copilot.",
    icon: UserCheck,
  },
];

export default function LoginPage() {
  const { login, signup } = useAuth();
  const { morphToRoute, triggerAuthSuccessMorph } = usePageTransition();
  const submitRef = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [selectedRole, setSelectedRole] = useState<RolePreset["role"]>("admin");
  const [email, setEmail] = useState("admin@fleetiq.in");
  const [password, setPassword] = useState("Admin@123");
  const [showPassword, setShowPassword] = useState(false);
  const [fullName, setFullName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    warmUpBackend();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (mode === "login") {
        await login(email, password);
      } else {
        await signup(email, fullName, password);
      }
      triggerAuthSuccessMorph(submitRef.current, "/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setSubmitting(false);
    }
  };

  const handleBackHome = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    morphToRoute("/", e.currentTarget, {
      accent: "dark",
      label: "FleetIQ Platform",
    });
  };

  const selectPreset = (preset: RolePreset) => {
    setMode("login");
    setSelectedRole(preset.role);
    setEmail(preset.email);
    setPassword(preset.pass);
    setError(null);
  };

  return (
    <div className="relative min-h-screen overflow-x-clip bg-[#050505] text-white flex flex-col selection:bg-[#F47716]/30 selection:text-white">
      <InteractiveBackground variant="login" />

      {/* Subtle Top Bar */}
      <div className="relative z-10 w-full max-w-5xl mx-auto px-4 sm:px-6 pt-6 flex items-center justify-between">
        <Link
          href="/"
          onClick={handleBackHome}
          className="group inline-flex items-center gap-1.5 text-xs font-medium text-[#A3A3A3] hover:text-white transition-colors focus:outline-none focus-visible:text-[#FF8A24]"
        >
          <ArrowLeft className="w-3.5 h-3.5 text-[#F47716] transition-transform duration-200 group-hover:-translate-x-0.5" />
          <span>Back to Home</span>
        </Link>
        <span className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-[#0B0B0B]/70 border border-[#242424] text-[11px] font-mono text-[#A3A3A3] backdrop-blur-md">
          <span
            className="w-1.5 h-1.5 rounded-full bg-[#F47716] shadow-[0_0_8px_rgba(244,119,22,0.9)] shrink-0"
            aria-hidden="true"
          />
          <span>Secure Workspace Access</span>
        </span>
      </div>

      {/* Main Two-Column Auth Container */}
      <div className="relative z-10 flex-1 flex items-center justify-center p-4 sm:p-6 bg-transparent">
        <div className="w-full max-w-5xl grid md:grid-cols-2 gap-6">
          {/* Left Panel: Brand + Role-Based Access Profiles */}
          <div className="rounded-2xl border border-[#242424] bg-[#0B0B0B]/80 backdrop-blur-md p-6 sm:p-8 flex flex-col justify-between relative overflow-hidden shadow-[0_24px_80px_-24px_rgba(0,0,0,0.9)]">
            {/* Glowing Top Gradient Hairline */}
            <div
              className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#F47716]/85 to-transparent"
              aria-hidden="true"
            />
            <div
              className="pointer-events-none absolute inset-x-12 top-0 h-6 bg-gradient-to-b from-[#F47716]/15 to-transparent blur-md"
              aria-hidden="true"
            />
            {/* Ambient Ember Depth */}
            <div
              className="pointer-events-none absolute -top-24 -left-24 w-80 h-80 rounded-full blur-3xl opacity-30"
              style={{
                background:
                  "radial-gradient(circle, rgba(244,119,22,0.55) 0%, rgba(255,138,36,0.18) 40%, rgba(5,5,5,0) 72%)",
              }}
              aria-hidden="true"
            />
            <div
              className="pointer-events-none absolute -bottom-28 -right-24 w-72 h-72 rounded-full blur-3xl opacity-20"
              style={{
                background:
                  "radial-gradient(circle, rgba(194,65,12,0.5) 0%, rgba(244,119,22,0.12) 45%, rgba(5,5,5,0) 72%)",
              }}
              aria-hidden="true"
            />

            <div className="relative z-10">
              <FleetIQLogo size="lg" />

              <h1 className="mt-7 text-2xl sm:text-3xl font-bold tracking-tight text-white leading-tight">
                Your Fleet. Your Intelligence.{" "}
                <span className="bg-gradient-to-r from-[#F47716] via-[#FF8A24] to-[#FFB15C] bg-clip-text text-transparent">
                  One Workspace.
                </span>
              </h1>

              <p className="mt-3 text-sm text-[#A3A3A3] leading-relaxed">
                Access the insights you need to manage operations, monitor performance and make
                smarter logistics decisions.
              </p>

              <div className="mt-7 mb-3 flex items-center justify-between">
                <span className="text-[11px] font-mono font-semibold uppercase tracking-[0.16em] text-[#A3A3A3]">
                  Role-Based Access Profiles
                </span>
                <span className="text-[11px] text-[#737373]">Select to switch role</span>
              </div>

              <div className="space-y-2.5">
                {ROLE_ACCESS_PRESETS.map((preset) => {
                  const Icon = preset.icon;
                  const isSelected = mode === "login" && selectedRole === preset.role;
                  return (
                    <SpotlightCard
                      key={preset.role}
                      as="button"
                      type="button"
                      active={isSelected}
                      ariaPressed={isSelected}
                      onClick={() => selectPreset(preset)}
                      className="p-3.5 rounded-xl"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-2.5 text-sm font-semibold text-white">
                          <span
                            className={`w-7 h-7 rounded-lg flex items-center justify-center border shrink-0 transition-all duration-200 ${
                              isSelected
                                ? "bg-gradient-to-br from-[#F47716]/25 to-[#FFB15C]/10 border-[#F47716]/55 text-[#FFB15C] shadow-[0_0_16px_-4px_rgba(244,119,22,0.65)]"
                                : "bg-[#111111] border-[#242424] text-[#A3A3A3]"
                            }`}
                          >
                            <Icon className="w-3.5 h-3.5" />
                          </span>
                          <span>{preset.label}</span>
                        </span>

                        <span
                          className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-[11px] font-mono whitespace-nowrap transition-colors duration-200 ${
                            isSelected
                              ? "bg-[#F47716]/15 border-[#F47716]/50 text-[#FFB15C]"
                              : "bg-[#111111] border-[#242424] text-[#A3A3A3]"
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                              isSelected
                                ? "bg-[#FF8A24] shadow-[0_0_8px_rgba(244,119,22,0.9)]"
                                : "bg-[#525252]"
                            }`}
                            aria-hidden="true"
                          />
                          {preset.scope}
                        </span>
                      </div>

                      <p className="mt-2 text-xs text-[#A3A3A3] leading-relaxed pl-9">
                        {preset.desc}
                      </p>
                    </SpotlightCard>
                  );
                })}
              </div>
            </div>

            <div className="relative z-10 mt-7 pt-4 border-t border-[#1E1E1E] flex items-center justify-between text-[11px] text-[#737373]">
              <span>Role-Based Access Control · Hub Isolation</span>
              <span className="font-mono bg-gradient-to-r from-[#D4D4D4] to-[#FFB15C] bg-clip-text text-transparent">
                FleetIQ
              </span>
            </div>
          </div>

          {/* Right Panel: Sign In / Create Account Form */}
          <div className="rounded-2xl border border-[#242424] bg-[#0B0B0B]/80 backdrop-blur-md p-6 sm:p-8 flex flex-col justify-center relative overflow-hidden shadow-[0_24px_80px_-24px_rgba(0,0,0,0.9)]">
            {/* Glowing Top Gradient Hairline */}
            <div
              className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#FF8A24]/80 to-transparent"
              aria-hidden="true"
            />
            <div
              className="pointer-events-none absolute inset-x-12 top-0 h-6 bg-gradient-to-b from-[#FF8A24]/12 to-transparent blur-md"
              aria-hidden="true"
            />
            {/* Ambient Ember Depth */}
            <div
              className="pointer-events-none absolute -top-24 -right-24 w-72 h-72 rounded-full blur-3xl opacity-22"
              style={{
                background:
                  "radial-gradient(circle, rgba(255,138,36,0.45) 0%, rgba(244,119,22,0.14) 42%, rgba(5,5,5,0) 72%)",
              }}
              aria-hidden="true"
            />
            <div
              className="pointer-events-none absolute -bottom-28 -left-20 w-72 h-72 rounded-full blur-3xl opacity-18"
              style={{
                background:
                  "radial-gradient(circle, rgba(194,65,12,0.45) 0%, rgba(244,119,22,0.1) 45%, rgba(5,5,5,0) 72%)",
              }}
              aria-hidden="true"
            />

            <div className="relative z-10">
              <div className="mb-6">
                <div className="inline-flex items-center gap-2 text-[11px] font-mono uppercase tracking-[0.18em] text-[#FF8A24] mb-2">
                  <span
                    className="w-1.5 h-1.5 rounded-full bg-[#F47716] shadow-[0_0_8px_rgba(244,119,22,0.95)] shrink-0"
                    aria-hidden="true"
                  />
                  <span>{mode === "login" ? "Workspace Sign In" : "New Analyst Access"}</span>
                </div>
                <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
                  {mode === "login" ? "Welcome Back." : "Create Account."}
                </h2>
                <p className="mt-1.5 text-sm text-[#A3A3A3]">
                  {mode === "login"
                    ? "Sign in to access your FleetIQ workspace."
                    : "Create a Logistics Analyst account to explore operations."}
                </p>
              </div>

              <div className="flex gap-1.5 p-1 rounded-xl bg-[#050505]/95 border border-[#242424] mb-6">
                <button
                  type="button"
                  onClick={() => {
                    setMode("login");
                    setError(null);
                  }}
                  className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-all duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F47716] ${
                    mode === "login"
                      ? "bg-gradient-to-r from-[#F47716] via-[#FF8A24] to-[#FFB15C] text-[#050505] shadow-[0_4px_18px_-4px_rgba(244,119,22,0.6)]"
                      : "text-[#A3A3A3] hover:text-white"
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode("signup");
                    setError(null);
                  }}
                  className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-all duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F47716] ${
                    mode === "signup"
                      ? "bg-gradient-to-r from-[#F47716] via-[#FF8A24] to-[#FFB15C] text-[#050505] shadow-[0_4px_18px_-4px_rgba(244,119,22,0.6)]"
                      : "text-[#A3A3A3] hover:text-white"
                  }`}
                >
                  Create Analyst Account
                </button>
              </div>

              <form onSubmit={handleSubmit} className="space-y-4">
                {mode === "signup" && (
                  <div>
                    <label
                      htmlFor="login-full-name"
                      className="block text-xs font-medium text-[#D4D4D4] mb-1.5"
                    >
                      Full Name
                    </label>
                    <input
                      id="login-full-name"
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="e.g. Ananya Sharma"
                      className="w-full rounded-lg bg-[#111111]/95 border border-[#242424] hover:border-[#363636] px-3.5 py-2.5 text-sm text-white placeholder:text-[#666666] focus:outline-none focus:border-[#F47716] focus:ring-1 focus:ring-[#F47716]/35 transition-colors"
                    />
                  </div>
                )}

                <div>
                  <label
                    htmlFor="login-email"
                    className="block text-xs font-medium text-[#D4D4D4] mb-1.5"
                  >
                    Work Email
                  </label>
                  <input
                    id="login-email"
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full rounded-lg bg-[#111111]/95 border border-[#242424] hover:border-[#363636] px-3.5 py-2.5 text-sm font-mono text-white placeholder:text-[#666666] focus:outline-none focus:border-[#F47716] focus:ring-1 focus:ring-[#F47716]/35 transition-colors"
                  />
                </div>

                <div>
                  <label
                    htmlFor="login-password"
                    className="block text-xs font-medium text-[#D4D4D4] mb-1.5"
                  >
                    Password
                  </label>
                  <div className="relative">
                    <input
                      id="login-password"
                      type={showPassword ? "text" : "password"}
                      required
                      autoComplete={mode === "login" ? "current-password" : "new-password"}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full rounded-lg bg-[#111111]/95 border border-[#242424] hover:border-[#363636] pl-3.5 pr-10 py-2.5 text-sm font-mono text-white placeholder:text-[#666666] focus:outline-none focus:border-[#F47716] focus:ring-1 focus:ring-[#F47716]/35 transition-colors"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded text-[#737373] hover:text-[#FFB15C] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F47716]"
                    >
                      {showPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                {error && (
                  <div
                    role="alert"
                    className="p-3 rounded-lg bg-[#F43F5E]/12 border border-[#F43F5E]/40 text-xs text-rose-200"
                  >
                    {error}
                  </div>
                )}

                <div ref={submitRef} className="w-full rounded-lg">
                  <MagneticButton
                    type="submit"
                    variant="primary"
                    disabled={submitting}
                    strength={0.65}
                    className="w-full py-2.5 px-4 rounded-lg text-sm"
                  >
                    <span>
                      {submitting
                        ? "Authenticating..."
                        : mode === "login"
                          ? "Sign In to FleetIQ"
                          : "Create Account"}
                    </span>
                    {!submitting && <ArrowRight className="w-4 h-4" />}
                  </MagneticButton>
                </div>
              </form>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
