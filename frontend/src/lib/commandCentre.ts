import type { NumericValue } from "@/lib/api";
import { toFiniteNumber } from "@/lib/api";
import type { StatusTone } from "@/components/ui/StatusBadge";

export const SIX_METRO_HUBS = [
  "Delhi NCR",
  "Mumbai",
  "Bengaluru",
  "Hyderabad",
  "Chennai",
  "Pune",
] as const;

export interface FleetAlert {
  id: string;
  severity: "critical" | "warning" | string;
  category: string;
  title: string;
  message: string;
  metric_value?: NumericValue;
  hub_city?: string | null;
  action_route?: string | null;
}

export interface HubBreakdownRow {
  hub_city: string;
  total_deliveries: NumericValue;
  completed?: NumericValue;
  delayed?: NumericValue;
  failed: NumericValue;
  overall_otd_pct: NumericValue;
  latest_month_otd_pct: NumericValue;
  avg_delay_mins: NumericValue;
  fleet_size?: NumericValue;
  avg_daily_active_vehicles?: NumericValue;
  fleet_utilization_pct?: NumericValue;
}

export interface OverviewResponse {
  period: string;
  hub_city: string | null;
  kpis: {
    total_deliveries: NumericValue;
    completed_deliveries: NumericValue;
    delayed_deliveries?: NumericValue;
    failed_deliveries: NumericValue;
    pending_deliveries: NumericValue;
    delivery_success_rate_pct?: NumericValue;
    overall_otd_pct: NumericValue;
    avg_delay_mins: NumericValue;
    avg_duration_mins: NumericValue;
    avg_route_efficiency_pct: NumericValue;
    active_vehicles: NumericValue;
    active_drivers: NumericValue;
    fleet_utilization_pct?: NumericValue;
    total_fleet_vehicles?: NumericValue;
    avg_daily_active_vehicles?: NumericValue;
    fuel_spend_inr?: NumericValue;
    avg_fuel_cost_per_km_inr?: NumericValue;
    high_risk_vehicles_count?: NumericValue;
    medium_risk_vehicles_count?: NumericValue;
    elevated_risk_vehicles_count?: NumericValue;
    low_risk_vehicles_count?: NumericValue;
    scored_vehicles_count?: NumericValue;
    critical_fuel_anomalies_count?: NumericValue;
  };
  latest_vs_prior: Array<{
    year_month: string;
    deliveries: NumericValue;
    completed?: NumericValue;
    delayed?: NumericValue;
    failed?: NumericValue;
    otd_pct: NumericValue;
    mom_otd_delta_pp: NumericValue;
    avg_delay_mins: NumericValue;
  }>;
  hub_breakdown: HubBreakdownRow[];
  alerts: FleetAlert[];
}

export interface DailyKpiRow {
  kpi_date: string;
  total_deliveries: NumericValue;
  completed_deliveries: NumericValue;
  delayed_deliveries: NumericValue;
  failed_deliveries: NumericValue;
  on_time_deliveries: NumericValue;
  otd_rate_pct: NumericValue;
  avg_delay_mins: NumericValue;
  total_distance_km: NumericValue;
  active_vehicles: NumericValue;
  fleet_size: NumericValue;
  fleet_utilization_pct: NumericValue;
  downtime_hours: NumericValue;
  fuel_cost_inr: NumericValue;
  maintenance_cost_inr: NumericValue;
  total_revenue_inr?: NumericValue;
  total_direct_cost_inr?: NumericValue;
  total_penalty_inr?: NumericValue;
}

export interface DailyKpisResponse {
  period: string;
  hub_city: string | null;
  daily_kpis: DailyKpiRow[];
}

export interface MonthlyTrendRow {
  year_month: string;
  total_deliveries: NumericValue;
  completed?: NumericValue;
  delayed?: NumericValue;
  failed?: NumericValue;
  otd_pct: NumericValue;
  avg_delay_mins: NumericValue;
  mom_otd_delta_pp?: NumericValue;
}

export interface MonthlyTrendsResponse {
  period?: string;
  trends: MonthlyTrendRow[];
}

export interface RoutePerformanceRow {
  route_id: number;
  route_code: string;
  route_name: string;
  hub_city: string;
  route_category: string;
  planned_distance_km: NumericValue;
  postgis_corridor_km?: NumericValue;
  total_trips: NumericValue;
  overall_otd_pct?: NumericValue;
  otd_pct?: NumericValue;
  latest_month_otd_pct?: NumericValue;
  avg_delay_mins: NumericValue;
  avg_actual_km?: NumericValue;
  route_efficiency_pct?: NumericValue;
  failed_trips: NumericValue;
}

export interface RoutePerformanceResponse {
  period?: string;
  routes: RoutePerformanceRow[];
}

export interface ZoneFeatureProperties {
  zone_id: number;
  zone_code: string;
  zone_name: string;
  hub_city: string;
  zone_type: string;
  total_deliveries?: NumericValue;
  latest_deliveries?: NumericValue;
  delayed_deliveries: NumericValue;
  failed_deliveries?: NumericValue;
  otd_pct?: NumericValue;
  latest_otd_pct?: NumericValue;
  avg_delay_mins: NumericValue;
  zone_area_sq_km?: NumericValue;
  delayed_per_sq_km?: NumericValue;
}

export interface ZonesGeoJsonResponse {
  type: "FeatureCollection";
  features: Array<{
    type: "Feature";
    properties: ZoneFeatureProperties;
  }>;
}

export interface MaintenanceRiskRow {
  risk_id: number;
  vehicle_id: number;
  registration_no: string;
  hub_city: string;
  vehicle_type: string;
  make_model: string;
  model_year: number;
  odometer_km: NumericValue;
  as_of_date: string;
  risk_probability: NumericValue;
  risk_tier: "HIGH" | "MEDIUM" | "LOW" | string;
  days_since_service: NumericValue;
  km_since_service: NumericValue;
  recent_fuel_drop_pct: NumericValue;
  top_risk_factors?: unknown;
  recommended_action: string;
}

export interface MaintenanceRiskResponse {
  predictions: MaintenanceRiskRow[];
}

export interface FuelAnomalyRow {
  anomaly_id: number;
  fuel_record_id: number;
  vehicle_id: number;
  registration_no: string;
  hub_city: string;
  vehicle_type: string;
  fuel_type: string;
  refuel_date: string;
  km_per_unit: NumericValue;
  expected_km_per_unit: NumericValue;
  residual_zscore: NumericValue;
  isolation_score: NumericValue;
  is_anomaly: boolean;
  severity: "critical" | "warning" | string;
  explanation: string;
}

export interface FuelAnomaliesResponse {
  total_flagged_count: number;
  anomalies: FuelAnomalyRow[];
}

export interface DriverAnalyticsRow {
  driver_id: number;
  employee_code: string;
  full_name: string;
  hub_city: string;
  license_tier: string;
  experience_years: NumericValue;
  safety_rating: NumericValue;
  total_deliveries: NumericValue;
  delayed_deliveries?: NumericValue;
  failed_deliveries?: NumericValue;
  deliveries_per_day?: NumericValue;
  otd_pct: NumericValue;
  avg_delay_mins: NumericValue;
  performance_quartile?: NumericValue;
}

export interface DriverAnalyticsResponse {
  period: string;
  hub_city: string | null;
  total_drivers: number;
  top_performers: DriverAnalyticsRow[];
  underperformers: DriverAnalyticsRow[];
  drivers: DriverAnalyticsRow[];
}

export interface CustomerAnalyticsResponse {
  period: string;
  hub_city: string | null;
  summary: {
    total_customers: NumericValue;
    total_deliveries: NumericValue;
    overall_otd_pct: NumericValue;
    breaching_accounts_count?: NumericValue;
  };
  sla_breach_watchlist: Array<{
    customer_id: number;
    company_name: string;
    hub_city: string;
    account_tier: string;
    sla_hours: NumericValue;
    total_deliveries: NumericValue;
    otd_pct: NumericValue;
    failed_deliveries: NumericValue;
  }>;
}

export interface FinancialSummaryResponse {
  period: string;
  hub_city: string | null;
  monthly_financials: Array<{
    year_month: string;
    revenue_inr: NumericValue;
    direct_cost_inr: NumericValue;
    penalty_cost_inr: NumericValue;
    fuel_spend_inr?: NumericValue;
    maintenance_cost_inr?: NumericValue;
    operating_cost_inr?: NumericValue;
    total_cost_inr?: NumericValue;
    net_operating_profit_inr?: NumericValue;
  }>;
  hub_pnl: Array<{
    hub_city: string;
    revenue_inr: NumericValue;
    direct_cost_inr: NumericValue;
    fuel_spend_inr?: NumericValue;
    penalty_cost_inr: NumericValue;
    maintenance_spend_inr?: NumericValue;
    fixed_operating_cost_inr?: NumericValue;
    total_operating_cost_inr?: NumericValue;
    gross_margin_inr: NumericValue;
    net_operating_profit_inr: NumericValue;
    contribution_margin_pct?: NumericValue;
    net_operating_margin_pct?: NumericValue;
  }>;
  operating_cost_breakdown: Array<{
    cost_category: string;
    total_amount_inr: NumericValue;
  }>;
}

export interface DeliveryListRow {
  delivery_id: number;
  tracking_no: string;
  order_date: string;
  hub_city: string;
  status: string;
  is_on_time: boolean | number | null;
  delay_minutes: NumericValue;
  delay_reason: string | null;
  weather_condition: string | null;
  route_code: string;
  zone_code: string;
  registration_no: string;
  driver_name?: string;
  company_name?: string;
  revenue_inr?: NumericValue;
  penalty_cost_inr?: NumericValue;
}

export interface DeliveriesResponse {
  period: string;
  hub_city: string | null;
  total_count: number;
  limit: number;
  offset: number;
  has_more: boolean;
  deliveries: DeliveryListRow[];
}

export interface DeliveryDetailResponse {
  delivery: DeliveryListRow & {
    route_name?: string;
    zone_name?: string;
    planned_distance_km?: NumericValue;
    actual_distance_km?: NumericValue;
    actual_duration_mins?: NumericValue;
    direct_cost_inr?: NumericValue;
  };
  events: Array<{
    event_id: number;
    event_type: string;
    event_timestamp: string;
    delay_delta_mins: NumericValue;
    notes: string | null;
    latitude?: NumericValue;
    longitude?: NumericValue;
  }>;
}

export interface VehicleDetailResponse {
  period: string;
  vehicle: {
    vehicle_id: number;
    registration_no: string;
    hub_city: string;
    home_zone_code: string;
    home_zone_name: string;
    vehicle_type: string;
    fuel_type: string;
    make_model: string;
    model_year: number;
    payload_capacity_kg: NumericValue;
    rated_km_per_unit: NumericValue;
    odometer_km: NumericValue;
    status: string;
    commissioned_date: string;
    purchase_cost_inr?: NumericValue;
  };
  fuel_efficiency: {
    refuels?: NumericValue;
    avg_km_per_unit?: NumericValue;
    avg_cost_per_km_inr?: NumericValue;
    total_fuel_spend_inr?: NumericValue;
    peer_avg_km_per_unit?: NumericValue;
    peer_avg_cost_per_km_inr?: NumericValue;
    efficiency_vs_peer_pct?: NumericValue;
  };
  maintenance_risk: MaintenanceRiskRow | null;
  maintenance_history: Array<{
    maintenance_id: number;
    service_date: string;
    maintenance_type: string;
    component: string;
    repair_cost_inr: NumericValue;
    downtime_hours: NumericValue;
  }>;
  fuel_anomalies: FuelAnomalyRow[];
  operational_summary: {
    total_deliveries?: NumericValue;
    delayed_deliveries?: NumericValue;
    failed_deliveries?: NumericValue;
    otd_pct?: NumericValue;
    avg_delay_mins?: NumericValue;
    total_distance_km?: NumericValue;
  };
}

export interface DriverDetailResponse {
  period: string;
  driver: {
    driver_id: number;
    employee_code: string;
    full_name: string;
    hub_city: string;
    home_zone_code: string;
    home_zone_name: string;
    license_tier: string;
    experience_years: NumericValue;
    hire_date: string;
    safety_rating: NumericValue;
    status: string;
    monthly_salary_inr?: NumericValue;
  };
  summary: {
    total_deliveries?: NumericValue;
    completed_deliveries?: NumericValue;
    delayed_deliveries?: NumericValue;
    failed_deliveries?: NumericValue;
    deliveries_per_day?: NumericValue;
    otd_pct?: NumericValue;
    avg_delay_mins?: NumericValue;
  };
  delay_reasons: Array<{
    delay_reason: string;
    count: NumericValue;
    avg_delay_mins: NumericValue;
  }>;
  fuel_summary: {
    avg_km_per_unit?: NumericValue;
    avg_cost_per_km_inr?: NumericValue;
    avg_efficiency_vs_rated_pct?: NumericValue;
  };
}

export interface RouteDetailResponse {
  period: string;
  route: RoutePerformanceRow & {
    origin_location?: string;
    destination_location?: string;
  };
  stops: Array<{
    stop_sequence: number;
    location_name: string;
    location_type: string;
    planned_dwell_mins: NumericValue;
  }>;
  monthly_performance?: Array<{
    year_month: string;
    total_trips: NumericValue;
    completed_trips: NumericValue;
    delayed_trips: NumericValue;
    failed_trips: NumericValue;
    otd_pct: NumericValue;
    avg_delay_mins: NumericValue;
    route_efficiency_pct?: NumericValue;
    avg_detour_km?: NumericValue;
  }>;
  delay_reasons: Array<{
    delay_reason: string;
    count: NumericValue;
    avg_delay_mins: NumericValue;
  }>;
  vehicles: Array<{
    vehicle_id: number;
    registration_no: string;
    vehicle_type: string;
    trips?: NumericValue;
    trips_on_route?: NumericValue;
    otd_pct: NumericValue;
  }>;
}

export function resolveRouteOtdPct(route: Partial<RoutePerformanceRow> | null | undefined): number | null {
  if (!route) return null;
  return toFiniteNumber(route.overall_otd_pct) ?? toFiniteNumber(route.otd_pct);
}

export function resolveZoneOtdPct(zone: Partial<ZoneFeatureProperties> | null | undefined): number | null {
  if (!zone) return null;
  return toFiniteNumber(zone.otd_pct) ?? toFiniteNumber(zone.latest_otd_pct);
}

export function resolveZoneDeliveries(zone: Partial<ZoneFeatureProperties> | null | undefined): number | null {
  if (!zone) return null;
  return toFiniteNumber(zone.total_deliveries) ?? toFiniteNumber(zone.latest_deliveries);
}

export function buildQueryString(params: Record<string, string | number | boolean | null | undefined>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== null && v !== undefined && v !== "") {
      sp.set(k, String(v));
    }
  }
  const str = sp.toString();
  return str ? `?${str}` : "";
}

export function otdTone(otdPct: NumericValue): StatusTone {
  const v = toFiniteNumber(otdPct);
  if (v === null) return "slate";
  if (v >= 90) return "emerald";
  if (v >= 82) return "amber";
  return "rose";
}

export function riskTierTone(tier: string | null | undefined): StatusTone {
  const upper = (tier || "").toUpperCase();
  if (upper === "HIGH" || upper === "CRITICAL") return "rose";
  if (upper === "MEDIUM" || upper === "WARNING") return "amber";
  if (upper === "LOW" || upper === "HEALTHY") return "emerald";
  return "slate";
}

/**
 * Computes true daily fleet utilisation metrics strictly from analytics.fact_daily_fleet_kpis rows.
 * Compares the latest window (up to 30 days, or second half if shorter) against the preceding window.
 */
export function computeDailyUtilizationMetrics(dailyRows: DailyKpiRow[]): {
  avgUtilizationPct: number | null;
  avgActiveVehicles: number | null;
  fleetSize: number | null;
  deltaPp: number | null;
  comparisonLabel: string;
} {
  if (!dailyRows.length) {
    return {
      avgUtilizationPct: null,
      avgActiveVehicles: null,
      fleetSize: null,
      deltaPp: null,
      comparisonLabel: "No daily telemetry",
    };
  }

  const utils = dailyRows
    .map((r) => toFiniteNumber(r.fleet_utilization_pct))
    .filter((v): v is number => v !== null);
  const actives = dailyRows
    .map((r) => toFiniteNumber(r.active_vehicles))
    .filter((v): v is number => v !== null);
  const fleetSize = toFiniteNumber(dailyRows[dailyRows.length - 1]?.fleet_size);

  const avgUtilizationPct =
    utils.length > 0 ? utils.reduce((a, b) => a + b, 0) / utils.length : null;
  const avgActiveVehicles =
    actives.length > 0 ? actives.reduce((a, b) => a + b, 0) / actives.length : null;

  if (utils.length < 6) {
    return {
      avgUtilizationPct,
      avgActiveVehicles,
      fleetSize,
      deltaPp: null,
      comparisonLabel: `${utils.length}d window`,
    };
  }

  const windowSize = utils.length >= 60 ? 30 : Math.floor(utils.length / 2);
  const recentSlice = utils.slice(-windowSize);
  const priorSlice = utils.slice(-windowSize * 2, -windowSize);

  if (recentSlice.length === 0 || priorSlice.length === 0) {
    return {
      avgUtilizationPct,
      avgActiveVehicles,
      fleetSize,
      deltaPp: null,
      comparisonLabel: `${utils.length}d window`,
    };
  }

  const recentAvg = recentSlice.reduce((a, b) => a + b, 0) / recentSlice.length;
  const priorAvg = priorSlice.reduce((a, b) => a + b, 0) / priorSlice.length;

  return {
    avgUtilizationPct,
    avgActiveVehicles,
    fleetSize,
    deltaPp: recentAvg - priorAvg,
    comparisonLabel: `vs prior ${windowSize}d`,
  };
}

export function getPeriodLabel(period: string): string {
  switch (period) {
    case "1m":
      return "Latest Month";
    case "3m":
      return "Last 3 Months";
    case "6m":
      return "Last 6 Months";
    case "18m":
      return "Full 18 Months";
    default:
      return period;
  }
}
