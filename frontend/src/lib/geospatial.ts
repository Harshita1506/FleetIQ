import type { NumericValue } from "@/lib/api";
import { toFiniteNumber } from "@/lib/api";
import type { HubBreakdownRow, ZoneFeatureProperties } from "@/lib/commandCentre";

export type BasemapStyle = "dark" | "voyager";

export interface MapLayerVisibility {
  zones: boolean;
  corridors: boolean;
  hubsAndWarehouses: boolean;
  customerSites: boolean;
  routeStops: boolean;
  delayHotspots: boolean;
  breakdownHotspots: boolean;
}

export const DEFAULT_LAYER_VISIBILITY: MapLayerVisibility = {
  zones: true,
  corridors: true,
  hubsAndWarehouses: true,
  customerSites: false,
  routeStops: false,
  delayHotspots: true,
  breakdownHotspots: true,
};

export interface ZoneDelayReason {
  delay_reason: string;
  count: NumericValue;
  avg_delay_mins: NumericValue;
}

export interface EnrichedZoneProperties extends ZoneFeatureProperties {
  region?: string;
  base_congestion_idx?: NumericValue;
  center_lat?: NumericValue;
  center_lon?: NumericValue;
  top_delay_reasons?: ZoneDelayReason[];
}

export interface CorridorProperties {
  route_id: number;
  route_code: string;
  route_name: string;
  hub_city: string;
  route_category: string;
  planned_distance_km: NumericValue;
  planned_duration_mins?: NumericValue;
  postgis_corridor_km?: NumericValue;
  total_trips: NumericValue;
  failed_trips: NumericValue;
  otd_pct: NumericValue;
  latest_month_otd_pct?: NumericValue;
  avg_delay_mins: NumericValue;
  route_efficiency_pct?: NumericValue;
  avg_actual_km?: NumericValue;
}

export interface LocationFeatureProperties {
  location_id: number;
  location_code: string;
  location_name: string;
  location_type: "hub" | "warehouse" | "customer_site" | string;
  city: string;
  state: string;
  pincode: string;
  latitude: NumericValue;
  longitude: NumericValue;
  zone_id: number;
  zone_code: string;
  zone_name: string;
  hub_city: string;
}

export interface RouteStopProperties {
  route_stop_id: number;
  route_id: number;
  route_code: string;
  route_name: string;
  hub_city: string;
  stop_sequence: number;
  planned_offset_mins: NumericValue;
  planned_dwell_mins: NumericValue;
  location_id: number;
  location_code: string;
  location_name: string;
  location_type: string;
  latitude: NumericValue;
  longitude: NumericValue;
}

export interface HotspotProperties {
  hub_city: string;
  zone_code: string;
  zone_name: string;
  latitude: NumericValue;
  longitude: NumericValue;
  incident_count: NumericValue;
  traffic_holds: NumericValue;
  breakdown_alerts: NumericValue;
  failed_events: NumericValue;
  avg_delay_delta_mins: NumericValue;
  p90_delay_delta_mins: NumericValue;
  dominant_event_type: string;
}

export interface GeoFeature<P> {
  type: "Feature";
  geometry: GeoJSON.Geometry;
  properties: P;
}

export interface GeoFeatureCollection<P> {
  type: "FeatureCollection";
  period?: string;
  features: Array<GeoFeature<P>>;
}

export interface MapLayersResponse {
  period: string;
  hub_city: string | null;
  locations: GeoFeatureCollection<LocationFeatureProperties>;
  route_stops: GeoFeatureCollection<RouteStopProperties>;
  hotspots: GeoFeatureCollection<HotspotProperties>;
}

export type MapInspectorSelection =
  | { type: "hub"; hubCity: string }
  | { type: "zone"; zone: EnrichedZoneProperties }
  | { type: "route"; routeId: number; corridor?: CorridorProperties }
  | { type: "hotspot"; hotspot: HotspotProperties; category: "delay" | "breakdown" }
  | null;

/**
 * Exact real WGS84 coordinates for FleetIQ's 6 India metro hubs (from ops.locations).
 * Live PostGIS hub feature coordinates take precedence when loaded.
 */
export const INDIA_METRO_HUB_COORDS: Record<string, [number, number]> = {
  "Delhi NCR": [28.546381, 77.187844],
  Mumbai: [19.002888, 72.862176],
  Pune: [18.520548, 73.90067],
  Hyderabad: [17.410685, 78.394483],
  Bengaluru: [12.946284, 77.623739],
  Chennai: [13.07442, 80.224297],
};

/**
 * National trunk corridor connections between the 6 metro hubs for uncluttered national framing.
 */
export const INDIA_HUB_NETWORK_LINKS: Array<[string, string]> = [
  ["Delhi NCR", "Mumbai"],
  ["Delhi NCR", "Hyderabad"],
  ["Mumbai", "Pune"],
  ["Mumbai", "Hyderabad"],
  ["Pune", "Bengaluru"],
  ["Hyderabad", "Bengaluru"],
  ["Hyderabad", "Chennai"],
  ["Bengaluru", "Chennai"],
];

export const INDIA_NATIONAL_CENTER: [number, number] = [21.15, 78.85];
export const INDIA_MAX_BOUNDS: [[number, number], [number, number]] = [
  [5.0, 65.0],
  [37.5, 99.0],
];

export const CARTO_ATTRIBUTION = "&copy; OpenStreetMap contributors, &copy; CARTO";

/**
 * Builds authenticated CARTO raster tile URLs using NEXT_PUBLIC_CARTO_API_KEY.
 * Never hardcodes credentials in source code.
 */
export function getCartoTileUrl(style: BasemapStyle): string {
  const apiKey = (process.env.NEXT_PUBLIC_CARTO_API_KEY || "").trim();
  const styleSegment = style === "voyager" ? "voyager" : "dark_all";
  const base = `https://basemaps.cartocdn.com/rastertiles/${styleSegment}/{z}/{x}/{y}.png`;
  return apiKey ? `${base}?key=${encodeURIComponent(apiKey)}` : base;
}

/**
 * Zone SLA colour threshold per specification:
 * - OTD < 78%: rose/red
 * - OTD 78–86%: amber
 * - OTD >= 86%: emerald
 */
export function getZoneSlaColor(otdPct: NumericValue): string {
  const v = toFiniteNumber(otdPct);
  if (v === null) return "#737373";
  if (v < 78) return "#F43F5E";
  if (v <= 86) return "#F59E0B";
  return "#10B981";
}

export function resolveHubMetric(
  hubs: HubBreakdownRow[],
  hubCity: string
): HubBreakdownRow | undefined {
  return hubs.find((h) => h.hub_city.toLowerCase() === hubCity.toLowerCase());
}

export function escapeHtml(input: unknown): string {
  return String(input ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
