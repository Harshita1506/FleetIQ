"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import {
  Building2,
  Compass,
  Crosshair,
  Flame,
  Globe2,
  Layers,
  Map as MapIcon,
  MapPin,
  Route as RouteIcon,
  Users,
  Wrench,
  X,
} from "lucide-react";
import { formatFixed, formatIndianNumber, formatPercent, toFiniteNumber } from "@/lib/api";
import { HubBreakdownRow, resolveZoneDeliveries, resolveZoneOtdPct } from "@/lib/commandCentre";
import {
  BasemapStyle,
  CARTO_ATTRIBUTION,
  CorridorProperties,
  DEFAULT_LAYER_VISIBILITY,
  EnrichedZoneProperties,
  escapeHtml,
  GeoFeatureCollection,
  getCartoTileUrl,
  getZoneSlaColor,
  INDIA_HUB_NETWORK_LINKS,
  INDIA_MAX_BOUNDS,
  INDIA_METRO_HUB_COORDS,
  INDIA_NATIONAL_CENTER,
  MapInspectorSelection,
  MapLayersResponse,
  MapLayerVisibility,
  resolveHubMetric,
} from "@/lib/geospatial";

interface PostGISMapProps {
  zones: GeoFeatureCollection<EnrichedZoneProperties> | null;
  corridors: GeoFeatureCollection<CorridorProperties> | null;
  mapLayers: MapLayersResponse | null;
  hubsOverview: HubBreakdownRow[];
  activeHub: string;
  isHubScoped: boolean;
  selection: MapInspectorSelection;
  onSelectHub: (hubCity: string) => void;
  onResetToNational: () => void;
  onSelectFeature: (selection: MapInspectorSelection) => void;
}

export default function PostGISMap({
  zones,
  corridors,
  mapLayers,
  hubsOverview,
  activeHub,
  isHubScoped,
  selection,
  onSelectHub,
  onResetToNational,
  onSelectFeature,
}: PostGISMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const canvasRendererRef = useRef<L.Canvas | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);

  // Separate persistent LayerGroups so toggling a layer never destroys the map or re-fetches
  const layersRef = useRef<{
    nationalNetwork: L.LayerGroup;
    zones: L.LayerGroup;
    corridors: L.LayerGroup;
    warehouses: L.LayerGroup;
    customers: L.LayerGroup;
    stops: L.LayerGroup;
    delayHotspots: L.LayerGroup;
    breakdownHotspots: L.LayerGroup;
    hubs: L.LayerGroup;
  } | null>(null);

  const lastFramedScopeRef = useRef<string | null>(null);
  const callbacksRef = useRef({ onSelectHub, onSelectFeature });
  callbacksRef.current = { onSelectHub, onSelectFeature };

  const [basemap, setBasemap] = useState<BasemapStyle>("dark");
  const [visibility, setVisibility] = useState<MapLayerVisibility>(DEFAULT_LAYER_VISIBILITY);
  const [layersPanelOpen, setLayersPanelOpen] = useState(false);
  const [currentZoom, setCurrentZoom] = useState<number>(5);

  const selectedRouteId = selection?.type === "route" ? selection.routeId : null;
  const selectedZoneId = selection?.type === "zone" ? selection.zone.zone_id : null;

  // Resolve real hub coordinates from PostGIS ops.locations (fallback to exact real WGS84 table coords)
  const hubCoordinates = useMemo(() => {
    const map: Record<string, { lat: number; lon: number; name: string }> = {};
    for (const [city, [lat, lon]] of Object.entries(INDIA_METRO_HUB_COORDS)) {
      map[city] = { lat, lon, name: `FleetIQ ${city} Central Hub` };
    }
    const locs = mapLayers?.locations?.features ?? [];
    for (const feat of locs) {
      const p = feat.properties;
      if (p.location_type === "hub" && p.hub_city) {
        const lat = toFiniteNumber(p.latitude);
        const lon = toFiniteNumber(p.longitude);
        if (lat !== null && lon !== null) {
          map[p.hub_city] = { lat, lon, name: p.location_name };
        }
      }
    }
    return map;
  }, [mapLayers]);

  const matchesActiveHub = useCallback(
    (hubCity?: string | null) => {
      if (!activeHub) return true;
      return (hubCity ?? "").toLowerCase() === activeHub.toLowerCase();
    },
    [activeHub]
  );

  // Layer counts for controls panel
  const layerCounts = useMemo(() => {
    const locs = (mapLayers?.locations?.features ?? []).filter((f) =>
      matchesActiveHub(f.properties.hub_city)
    );
    const hotspots = (mapLayers?.hotspots?.features ?? []).filter((f) =>
      matchesActiveHub(f.properties.hub_city)
    );
    return {
      zones: (zones?.features ?? []).filter((f) => matchesActiveHub(f.properties.hub_city)).length,
      corridors: (corridors?.features ?? []).filter((f) =>
        matchesActiveHub(f.properties.hub_city)
      ).length,
      hubsAndWarehouses: locs.filter(
        (f) => f.properties.location_type === "hub" || f.properties.location_type === "warehouse"
      ).length,
      customerSites: locs.filter((f) => f.properties.location_type === "customer_site").length,
      routeStops: (mapLayers?.route_stops?.features ?? []).filter((f) =>
        matchesActiveHub(f.properties.hub_city)
      ).length,
      delayHotspots: hotspots.filter(
        (f) =>
          (toFiniteNumber(f.properties.traffic_holds) ?? 0) +
            (toFiniteNumber(f.properties.failed_events) ?? 0) >
          0
      ).length,
      breakdownHotspots: hotspots.filter(
        (f) => (toFiniteNumber(f.properties.breakdown_alerts) ?? 0) > 0
      ).length,
    };
  }, [zones, corridors, mapLayers, matchesActiveHub]);

  const computeCityBounds = useCallback((): L.LatLngBounds | null => {
    const bounds = L.latLngBounds([]);
    const scopedZones = (zones?.features ?? []).filter((f) =>
      matchesActiveHub(f.properties.hub_city)
    );
    if (scopedZones.length) {
      try {
        const zBounds = L.geoJSON({
          type: "FeatureCollection",
          features: scopedZones,
        } as unknown as GeoJSON.GeoJsonObject).getBounds();
        if (zBounds.isValid()) bounds.extend(zBounds);
      } catch {
        // ignore malformed bounds
      }
    }
    const scopedCorridors = (corridors?.features ?? []).filter((f) =>
      matchesActiveHub(f.properties.hub_city)
    );
    if (scopedCorridors.length) {
      try {
        const cBounds = L.geoJSON({
          type: "FeatureCollection",
          features: scopedCorridors,
        } as unknown as GeoJSON.GeoJsonObject).getBounds();
        if (cBounds.isValid()) bounds.extend(cBounds);
      } catch {
        // ignore malformed bounds
      }
    }
    if (!bounds.isValid() && activeHub && hubCoordinates[activeHub]) {
      const { lat, lon } = hubCoordinates[activeHub];
      bounds.extend([lat - 0.14, lon - 0.14]);
      bounds.extend([lat + 0.14, lon + 0.14]);
    }
    return bounds.isValid() ? bounds : null;
  }, [zones, corridors, activeHub, hubCoordinates, matchesActiveHub]);

  const handleRecenter = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!activeHub) {
      const isNarrow = (containerRef.current?.clientWidth ?? 1200) < 640;
      map.flyTo(INDIA_NATIONAL_CENTER, isNarrow ? 4 : 5, { duration: 0.65 });
      return;
    }
    const cityBounds = computeCityBounds();
    if (cityBounds) {
      map.flyToBounds(cityBounds, { padding: [38, 38], maxZoom: 12, duration: 0.65 });
    }
  }, [activeHub, computeCityBounds]);

  // 1. Initialize Leaflet Map ONCE + ResizeObserver cleanup (no repeated init or leaks)
  useEffect(() => {
    const container = containerRef.current;
    if (!container || mapRef.current) return;

    const isNarrow = container.clientWidth < 640;
    const map = L.map(container, {
      center: INDIA_NATIONAL_CENTER,
      zoom: isNarrow ? 4 : 5,
      minZoom: 4,
      maxZoom: 18,
      maxBounds: INDIA_MAX_BOUNDS,
      maxBoundsViscosity: 0.75,
      zoomControl: false,
      preferCanvas: true,
    });

    L.control.zoom({ position: "bottomright" }).addTo(map);

    const canvasRenderer = L.canvas({ padding: 0.5 });
    canvasRendererRef.current = canvasRenderer;

    const tileLayer = L.tileLayer(getCartoTileUrl("dark"), {
      attribution: CARTO_ATTRIBUTION,
      maxZoom: 19,
    }).addTo(map);
    tileLayerRef.current = tileLayer;

    layersRef.current = {
      nationalNetwork: L.layerGroup().addTo(map),
      zones: L.layerGroup().addTo(map),
      corridors: L.layerGroup().addTo(map),
      warehouses: L.layerGroup().addTo(map),
      customers: L.layerGroup().addTo(map),
      stops: L.layerGroup().addTo(map),
      delayHotspots: L.layerGroup().addTo(map),
      breakdownHotspots: L.layerGroup().addTo(map),
      hubs: L.layerGroup().addTo(map),
    };

    const handleZoom = () => {
      setCurrentZoom(map.getZoom());
    };
    map.on("zoomend", handleZoom);
    setCurrentZoom(map.getZoom());

    mapRef.current = map;

    let resizeRaf = 0;
    const ro = new ResizeObserver(() => {
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      resizeRaf = requestAnimationFrame(() => {
        map.invalidateSize({ animate: false });
      });
    });
    ro.observe(container);

    return () => {
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      ro.disconnect();
      map.off("zoomend", handleZoom);
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      canvasRendererRef.current = null;
      layersRef.current = null;
      lastFramedScopeRef.current = null;
    };
  }, []);

  // 2. Swap CARTO basemap tile layer cleanly without destroying map
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }
    const nextTiles = L.tileLayer(getCartoTileUrl(basemap), {
      attribution: CARTO_ATTRIBUTION,
      maxZoom: 19,
    });
    nextTiles.addTo(map);
    nextTiles.bringToBack();
    tileLayerRef.current = nextTiles;
  }, [basemap]);

  // 3. Smoothly transition between National India View and City-Level View only when scope changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const scopeKey = activeHub || "__ALL_INDIA__";
    if (!activeHub) {
      if (lastFramedScopeRef.current !== scopeKey) {
        const isNarrow = (containerRef.current?.clientWidth ?? 1200) < 640;
        map.flyTo(INDIA_NATIONAL_CENTER, isNarrow ? 4 : 5, { duration: 0.65 });
        lastFramedScopeRef.current = scopeKey;
      }
      return;
    }

    // Wait until city geometries for the requested hub have arrived before framing
    const hubZonesMatch =
      zones?.features?.some(
        (f) => f.properties.hub_city.toLowerCase() === activeHub.toLowerCase()
      ) ?? false;
    const hubCorridorsMatch =
      corridors?.features?.some(
        (f) => f.properties.hub_city.toLowerCase() === activeHub.toLowerCase()
      ) ?? false;

    if (!hubZonesMatch && !hubCorridorsMatch) return;

    if (lastFramedScopeRef.current !== scopeKey) {
      const cityBounds = computeCityBounds();
      if (cityBounds) {
        map.flyToBounds(cityBounds, { padding: [38, 38], maxZoom: 12, duration: 0.7 });
        lastFramedScopeRef.current = scopeKey;
      }
    }
  }, [activeHub, zones, corridors, computeCityBounds]);

  // 4. Render National India Trunk Network + 6 Metro Hub Markers
  useEffect(() => {
    const groups = layersRef.current;
    if (!groups) return;

    groups.nationalNetwork.clearLayers();
    groups.hubs.clearLayers();

    const isNationalMode = !activeHub && currentZoom < 8;

    // Subtle orange inter-hub network lines in National India view
    if (isNationalMode) {
      for (const [fromCity, toCity] of INDIA_HUB_NETWORK_LINKS) {
        const a = hubCoordinates[fromCity];
        const b = hubCoordinates[toCity];
        if (!a || !b) continue;
        L.polyline(
          [
            [a.lat, a.lon],
            [b.lat, b.lon],
          ],
          {
            color: "#F47716",
            weight: 1.5,
            opacity: basemap === "voyager" ? 0.45 : 0.32,
            dashArray: "5 7",
            interactive: false,
          }
        ).addTo(groups.nationalNetwork);
      }
    }

    if (!visibility.hubsAndWarehouses && !isNationalMode) return;

    // Hub list to render: all 6 in National view (for Admin), or only the active hub in City view
    const visibleHubCities = activeHub
      ? [activeHub]
      : hubsOverview.length > 0
        ? hubsOverview.map((h) => h.hub_city)
        : Object.keys(hubCoordinates);

    for (const city of visibleHubCities) {
      const coord = hubCoordinates[city];
      if (!coord) continue;
      const metric = resolveHubMetric(hubsOverview, city);
      const otd = toFiniteNumber(metric?.overall_otd_pct ?? metric?.latest_month_otd_pct);
      const slaColor = otd !== null ? getZoneSlaColor(otd) : "#F47716";
      const isSelected = selection?.type === "hub" && selection.hubCity === city;
      const otdBadge = otd !== null ? `${otd.toFixed(1)}%` : "Hub";

      const labelBg =
        basemap === "voyager"
          ? "rgba(11,11,11,0.92)"
          : isSelected
            ? "rgba(244,119,22,0.22)"
            : "rgba(11,11,11,0.92)";
      const labelBorder = isSelected ? "#FF8A24" : "#2a2a2a";

      // In national view, place western-pair labels (Mumbai, Bengaluru) to the left so they never overlap Pune or Chennai;
      // in city-level view, place labels to the right so west-coast hubs never clip on narrow mobile viewports.
      const labelLeft = !activeHub && (city === "Mumbai" || city === "Bengaluru");

      const icon = L.divIcon({
        className: "fleetiq-hub-marker",
        iconSize: [22, 22],
        iconAnchor: [11, 11],
        html: `<div style="position:relative;width:22px;height:22px;cursor:pointer;">
          <span style="position:absolute;inset:0;display:inline-flex;align-items:center;justify-content:center;border-radius:9999px;background:rgba(244,119,22,0.2);border:2px solid #F47716;box-shadow:0 0 0 2px rgba(5,5,5,0.88);">
            <span style="width:8px;height:8px;border-radius:9999px;background:${slaColor};"></span>
          </span>
          <span style="position:absolute;top:50%;${labelLeft ? "right:28px;" : "left:28px;"}transform:translateY(-50%);display:inline-flex;align-items:center;gap:5px;white-space:nowrap;padding:3px 8px;border-radius:7px;background:${labelBg};border:1px solid ${labelBorder};color:#ffffff;font-size:11px;font-weight:600;box-shadow:0 4px 12px rgba(0,0,0,0.6);">
            <span>${escapeHtml(city)}</span>
            <span style="font-family:ui-monospace,SFMono-Regular,monospace;font-size:10px;color:${slaColor};">${escapeHtml(otdBadge)}</span>
          </span>
        </div>`,
      });

      const marker = L.marker([coord.lat, coord.lon], {
        icon,
        zIndexOffset: isSelected ? 900 : 600,
      });

      const deliveriesText = metric ? formatIndianNumber(metric.total_deliveries) : "—";
      const utilText =
        metric?.fleet_utilization_pct !== undefined
          ? formatPercent(metric.fleet_utilization_pct, 1)
          : "—";
      const delayText = metric ? `${formatFixed(metric.avg_delay_mins, 1)}m` : "—";

      marker.bindTooltip(
        `<div style="min-width:175px;">
          <div style="font-weight:700;color:#ffffff;margin-bottom:2px;">${escapeHtml(coord.name)}</div>
          <div style="color:#a3a3a3;font-size:11px;margin-bottom:5px;">${escapeHtml(city)} Metro Hub</div>
          <div style="display:grid;grid-template-columns:1fr auto;gap:2px 10px;font-size:11px;">
            <span style="color:#a3a3a3;">Deliveries</span><strong style="color:#ffffff;font-family:monospace;">${deliveriesText}</strong>
            <span style="color:#a3a3a3;">Period OTD</span><strong style="color:${slaColor};font-family:monospace;">${formatPercent(otd, 1)}</strong>
            <span style="color:#a3a3a3;">Avg Delay</span><strong style="color:#FFB15C;font-family:monospace;">${delayText}</strong>
            <span style="color:#a3a3a3;">Fleet Util</span><strong style="color:#e5e5e5;font-family:monospace;">${utilText}</strong>
          </div>
          <div style="margin-top:5px;padding-top:4px;border-top:1px solid #242424;color:#FF8A24;font-size:10px;font-weight:600;">
            ${activeHub ? "Click to open Hub Inspector" : "Click to zoom & inspect hub"}
          </div>
        </div>`,
        {
          direction: "top",
          offset: [0, -10],
          className: "fleetiq-map-tooltip",
          opacity: 1,
        }
      );

      marker.on("click", () => {
        callbacksRef.current.onSelectHub(city);
      });

      marker.addTo(groups.hubs);
    }
  }, [activeHub, currentZoom, hubCoordinates, hubsOverview, visibility.hubsAndWarehouses, selection, basemap]);

  // 5. Render Operational Zones Layer (City view or zoom >= 8)
  useEffect(() => {
    const groups = layersRef.current;
    if (!groups) return;
    groups.zones.clearLayers();

    const showCityDetail = Boolean(activeHub) || currentZoom >= 8;
    const scopedZones = (zones?.features ?? []).filter((f) =>
      matchesActiveHub(f.properties.hub_city)
    );
    if (!visibility.zones || !showCityDetail || scopedZones.length === 0) return;

    const zoneGeo = L.geoJSON(
      { type: "FeatureCollection", features: scopedZones } as unknown as GeoJSON.GeoJsonObject,
      {
      style: (feature) => {
        const p = (feature?.properties || {}) as EnrichedZoneProperties;
        const otd = resolveZoneOtdPct(p);
        const color = getZoneSlaColor(otd);
        const isSelected = selectedZoneId !== null && p.zone_id === selectedZoneId;
        return {
          color: isSelected ? "#FFFFFF" : color,
          weight: isSelected ? 3 : 1.8,
          fillColor: color,
          fillOpacity: isSelected ? 0.38 : basemap === "voyager" ? 0.28 : 0.24,
        };
      },
      onEachFeature: (feature, layer) => {
        const p = (feature.properties || {}) as EnrichedZoneProperties;
        const otd = resolveZoneOtdPct(p);
        const deliveries = resolveZoneDeliveries(p);
        const color = getZoneSlaColor(otd);

        if (layer instanceof L.Path) {
          layer.on({
            mouseover: () => {
              layer.setStyle({ weight: 3, fillOpacity: 0.38 });
            },
            mouseout: () => {
              const isSelected = selectedZoneId !== null && p.zone_id === selectedZoneId;
              layer.setStyle({
                color: isSelected ? "#FFFFFF" : color,
                weight: isSelected ? 3 : 1.8,
                fillOpacity: isSelected ? 0.38 : basemap === "voyager" ? 0.28 : 0.24,
              });
            },
            click: () => {
              callbacksRef.current.onSelectFeature({ type: "zone", zone: p });
            },
          });
        }

        layer.bindTooltip(
          `<div style="min-width:170px;">
            <div style="font-weight:700;color:#ffffff;">${escapeHtml(p.zone_code)} — ${escapeHtml(p.zone_name)}</div>
            <div style="color:#a3a3a3;font-size:11px;margin-bottom:5px;">${escapeHtml(p.hub_city)} · ${escapeHtml(String(p.zone_type || "").replace(/_/g, " "))}</div>
            <div style="display:grid;grid-template-columns:1fr auto;gap:2px 10px;font-size:11px;">
              <span style="color:#a3a3a3;">OTD %</span><strong style="color:${color};font-family:monospace;">${formatPercent(otd, 1)}</strong>
              <span style="color:#a3a3a3;">Deliveries</span><strong style="color:#ffffff;font-family:monospace;">${formatIndianNumber(deliveries)}</strong>
              <span style="color:#a3a3a3;">Avg Delay</span><strong style="color:#FFB15C;font-family:monospace;">${formatFixed(p.avg_delay_mins, 1)}m</strong>
              <span style="color:#a3a3a3;">Failed</span><strong style="color:#F43F5E;font-family:monospace;">${formatIndianNumber(p.failed_deliveries)}</strong>
            </div>
          </div>`,
          { sticky: true, className: "fleetiq-map-tooltip", opacity: 1 }
        );
      },
    });

    zoneGeo.addTo(groups.zones);
  }, [zones, visibility.zones, activeHub, currentZoom, selectedZoneId, basemap, matchesActiveHub]);

  // 6. Render Planned Route Corridors Layer (City view or zoom >= 8)
  useEffect(() => {
    const groups = layersRef.current;
    if (!groups) return;
    groups.corridors.clearLayers();

    const showCityDetail = Boolean(activeHub) || currentZoom >= 8;
    const scopedCorridors = (corridors?.features ?? []).filter((f) =>
      matchesActiveHub(f.properties.hub_city)
    );
    if (!visibility.corridors || !showCityDetail || scopedCorridors.length === 0) return;

    const corridorGeo = L.geoJSON(
      { type: "FeatureCollection", features: scopedCorridors } as unknown as GeoJSON.GeoJsonObject,
      {
      style: (feature) => {
        const p = (feature?.properties || {}) as CorridorProperties;
        const isSelected = selectedRouteId !== null && p.route_id === selectedRouteId;
        return {
          color: isSelected ? "#FFB15C" : "#F47716",
          weight: isSelected ? 4.2 : 2.5,
          opacity: isSelected ? 1 : 0.88,
          dashArray: isSelected ? undefined : "6 4",
        };
      },
      onEachFeature: (feature, layer) => {
        const p = (feature.properties || {}) as CorridorProperties;
        const isSelected = selectedRouteId !== null && p.route_id === selectedRouteId;
        const otdColor = getZoneSlaColor(p.otd_pct);

        if (layer instanceof L.Path) {
          layer.on({
            mouseover: () => {
              layer.setStyle({ color: "#FF8A24", weight: 4.2, opacity: 1 });
              layer.bringToFront();
            },
            mouseout: () => {
              layer.setStyle({
                color: isSelected ? "#FFB15C" : "#F47716",
                weight: isSelected ? 4.2 : 2.5,
                opacity: isSelected ? 1 : 0.88,
                dashArray: isSelected ? undefined : "6 4",
              });
            },
            click: () => {
              callbacksRef.current.onSelectFeature({
                type: "route",
                routeId: p.route_id,
                corridor: p,
              });
            },
          });
        }

        layer.bindTooltip(
          `<div style="min-width:190px;">
            <div style="font-weight:700;color:#FF8A24;font-family:monospace;">${escapeHtml(p.route_code)}</div>
            <div style="color:#ffffff;font-size:11px;margin-bottom:5px;">${escapeHtml(p.route_name)}</div>
            <div style="display:grid;grid-template-columns:1fr auto;gap:2px 10px;font-size:11px;">
              <span style="color:#a3a3a3;">Period OTD</span><strong style="color:${otdColor};font-family:monospace;">${formatPercent(p.otd_pct, 1)}</strong>
              <span style="color:#a3a3a3;">Avg Delay</span><strong style="color:#FFB15C;font-family:monospace;">${formatFixed(p.avg_delay_mins, 1)}m</strong>
              <span style="color:#a3a3a3;">Trips</span><strong style="color:#ffffff;font-family:monospace;">${formatIndianNumber(p.total_trips)}</strong>
              <span style="color:#a3a3a3;">Planned / Actual</span><strong style="color:#d4d4d4;font-family:monospace;">${formatFixed(p.planned_distance_km, 1)} / ${formatFixed(p.avg_actual_km, 1)} km</strong>
            </div>
          </div>`,
          { sticky: true, className: "fleetiq-map-tooltip", opacity: 1 }
        );
      },
    });

    corridorGeo.addTo(groups.corridors);
  }, [corridors, visibility.corridors, activeHub, currentZoom, selectedRouteId, matchesActiveHub]);

  // 7. Render Warehouses & Customer Sites (zoom-gated to avoid clutter when zoomed out)
  useEffect(() => {
    const groups = layersRef.current;
    const renderer = canvasRendererRef.current;
    if (!groups || !renderer) return;

    groups.warehouses.clearLayers();
    groups.customers.clearLayers();

    const locs = (mapLayers?.locations?.features ?? []).filter((f) =>
      matchesActiveHub(f.properties.hub_city)
    );
    if (locs.length === 0) return;

    const showWarehouses = visibility.hubsAndWarehouses && (Boolean(activeHub) || currentZoom >= 9);
    const showCustomers = visibility.customerSites && (Boolean(activeHub) || currentZoom >= 10);

    for (const feat of locs) {
      const p = feat.properties;
      const lat = toFiniteNumber(p.latitude);
      const lon = toFiniteNumber(p.longitude);
      if (lat === null || lon === null) continue;

      if (p.location_type === "warehouse" && showWarehouses) {
        const whIcon = L.divIcon({
          className: "fleetiq-facility-marker",
          iconSize: [14, 14],
          iconAnchor: [7, 7],
          html: `<div style="width:12px;height:12px;border-radius:3px;background:#141414;border:2px solid #FFB15C;box-shadow:0 2px 6px rgba(0,0,0,0.65);transform:rotate(45deg);"></div>`,
        });
        L.marker([lat, lon], { icon: whIcon, zIndexOffset: 250 })
          .bindTooltip(
            `<div>
              <div style="font-weight:700;color:#FFB15C;font-size:11px;">WAREHOUSE · ${escapeHtml(p.location_code)}</div>
              <div style="color:#ffffff;font-weight:600;">${escapeHtml(p.location_name)}</div>
              <div style="color:#a3a3a3;font-size:11px;">${escapeHtml(p.zone_code)} · ${escapeHtml(p.city)} (${escapeHtml(p.pincode)})</div>
            </div>`,
            { direction: "top", offset: [0, -6], className: "fleetiq-map-tooltip", opacity: 1 }
          )
          .addTo(groups.warehouses);
      } else if (p.location_type === "customer_site" && showCustomers) {
        L.circleMarker([lat, lon], {
          renderer,
          radius: 4.5,
          color: "#050505",
          weight: 1.2,
          fillColor: "#D4D4D4",
          fillOpacity: 0.85,
        })
          .bindTooltip(
            `<div>
              <div style="font-weight:700;color:#a3a3a3;font-size:10px;">CUSTOMER SITE · ${escapeHtml(p.location_code)}</div>
              <div style="color:#ffffff;font-weight:600;">${escapeHtml(p.location_name)}</div>
              <div style="color:#a3a3a3;font-size:11px;">${escapeHtml(p.zone_code)} · ${escapeHtml(p.city)}</div>
            </div>`,
            { direction: "top", offset: [0, -5], className: "fleetiq-map-tooltip", opacity: 1 }
          )
          .addTo(groups.customers);
      }
    }
  }, [mapLayers, visibility.hubsAndWarehouses, visibility.customerSites, activeHub, currentZoom, matchesActiveHub]);

  // 8. Render Route Stops (always shown for selected route, or all city stops when toggled ON)
  useEffect(() => {
    const groups = layersRef.current;
    if (!groups) return;
    groups.stops.clearLayers();

    const stops = (mapLayers?.route_stops?.features ?? []).filter((f) =>
      matchesActiveHub(f.properties.hub_city)
    );
    if (stops.length === 0) return;

    const showAllStops = visibility.routeStops && (Boolean(activeHub) || currentZoom >= 10);
    if (!showAllStops && selectedRouteId === null) return;

    const filteredStops =
      selectedRouteId !== null && !showAllStops
        ? stops.filter((s) => s.properties.route_id === selectedRouteId)
        : stops;

    for (const feat of filteredStops) {
      const p = feat.properties;
      const lat = toFiniteNumber(p.latitude);
      const lon = toFiniteNumber(p.longitude);
      if (lat === null || lon === null) continue;

      const isForSelectedRoute = selectedRouteId !== null && p.route_id === selectedRouteId;
      const stopIcon = L.divIcon({
        className: "fleetiq-stop-marker",
        iconSize: [20, 20],
        iconAnchor: [10, 10],
        html: `<div style="width:18px;height:18px;border-radius:9999px;background:${isForSelectedRoute ? "#F47716" : "#141414"};border:1.5px solid ${isForSelectedRoute ? "#FFF5EB" : "#FF8A24"};color:${isForSelectedRoute ? "#050505" : "#FFB15C"};font-size:10px;font-weight:700;font-family:ui-monospace,monospace;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 6px rgba(0,0,0,0.7);">${p.stop_sequence}</div>`,
      });

      const marker = L.marker([lat, lon], {
        icon: stopIcon,
        zIndexOffset: isForSelectedRoute ? 750 : 300,
      });

      marker.bindTooltip(
        `<div>
          <div style="font-weight:700;color:#FF8A24;font-family:monospace;font-size:11px;">${escapeHtml(p.route_code)} · Stop #${p.stop_sequence}</div>
          <div style="color:#ffffff;font-weight:600;">${escapeHtml(p.location_name)}</div>
          <div style="color:#a3a3a3;font-size:11px;">Offset: +${formatFixed(p.planned_offset_mins, 0)}m · Dwell: ${formatFixed(p.planned_dwell_mins, 0)}m</div>
        </div>`,
        { direction: "top", offset: [0, -8], className: "fleetiq-map-tooltip", opacity: 1 }
      );

      marker.on("click", () => {
        const matchCorridor = corridors?.features?.find(
          (c) => c.properties.route_id === p.route_id
        )?.properties;
        callbacksRef.current.onSelectFeature({
          type: "route",
          routeId: p.route_id,
          corridor: matchCorridor,
        });
      });

      marker.addTo(groups.stops);
    }
  }, [mapLayers, corridors, visibility.routeStops, activeHub, currentZoom, selectedRouteId, matchesActiveHub]);

  // 9. Render Aggregated Delivery Delay & Breakdown Hotspots (ST_SnapToGrid clusters)
  useEffect(() => {
    const groups = layersRef.current;
    const renderer = canvasRendererRef.current;
    if (!groups || !renderer) return;

    groups.delayHotspots.clearLayers();
    groups.breakdownHotspots.clearLayers();

    const showCityDetail = Boolean(activeHub) || currentZoom >= 8;
    const hotspots = (mapLayers?.hotspots?.features ?? []).filter((f) =>
      matchesActiveHub(f.properties.hub_city)
    );
    if (!showCityDetail || hotspots.length === 0) return;

    for (const feat of hotspots) {
      const p = feat.properties;
      const lat = toFiniteNumber(p.latitude);
      const lon = toFiniteNumber(p.longitude);
      if (lat === null || lon === null) continue;

      const trafficHolds = toFiniteNumber(p.traffic_holds) ?? 0;
      const failedEvents = toFiniteNumber(p.failed_events) ?? 0;
      const breakdownAlerts = toFiniteNumber(p.breakdown_alerts) ?? 0;
      const delayCount = trafficHolds + failedEvents;

      if (visibility.delayHotspots && delayCount > 0) {
        const radius = Math.min(20, Math.max(6, 4 + Math.log2(delayCount + 1) * 2.1));
        const circle = L.circleMarker([lat, lon], {
          renderer,
          radius,
          color: "#F59E0B",
          weight: 1.4,
          fillColor: "#F59E0B",
          fillOpacity: 0.32,
        });

        circle.bindTooltip(
          `<div>
            <div style="font-weight:700;color:#F59E0B;font-size:11px;">DELAY HOTSPOT · ${escapeHtml(p.zone_code)}</div>
            <div style="color:#ffffff;font-weight:600;">${formatIndianNumber(delayCount)} delay / failure events</div>
            <div style="color:#a3a3a3;font-size:11px;">Avg delta: +${formatFixed(p.avg_delay_delta_mins, 1)}m · P90: +${formatFixed(p.p90_delay_delta_mins, 1)}m</div>
            <div style="color:#FF8A24;font-size:10px;margin-top:3px;">Click to inspect cluster</div>
          </div>`,
          { direction: "top", offset: [0, -6], className: "fleetiq-map-tooltip", opacity: 1 }
        );

        circle.on("click", () => {
          callbacksRef.current.onSelectFeature({
            type: "hotspot",
            hotspot: p,
            category: "delay",
          });
        });

        circle.addTo(groups.delayHotspots);
      }

      if (visibility.breakdownHotspots && breakdownAlerts > 0) {
        const radius = Math.min(18, Math.max(6, 5 + Math.log2(breakdownAlerts + 1) * 2.5));
        const circle = L.circleMarker([lat, lon], {
          renderer,
          radius,
          color: "#F43F5E",
          weight: 2,
          dashArray: "3 2",
          fillColor: "#F43F5E",
          fillOpacity: 0.42,
        });

        circle.bindTooltip(
          `<div>
            <div style="font-weight:700;color:#F43F5E;font-size:11px;">BREAKDOWN HOTSPOT · ${escapeHtml(p.zone_code)}</div>
            <div style="color:#ffffff;font-weight:600;">${formatIndianNumber(breakdownAlerts)} breakdown alerts</div>
            <div style="color:#a3a3a3;font-size:11px;">${escapeHtml(p.zone_name)} (${escapeHtml(p.hub_city)})</div>
            <div style="color:#FF8A24;font-size:10px;margin-top:3px;">Click to inspect cluster</div>
          </div>`,
          { direction: "top", offset: [0, -6], className: "fleetiq-map-tooltip", opacity: 1 }
        );

        circle.on("click", () => {
          callbacksRef.current.onSelectFeature({
            type: "hotspot",
            hotspot: p,
            category: "breakdown",
          });
        });

        circle.addTo(groups.breakdownHotspots);
      }
    }
  }, [mapLayers, visibility.delayHotspots, visibility.breakdownHotspots, activeHub, currentZoom, matchesActiveHub]);

  const toggleLayer = (key: keyof MapLayerVisibility) => {
    setVisibility((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const layerItems: Array<{
    key: keyof MapLayerVisibility;
    label: string;
    count: number;
    icon: React.ReactNode;
    accent: string;
  }> = [
    {
      key: "zones",
      label: "Operational Zones",
      count: layerCounts.zones,
      icon: <MapIcon className="w-3.5 h-3.5" />,
      accent: "text-emerald-400",
    },
    {
      key: "corridors",
      label: "Planned Corridors",
      count: layerCounts.corridors,
      icon: <RouteIcon className="w-3.5 h-3.5" />,
      accent: "text-[#FF8A24]",
    },
    {
      key: "hubsAndWarehouses",
      label: "Hubs & Warehouses",
      count: layerCounts.hubsAndWarehouses,
      icon: <Building2 className="w-3.5 h-3.5" />,
      accent: "text-[#FFB15C]",
    },
    {
      key: "customerSites",
      label: "Customer Sites",
      count: layerCounts.customerSites,
      icon: <Users className="w-3.5 h-3.5" />,
      accent: "text-neutral-300",
    },
    {
      key: "routeStops",
      label: "Route Stops",
      count: layerCounts.routeStops,
      icon: <MapPin className="w-3.5 h-3.5" />,
      accent: "text-[#F47716]",
    },
    {
      key: "delayHotspots",
      label: "Delay Hotspots",
      count: layerCounts.delayHotspots,
      icon: <Flame className="w-3.5 h-3.5" />,
      accent: "text-amber-400",
    },
    {
      key: "breakdownHotspots",
      label: "Breakdown Hotspots",
      count: layerCounts.breakdownHotspots,
      icon: <Wrench className="w-3.5 h-3.5" />,
      accent: "text-rose-400",
    },
  ];

  const isNationalView = !activeHub && currentZoom < 8;

  return (
    <div className="relative w-full h-[460px] sm:h-[520px] lg:h-[580px] rounded-xl overflow-hidden bg-[#080808] border border-[#242424]">
      {/* Leaflet Canvas */}
      <div ref={containerRef} className="w-full h-full z-0" />

      {/* Top-Left Overlay: View Mode Pill + National Reset / Recenter */}
      <div className="absolute top-3 left-3 z-[400] flex flex-wrap items-center gap-2 max-w-[calc(100%-7.5rem)] pointer-events-none">
        <div className="pointer-events-auto inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#0B0B0B]/92 backdrop-blur border border-[#242424] shadow-lg text-xs">
          <span className="w-2 h-2 rounded-full bg-[#F47716]" />
          <span className="font-semibold text-white">
            {activeHub ? `${activeHub} Operations` : "National India View"}
          </span>
          <span className="hidden sm:inline text-neutral-400 font-mono text-[11px]">
            {activeHub ? `Zoom ${currentZoom}` : "6 Metro Hubs"}
          </span>
        </div>

        {activeHub && !isHubScoped && (
          <button
            type="button"
            onClick={onResetToNational}
            className="pointer-events-auto inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#F47716] hover:bg-[#FF8A24] text-black font-semibold text-xs shadow-lg transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB15C]"
          >
            <Globe2 className="w-3.5 h-3.5" />
            <span>All India View</span>
          </button>
        )}

        <button
          type="button"
          onClick={handleRecenter}
          title={activeHub ? `Recenter on ${activeHub}` : "Recenter on India"}
          className="pointer-events-auto inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0B0B0B]/92 hover:bg-[#141414] border border-[#242424] hover:border-[#F47716]/50 text-neutral-300 hover:text-white text-xs font-medium shadow-lg transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F47716]"
        >
          <Crosshair className="w-3.5 h-3.5 text-[#FF8A24]" />
          <span className="hidden sm:inline">Recenter</span>
        </button>
      </div>

      {/* Top-Right Overlay: Collapsible Layer & Basemap Controls */}
      <div className="absolute top-3 right-3 z-[400] flex flex-col items-end gap-2">
        <button
          type="button"
          onClick={() => setLayersPanelOpen((o) => !o)}
          aria-expanded={layersPanelOpen}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold shadow-lg transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F47716] ${
            layersPanelOpen
              ? "bg-[#F47716]/20 border-[#F47716]/60 text-[#FFB15C]"
              : "bg-[#0B0B0B]/92 border-[#242424] text-neutral-200 hover:bg-[#141414] hover:border-neutral-700"
          }`}
        >
          {layersPanelOpen ? <X className="w-3.5 h-3.5" /> : <Layers className="w-3.5 h-3.5 text-[#F47716]" />}
          <span>Layers</span>
        </button>

        {layersPanelOpen && (
          <div className="w-64 max-w-[calc(100vw-2.5rem)] rounded-xl border border-[#242424] bg-[#0B0B0B]/95 backdrop-blur-md shadow-2xl p-3 space-y-3 text-xs">
            {/* Basemap Switcher */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
                  CARTO Basemap
                </span>
                <Compass className="w-3 h-3 text-neutral-500" />
              </div>
              <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-[#050505] border border-[#242424]">
                <button
                  type="button"
                  onClick={() => setBasemap("dark")}
                  className={`px-2 py-1 rounded-md text-[11px] font-medium transition ${
                    basemap === "dark"
                      ? "bg-[#F47716]/20 text-[#FFB15C] ring-1 ring-inset ring-[#F47716]/45"
                      : "text-neutral-400 hover:text-neutral-200"
                  }`}
                >
                  Dark Matter
                </button>
                <button
                  type="button"
                  onClick={() => setBasemap("voyager")}
                  className={`px-2 py-1 rounded-md text-[11px] font-medium transition ${
                    basemap === "voyager"
                      ? "bg-[#F47716]/20 text-[#FFB15C] ring-1 ring-inset ring-[#F47716]/45"
                      : "text-neutral-400 hover:text-neutral-200"
                  }`}
                >
                  Voyager
                </button>
              </div>
            </div>

            {/* Operational Layer Toggles */}
            <div className="border-t border-[#242424] pt-2.5 space-y-1">
              <div className="flex items-center justify-between mb-1">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
                  PostGIS Layers
                </span>
                {isNationalView && (
                  <span className="text-[10px] text-neutral-500">Select hub to reveal</span>
                )}
              </div>

              {layerItems.map((item) => {
                const checked = visibility[item.key];
                return (
                  <label
                    key={item.key}
                    className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg hover:bg-[#141414] cursor-pointer select-none transition"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleLayer(item.key)}
                        className="rounded border-neutral-600 bg-[#050505] text-[#F47716] focus:ring-[#F47716] focus:ring-offset-0"
                      />
                      <span className={item.accent}>{item.icon}</span>
                      <span className={checked ? "text-neutral-100 truncate" : "text-neutral-500 truncate"}>
                        {item.label}
                      </span>
                    </span>
                    <span className="font-mono text-[10px] text-neutral-500 shrink-0">
                      {item.count}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Bottom-Left Overlay: Compact Legend */}
      <div className="absolute bottom-3 left-3 z-[400] hidden sm:flex flex-wrap items-center gap-3 px-3 py-1.5 rounded-lg bg-[#0B0B0B]/90 backdrop-blur border border-[#242424] text-[11px] text-neutral-300 shadow-lg pointer-events-none">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-sm bg-[#F43F5E]" />
          OTD &lt;78%
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-sm bg-[#F59E0B]" />
          78–86%
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-sm bg-[#10B981]" />
          &gt;86%
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3.5 border-t-2 border-dashed border-[#F47716]" />
          Corridors
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-[#F59E0B]/50 border border-[#F59E0B]" />
          Delay
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-[#F43F5E]/50 border border-[#F43F5E]" />
          Breakdown
        </span>
      </div>
    </div>
  );
}
