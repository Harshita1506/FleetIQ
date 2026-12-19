# Study Guide 04 — Frontend, Geospatial UI & Interactive Command Centre (`frontend/`)

This study guide documents **all 56 tracked files** inside `frontend/` — FleetIQ's Next.js 15 App Router, React 19, TypeScript, Tailwind CSS, Recharts, and Leaflet + PostGIS web application.

Every file entry follows a consistent 4-part structure:
- **Basic Functionality** — What the file does at a glance.
- **Key Concepts to Study** — Frontend engineering, Next.js 15, security, and geospatial visualization patterns demonstrated.
- **What Is Done in the Code** — Exact exports, hooks, endpoints, and implementation details.
- **How It Connects** — Upstream/downstream dependencies across `frontend/` and `backend/`.

---

## 1. Frontend Architecture & Request Flow

FleetIQ's frontend runs on host port **`http://localhost:3410`** (container internal port **`3000`**) and talks to FastAPI on **`http://localhost:8410`** (Docker internal `http://backend:8000`).

```mermaid
flowchart TD
    subgraph RootShell["Root Layout & Global Providers (src/app/layout.tsx)"]
        AUTH["AuthProvider (JWT Hydration, Role & Hub/Period State)"]
        TRANS["PageTransitionProvider (Shared-Element Route Morph Portal)"]
        SHELL["AppShell (RBAC Sidebar, Mobile Drawer, Global Period & Hub Bar)"]
    end

    subgraph Routes["Next.js 15 App Router Pages (src/app/)"]
        HOME["/ (LandingPage if guest, FleetCommandCentre if signed in)"]
        LOGIN["/login (Demo Role Presets + Signup/Login)"]
        MAP_PG["/routes (Dynamic SSR-off PostGISMap + MapInspectorDrawer)"]
        DEL_PG["/deliveries (Debounced Server Pagination + CSV Export)"]
        VEH_PG["/vehicles (Vehicle Health + ML Risk & Fuel Anomalies)"]
        DRV_PG["/drivers (Driver Cohorts + Workforce Analytics)"]
        CUS_PG["/customers (Customer SLA Tiers + Breach Watchlist)"]
        FIN_PG["/financials (RBAC-Gated Unit Economics & Hub P&L)"]
        COP_PG["/copilot (SSE Streaming Multi-Agent Copilot + SQL Sandbox)"]
        BI_PG["/bi (Power BI Star Schema Panel & Optional Iframe Embed)"]
        ADM_PG["/admin (Admin RBAC Users, Audit Logs & Refresh Triggers)"]
    end

    subgraph SharedLayers["Shared Client Libraries & UI Primitives"]
        API["src/lib/api.ts (apiFetch + 401 Refresh + streamInvestigationSSE)"]
        OPS["src/lib/operations.ts (Formatters + Formula-Safe CSV Export)"]
        GEO["src/lib/geospatial.ts (CARTO Tiles + WGS84 Hub Coords + SLA Colors)"]
        UI["src/components/ui/* (DataTable, DetailDrawer, KpiCard, StatusBadge, Skeletons)"]
    end

    AUTH --> TRANS
    TRANS --> SHELL
    SHELL --> Routes
    Routes --> SharedLayers
    API -->|"Bearer JWT + Auto-Refresh"| BACKEND["FastAPI Backend (localhost:8410)"]
```

---

## 2. JWT Session Hydration, 401 Auto-Refresh & RBAC UI Gating

```mermaid
sequenceDiagram
    participant Browser as Browser (localStorage)
    participant AuthCtx as AuthContext.tsx
    participant Api as lib/api.ts (apiFetch)
    participant API as FastAPI (/auth/* & /api/*)

    Browser->>AuthCtx: Mount RootLayout -> read fleetiq_access_token & fleetiq_user
    AuthCtx->>Api: GET /auth/me (verify active account & latest role)
    Api->>API: Authorization: Bearer <access_token>
    alt Access Token Expired (HTTP 401)
        API-->>Api: 401 Unauthorized
        Api->>API: POST /auth/refresh (with fleetiq_refresh_token)
        API-->>Api: Rotated access_token + refresh_token
        Api->>Browser: saveAuthSession()
        Api->>API: Retry original request (retryRefresh=false)
    end
    API-->>AuthCtx: UserProfile (role, assigned_hub)
    AuthCtx->>AuthCtx: Pin hubFilter if non-admin & assigned_hub set
    AuthCtx-->>Browser: Render AppShell (hide /financials for analyst, /admin for non-admin)
```

---

## 3. Build, Configuration & Container Files (9 Files)

### `frontend/Dockerfile`
- **Basic Functionality:** Multi-stage Docker build producing a minimal Node 20 Alpine standalone production image for the Next.js 15 frontend.
- **Key Concepts to Study:** Multi-stage Docker builds (`deps` -> `builder` -> `runner`), build-time `ARG` inlining for `NEXT_PUBLIC_*` variables in Next.js, standalone server output (`node server.js`), container port vs. host port separation (`PORT=3000` inside container, mapped to host `3410`).
- **What Is Done in the Code:** Stage 1 installs `node_modules` from `package.json`/`package-lock.json`. Stage 2 accepts `ARG NEXT_PUBLIC_API_BASE_URL=http://localhost:8410` and `ARG NEXT_PUBLIC_POWERBI_EMBED_URL=` and runs `npm run build`. Stage 3 copies only `.next/standalone` and `.next/static`, sets `NODE_ENV=production`, `PORT=3000`, `HOSTNAME=0.0.0.0`, exposes `3000`, and starts `node server.js`.
- **How It Connects:** Referenced by root `docker-compose.yml` (`3410:3000`) and `infra/cloudrun/deploy_gcp.ps1`.

### `frontend/package.json`
- **Basic Functionality:** NPM package manifest defining runtime libraries, TypeScript dev tools, and non-clashing port scripts.
- **Key Concepts to Study:** Semantic versioning ranges, Next.js 15 + React 19 pairing, Leaflet + Recharts + Lucide stack, explicit `-p 3410` port binding for local development.
- **What Is Done in the Code:** Pins `next@15.1.6`, `react@19.0.0`, `react-dom@19.0.0`, `leaflet@^1.9.4`, `recharts@^2.15.0`, `lucide-react@^0.460.0`, `tailwindcss@^3.4.17`, and `typescript@^5.7.2`. Scripts bind both `dev` (`next dev -p 3410`) and `start` (`next start -p 3410`) to FleetIQ's non-clashing port.
- **How It Connects:** Drives `npm --prefix frontend run dev` and `npm --prefix frontend run build`.

### `frontend/package-lock.json`
- **Basic Functionality:** Deterministic dependency lockfile pinning exact transitive package versions and integrity hashes.
- **Key Concepts to Study:** Reproducible builds across Windows local dev and Linux Alpine Docker images.
- **What Is Done in the Code:** Locks the full npm dependency tree for `fleetiq-frontend`.
- **How It Connects:** Consumed by `npm install` in `frontend/Dockerfile` and local setup.

### `frontend/.env.example`
- **Basic Functionality:** Frontend environment template documenting browser-exposed `NEXT_PUBLIC_*` variables.
- **Key Concepts to Study:** Next.js `NEXT_PUBLIC_*` client-bundle exposure rules and API key domain restrictions.
- **What Is Done in the Code:** Documents `NEXT_PUBLIC_API_URL=http://localhost:8410` and `NEXT_PUBLIC_CARTO_API_KEY=` with a security reminder to restrict CARTO keys to `localhost` in development and to the production domain before deployment.
- **How It Connects:** Copied to `frontend/.env.local` (gitignored); `NEXT_PUBLIC_CARTO_API_KEY` is read by `src/lib/geospatial.ts`.

### `frontend/next.config.ts`
- **Basic Functionality:** Next.js 15 runtime and compiler configuration.
- **Key Concepts to Study:** `output: "standalone"` for self-contained Docker images and `reactStrictMode: true` for catching impure effects/double-mounts during development.
- **What Is Done in the Code:** Exports `nextConfig: NextConfig` with `output: "standalone"` and `reactStrictMode: true`.
- **How It Connects:** Enables `.next/standalone` output copied in `frontend/Dockerfile`.

### `frontend/next-env.d.ts`
- **Basic Functionality:** Auto-generated Next.js TypeScript ambient type reference file.
- **Key Concepts to Study:** Triple-slash TypeScript reference directives (`/// <reference types="next" />`).
- **What Is Done in the Code:** Pulls Next.js global types and `.next/types` route types into TypeScript compilation.
- **How It Connects:** Included by `frontend/tsconfig.json`.

### `frontend/tsconfig.json`
- **Basic Functionality:** Strict TypeScript compiler configuration for Next.js 15.
- **Key Concepts to Study:** `"strict": true`, `"moduleResolution": "bundler"`, `"noEmit": true`, and `@/*` path aliases.
- **What Is Done in the Code:** Targets `ES2022`, enables strict type-checking, registers the `next` TypeScript plugin, and maps `@/*` to `./src/*`.
- **How It Connects:** Used by `next build` and IDE language servers across all `.ts`/`.tsx` files.

### `frontend/tailwind.config.ts`
- **Basic Functionality:** Tailwind CSS v3 design-token and content-scanning configuration.
- **Key Concepts to Study:** CSS variable font families (`--font-jakarta`, `--font-jetbrains-mono`), semantic dark-surface color scales, and Tailwind JIT content globs.
- **What Is Done in the Code:** Scans `./src/{pages,components,app,context}/**/*.{js,ts,jsx,tsx,mdx}` and defines FleetIQ's dark-ember palette: `surface` (`canvas: #050505`, `panel: #0B0B0B`, `elevated: #141414`, `inset: #080808`), `brand` (`500: #F47716` orange), and `semantic` (`emerald`, `cyan`, `sky`, `amber`, `rose`).
- **How It Connects:** Compiled by `postcss.config.mjs` into `src/app/globals.css`.

### `frontend/postcss.config.mjs`
- **Basic Functionality:** PostCSS build pipeline configuration.
- **Key Concepts to Study:** PostCSS plugin chaining (`tailwindcss` + `autoprefixer`).
- **What Is Done in the Code:** Registers `tailwindcss: {}` and `autoprefixer: {}` plugins.
- **How It Connects:** Automatically loaded by Next.js when compiling `src/app/globals.css`.

---

## 4. Shared Client Libraries (`frontend/src/lib/` — 4 Files)

### `frontend/src/lib/api.ts`
- **Basic Functionality:** Centralized typed HTTP client, JWT `localStorage` session store, automatic 401 refresh-token retry, Indian number/INR formatters, and SSE streaming client.
- **Key Concepts to Study:** Safe SSR guards (`typeof window === "undefined"`), automatic single-retry 401 refresh rotation (`retryRefresh` flag preventing infinite loops), `Intl.NumberFormat("en-IN")` Indian lakh/crore formatting, and manual `ReadableStream` SSE parsing (`event:` + `data:` blocks separated by `\n\n`) for `POST` streaming endpoints (since native `EventSource` only supports `GET` without custom `Authorization` headers).
- **What Is Done in the Code:**
  - `API_BASE_URL` defaults to `"http://localhost:8410"`.
  - Exports `UserProfile`, `AuthResponse`, `getStoredAccessToken`, `getStoredRefreshToken`, `getStoredUser`, `saveAuthSession`, `clearAuthSession`.
  - Exports defensive numeric/currency helpers: `toFiniteNumber`, `formatFixed`, `formatINR`, `formatCompactINR` (`Cr`/`L`/`K`), `formatIndianNumber`, `formatPercent`.
  - `apiFetch<T>(path, options, retryRefresh = true)` attaches `Bearer` JWT, retries once after `POST /auth/refresh` on `401`, and surfaces FastAPI `detail` errors.
  - `streamInvestigationSSE(payload, onEvent)` streams `POST /api/ai/investigate/stream` via `res.body.getReader()` + `TextDecoder`, dispatching parsed JSON payloads for `session`, `plan`, `agent_finding`, `error`, and `done` events.
- **How It Connects:** Imported by `AuthContext.tsx` and every data-fetching page/drawer.

### `frontend/src/lib/commandCentre.ts`
- **Basic Functionality:** Shared TypeScript contracts and helper functions for the Executive Command Centre, KPI utilization calculations, and drill-down drawers.
- **Key Concepts to Study:** Shared DTO interfaces matching FastAPI JSON schemas, query-string serialization (`URLSearchParams`), rolling-window comparison math, and defensive dual-field resolvers (`resolveRouteOtdPct`, `resolveZoneOtdPct`).
- **What Is Done in the Code:** Defines `SIX_METRO_HUBS`, interfaces for `OverviewResponse`, `DailyKpisResponse`, `MonthlyTrendsResponse`, `RoutePerformanceResponse`, `ZonesGeoJsonResponse`, `MaintenanceRiskResponse`, `FuelAnomaliesResponse`, `DriverAnalyticsResponse`, `CustomerAnalyticsResponse`, `FinancialSummaryResponse`, `DeliveriesResponse`, and detail responses. Implements `buildQueryString()`, `otdTone()`, `riskTierTone()`, `getPeriodLabel()`, and `computeDailyUtilizationMetrics()` (comparing the latest 30-day or half-period window against the preceding window strictly from `analytics.fact_daily_fleet_kpis`).
- **How It Connects:** Used across `FleetCommandCentre.tsx`, `components/command-centre/*`, `routes/page.tsx`, `deliveries/page.tsx`, `drivers/page.tsx`, and `customers/page.tsx`.

### `frontend/src/lib/geospatial.ts`
- **Basic Functionality:** Geospatial types, real WGS84 hub coordinates, India map bounds, CARTO raster tile URL builder, SLA zone color thresholds, and HTML escaping for Leaflet tooltips.
- **Key Concepts to Study:** GeoJSON `FeatureCollection` typing, CARTO basemap styling (`dark_all` vs `voyager`) with environment-injected API keys, and XSS prevention (`escapeHtml`) when constructing HTML strings for Leaflet popups/tooltips.
- **What Is Done in the Code:** Defines `BasemapStyle`, `MapLayerVisibility`, `DEFAULT_LAYER_VISIBILITY`, `EnrichedZoneProperties`, `CorridorProperties`, `LocationFeatureProperties`, `RouteStopProperties`, `HotspotProperties`, `MapLayersResponse`, and discriminated union `MapInspectorSelection`. Exports `INDIA_METRO_HUB_COORDS` (exact WGS84 hub coordinates), `INDIA_HUB_NETWORK_LINKS`, `INDIA_NATIONAL_CENTER`, `INDIA_MAX_BOUNDS`, `getCartoTileUrl(style)` (reading `NEXT_PUBLIC_CARTO_API_KEY` without hardcoding credentials), `getZoneSlaColor(otdPct)` (`<78%` rose, `78–86%` amber, `>=86%` emerald), `resolveHubMetric()`, and `escapeHtml()`.
- **How It Connects:** Consumed by `PostGISMap.tsx`, `MapInspectorDrawer.tsx`, and `src/app/routes/page.tsx`.

### `frontend/src/lib/operations.ts`
- **Basic Functionality:** Presentation formatters, status-badge mappers, formula-injection-safe CSV export, and TypeScript contracts for Deliveries, Drivers, and Customers explorers.
- **Key Concepts to Study:** OWASP CSV Formula Injection defense (prefixing cells starting with `=`, `+`, `-`, `@` with a single quote `'`), `Blob` + `URL.createObjectURL` client-side downloads with cleanup (`URL.revokeObjectURL`), and `en-IN` 24-hour date-time formatting.
- **What Is Done in the Code:** Exports `formatDateTimeIST`, `formatShortDate`, `formatDelayDuration`, `formatSnakeLabel`, `formatTierLabel` (`4h`/`6h`/`8h`), `formatIndustryLabel`, `getDeliveryStatusTone`, `getDeliverySlaMeta`, `getDriverClassTone`, `getEventTypeTone`, `downloadCsv()` (RFC 4180 quoting + formula-injection neutralization), and full TypeScript interfaces for `DeliveryListResponse`, `DeliveryDetailResponse`, `DriverAnalyticsResponse`, `DriverDetailResponse`, `CustomerAnalyticsResponse`, and `CustomerDetailResponse`.
- **How It Connects:** Imported by `deliveries/page.tsx`, `drivers/page.tsx`, `customers/page.tsx`, and `components/operations/*`.

---

## 5. React Contexts (`frontend/src/context/` — 2 Files)

### `frontend/src/context/AuthContext.tsx`
- **Basic Functionality:** Global authentication, RBAC capability flags, and global analysis filter state (`hubFilter`, `periodFilter`).
- **Key Concepts to Study:** React Context + custom hook (`useAuth`), optimistic localStorage hydration followed by server verification (`GET /auth/me`), and client-side mirror of server-enforced hub scoping (`isHubScoped`).
- **What Is Done in the Code:**
  - Exports `PERIOD_OPTIONS` (`1m`, `3m`, `6m`, `18m`), `AuthProvider`, and `useAuth()`.
  - Hydrates cached user immediately while re-validating via `GET /auth/me` (clearing session on failure).
  - Automatically pins `hubFilter` to `user.assigned_hub` whenever `user.role !== "admin" && user.assigned_hub`, preventing non-admin users from switching hubs.
  - Exposes `login`, `signup`, `logout`, `canViewFinancials` (`admin` or `ops_manager`), and `isAdmin`.
- **How It Connects:** Wraps the entire app inside `src/app/layout.tsx`; consumed by `AppShell.tsx` and all authenticated pages.

### `frontend/src/context/PageTransitionContext.tsx`
- **Basic Functionality:** Shared-element button-to-page morph overlay, kinetic section-scroll ripples, and accessible smooth scrolling for the public landing and login experience.
- **Key Concepts to Study:** React `createPortal` into `document.body`, double `requestAnimationFrame` paint synchronization, `prefers-reduced-motion` accessibility compliance, cubic easing (`easeInOutCubic`), and safe fallback timeouts so overlays can never hang.
- **What Is Done in the Code:** Provides `morphToRoute()`, `morphToSection()`, `triggerAuthSuccessMorph()`, and `isTransitioning`. Captures the clicked element's `DOMRect`, animates a fixed ember veil from that button rect to full viewport before calling `router.push`/`router.replace`, dissolves cleanly upon pathname change (with a `520ms` safety fallback), and cancels smooth scroll on user wheel/touch interruption.
- **How It Connects:** Mounted inside `src/app/layout.tsx`; triggered by `LandingPage.tsx`, `MagneticButton.tsx`, and `login/page.tsx`.

---

## 6. Root Layout, Styling & Core Shell (5 Files)

### `frontend/src/app/layout.tsx`
- **Basic Functionality:** Next.js 15 App Router root HTML document layout.
- **Key Concepts to Study:** Server Component root layout wrapping Client Context providers (`AuthProvider` -> `PageTransitionProvider` -> `AppShell`), Google Fonts preconnect (`Plus Jakarta Sans` + `JetBrains Mono`), and Leaflet CSS CDN stylesheet with Subresource Integrity (`integrity` hash).
- **What Is Done in the Code:** Exports `metadata` (`FleetIQ — Fleet Operations & Logistics Intelligence`) and renders `<html>`, `<head>` links, and `<body className="font-sans bg-surface-canvas text-white antialiased">`.
- **How It Connects:** Wraps every route in `frontend/src/app/`.

### `frontend/src/app/globals.css`
- **Basic Functionality:** Global Tailwind CSS entry point, CSS custom properties, dark-theme Leaflet/Recharts overrides, and GPU-composited landing animations.
- **Key Concepts to Study:** `@layer base` / `@layer utilities`, `font-variant-numeric: tabular-nums` for financial/KPI table alignment, Leaflet dark-popup overrides, and `@media (prefers-reduced-motion: reduce)` disabling all keyframe animations.
- **What Is Done in the Code:** Defines `--surface-*` and `--accent-*` variables, `.metric-value` monospace tabular class, custom dark scrollbars, `.leaflet-popup-content-wrapper` / `.fleetiq-map-tooltip` styling, and keyframes (`fleetiq-route-flow`, `fleetiq-node-breathe`, `fleetiq-aurora-drift-*`, `fleetiq-section-arrive-glow`).
- **How It Connects:** Imported once in `src/app/layout.tsx`.

### `frontend/src/components/AppShell.tsx`
- **Basic Functionality:** Authenticated application chrome with grouped RBAC sidebar navigation, responsive mobile drawer, and sticky global context header (Period + Hub selector).
- **Key Concepts to Study:** Client-side auth route protection (`router.replace("/login")` for unauthenticated deep links), RBAC navigation filtering, keyboard accessibility (`Escape` closes mobile nav), and locked hub indicator for hub-scoped roles.
- **What Is Done in the Code:** Bypasses chrome on `/login` and unauthenticated `/`. Organizes 10 workspace routes into 3 groups (*Operations*, *Fleet & Accounts*, *Intelligence & Governance*), hiding `/financials` when `!canViewFinancials` and `/admin` when `!isAdmin`. Renders the global Period `<select>` (`1m`/`3m`/`6m`/`18m`) and either an interactive 6-hub `<select>` (Admin) or a locked `<Lock />` badge (Ops Manager / Analyst).
- **How It Connects:** Rendered in `src/app/layout.tsx` around all page children; reads `useAuth()`.

### `frontend/src/components/FleetCommandCentre.tsx`
- **Basic Functionality:** Executive Operations Command Centre orchestrating 10–11 parallel API calls and coordinating all 6 command-centre widgets.
- **Key Concepts to Study:** Parallel `Promise.all` data hydration, role-conditional fetching (skipping `/api/financials/summary` for `analyst` to avoid 403 noise), interactive month-focus drill-down (`focusedMonth`), and unified slide-over drawer coordination.
- **What Is Done in the Code:** Calls `/api/fleet/overview`, `/api/fleet/daily-kpis`, `/api/fleet/monthly-trends`, `/api/routes/performance`, `/api/routes/zones-geojson`, `/api/ml/maintenance-risk`, `/api/ml/fuel-anomalies`, `/api/drivers/analytics`, `/api/customers/analytics`, plus optional `/api/financials/summary` and all-hub overview for Admin. Passes state to `ExecutiveKpiGrid`, `OperationalAlertsPanel`, `DeliveryPerformanceChart`, `IndiaHubMatrix`, `OperationalWatchlists`, and `CommandCentreDrawer`.
- **How It Connects:** Rendered by `src/app/page.tsx` when `user` is authenticated.

### `frontend/src/components/PostGISMap.tsx`
- **Basic Functionality:** Full-featured client-only Leaflet map rendering live PostGIS GeoJSON polygons, route corridors, facilities, route stops, and incident hotspots over CARTO basemaps.
- **Key Concepts to Study:** SSR-safe dynamic importing (`ssr: false` in parent), `L.canvas()` renderer for smooth vector rendering, persistent `L.LayerGroup` refs (so toggling layers never destroys the map instance or re-fetches data), dark/voyager basemap switching, hub-scoped auto-framing (`fitBounds` / `flyTo`), and XSS-safe tooltips (`escapeHtml`).
- **What Is Done in the Code:**
  - Maintains 9 persistent `L.LayerGroup` layers (`nationalNetwork`, `zones`, `corridors`, `warehouses`, `customers`, `stops`, `delayHotspots`, `breakdownHotspots`, `hubs`).
  - Colors PostGIS zone polygons via `getZoneSlaColor()` and supports click-to-inspect for hubs, zones, corridors, and hotspots via `onSelectFeature`.
  - Includes floating map controls for basemap toggle (`Dark Matter` / `Voyager`), layer visibility checkboxes with live feature counts, and a National India reset button.
- **How It Connects:** Dynamically imported with `ssr: false` inside `src/app/routes/page.tsx`; pairs with `MapInspectorDrawer.tsx`.

```mermaid
flowchart LR
    API_GEO["FastAPI PostGIS Endpoints (/zones-geojson, /corridors-geojson, /map-layers)"] --> ROUTES_PG["src/app/routes/page.tsx"]
    ROUTES_PG -->|"dynamic(ssr: false)"| MAP["PostGISMap.tsx (Leaflet + L.canvas)"]
    CARTO["CARTO Raster Tiles (dark_all / voyager + NEXT_PUBLIC_CARTO_API_KEY)"] --> MAP
    MAP -->|"Click Hub / Zone / Corridor / Hotspot"| DRAWER["MapInspectorDrawer.tsx"]
    DRAWER -->|"Lazy Fetch on Route Click"| ROUTE_DETAIL["GET /api/routes/{route_id}"]
```

---

## 7. App Router Pages (`frontend/src/app/` — 11 Route Pages)

### `frontend/src/app/page.tsx` (Route `/`)
- **Basic Functionality:** Dual-mode entry route rendering the public marketing landing page for guests and the Executive Fleet Command Centre for authenticated users.
- **Key Concepts to Study:** Auth-gated conditional root rendering without jarring redirects for public visitors.
- **What Is Done in the Code:** Reads `{ user, loading }` from `useAuth()`; returns `null` while loading, `<LandingPage />` when logged out, and `<FleetCommandCentre />` when signed in.
- **How It Connects:** Connects `LandingPage.tsx` and `FleetCommandCentre.tsx` under `/`.

### `frontend/src/app/login/page.tsx` (Route `/login`)
- **Basic Functionality:** Sign-in and sign-up authentication page featuring 1-click Demo Role Presets (`Admin`, `Ops Manager`, `Analyst`).
- **Key Concepts to Study:** Controlled forms, RBAC role preview cards, password visibility toggle, and shared-element auth-success morph transition (`triggerAuthSuccessMorph`).
- **What Is Done in the Code:** Defines `ROLE_ACCESS_PRESETS` (`admin@fleetiq.in`, `ops@fleetiq.in`, `analyst@fleetiq.in`) with scope descriptions (All India, Mumbai Hub, Bengaluru Hub). Calls `login()` or `signup()` from `AuthContext` and morphs into `/` on success.
- **How It Connects:** Uses `InteractiveBackground`, `SpotlightCard`, `MagneticButton`, `FleetIQLogo`, `AuthContext`, and `PageTransitionContext`.

### `frontend/src/app/routes/page.tsx` (Route `/routes`)
- **Basic Functionality:** Module B Geospatial & Route Intelligence workspace combining the interactive PostGIS Leaflet map, route corridor table, delay reason chart, and `LEAD()` lifecycle transition bottleneck panel.
- **Key Concepts to Study:** `next/dynamic(..., { ssr: false })` to prevent Leaflet `window is not defined` SSR crashes, `?hub=` deep-link parsing for Admin only (never overriding hub-scoped roles), and 6-way parallel API fetching.
- **What Is Done in the Code:** Fetches `/api/routes/performance`, `/api/routes/zones-geojson`, `/api/routes/corridors-geojson`, `/api/routes/map-layers`, `/api/routes/event-bottlenecks`, and `/api/fleet/overview`. Renders `PostGISMap`, Recharts delay-reason bar chart, lifecycle transition latencies (`avg_mins`, `p90_mins`), searchable corridor table, and `MapInspectorDrawer`.
- **How It Connects:** Central hub for PostGIS geospatial analysis; deep-links into `/deliveries` and `/copilot`.

### `frontend/src/app/deliveries/page.tsx` (Route `/deliveries`)
- **Basic Functionality:** Module B Deliveries & SLA Explorer with multi-facet filters, debounced search, server-side sorting/pagination, formula-safe CSV export, and slide-over lifecycle timeline drawer.
- **Key Concepts to Study:** 300ms debounced search (`setTimeout` cleanup), URL query-param initialization (`?is_on_time=false`, `?status=`, `?search=`, `?zone=`), server-side pagination (`limit`/`offset`/`total_count`), and CSV export security.
- **What Is Done in the Code:** Queries `GET /api/deliveries` with all active filters, renders 4 summary `KpiCard`s (Total, OTD Rate, SLA Breaches, Avg Delay), displays a sortable table with `StatusBadge` SLA indicators, exports current view via `downloadCsv()`, and opens `DeliveryDetailDrawer` on row click.
- **How It Connects:** Linked from Command Centre KPI cards and Map Inspector; uses `DeliveryDetailDrawer.tsx` and `lib/operations.ts`.

### `frontend/src/app/vehicles/page.tsx` (Route `/vehicles`)
- **Basic Functionality:** Module C Vehicle Health & Predictive ML Intelligence workbench displaying fuel spend, breakdown downtime, ML baseline-vs-model evaluation cards, 30-day maintenance risk queue, and fuel anomaly alerts.
- **Key Concepts to Study:** Surfacing ML model governance (`ml.model_runs` train/test windows and PR-AUC/ROC-AUC/F1 vs. baseline) directly alongside operational predictions so stakeholders trust model outputs.
- **What Is Done in the Code:** Parallel-fetches `/api/vehicles/health`, `/api/ml/runs`, `/api/ml/maintenance-risk`, and `/api/ml/fuel-anomalies?limit=25`. Renders 4 KPI cards, ML benchmark comparison cards, Recharts monthly unplanned downtime bar chart, and interactive risk/anomaly tables.
- **How It Connects:** Backed by `ml.model_runs`, `ml.maintenance_risk`, `ml.fuel_anomalies`, and `ops.vehicles`.

### `frontend/src/app/drivers/page.tsx` (Route `/drivers`)
- **Basic Functionality:** Module A/B Driver Workforce & Cohort Analytics page with KPI summaries, tenure/license cohort charts, search/classification filters, client-side sorting/pagination, CSV export, and driver profile drawer.
- **Key Concepts to Study:** `useMemo` derived filtering/sorting/pagination over bounded workforce rosters (120 drivers), cohort bar charts (Recharts), and quartile classification badges (`Top Performer`, `On Target`, `Requires Attention`).
- **What Is Done in the Code:** Fetches `/api/drivers/analytics` scoped by `hubFilter`, `periodFilter`, and `license_tier`. Displays workforce summary KPIs, tenure-cohort OTD bar chart, license-tier breakdown cards, sortable paginated driver table, CSV export, and `DriverDetailDrawer`.
- **How It Connects:** Uses `DriverDetailDrawer.tsx`, `KpiCard`, `StatusBadge`, and `lib/operations.ts`.

### `frontend/src/app/customers/page.tsx` (Route `/customers`)
- **Basic Functionality:** Module B Customer & SLA Compliance Explorer highlighting Enterprise (4h), Mid-Market (6h), and SMB (8h) tier performance, industry segments, and SLA breach exposure watchlists.
- **Key Concepts to Study:** Multi-dimensional segmentation (account tier vs. industry segment), exposure-threshold filtering (`otd_pct < 85%`), and role-aware financial column rendering.
- **What Is Done in the Code:** Fetches `/api/customers/analytics` with `industry_segment` and `account_tier` filters, renders KPI cards, Recharts tier/industry OTD comparisons, an SLA-exposure toggle filter, sortable paginated account table, CSV export, and `CustomerDetailDrawer`.
- **How It Connects:** Uses `CustomerDetailDrawer.tsx` and `lib/operations.ts`.

### `frontend/src/app/financials/page.tsx` (Route `/financials`)
- **Basic Functionality:** Module D RBAC-restricted Financial & Unit Economics Analytics dashboard (INR ₹).
- **Key Concepts to Study:** Defense-in-depth UI gating (checking `canViewFinancials` before fetching and rendering a clean RBAC lock screen if visited directly by an `analyst`), full unit economics vs. direct variable cost, and double-counting prevention transparency.
- **What Is Done in the Code:** Calls `/api/financials/summary` for `admin`/`ops_manager`, displays 4 financial KPI cards (18M Revenue + Net Operating Profit, Full Cost/Delivery, Full Cost/Successful Delivery, SLA Penalties), a Recharts `AreaChart` of monthly Revenue vs. Gross Margin vs. Net Operating Profit, and the 6-hub P&L table showing `cost_methodology.double_counting_prevention`.
- **How It Connects:** Paired with `backend/app/routers/financials.py` (`require_roles("admin", "ops_manager")`).

### `frontend/src/app/copilot/page.tsx` (Route `/copilot`)
- **Basic Functionality:** Module E LangGraph Multi-Agent AI Operations Copilot with persistent per-user sessions, live SSE specialist trace streaming, inline evidence charts, and a collapsible guarded read-only SQL sandbox.
- **Key Concepts to Study:** React `<Suspense>` boundary required by Next.js 15 around `useSearchParams()`, real-time SSE trace event state accumulation (`session` -> `plan` -> `agent_finding` -> `done`/`error`), structured report rendering (executive summary, root causes, recommendations, dynamic Recharts bar chart), and interactive SQL sandbox execution against `fleetiq_readonly`.
- **What Is Done in the Code:** Wraps `CopilotInner` in `<Suspense>`. Loads `/api/ai/sessions` and `/api/ai/sessions/{id}/messages`, pre-fills `?q=` prompts linked from alerts/drawers, streams investigations via `streamInvestigationSSE()`, and runs ad-hoc SQL via `POST /api/ai/sql`.
- **How It Connects:** Direct UI for `backend/app/routers/ai.py`, `backend/app/agents/graph.py`, and `sql_guardrail.py`.

```mermaid
sequenceDiagram
    participant User as Copilot UI (/copilot)
    participant SSE as streamInvestigationSSE (lib/api.ts)
    participant FastAPI as POST /api/ai/investigate/stream
    participant Graph as LangGraph Multi-Agent Graph

    User->>SSE: Submit question + session_id + hub_filter
    SSE->>FastAPI: POST JSON + Bearer JWT
    FastAPI-->>SSE: event: session (session_id)
    FastAPI->>Graph: Coordinator routes question
    Graph-->>FastAPI: Selected specialists + rationale
    FastAPI-->>SSE: event: plan (selected_agents)
    SSE-->>User: Append live trace step (Coordinator fan-out)
    par Parallel Specialists
        Graph-->>FastAPI: Delivery / Route / Vehicle / Financial findings
        FastAPI-->>SSE: event: agent_finding (title, tool_used, highlights)
        SSE-->>User: Append specialist completion badge
    end
    Graph-->>FastAPI: Synthesized structured report + chart_spec
    FastAPI-->>SSE: event: done (report, latency_ms, llm_provider)
    SSE-->>User: Render executive summary, root causes, recommendations & chart
```

### `frontend/src/app/bi/page.tsx` (Route `/bi`)
- **Basic Functionality:** Module F Power BI Enterprise Reporting Layer presenting either a live embedded Power BI Service iframe or a guided Power BI Desktop connection & 4-page semantic model blueprint.
- **Key Concepts to Study:** Environment-driven feature toggling (`NEXT_PUBLIC_POWERBI_EMBED_URL`), Clipboard API (`navigator.clipboard.writeText`), and exposing Kimball star-schema metadata directly in-app.
- **What Is Done in the Code:** If `NEXT_PUBLIC_POWERBI_EMBED_URL` is configured, renders a responsive `<iframe>`. Otherwise displays a 1-click "Copy Connection" button (`Server=localhost:55432;Database=fleetiq;Schema=analytics`), lists all 6 `dim_*`, 4 `fact_*`, and 2 `ml.*` tables, and outlines the 4 flagship Power BI pages referencing `bi/dax_measures.md` and `bi/powerbi_setup_guide.md`.
- **How It Connects:** Bridges the web app to `bi/` Power BI Desktop deliverables.

### `frontend/src/app/admin/page.tsx` (Route `/admin`)
- **Basic Functionality:** Module F Admin Control Plane & AI Governance console restricted strictly to `admin`.
- **Key Concepts to Study:** Admin-only UI gating (`isAdmin`), optimistic/confirmed mutation workflows (`PATCH` role updates, `POST` long-running refresh triggers with disabled busy state), and AI audit trail observability.
- **What Is Done in the Code:** Fetches `/api/admin/users` and `/api/admin/audit-logs?limit=30`. Provides inline role switcher (`PATCH /api/admin/users/{id}/role`), buttons to trigger `POST /api/admin/refresh-analytics` (`analytics.refresh_star_schema()`) and `POST /api/ml/rescore`, and an AI audit log table displaying user, prompt, agents invoked, latency, and status.
- **How It Connects:** Connects to `backend/app/routers/admin.py` and `backend/app/routers/ml.py`.

---

## 8. Command Centre Sub-Components (`frontend/src/components/command-centre/` — 6 Files)

### `frontend/src/components/command-centre/ExecutiveKpiGrid.tsx`
- **Basic Functionality:** Renders the 6-card executive KPI strip at the top of the Command Centre.
- **Key Concepts to Study:** Derived utilization metrics (`computeDailyUtilizationMetrics`), role-aware 6th card switching (Financial Margin for `admin`/`ops_manager` vs. Customer SLA Exposure for `analyst`), and interactive drill-down triggers (`onInspectDelayedOrders`, `router.push`).
- **What Is Done in the Code:** Displays `SkeletonCard` placeholders while loading, then renders 6 `KpiCard` tiles: Deliveries & Success Rate, On-Time Delivery (with MoM pp delta), Avg Delay & Delayed Orders (click opens delayed drawer), Daily Fleet Utilization, Maintenance Risk & Fuel Anomalies, and Financial Margin / Customer SLA.
- **How It Connects:** Child of `FleetCommandCentre.tsx`.

### `frontend/src/components/command-centre/OperationalAlertsPanel.tsx`
- **Basic Functionality:** Prioritized live operational alerts feed combining backend-detected alerts with worst-corridor/zone signals and 1-click AI Copilot investigation links.
- **Key Concepts to Study:** Translating analytical anomalies into actionable workflows via pre-populated `/copilot?q=...` deep links.
- **What Is Done in the Code:** Maps backend alert IDs (`mom_otd_decline`, `high_risk_vehicles`, `critical_fuel_anomalies`, etc.) and worst routes/zones into severity-sorted cards (`critical` / `warning`) with metric badges, direct inspect actions, and "Investigate with AI" links.
- **How It Connects:** Child of `FleetCommandCentre.tsx`; deep-links to `/copilot`, `/vehicles`, and `CommandCentreDrawer`.

### `frontend/src/components/command-centre/DeliveryPerformanceChart.tsx`
- **Basic Functionality:** Dual-axis Recharts `ComposedChart` (bars for delivery volume / delayed orders + line for OTD %) supporting Monthly vs. Daily toggle and click-to-focus month drill-down.
- **Key Concepts to Study:** Dual Y-axis Recharts composition, custom dark tooltip (`CustomChartTooltip`), and interactive chart point selection (`onSelectMonth`) that cross-filters the entire Command Centre.
- **What Is Done in the Code:** Switches smoothly between `monthlyTrends` and `dailyKpis`, displays an active month badge with a clear button (`onClearFocusedMonth`), and formats values in Indian numbering.
- **How It Connects:** Child of `FleetCommandCentre.tsx`.

### `frontend/src/components/command-centre/IndiaHubMatrix.tsx`
- **Basic Functionality:** 6-hub interactive performance card grid (Delhi NCR, Mumbai, Bengaluru, Hyderabad, Chennai, Pune) with RBAC hub-lock visualization.
- **Key Concepts to Study:** Hub-scoped RBAC UX — showing the user's authorized hub first while visually locking non-assigned hubs (`aria-disabled="true"`) without leaking unauthorized metrics.
- **What Is Done in the Code:** For Admins, clicking any hub toggles global `hubFilter` across the Command Centre; for hub-scoped roles, displays their assigned hub with a direct link to `/routes`.
- **How It Connects:** Child of `FleetCommandCentre.tsx`; updates `AuthContext.hubFilter`.

### `frontend/src/components/command-centre/OperationalWatchlists.tsx`
- **Basic Functionality:** Dual-panel tabbed operational watchlists surfacing At-Risk Routes/Zones on the left and Priority Maintenance Vehicles / Fuel Anomalies / Driver Watchlists on the right.
- **Key Concepts to Study:** Reusable generic `DataTable<T>` composition, `useMemo` sorting/slicing (top 8 at-risk rows with total counts), and row-click drawer dispatch.
- **What Is Done in the Code:** Provides tabs for `routes`/`zones` and `vehicles`/`fuel`/`drivers` (with `underperformers`/`top` toggle), wiring row clicks to `onSelectRoute`, `onSelectVehicle`, and `onSelectDriver`.
- **How It Connects:** Child of `FleetCommandCentre.tsx`; opens `CommandCentreDrawer`.

### `frontend/src/components/command-centre/CommandCentreDrawer.tsx`
- **Basic Functionality:** Unified slide-over detail drawer supporting 4 drill-down modes (`delayed_orders`, `vehicle`, `driver`, `route`) plus nested single-delivery inspection.
- **Key Concepts to Study:** Discriminated union state (`DrawerSelection`), cancellation flags inside `useEffect` (`let cancelled = false`) to prevent race conditions on rapid clicks, and role-aware financial masking.
- **What Is Done in the Code:** Lazy-fetches `/api/deliveries?is_on_time=false`, `/api/deliveries/{id}`, `/api/vehicles/{id}`, `/api/drivers/{id}`, or `/api/routes/{id}` depending on `selection.type`, rendering detailed telemetry, event timelines, and AI Copilot deep links inside `DetailDrawer`.
- **How It Connects:** Child of `FleetCommandCentre.tsx`; wraps `components/ui/DetailDrawer.tsx`.

---

## 9. Geospatial & Operations Drawers (4 Files)

### `frontend/src/components/geospatial/MapInspectorDrawer.tsx`
- **Basic Functionality:** Slide-over geospatial inspector for clicked map hubs, PostGIS zones, route corridors, and incident hotspots.
- **Key Concepts to Study:** On-demand detail hydration (fetching `/api/routes/{route_id}` only when a corridor is clicked) while rendering pre-loaded hub/zone/hotspot GeoJSON properties instantaneously.
- **What Is Done in the Code:** Handles all 4 `MapInspectorSelection` variants, showing zone delay reasons, corridor stop sequences & monthly performance, hotspot event breakdowns, and deep links to `/deliveries?zone=...` and `/copilot?q=...`.
- **How It Connects:** Mounted in `src/app/routes/page.tsx` alongside `PostGISMap.tsx`.

### `frontend/src/components/operations/DeliveryDetailDrawer.tsx`
- **Basic Functionality:** Slide-over delivery inspector displaying shipment metadata, SLA status, route/vehicle/driver/customer links, optional INR financials, and the ordered `ops.delivery_events` lifecycle timeline.
- **Key Concepts to Study:** Ordered chronological event timeline UI, role-conditional financial section (`canViewFinancials`), and cancellation-safe async fetching.
- **What Is Done in the Code:** Calls `GET /api/deliveries/{deliveryId}` and renders `tracking_no`, SLA badge (`getDeliverySlaMeta`), planned vs. actual distance/duration, weather/delay reason, and timestamped lifecycle events (`dispatched`, `in_transit`, `traffic_hold`, `breakdown_alert`, `delivered`/`failed`).
- **How It Connects:** Mounted in `src/app/deliveries/page.tsx`.

### `frontend/src/components/operations/DriverDetailDrawer.tsx`
- **Basic Functionality:** Slide-over driver performance scorecard with monthly OTD trend chart, delay/failure reasons, assigned vehicles, fuel efficiency summary, and recent deliveries.
- **Key Concepts to Study:** Inline Recharts `LineChart` inside a slide-over drawer and multi-table operational context synthesis.
- **What Is Done in the Code:** Fetches `GET /api/drivers/{driverId}?period=...` and renders license/tenure metadata, KPI summary tiles, monthly OTD chart, vehicle history, fuel efficiency vs. rated benchmark, and recent trips.
- **How It Connects:** Mounted in `src/app/drivers/page.tsx`.

### `frontend/src/components/operations/CustomerDetailDrawer.tsx`
- **Basic Functionality:** Slide-over customer SLA scorecard with tier window (4h/6h/8h), monthly OTD trend chart, delay/failure attribution, optional revenue/penalty/margin cards, and recent orders.
- **Key Concepts to Study:** Contract SLA monitoring and role-based financial visibility (`canViewFinancials`).
- **What Is Done in the Code:** Fetches `GET /api/customers/{customerId}?period=...` and renders location/pincode metadata, delivery success & OTD KPIs, monthly OTD trend line chart, top delay reasons, and recent orders.
- **How It Connects:** Mounted in `src/app/customers/page.tsx`.

---

## 10. Reusable UI Primitives (`frontend/src/components/ui/` — 7 Files)

### `frontend/src/components/ui/DataTable.tsx`
- **Basic Functionality:** Generic, strongly-typed `DataTable<T>` component with client-side search, sortable columns, loading skeletons, error retry banner, empty state, and selectable clickable rows.
- **Key Concepts to Study:** TypeScript generics (`<T>`) for type-safe column renderers (`DataTableColumn<T>`), tabular-num monospace alignment, and keyboard-accessible row interactions.
- **What Is Done in the Code:** Supports `searchable`, `searchPredicate`, custom `sortValue`, `selectedRowKey`, `onRowClick`, `toolbarRight`, and delegates loading state to `SkeletonTable`.
- **How It Connects:** Used across `OperationalWatchlists.tsx` and table views.

### `frontend/src/components/ui/DetailDrawer.tsx`
- **Basic Functionality:** Accessible right-hand slide-over modal dialog with backdrop blur, sticky header/footer, and `Escape`-key dismissal.
- **Key Concepts to Study:** ARIA dialog semantics (`role="dialog"`, `aria-modal="true"`, `aria-label`), keyboard event listener cleanup, and responsive width customization (`widthClass`).
- **What Is Done in the Code:** Renders backdrop + fixed panel (`max-w-xl` / `max-w-2xl`) with title, subtitle, badge slot, scrollable body, and optional footer.
- **How It Connects:** Base shell for `CommandCentreDrawer`, `MapInspectorDrawer`, `DeliveryDetailDrawer`, `DriverDetailDrawer`, and `CustomerDetailDrawer`.

### `frontend/src/components/ui/KpiCard.tsx`
- **Basic Functionality:** Executive KPI metric tile with top semantic accent bar, monospace tabular value, optional delta pill, icon, subtitle, and optional interactive `<button>` mode.
- **Key Concepts to Study:** Polymorphic semantic HTML (`const Wrapper = interactive ? "button" : "div"`) for accessibility when cards act as drill-down triggers.
- **What Is Done in the Code:** Maps `StatusTone` (`orange`, `emerald`, `cyan`, `amber`, `rose`, `slate`) to border/accent/delta styles.
- **How It Connects:** Used in `ExecutiveKpiGrid`, `deliveries/page.tsx`, `drivers/page.tsx`, and `customers/page.tsx`.

### `frontend/src/components/ui/StatusBadge.tsx`
- **Basic Functionality:** Compact semantic status pill with optional colored indicator dot and monospace option.
- **Key Concepts to Study:** Design-system token consistency (`StatusTone` union type reused across formatters and components).
- **What Is Done in the Code:** Exports `StatusTone`, `StatusBadgeProps`, and `StatusBadge` (`xs`/`sm` sizes).
- **How It Connects:** Used across `AppShell`, all drawers, tables, and KPI headers.

### `frontend/src/components/ui/SkeletonCard.tsx`
- **Basic Functionality:** Animated pulse loading placeholder matching `KpiCard` geometry to prevent layout shift (CLS).
- **Key Concepts to Study:** Perceived performance and `role="status"` loading accessibility.
- **What Is Done in the Code:** Renders configurable placeholder lines (`lines = 2`) with `animate-pulse`.
- **How It Connects:** Used in `ExecutiveKpiGrid`, `deliveries/page.tsx`, `drivers/page.tsx`, and `customers/page.tsx`.

### `frontend/src/components/ui/SkeletonTable.tsx`
- **Basic Functionality:** Animated pulse table skeleton matching header + row grid geometry.
- **Key Concepts to Study:** Avoiding layout jitter during asynchronous pagination and filter reloads.
- **What Is Done in the Code:** Configurable `rows` and `columns` pulse grid.
- **How It Connects:** Rendered by `DataTable.tsx` and explorer pages while loading.

### `frontend/src/components/ui/index.ts`
- **Basic Functionality:** Barrel export re-exporting all UI primitives and their prop types.
- **Key Concepts to Study:** Clean TypeScript barrel exports (`export type` preserving tree-shaking).
- **What Is Done in the Code:** Re-exports `KpiCard`, `DataTable`, `DetailDrawer`, `StatusBadge`, `SkeletonCard`, `SkeletonTable`, and all associated interfaces.
- **How It Connects:** Simplifies imports from `@/components/ui`.

---

## 11. Public Landing Experience (`frontend/src/components/landing/` — 8 Files)

### `frontend/src/components/landing/LandingPage.tsx`
- **Basic Functionality:** Public FleetIQ marketing & architecture showcase rendered on `/` for unauthenticated visitors.
- **Key Concepts to Study:** `IntersectionObserver` scroll-reveal animations (`ScrollReveal`), reduced-motion fallbacks, sticky navigation with smooth section morphing (`morphToSection`), and responsive mobile menu.
- **What Is Done in the Code:** Composes `InteractiveBackground`, `FleetIQLogo`, `HeroNetworkVisual`, 4 capability `SpotlightCard`s, `IndiaNetworkSection`, 3-step workflow (*Connect -> Analyse -> Optimise*), and `MagneticButton` CTAs into `/login`.
- **How It Connects:** Rendered by `src/app/page.tsx` when `!user`.

### `frontend/src/components/landing/FleetIQLogo.tsx`
- **Basic Functionality:** Reusable FleetIQ SVG corridor-node brand mark and wordmark (`sm`/`md`/`lg` sizes + optional subtitle).
- **Key Concepts to Study:** Inline crisp vector SVG branding with accessible `aria-hidden` decorative icons.
- **What Is Done in the Code:** Renders the orange corridor-node polyline emblem and `FleetIQ` typography.
- **How It Connects:** Used in `LandingPage.tsx` and `login/page.tsx`.

### `frontend/src/components/landing/indiaNetworkData.ts`
- **Basic Functionality:** Static cartographic dataset and Mercator/equirectangular SVG projection helpers for the 6 Indian metro hubs and 24 zones (sourced from `data_pipeline/geo/india_hubs_zones.json`).
- **Key Concepts to Study:** Client-side WGS84-to-SVG coordinate projection (`projectIndiaPoint`) and India outline SVG path generation (`buildIndiaSvgPath`).
- **What Is Done in the Code:** Exports `IndiaHubNode`, `INDIA_HUBS`, `INTER_HUB_CORRIDORS`, `projectIndiaPoint()`, and `buildIndiaSvgPath()`.
- **How It Connects:** Shared by `HeroNetworkVisual.tsx` and `IndiaNetworkSection.tsx`.

### `frontend/src/components/landing/HeroNetworkVisual.tsx`
- **Basic Functionality:** Interactive dark-theme hero network canvas projecting the 6 Indian hubs (`BOM`, `PNQ`, `DEL`, `HYD`, `BLR`, `MAA`) with animated corridor telemetry flows and clickable hub inspection cards.
- **Key Concepts to Study:** SVG coordinate projection, interactive hover/click state, and CSS stroke-dasharray flow animations.
- **What Is Done in the Code:** Projects `HERO_NODES` onto a wide-aspect dark canvas, animates inter-hub corridor pulses, and lets visitors click any hub node to inspect its 4 operational zones.
- **How It Connects:** Embedded in `LandingPage.tsx` hero section.

### `frontend/src/components/landing/IndiaNetworkSection.tsx`
- **Basic Functionality:** Interactive India silhouette SVG map section showcasing FleetIQ's 6 metro hubs, connected trunk corridors, cursor spotlight tracking, and zone breakdown panel.
- **Key Concepts to Study:** `requestAnimationFrame` throttled wave ticks (~30fps) with `prefers-reduced-motion` hook (`usePrefersReducedMotion`) and real-time pointer-to-SVG coordinate mapping.
- **What Is Done in the Code:** Renders `buildIndiaSvgPath()`, plots `INDIA_HUBS` via `projectIndiaPoint()`, highlights `connectedHubIds` for the selected hub, and lists the selected hub's 4 metro zones.
- **How It Connects:** Embedded in `LandingPage.tsx` network section.

### `frontend/src/components/landing/InteractiveBackground.tsx`
- **Basic Functionality:** Full-viewport HTML5 `<canvas>` ambient particle field, Bezier energy streams, and pointer-reactive ripple background for Landing and Login pages.
- **Key Concepts to Study:** Deterministic PRNG (`seededUnit`) for hydration-safe particle seeding, `HTMLCanvasElement` 2D rendering loop with `devicePixelRatio` scaling, mobile particle throttling, and automatic pause/disable under `prefers-reduced-motion`.
- **What Is Done in the Code:** Supports `variant="landing" | "login"`, renders drifting warm-orange particles and Bezier energy streams, and spawns subtle click ripples without blocking pointer events.
- **How It Connects:** Mounted behind `LandingPage.tsx` and `src/app/login/page.tsx`.

### `frontend/src/components/landing/MagneticButton.tsx`
- **Basic Functionality:** Tactile magnetic CTA button/link that subtly tracks pointer proximity and integrates with `PageTransitionContext` morph transitions.
- **Key Concepts to Study:** Direct DOM transform updates via refs (avoiding React re-renders on `mousemove`), coarse-pointer (touch) detection, and modified-click (`Ctrl`/`Cmd`/`Shift`) preservation so open-in-new-tab still works normally.
- **What Is Done in the Code:** Supports `primary`/`secondary`/`ghost` variants, internal Next.js `<Link>` or `<button>` rendering, and triggers `morphToRoute` / `morphToSection` when `morph={true}`.
- **How It Connects:** Used across `LandingPage.tsx` and `src/app/login/page.tsx`.

### `frontend/src/components/landing/SpotlightCard.tsx`
- **Basic Functionality:** Interactive dark card surface with a cursor-following warm orange radial spotlight driven purely by CSS custom properties (`--spot-x`, `--spot-y`, `--card-spot-opacity`).
- **Key Concepts to Study:** Zero-re-render pointer tracking via `el.style.setProperty()` and polymorphic `as="div" | "button"` rendering with `aria-pressed` support.
- **What Is Done in the Code:** Updates CSS variables on `mousemove`, resets opacity on `mouseleave`, and skips pointer effects on touch devices or `prefers-reduced-motion`.
- **How It Connects:** Used for capability cards on `LandingPage.tsx` and Demo Role Preset cards on `src/app/login/page.tsx`.
