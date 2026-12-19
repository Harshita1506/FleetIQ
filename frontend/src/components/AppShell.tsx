"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Activity,
  BarChart3,
  Bot,
  Building2,
  Calendar,
  IndianRupee,
  Lock,
  LogOut,
  MapPin,
  Menu,
  Package,
  ShieldCheck,
  Truck,
  Users,
  Wrench,
  X,
} from "lucide-react";
import { PERIOD_OPTIONS, PeriodFilter, useAuth } from "@/context/AuthContext";
import { StatusBadge, StatusTone } from "@/components/ui/StatusBadge";

const HUBS = [
  { value: "", label: "All India (6 Hubs)" },
  { value: "Bengaluru", label: "Bengaluru" },
  { value: "Mumbai", label: "Mumbai" },
  { value: "Delhi NCR", label: "Delhi NCR" },
  { value: "Hyderabad", label: "Hyderabad" },
  { value: "Chennai", label: "Chennai" },
  { value: "Pune", label: "Pune" },
];

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  visible: boolean;
  ready?: boolean;
}

interface NavGroup {
  title: string;
  items: NavItem[];
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const {
    user,
    loading,
    hubFilter,
    setHubFilter,
    periodFilter,
    setPeriodFilter,
    isHubScoped,
    logout,
    canViewFinancials,
    isAdmin,
  } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  useEffect(() => {
    if (!loading && !user && pathname !== "/login" && pathname !== "/") {
      router.replace("/login");
    }
  }, [loading, user, pathname, router]);

  useEffect(() => {
    setMobileNavOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!mobileNavOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileNavOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileNavOpen]);

  if (pathname === "/login") {
    return <>{children}</>;
  }

  if (pathname === "/") {
    if (loading) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#050505] text-[#A3A3A3]">
          <div className="flex items-center gap-3">
            <Truck className="w-5 h-5 text-[#F47716] animate-pulse" />
            <span className="text-sm font-medium">Loading FleetIQ...</span>
          </div>
        </div>
      );
    }
    if (!user) {
      return <>{children}</>;
    }
  }

  if (loading || !user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-surface-canvas text-[#A3A3A3]">
        <div className="flex items-center gap-3">
          <Truck className="w-5 h-5 text-[#F47716] animate-pulse" />
          <span className="text-sm font-medium">Loading FleetIQ Intelligence...</span>
        </div>
      </div>
    );
  }

  const navGroups: NavGroup[] = [
    {
      title: "Operations",
      items: [
        { href: "/", label: "Command Centre", icon: Activity, visible: true, ready: true },
        { href: "/routes", label: "India Geospatial Map & Routes", icon: MapPin, visible: true, ready: true },
        { href: "/deliveries", label: "Deliveries & SLA", icon: Package, visible: true, ready: true },
      ],
    },
    {
      title: "Fleet & Accounts",
      items: [
        { href: "/vehicles", label: "Vehicles & Predictive ML", icon: Wrench, visible: true, ready: true },
        { href: "/drivers", label: "Drivers & Workforce", icon: Users, visible: true, ready: true },
        { href: "/customers", label: "Customers & SLAs", icon: Building2, visible: true, ready: true },
      ],
    },
    {
      title: "Intelligence & Governance",
      items: [
        { href: "/financials", label: "Financial Analytics", icon: IndianRupee, visible: canViewFinancials, ready: true },
        { href: "/copilot", label: "AI Operations Copilot", icon: Bot, visible: true, ready: true },
        { href: "/bi", label: "Power BI Layer", icon: BarChart3, visible: true, ready: true },
        { href: "/admin", label: "Administration", icon: ShieldCheck, visible: isAdmin, ready: true },
      ],
    },
  ]
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => item.visible),
    }))
    .filter((group) => group.items.length > 0);

  const roleTone: StatusTone =
    user.role === "admin"
      ? "orange"
      : user.role === "ops_manager"
        ? "amber"
        : "emerald";

  const sidebarContent = (
    <div className="flex flex-col h-full bg-surface-panel">
      {/* Brand Header */}
      <div className="h-16 px-4 border-b border-[#242424] flex items-center justify-between gap-2 shrink-0">
        <Link
          href="/"
          className="flex items-center gap-2.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F47716] rounded-lg"
        >
          <div className="w-8 h-8 rounded-lg bg-[#F47716]/15 border border-[#F47716]/35 flex items-center justify-center shrink-0 shadow-[0_0_16px_rgba(244,119,22,0.16)]">
            <Truck className="w-4 h-4 text-[#F47716]" />
          </div>
          <div>
            <div className="font-bold tracking-tight text-white text-base leading-none">
              FleetIQ
            </div>
            <div className="text-[11px] text-[#A3A3A3] mt-1 leading-none">
              Logistics Intelligence
            </div>
          </div>
        </Link>
        <button
          type="button"
          onClick={() => setMobileNavOpen(false)}
          aria-label="Close navigation menu"
          className="lg:hidden p-1.5 rounded-lg text-[#A3A3A3] hover:text-white hover:bg-surface-elevated"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Grouped Navigation */}
      <nav
        aria-label="Primary Navigation"
        className="flex-1 overflow-y-auto px-3 py-4 space-y-5"
      >
        {navGroups.map((group) => (
          <div key={group.title}>
            <div className="px-2.5 mb-1.5 text-[10px] font-semibold uppercase tracking-widest text-[#737373]">
              {group.title}
            </div>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = pathname === item.href;

                if (item.ready === false) {
                  return (
                    <div
                      key={item.href}
                      aria-disabled="true"
                      title="Scheduled for upcoming operational modules release"
                      className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-[13px] font-medium text-[#737373]/80 cursor-not-allowed select-none"
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Icon className="w-4 h-4 shrink-0 text-[#525252]" />
                        <span className="truncate">{item.label}</span>
                      </span>
                      <span className="text-[10px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded bg-surface-inset border border-[#242424] text-[#737373] shrink-0">
                        Soon
                      </span>
                    </div>
                  );
                }

                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={`flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F47716] ${
                      active
                        ? "bg-[#F47716]/12 text-[#FFB15C] border border-[#F47716]/35"
                        : "text-[#A3A3A3] hover:text-white hover:bg-surface-elevated/90 border border-transparent"
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        active ? "text-[#F47716]" : "text-[#A3A3A3]"
                      }`}
                    />
                    <span className="truncate">{item.label}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* User & Sign Out Footer */}
      <div className="p-3.5 border-t border-[#242424] bg-surface-inset/80 space-y-3 shrink-0">
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-white truncate">
              {user.full_name}
            </span>
            <StatusBadge
              label={user.role.replace("_", " ")}
              tone={roleTone}
              className="uppercase tracking-wider text-[10px]"
            />
          </div>
          <div className="text-[11px] font-mono text-[#A3A3A3] truncate">
            {user.email}
          </div>
        </div>
        <button
          type="button"
          onClick={() => logout().then(() => router.replace("/login"))}
          className="w-full flex items-center justify-center gap-2 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#242424] bg-surface-elevated/80 hover:bg-surface-elevated hover:border-[#F47716]/45 text-[#A3A3A3] hover:text-white transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F47716]"
        >
          <LogOut className="w-3.5 h-3.5" />
          Sign Out
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-surface-canvas text-white">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 shrink-0 border-r border-[#242424] flex-col">
        {sidebarContent}
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-50 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
        >
          <button
            type="button"
            aria-label="Close navigation backdrop"
            onClick={() => setMobileNavOpen(false)}
            className="fixed inset-0 bg-black/75 backdrop-blur-[2px]"
          />
          <aside className="relative z-10 w-72 max-w-[85vw] h-full border-r border-[#242424] shadow-2xl">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="min-h-16 border-b border-[#242424] bg-surface-panel/95 backdrop-blur px-4 lg:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 rounded-lg border border-[#242424] bg-surface-inset text-[#A3A3A3] hover:text-white hover:bg-surface-elevated focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F47716]"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="text-xs text-[#A3A3A3] truncate">
              <span className="text-white font-semibold">India Fleet Network</span>
              <span className="hidden sm:inline text-[#737373]">
                {" "}
                · 6 Hubs · 24 PostGIS Zones · 80 Vehicles · INR (₹)
              </span>
            </div>
          </div>

          {/* Global Context Bar: Period + Hub Selector */}
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Period Selector */}
            <div
              className="flex items-center gap-1.5"
              title="Global analysis window applied across Command Centre and period-aware modules"
            >
              <label
                htmlFor="period-select"
                className="sr-only sm:not-sr-only text-[11px] font-medium text-[#A3A3A3] inline-flex items-center gap-1"
              >
                <Calendar className="w-3 h-3 text-[#737373]" />
                Period
              </label>
              <select
                id="period-select"
                aria-label="Global time period"
                value={periodFilter}
                onChange={(e) => setPeriodFilter(e.target.value as PeriodFilter)}
                className="bg-surface-inset border border-[#242424] text-white text-xs rounded-lg px-2.5 py-1.5 font-medium hover:border-[#3A3A3A] focus:outline-none focus:border-[#F47716] focus:ring-1 focus:ring-[#F47716]/40 transition"
              >
                {PERIOD_OPTIONS.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="h-4 w-px bg-[#242424] hidden sm:block" aria-hidden="true" />

            {/* RBAC-Aware Hub Selector */}
            <div className="flex items-center gap-1.5">
              <label
                htmlFor="hub-select"
                className="sr-only sm:not-sr-only text-[11px] font-medium text-[#A3A3A3]"
              >
                {isHubScoped ? "Assigned Hub" : "Hub"}
              </label>
              {isHubScoped ? (
                <div
                  className="inline-flex items-center gap-1.5 bg-surface-inset border border-[#242424] text-white text-xs rounded-lg px-2.5 py-1.5 font-medium"
                  title="Hub scope is enforced by your assigned role"
                >
                  <Lock className="w-3 h-3 text-[#F47716]" />
                  <span>{hubFilter} Hub</span>
                </div>
              ) : (
                <select
                  id="hub-select"
                  aria-label="Hub filter"
                  value={hubFilter}
                  onChange={(e) => setHubFilter(e.target.value)}
                  className="bg-surface-inset border border-[#242424] text-white text-xs rounded-lg px-2.5 py-1.5 font-medium hover:border-[#3A3A3A] focus:outline-none focus:border-[#F47716] focus:ring-1 focus:ring-[#F47716]/40 transition"
                >
                  {HUBS.map((h) => (
                    <option key={h.value} value={h.value}>
                      {h.label}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6 overflow-y-auto">{children}</main>
      </div>
    </div>
  );
}
