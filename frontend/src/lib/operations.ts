import type { NumericValue } from "@/lib/api";
import { toFiniteNumber } from "@/lib/api";
import type { StatusTone } from "@/components/ui/StatusBadge";

// ---------------------------------------------------------------------------
// Formatting & Presentation Helpers
// ---------------------------------------------------------------------------

export function formatDateTimeIST(value: string | null | undefined): string {
  if (!value) return "—";
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return value;
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(dt);
}

export function formatShortDate(value: string | null | undefined): string {
  if (!value) return "—";
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return value;
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(dt);
}

export function formatDelayDuration(minutes: NumericValue): string {
  const num = toFiniteNumber(minutes);
  if (num === null) return "—";
  if (Math.abs(num) < 0.05) return "On time";
  const rounded = Math.round(num);
  if (rounded < 60) return `+${rounded}m`;
  const hrs = Math.floor(rounded / 60);
  const rem = rounded % 60;
  return rem > 0 ? `+${hrs}h ${rem}m` : `+${hrs}h`;
}

export function formatSnakeLabel(value: string | null | undefined): string {
  if (!value) return "—";
  return value
    .replace(/_/g, " ")
    .replace(/\b\w/g, (m) => m.toUpperCase());
}

export function formatTierLabel(tier: string | null | undefined): string {
  if (!tier) return "—";
  switch (tier.toLowerCase()) {
    case "enterprise":
      return "Enterprise (4h)";
    case "mid_market":
      return "Mid-Market (6h)";
    case "smb":
      return "SMB (8h)";
    default:
      return formatSnakeLabel(tier);
  }
}

export function formatIndustryLabel(segment: string | null | undefined): string {
  if (!segment) return "—";
  switch (segment.toLowerCase()) {
    case "fmcg":
      return "FMCG";
    case "ecommerce":
      return "E-Commerce";
    case "pharma":
      return "Pharma";
    case "automotive":
      return "Automotive";
    case "electronics":
      return "Electronics";
    case "industrial":
      return "Industrial";
    default:
      return formatSnakeLabel(segment);
  }
}

export function getDeliveryStatusTone(status: string): StatusTone {
  switch (status.toLowerCase()) {
    case "completed":
      return "emerald";
    case "failed":
      return "rose";
    case "pending":
      return "amber";
    default:
      return "slate";
  }
}

export function getDeliverySlaMeta(
  status: string,
  isOnTime: boolean | null | undefined
): { label: string; tone: StatusTone } {
  const norm = status.toLowerCase();
  if (norm === "pending") return { label: "In Progress", tone: "slate" };
  if (norm === "failed") return { label: "SLA Breach (Failed)", tone: "rose" };
  if (isOnTime === true) return { label: "On Time", tone: "emerald" };
  if (isOnTime === false) return { label: "SLA Breach (Delayed)", tone: "amber" };
  return { label: "Pending", tone: "slate" };
}

export function getDriverClassTone(classification: string | null | undefined): StatusTone {
  switch ((classification || "").toLowerCase()) {
    case "top performer":
      return "emerald";
    case "on target":
      return "orange";
    case "requires attention":
      return "rose";
    default:
      return "slate";
  }
}

export function getEventTypeTone(eventType: string): StatusTone {
  switch (eventType.toLowerCase()) {
    case "delivered":
      return "emerald";
    case "dispatched":
      return "orange";
    case "in_transit":
      return "slate";
    case "traffic_hold":
      return "amber";
    case "breakdown_alert":
    case "failed":
      return "rose";
    default:
      return "slate";
  }
}

export function downloadCsv(
  filename: string,
  headers: string[],
  rows: Array<Array<string | number | boolean | null | undefined>>
): void {
  const escapeCell = (cell: string | number | boolean | null | undefined): string => {
    if (cell === null || cell === undefined) return "";
    const str = String(cell);
    // Neutralize CSV formula injection (=, +, -, @) while quoting special characters
    const safe = /^[=+\-@]/.test(str) ? `'${str}` : str;
    if (/[",\n\r]/.test(safe)) {
      return `"${safe.replace(/"/g, '""')}"`;
    }
    return safe;
  };

  const csvLines = [
    headers.map(escapeCell).join(","),
    ...rows.map((row) => row.map(escapeCell).join(",")),
  ];
  const blob = new Blob([csvLines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

// ---------------------------------------------------------------------------
// Deliveries Explorer Types
// ---------------------------------------------------------------------------

export interface DeliveryRow {
  delivery_id: number;
  tracking_no: string;
  order_date: string;
  dispatched_at: string | null;
  promised_delivery_at: string | null;
  actual_delivery_at: string | null;
  status: "completed" | "failed" | "pending" | string;
  is_on_time: boolean | null;
  delay_minutes: NumericValue;
  planned_distance_km: NumericValue;
  actual_distance_km: NumericValue;
  planned_duration_mins: NumericValue;
  actual_duration_mins: NumericValue;
  cargo_weight_kg: NumericValue;
  delay_reason: string | null;
  failure_reason: string | null;
  weather_condition: string | null;
  zone_id: number;
  zone_code: string;
  zone_name: string;
  hub_city: string;
  origin_location_code?: string;
  origin_location_name?: string;
  destination_location_code?: string;
  destination_location_name?: string;
  route_id: number;
  route_code: string;
  route_name: string;
  vehicle_id: number;
  registration_no: string;
  vehicle_type: string;
  driver_id: number;
  employee_code: string;
  driver_name: string;
  customer_id: number;
  customer_code: string;
  customer_name: string;
  account_tier: string;
  revenue_inr?: NumericValue;
  direct_cost_inr?: NumericValue;
  penalty_cost_inr?: NumericValue;
}

export interface DeliveryListSummary {
  total_deliveries: number;
  completed_deliveries: number;
  on_time_deliveries: number;
  delayed_deliveries: number;
  failed_deliveries: number;
  pending_deliveries: number;
  sla_breach_count: number;
  sla_breach_rate_pct: number;
  otd_rate_pct: number;
  avg_delay_mins: NumericValue;
}

export interface DeliveryListResponse {
  period: string;
  hub_city: string | null;
  sort_by: string;
  sort_dir: "asc" | "desc";
  total_count: number;
  summary: DeliveryListSummary;
  limit: number;
  offset: number;
  has_more: boolean;
  deliveries: DeliveryRow[];
}

export interface DeliveryEventRow {
  event_id: number;
  event_type: string;
  event_timestamp: string;
  delay_delta_mins: NumericValue;
  notes: string | null;
  latitude: NumericValue;
  longitude: NumericValue;
}

export interface DeliveryDetailRecord extends DeliveryRow {
  route_category?: string;
  make_model?: string;
  license_tier?: string;
  industry_segment?: string;
  sla_window_hours?: NumericValue;
  origin_lat?: NumericValue;
  origin_lon?: NumericValue;
  destination_lat?: NumericValue;
  destination_lon?: NumericValue;
}

export interface DeliveryDetailResponse {
  delivery: DeliveryDetailRecord;
  events: DeliveryEventRow[];
}

// ---------------------------------------------------------------------------
// Drivers Explorer Types
// ---------------------------------------------------------------------------

export interface DriverAnalyticsRow {
  driver_id: number;
  employee_code: string;
  full_name: string;
  hub_city: string;
  license_tier: string;
  experience_years: NumericValue;
  hire_date: string;
  safety_rating?: NumericValue;
  status: string;
  monthly_salary_inr?: NumericValue;
  total_deliveries: NumericValue;
  completed_deliveries: NumericValue;
  delayed_deliveries: NumericValue;
  failed_deliveries: NumericValue;
  failure_rate_pct?: NumericValue;
  active_days: NumericValue;
  deliveries_per_day: NumericValue;
  otd_pct: NumericValue;
  avg_delay_mins: NumericValue;
  hub_top_rank: number;
  hub_bottom_rank: number;
  fleet_otd_rank: number;
  performance_quartile: number;
  performance_classification: string;
  revenue_inr?: NumericValue;
  penalty_cost_inr?: NumericValue;
}

export interface DriverWorkforceSummary {
  total_drivers: number;
  active_drivers: number;
  total_deliveries: number;
  completed_deliveries: number;
  delayed_deliveries: number;
  failed_deliveries: number;
  avg_driver_otd_pct: number;
  top_performers_count: number;
  on_target_count: number;
  attention_drivers_count: number;
  classification_rule: string;
}

export interface DriverCohortRow {
  license_tier?: string;
  experience_cohort?: string;
  drivers_in_cohort: NumericValue;
  total_deliveries: NumericValue;
  delayed_deliveries: NumericValue;
  otd_pct: NumericValue;
  failure_rate_pct: NumericValue;
  avg_delay_mins: NumericValue;
}

export interface DriverAnalyticsResponse {
  period: string;
  hub_city: string | null;
  total_drivers: number;
  summary: DriverWorkforceSummary;
  top_performers: DriverAnalyticsRow[];
  underperformers: DriverAnalyticsRow[];
  quartile_summary: Array<{
    performance_quartile: number;
    driver_count: number;
    total_deliveries: number;
    avg_otd_pct: NumericValue;
    avg_delay_mins: NumericValue;
  }>;
  license_cohorts: DriverCohortRow[];
  tenure_cohorts: DriverCohortRow[];
  drivers: DriverAnalyticsRow[];
}

export interface DriverDetailResponse {
  period: string;
  driver: {
    driver_id: number;
    employee_code: string;
    full_name: string;
    hub_city: string;
    home_zone_id: number;
    home_zone_code: string;
    home_zone_name: string;
    license_tier: string;
    experience_years: NumericValue;
    hire_date: string;
    status: string;
    monthly_salary_inr?: NumericValue;
  };
  summary: {
    total_deliveries: NumericValue;
    completed_deliveries: NumericValue;
    delayed_deliveries: NumericValue;
    failed_deliveries: NumericValue;
    active_days: NumericValue;
    deliveries_per_day: NumericValue;
    otd_pct: NumericValue;
    avg_delay_mins: NumericValue;
    avg_route_efficiency_pct: NumericValue;
    performance_classification?: string;
  };
  monthly_history: Array<{
    year_month: string;
    total_deliveries: NumericValue;
    completed: NumericValue;
    delayed: NumericValue;
    failed: NumericValue;
    otd_pct: NumericValue;
    avg_delay_mins: NumericValue;
  }>;
  delay_reasons: Array<{
    delay_reason: string;
    count: NumericValue;
    avg_delay_mins: NumericValue;
  }>;
  failure_reasons?: Array<{
    failure_reason: string;
    count: NumericValue;
  }>;
  assigned_vehicles?: Array<{
    vehicle_id: number;
    registration_no: string;
    vehicle_type: string;
    make_model: string;
    fuel_type: string;
    status: string;
    trips_count: NumericValue;
    completed_trips: NumericValue;
    otd_pct: NumericValue;
    last_trip_date: string;
  }>;
  fuel_summary: {
    refuel_events: NumericValue;
    avg_km_per_unit: NumericValue;
    avg_cost_per_km_inr: NumericValue;
    avg_efficiency_vs_rated_pct: NumericValue;
  };
  recent_deliveries: Array<{
    delivery_id: number;
    tracking_no: string;
    order_date: string;
    promised_delivery_at?: string | null;
    actual_delivery_at?: string | null;
    status: string;
    is_on_time: boolean | null;
    delay_minutes: NumericValue;
    delay_reason: string | null;
    failure_reason?: string | null;
    weather_condition: string | null;
    route_code: string;
    zone_code: string;
    registration_no: string;
    company_name: string;
  }>;
}

// ---------------------------------------------------------------------------
// Customers Explorer Types
// ---------------------------------------------------------------------------

export interface CustomerAnalyticsRow {
  customer_id: number;
  customer_code: string;
  company_name: string;
  industry_segment: string;
  account_tier: string;
  sla_window_hours: NumericValue;
  hub_city: string;
  zone_code: string;
  total_deliveries: NumericValue;
  completed_deliveries: NumericValue;
  on_time_deliveries: NumericValue;
  delayed_deliveries: NumericValue;
  failed_deliveries: NumericValue;
  otd_pct: NumericValue;
  avg_delay_mins: NumericValue;
  revenue_inr?: NumericValue;
  penalty_cost_inr?: NumericValue;
}

export interface CustomerTierRow {
  account_tier: string;
  sla_window_hours: NumericValue;
  customer_count: NumericValue;
  total_deliveries: NumericValue;
  completed_deliveries: NumericValue;
  on_time_deliveries: NumericValue;
  delayed_deliveries: NumericValue;
  failed_deliveries: NumericValue;
  otd_pct: NumericValue;
  avg_delay_mins: NumericValue;
  revenue_inr?: NumericValue;
  penalty_cost_inr?: NumericValue;
}

export interface CustomerIndustryRow {
  industry_segment: string;
  customer_count: NumericValue;
  total_deliveries: NumericValue;
  completed_deliveries: NumericValue;
  on_time_deliveries: NumericValue;
  delayed_deliveries: NumericValue;
  failed_deliveries: NumericValue;
  otd_pct: NumericValue;
  avg_delay_mins: NumericValue;
  revenue_inr?: NumericValue;
  penalty_cost_inr?: NumericValue;
}

export interface CustomerAnalyticsResponse {
  period: string;
  hub_city: string | null;
  summary: {
    total_customers: number;
    total_deliveries: number;
    completed_deliveries: number;
    on_time_deliveries: number;
    delayed_deliveries: number;
    failed_deliveries: number;
    overall_otd_pct: number;
    avg_delay_mins?: number;
    at_risk_accounts_count: number;
    sla_exposure_count?: number;
    sla_exposure_threshold_pct?: number;
    total_revenue_inr?: number;
    total_penalty_cost_inr?: number;
  };
  by_account_tier: CustomerTierRow[];
  by_industry_segment: CustomerIndustryRow[];
  sla_breach_watchlist: CustomerAnalyticsRow[];
  customers: CustomerAnalyticsRow[];
}

export interface CustomerDetailResponse {
  period: string;
  customer: {
    customer_id: number;
    customer_code: string;
    company_name: string;
    industry_segment: string;
    account_tier: string;
    sla_window_hours: NumericValue;
    contract_start_date: string;
    is_active: boolean;
    location_code: string;
    location_name: string;
    city: string;
    state: string;
    pincode: string;
    zone_id: number;
    zone_code: string;
    zone_name: string;
    hub_city: string;
  };
  summary: {
    total_deliveries: NumericValue;
    completed_deliveries: NumericValue;
    on_time_deliveries: NumericValue;
    delayed_deliveries: NumericValue;
    failed_deliveries: NumericValue;
    delivery_success_rate_pct?: NumericValue;
    otd_pct: NumericValue;
    sla_breach_rate_pct?: NumericValue;
    avg_delay_mins: NumericValue;
    avg_duration_mins?: NumericValue;
    avg_route_efficiency_pct?: NumericValue;
    revenue_inr?: NumericValue;
    penalty_cost_inr?: NumericValue;
    gross_margin_inr?: NumericValue;
  };
  monthly_trend: Array<{
    year_month: string;
    total_deliveries: NumericValue;
    completed: NumericValue;
    on_time: NumericValue;
    delayed: NumericValue;
    failed: NumericValue;
    otd_pct: NumericValue;
    avg_delay_mins: NumericValue;
    revenue_inr?: NumericValue;
    penalty_cost_inr?: NumericValue;
  }>;
  delay_reasons: Array<{
    delay_reason: string;
    count: NumericValue;
    avg_delay_mins: NumericValue;
  }>;
  failure_reasons?: Array<{
    failure_reason: string;
    count: NumericValue;
  }>;
  recent_deliveries: Array<{
    delivery_id: number;
    tracking_no: string;
    order_date: string;
    promised_delivery_at?: string | null;
    actual_delivery_at?: string | null;
    status: string;
    is_on_time: boolean | null;
    delay_minutes: NumericValue;
    delay_reason: string | null;
    failure_reason: string | null;
    weather_condition: string | null;
    route_code: string;
    registration_no: string;
    driver_name: string;
    revenue_inr?: NumericValue;
    penalty_cost_inr?: NumericValue;
  }>;
}
