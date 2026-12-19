"use client";

import React, { createContext, useContext, useEffect, useState } from "react";
import {
  apiFetch,
  AuthResponse,
  clearAuthSession,
  getStoredAccessToken,
  getStoredRefreshToken,
  getStoredUser,
  saveAuthSession,
  UserProfile,
} from "@/lib/api";

export type PeriodFilter = "1m" | "3m" | "6m" | "18m";

export const PERIOD_OPTIONS: Array<{ value: PeriodFilter; label: string }> = [
  { value: "1m", label: "Latest Month" },
  { value: "3m", label: "Last 3 Months" },
  { value: "6m", label: "Last 6 Months" },
  { value: "18m", label: "Full 18 Months" },
];

interface AuthContextValue {
  user: UserProfile | null;
  loading: boolean;
  hubFilter: string;
  setHubFilter: (hub: string) => void;
  periodFilter: PeriodFilter;
  setPeriodFilter: (period: PeriodFilter) => void;
  isHubScoped: boolean;
  login: (email: string, password: string) => Promise<void>;
  signup: (email: string, fullName: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  canViewFinancials: boolean;
  isAdmin: boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function resolveInitialHub(u: UserProfile | null): string {
  if (!u) return "";
  if (u.role !== "admin" && u.assigned_hub) {
    return u.assigned_hub;
  }
  return "";
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [hubFilterState, setHubFilterState] = useState<string>("");
  const [periodFilter, setPeriodFilter] = useState<PeriodFilter>("18m");

  const syncUserState = (nextUser: UserProfile | null) => {
    setUser(nextUser);
    if (!nextUser) {
      setHubFilterState("");
    } else if (nextUser.role !== "admin" && nextUser.assigned_hub) {
      setHubFilterState(nextUser.assigned_hub);
    }
  };

  useEffect(() => {
    const token = getStoredAccessToken();
    const cached = getStoredUser();
    if (!token) {
      setLoading(false);
      return;
    }
    if (cached) {
      syncUserState(cached);
    }
    apiFetch<{ user: UserProfile }>("/auth/me")
      .then((res) => syncUserState(res.user))
      .catch(() => {
        clearAuthSession();
        syncUserState(null);
      })
      .finally(() => setLoading(false));
  }, []);

  const login = async (email: string, password: string) => {
    const res = await apiFetch<AuthResponse>(
      "/auth/login",
      { method: "POST", body: JSON.stringify({ email, password }) },
      false
    );
    saveAuthSession(res);
    setUser(res.user);
    setHubFilterState(resolveInitialHub(res.user));
  };

  const signup = async (email: string, fullName: string, password: string) => {
    const res = await apiFetch<AuthResponse>(
      "/auth/signup",
      { method: "POST", body: JSON.stringify({ email, full_name: fullName, password }) },
      false
    );
    saveAuthSession(res);
    setUser(res.user);
    setHubFilterState(resolveInitialHub(res.user));
  };

  const logout = async () => {
    const refresh = getStoredRefreshToken();
    try {
      if (refresh) {
        await apiFetch("/auth/logout", {
          method: "POST",
          body: JSON.stringify({ refresh_token: refresh }),
        });
      }
    } catch {
      // ignore logout network errors
    }
    clearAuthSession();
    syncUserState(null);
  };

  const isHubScoped = Boolean(user && user.role !== "admin" && user.assigned_hub);
  const effectiveHubFilter = isHubScoped && user?.assigned_hub ? user.assigned_hub : hubFilterState;

  const setHubFilter = (hub: string) => {
    if (isHubScoped && user?.assigned_hub) {
      setHubFilterState(user.assigned_hub);
      return;
    }
    setHubFilterState(hub);
  };

  const canViewFinancials = user?.role === "admin" || user?.role === "ops_manager";
  const isAdmin = user?.role === "admin";

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        hubFilter: effectiveHubFilter,
        setHubFilter,
        periodFilter,
        setPeriodFilter,
        isHubScoped,
        login,
        signup,
        logout,
        canViewFinancials,
        isAdmin,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
