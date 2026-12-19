import { parseSSEStream } from "./sse";

export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8410";

export interface UserProfile {
  user_id: string;
  email: string;
  full_name: string;
  role: "admin" | "ops_manager" | "analyst";
  assigned_hub: string | null;
}

export interface AuthResponse {
  access_token: string;
  refresh_token: string;
  token_type: string;
  user: UserProfile;
}

const ACCESS_KEY = "fleetiq_access_token";
const REFRESH_KEY = "fleetiq_refresh_token";
const USER_KEY = "fleetiq_user";

export function getStoredAccessToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(ACCESS_KEY);
}

export function getStoredRefreshToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(REFRESH_KEY);
}

export function getStoredUser(): UserProfile | null {
  if (typeof window === "undefined") return null;
  const raw = localStorage.getItem(USER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as UserProfile;
  } catch {
    return null;
  }
}

export function saveAuthSession(auth: AuthResponse): void {
  localStorage.setItem(ACCESS_KEY, auth.access_token);
  localStorage.setItem(REFRESH_KEY, auth.refresh_token);
  localStorage.setItem(USER_KEY, JSON.stringify(auth.user));
}

export function clearAuthSession(): void {
  localStorage.removeItem(ACCESS_KEY);
  localStorage.removeItem(REFRESH_KEY);
  localStorage.removeItem(USER_KEY);
}

export type NumericValue = number | string | null | undefined;

export function toFiniteNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string") {
    const parsed = Number(value.trim());
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export function formatFixed(value: unknown, digits = 2, fallback = "—"): string {
  const num = toFiniteNumber(value);
  return num === null ? fallback : num.toFixed(digits);
}

export function formatINR(amount: NumericValue): string {
  const num = toFiniteNumber(amount);
  if (num === null) return "₹0";
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(num);
}

export function formatCompactINR(amount: NumericValue): string {
  const num = toFiniteNumber(amount);
  if (num === null) return "₹0";
  const sign = num < 0 ? "-" : "";
  const abs = Math.abs(num);
  if (abs >= 1e7) return `${sign}₹${(abs / 1e7).toFixed(2)} Cr`;
  if (abs >= 1e5) return `${sign}₹${(abs / 1e5).toFixed(2)} L`;
  if (abs >= 1e3) return `${sign}₹${(abs / 1e3).toFixed(1)} K`;
  return `${sign}₹${Math.round(abs).toLocaleString("en-IN")}`;
}

export function formatIndianNumber(
  value: NumericValue,
  maximumFractionDigits = 0,
  fallback = "—"
): string {
  const num = toFiniteNumber(value);
  if (num === null) return fallback;
  return new Intl.NumberFormat("en-IN", {
    maximumFractionDigits,
  }).format(num);
}

export function formatPercent(
  value: NumericValue,
  digits = 2,
  fallback = "—"
): string {
  const num = toFiniteNumber(value);
  if (num === null) return fallback;
  return `${num.toFixed(digits)}%`;
}

const RETRYABLE_STATUSES = new Set([502, 503, 504]);

async function fetchWithWakeupRetry(
  url: string,
  options: RequestInit,
  maxRetries = 2
): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const res = await fetch(url, options);
      if (RETRYABLE_STATUSES.has(res.status) && attempt < maxRetries) {
        await new Promise((resolve) => setTimeout(resolve, 1500 * (attempt + 1)));
        continue;
      }
      return res;
    } catch (err) {
      lastError = err;
      if (attempt < maxRetries) {
        await new Promise((resolve) => setTimeout(resolve, 1500 * (attempt + 1)));
        continue;
      }
    }
  }
  if (lastError instanceof TypeError) {
    throw new Error(
      "Unable to reach the FleetIQ server (it may be waking up). Please wait a few seconds and try again."
    );
  }
  throw lastError instanceof Error ? lastError : new Error("Network request failed");
}

export function warmUpBackend(): void {
  if (typeof window === "undefined") return;
  fetch(`${API_BASE_URL}/health`, { method: "GET" }).catch(() => {
    // Non-blocking warm-up ping for Render + Neon cold starts
  });
}

async function refreshAccessToken(): Promise<boolean> {
  const refreshTok = getStoredRefreshToken();
  if (!refreshTok) return false;
  const refRes = await fetchWithWakeupRetry(
    `${API_BASE_URL}/auth/refresh`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: refreshTok }),
    },
    1
  );
  if (refRes.ok) {
    const refreshed = (await refRes.json()) as AuthResponse;
    saveAuthSession(refreshed);
    return true;
  }
  clearAuthSession();
  return false;
}

async function extractErrorDetail(res: Response, fallback: string): Promise<string> {
  let detail = fallback;
  try {
    const errBody = await res.json();
    if (errBody && typeof errBody.detail === "string" && errBody.detail.trim()) {
      detail = errBody.detail;
    }
  } catch {
    // ignore non-JSON error
  }
  return detail;
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
  retryRefresh = true
): Promise<T> {
  const token = getStoredAccessToken();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetchWithWakeupRetry(`${API_BASE_URL}${path}`, {
    ...options,
    headers,
  });

  if (res.status === 401 && retryRefresh && (await refreshAccessToken())) {
    return apiFetch<T>(path, options, false);
  }

  if (!res.ok) {
    throw new Error(await extractErrorDetail(res, `HTTP ${res.status}`));
  }

  return (await res.json()) as T;
}

export async function streamInvestigationSSE(
  payload: {
    question: string;
    session_id?: string | null;
    hub_filter?: string | null;
    period?: string | null;
  },
  onEvent: (eventName: string, data: Record<string, unknown>) => void,
  retryRefresh = true
): Promise<void> {
  const token = getStoredAccessToken();
  const res = await fetch(`${API_BASE_URL}/api/ai/investigate/stream`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(payload),
  });

  if (res.status === 401 && retryRefresh && (await refreshAccessToken())) {
    return streamInvestigationSSE(payload, onEvent, false);
  }

  if (!res.ok) {
    throw new Error(
      await extractErrorDetail(res, `Streaming failed (HTTP ${res.status})`)
    );
  }

  if (!res.body) {
    throw new Error("Streaming response body is empty");
  }

  await parseSSEStream(res.body, onEvent);
}
