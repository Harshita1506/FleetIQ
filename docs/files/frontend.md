# FleetIQ File-by-File Reference — Frontend (`frontend/`)

Comprehensive, code-grounded documentation for all **22 tracked files** under `frontend/` (Next.js 15 App Router, React 19, TypeScript, Tailwind CSS, Recharts, Leaflet + PostGIS GeoJSON).

> **Port Map:** Local dev & Docker host access use `http://localhost:3410` (Next.js Frontend) calling `http://localhost:8410` (FastAPI Backend) backed by `localhost:55432` (PostgreSQL + PostGIS). Inside Docker containers and Cloud Run, Next.js listens on container port `3000`.

## File Index

| File | Layer | Summary |
| :--- | :--- | :--- |
| [`frontend/Dockerfile`](#frontenddockerfile) | Container Build | 3-stage `node:20-alpine` build producing standalone Next.js server on container port `3000` |
| [`frontend/package.json`](#frontendpackagejson) | Package Manifest | Scripts (`3410`), Next.js 15, React 19, Recharts, Leaflet, Lucide, Tailwind 3, TypeScript 5.7 |
| [`frontend/package-lock.json`](#frontendpackage-lockjson) | Lockfile | npm lockfile v3 pinning exact transitive dependency graph |
| [`frontend/tsconfig.json`](#frontendtsconfigjson) | TypeScript Config | Strict TS config with ES2022 target, bundler resolution, and `@/*` -> `./src/*` alias |
| [`frontend/next.config.ts`](#frontendnextconfigts) | Next.js Config | Enables `output: "standalone"` and `reactStrictMode: true` |
| [`frontend/next-env.d.ts`](#frontendnext-envdts) | TS Ambient Types | Auto-generated Next.js global TypeScript reference declarations |
| [`frontend/tailwind.config.ts`](#frontendtailwindconfigts) | Styling Config | Tailwind scan globs + custom `brand` emerald color scale |
| [`frontend/postcss.config.mjs`](#frontendpostcssconfigmjs) | CSS Pipeline | PostCSS plugin config enabling `tailwindcss` and `autoprefixer` |
| [`frontend/src/lib/api.ts`](#frontendsrclibapits) | API & Auth Client | REST wrapper with automatic 401 JWT refresh, `localStorage` session helpers, INR formatter, SSE parser |
| [`frontend/src/context/AuthContext.tsx`](#frontendsrccontextauthcontexttsx) | Global State / RBAC | React context holding `user`, `hubFilter`, auth actions, and `canViewFinancials` / `isAdmin` flags |
| [`frontend/src/components/AppShell.tsx`](#frontendsrccomponentsappshelltsx) | Layout & Navigation | Authenticated chrome with RBAC-filtered sidebar, login redirect, and global 6-hub selector |
| [`frontend/src/components/PostGISMap.tsx`](#frontendsrccomponentspostgismaptsx) | Geospatial UI | Client-only Leaflet dark basemap rendering PostGIS GeoJSON zone polygons and corridor LineStrings |
| [`frontend/src/app/globals.css`](#frontendsrcappglobalscss) | Global Styles | Tailwind directives, dark `#090d16` theme defaults, and Leaflet dark popup overrides |
| [`frontend/src/app/layout.tsx`](#frontendsrcapplayouttsx) | Root Layout | Loads Leaflet 1.9.4 CSS CDN, sets SEO metadata, wraps app in `AuthProvider` + `AppShell` |
| [`frontend/src/app/page.tsx`](#frontendsrcapppagetsx) | Module A UI (`/`) | Fleet overview KPIs, MoM OTD drop alert banner, 18-month combo chart, hub bar chart, top drivers table |
| [`frontend/src/app/login/page.tsx`](#frontendsrcapploginpagetsx) | Auth UI (`/login`) | Sign-in / analyst signup form plus 1-click quick-fill buttons for 3 RBAC demo accounts |
| [`frontend/src/app/routes/page.tsx`](#frontendsrcapproutespagetsx) | Module B UI (`/routes`) | Dynamic non-SSR `PostGISMap`, delay reason breakdown, SQL `LEAD` bottlenecks, corridor SLA table |
| [`frontend/src/app/vehicles/page.tsx`](#frontendsrcappvehiclespagetsx) | Module C UI (`/vehicles`) | Fuel/maintenance KPIs, ML baseline-vs-model cards, downtime chart, 30-day risk watchlist, fuel anomalies |
| [`frontend/src/app/financials/page.tsx`](#frontendsrcappfinancialspagetsx) | Module D UI (`/financials`) | RBAC-guarded (`admin`/`ops_manager`) unit economics, revenue/margin chart, hub P&L, failure cost breakdown |
| [`frontend/src/app/copilot/page.tsx`](#frontendsrcappcopilotpagetsx) | Module E UI (`/copilot`) | LangGraph SSE multi-agent chat, saved sessions, inline Recharts charts, guarded read-only SQL sandbox |
| [`frontend/src/app/bi/page.tsx`](#frontendsrcappbipagetsx) | Module F UI (`/bi`) | Power BI Service iframe embed (when configured) or star-schema connection & 4-page blueprint guide |
| [`frontend/src/app/admin/page.tsx`](#frontendsrcappadminpagetsx) | Admin UI (`/admin`) | Admin-only RBAC role editor, star-schema/ML rescore triggers, and AI/SQL audit log viewer |

---

## frontend/Dockerfile

- **Path & Layer**: `frontend/Dockerfile` — Container Build / Deployment Layer.
- **Purpose**: Builds a minimal production Next.js 15 standalone container image in three stages (`deps`, `builder`, `runner`) using `node:20-alpine`.
- **Key Components / Exports / Sections / Resources**:
  - Stage `deps`: Installs Node dependencies into `/app/node_modules` from `package.json` and `package-lock.json*`.
  - Stage `builder`: Accepts build-time `NEXT_PUBLIC_*` args, copies source code, and executes `npm run build` to produce `.next/standalone` and `.next/static`.
  - Stage `runner`: Copies only `.next/standalone` and `.next/static`, sets `NODE_ENV=production`, `PORT=3000`, `HOSTNAME=0.0.0.0`, exposes container port `3000`, and runs `node server.js`.
- **Inputs / API Calls / Env Vars / Outputs**:
  - Build args: `NEXT_PUBLIC_API_BASE_URL` (defaults to `http://localhost:8410` for local host access), `NEXT_PUBLIC_POWERBI_EMBED_URL` (default empty).
  - Runtime env: `NODE_ENV=production`, `PORT=3000`, `HOSTNAME=0.0.0.0`.
  - Output: OCI image serving the Next.js app on internal container port `3000` (mapped to host `3410` in Docker Compose or `container_port = 3000` on Cloud Run).
- **Dependencies**: `frontend/package.json`, `frontend/package-lock.json`, `frontend/next.config.ts` (`output: "standalone"`), Docker base image `node:20-alpine`.
- **Invariants & Gotchas**:
  - `NEXT_PUBLIC_*` variables are inlined into client JS bundles at `npm run build` time — changing them at container runtime without rebuilding the image will **not** update client-side `API_BASE_URL` or `EMBED_URL`.
  - Container internal port MUST stay `3000` (matching `docker-compose.yml` `"3410:3000"` and Cloud Run Terraform `container_port = 3000`).
  - Does not copy a `public/` folder; if static assets are added under `frontend/public/` later, a `COPY --from=builder /app/public ./public` line must be added to `runner`.
- **How to Run / Verify**:
  ```powershell
  docker build --build-arg NEXT_PUBLIC_API_BASE_URL=http://localhost:8410 -t fleetiq-frontend ./frontend
  ```

---

## frontend/package.json

- **Path & Layer**: `frontend/package.json` — Node Package Manifest & Script Configuration.
- **Purpose**: Declares the `fleetiq-frontend` npm package metadata, lifecycle scripts, runtime dependencies, and TypeScript/Tailwind build tooling.
- **Key Components / Exports / Sections / Resources**:
  - `scripts`:
    - `dev`: `next dev -p 3410`
    - `build`: `next build`
    - `start`: `next start -p 3410`
    - `lint`: `next lint`
  - `dependencies`: `next` (`15.1.6`), `react` / `react-dom` (`^19.0.0`), `recharts` (`^2.15.0`), `leaflet` (`^1.9.4`), `lucide-react` (`^0.460.0`).
  - `devDependencies`: `typescript` (`^5.7.2`), `tailwindcss` (`^3.4.17`), `postcss` (`^8.4.49`), `autoprefixer` (`^10.4.20`), `@types/node`, `@types/react`, `@types/react-dom`, `@types/leaflet`.
- **Inputs / API Calls / Env Vars / Outputs**: Consumed by `npm install`, `npm --prefix frontend run dev|build|start|lint`, and `frontend/Dockerfile`.
- **Dependencies**: Node.js 20+, npm registry, `frontend/package-lock.json`.
- **Invariants & Gotchas**:
  - `dev` and `start` bind to non-clashing local port `3410` so local runs match `CORS_ORIGINS=http://localhost:3410`.
  - React 19 is paired with Next.js 15.1.6 and Recharts 2.15; keep `react` and `@types/react` aligned when upgrading.
  - `eslint` is not listed in `devDependencies`; running `npm --prefix frontend run lint` interactively may prompt to configure ESLint if `.eslintrc` is absent.
- **How to Run / Verify**:
  ```powershell
  npm --prefix frontend run build
  npm --prefix frontend run dev
  ```

---

## frontend/package-lock.json

- **Path & Layer**: `frontend/package-lock.json` — Deterministic npm Lockfile (v3).
- **Purpose**: Pins exact resolved package versions, registry URLs, and SHA-512 integrity hashes for reproducible frontend builds across local machines, Docker, and CI.
- **Key Components / Exports / Sections / Resources**:
  - `lockfileVersion: 3`, root package `fleetiq-frontend@1.0.0`, and full transitive `packages` tree (2,515 lines).
- **Inputs / API Calls / Env Vars / Outputs**: Auto-maintained by `npm install` / `npm ci`; consumed by `frontend/Dockerfile` (`COPY package.json package-lock.json* ./`).
- **Dependencies**: Derived strictly from `frontend/package.json`.
- **Invariants & Gotchas**:
  - Never hand-edit this file; regenerate via `npm --prefix frontend install` when changing `frontend/package.json`.
  - Do not load full file contents into AI context windows unnecessarily.
- **How to Run / Verify**:
  ```powershell
  npm --prefix frontend ci --dry-run
  ```

---

## frontend/tsconfig.json

- **Path & Layer**: `frontend/tsconfig.json` — TypeScript Compiler Configuration.
- **Purpose**: Configures strict TypeScript checking, Next.js compiler plugin integration, and path aliases for the frontend source tree.
- **Key Components / Exports / Sections / Resources**:
  - `compilerOptions`: `target: "ES2022"`, `strict: true`, `noEmit: true`, `module: "esnext"`, `moduleResolution: "bundler"`, `jsx: "preserve"`, `isolatedModules: true`, `incremental: true`, `plugins: [{ "name": "next" }]`.
  - `paths`: `"@/*": ["./src/*"]`.
  - `include`: `next-env.d.ts`, `**/*.ts`, `**/*.tsx`, `.next/types/**/*.ts`.
- **Inputs / API Calls / Env Vars / Outputs**: Read by `tsc` and `next build` for static type validation.
- **Dependencies**: `typescript` (`^5.7.2`), `frontend/next-env.d.ts`.
- **Invariants & Gotchas**:
  - All internal frontend imports use the `@/` alias (e.g., `@/lib/api`, `@/context/AuthContext`, `@/components/PostGISMap`).
  - `noEmit: true` means TypeScript never writes `.js` artifacts; Next.js SWC performs transpilation.
- **How to Run / Verify**:
  ```powershell
  npx --prefix frontend tsc --noEmit
  ```

---

## frontend/next.config.ts

- **Path & Layer**: `frontend/next.config.ts` — Next.js Framework Configuration.
- **Purpose**: Configures Next.js 15 for containerized standalone server output and React Strict Mode checks.
- **Key Components / Exports / Sections / Resources**:
  - Default export `nextConfig: NextConfig` with `output: "standalone"` and `reactStrictMode: true`.
- **Inputs / API Calls / Env Vars / Outputs**: Read automatically by `next dev` and `next build`; causes `next build` to emit `.next/standalone/server.js`.
- **Dependencies**: `next` (`15.1.6`).
- **Invariants & Gotchas**:
  - Removing `output: "standalone"` will break `frontend/Dockerfile` stage `runner` (`COPY --from=builder /app/.next/standalone ./`).
  - `reactStrictMode: true` double-invokes `useEffect` in development, which is why `PostGISMap.tsx` explicitly cleans up `map.remove()` on unmount and guards against double initialization (`if (mapRef.current) return`).
- **How to Run / Verify**:
  ```powershell
  npm --prefix frontend run build
  ```

---

## frontend/next-env.d.ts

- **Path & Layer**: `frontend/next-env.d.ts` — Auto-Generated Next.js TypeScript Declarations.
- **Purpose**: Registers Next.js core and `next/image` global ambient types for TypeScript compilation.
- **Key Components / Exports / Sections / Resources**:
  - Triple-slash directives `/// <reference types="next" />` and `/// <reference types="next/image-types/global" />`.
- **Inputs / API Calls / Env Vars / Outputs**: Included by `frontend/tsconfig.json`.
- **Dependencies**: `next` package type definitions.
- **Invariants & Gotchas**:
  - Marked `NOTE: This file should not be edited`; Next.js automatically regenerates it if missing during `next dev` / `next build`.
- **How to Run / Verify**: Verified implicitly by `npx --prefix frontend tsc --noEmit`.

---

## frontend/tailwind.config.ts

- **Path & Layer**: `frontend/tailwind.config.ts` — Tailwind CSS Theme & Content Configuration.
- **Purpose**: Defines Tailwind CSS v3 content scan globs and custom FleetIQ emerald brand palette tokens.
- **Key Components / Exports / Sections / Resources**:
  - `content`: Scans `./src/pages/**/*`, `./src/components/**/*`, and `./src/app/**/*` for `.js/.ts/.jsx/.tsx/.mdx`.
  - `theme.extend.colors.brand`: Custom emerald shades `50` (`#ecfdf5`), `400` (`#34d399`), `500` (`#10b981`), `600` (`#059669`).
  - `plugins`: `[]`.
- **Inputs / API Calls / Env Vars / Outputs**: Consumed by Tailwind CSS via `frontend/postcss.config.mjs`.
- **Dependencies**: `tailwindcss` (`^3.4.17`).
- **Invariants & Gotchas**:
  - If new utility-styled UI modules are added outside `src/app`, `src/components`, or `src/pages` (e.g., `src/features/`), their glob must be added to `content` or Tailwind will purge their classes in production builds.
- **How to Run / Verify**:
  ```powershell
  npm --prefix frontend run build
  ```

---

## frontend/postcss.config.mjs

- **Path & Layer**: `frontend/postcss.config.mjs` — CSS Post-Processing Configuration.
- **Purpose**: Wires Tailwind CSS compilation and vendor-prefixing (`autoprefixer`) into the Next.js CSS build pipeline.
- **Key Components / Exports / Sections / Resources**:
  - Default export `config` declaring `plugins: { tailwindcss: {}, autoprefixer: {} }`.
- **Inputs / API Calls / Env Vars / Outputs**: Processes `frontend/src/app/globals.css` during `next dev` and `next build`.
- **Dependencies**: `postcss`, `tailwindcss`, `autoprefixer`.
- **Invariants & Gotchas**:
  - Uses ESM `.mjs` format compatible with Next.js 15; keep plugin keys aligned with Tailwind v3 (`tailwindcss`, not `@tailwindcss/postcss`).
- **How to Run / Verify**: Verified implicitly by `npm --prefix frontend run build`.

---

## frontend/src/lib/api.ts

- **Path & Layer**: `frontend/src/lib/api.ts` — Core HTTP, Auth Storage, Formatting & SSE Streaming Client.
- **Purpose**: Centralizes all FastAPI REST calls (with automatic 401 refresh-token retry), browser session storage, Indian Rupee formatting, and Server-Sent Events (SSE) parsing for the AI Copilot.
- **Key Components / Exports / Sections / Resources**:
  - `API_BASE_URL`: Reads `process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8410"`.
  - Interfaces: `UserProfile` (`user_id`, `email`, `full_name`, `role: "admin" | "ops_manager" | "analyst"`, `assigned_hub`), `AuthResponse` (`access_token`, `refresh_token`, `token_type`, `user`).
  - Storage helpers (SSR-safe `typeof window === "undefined"` guards): `getStoredAccessToken`, `getStoredRefreshToken`, `getStoredUser`, `saveAuthSession`, `clearAuthSession` using `localStorage` keys `fleetiq_access_token`, `fleetiq_refresh_token`, `fleetiq_user`.
  - `formatINR(amount)`: Formats numbers using `Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 })`, returning `"₹0"` for null/undefined/NaN.
  - `apiFetch<T>(path, options?, retryRefresh = true)`: Injects `Authorization: Bearer <token>` and `Content-Type: application/json`, automatically calls `POST /auth/refresh` once on HTTP `401`, persists rotated tokens, retries the original request, or clears auth session on failure. Extracts FastAPI `detail` from JSON error payloads.
  - `streamInvestigationSSE(payload, onEvent)`: Calls `POST /api/ai/investigate/stream`, reads `res.body.getReader()` with `TextDecoder`, splits `\n\n` SSE blocks, parses `event:` and `data:` lines, and invokes `onEvent(eventName, parsedJson)`.
- **Inputs / API Calls / Env Vars / Outputs**:
  - Env var: `NEXT_PUBLIC_API_BASE_URL` (default `http://localhost:8410`).
  - Direct API calls: `POST /auth/refresh`, `POST /api/ai/investigate/stream`, plus any path passed to `apiFetch`.
- **Dependencies**: Browser `fetch`, `localStorage`, `TextDecoder`, `ReadableStream` APIs.
- **Invariants & Gotchas**:
  - `streamInvestigationSSE` does **not** perform automatic 401 refresh retry (unlike `apiFetch`); expired tokens on the Copilot page will surface `Streaming failed (HTTP 401)` until another `apiFetch` refreshes or the user re-authenticates.
  - `apiFetch` always sets `Content-Type: application/json` and parses responses via `res.json()`; do not use it for `204 No Content` or binary file downloads without adjustment.
  - Refresh-token rotation is single-retry (`retryRefresh = false` on recursive call) to prevent infinite 401 loops.
- **How to Run / Verify**:
  ```powershell
  npx --prefix frontend tsc --noEmit
  ```

---

## frontend/src/context/AuthContext.tsx

- **Path & Layer**: `frontend/src/context/AuthContext.tsx` — Client State & RBAC Context Provider.
- **Purpose**: Manages authenticated user state, JWT session verification on mount, global hub filter selection, and derived RBAC capability flags (`canViewFinancials`, `isAdmin`) across the entire app.
- **Key Components / Exports / Sections / Resources**:
  - `AuthProvider`: Client component (`"use client"`) exposing `AuthContextValue`: `user`, `loading`, `hubFilter`, `setHubFilter`, `login`, `signup`, `logout`, `canViewFinancials`, `isAdmin`.
  - `useAuth()`: Typed hook throwing `"useAuth must be used inside AuthProvider"` if called outside the provider tree.
- **Inputs / API Calls / Env Vars / Outputs**:
  - On mount: hydrates cached user from `localStorage` if an access token exists, then verifies live session via `GET /auth/me` (clears session on failure).
  - `login(email, password)`: `POST /auth/login` (`retryRefresh = false`), saves tokens/user.
  - `signup(email, fullName, password)`: `POST /auth/signup` (`retryRefresh = false`), creates `analyst` account and signs in.
  - `logout()`: `POST /auth/logout` with `{ refresh_token }` (ignoring network errors) and clears `localStorage`.
  - Derived flags: `canViewFinancials = role === "admin" || role === "ops_manager"`; `isAdmin = role === "admin"`.
- **Dependencies**: `react`, `@/lib/api`.
- **Invariants & Gotchas**:
  - Client-side `canViewFinancials` and `isAdmin` flags are UX guards only; backend FastAPI `require_roles(...)` guards remain the authoritative security boundary.
  - `hubFilter` defaults to `""` (`All India (6 Hubs)`) and lives in React memory (resets on full browser reload).
- **How to Run / Verify**: Sign in as each of the 3 demo roles at `http://localhost:3410/login` and verify `GET /auth/me` returns HTTP 200 on reload.

---

## frontend/src/components/AppShell.tsx

- **Path & Layer**: `frontend/src/components/AppShell.tsx` — Authenticated Application Shell & Navigation Chrome.
- **Purpose**: Wraps all authenticated routes with the FleetIQ sidebar, RBAC-filtered navigation links, role badge, sign-out button, and persistent top header containing the global 6-hub filter dropdown.
- **Key Components / Exports / Sections / Resources**:
  - `HUBS`: Static list of 7 filter options (`""` All India, `Bengaluru`, `Mumbai`, `Delhi NCR`, `Hyderabad`, `Chennai`, `Pune`).
  - `AppShell({ children })`:
    - Unauthenticated redirect: `useEffect` redirects to `/login` when `!loading && !user && pathname !== "/login"`.
    - Bypasses shell chrome on `/login`.
    - Displays loading splash while verifying `/auth/me`.
    - Sidebar navigation items (`navItems`): `/` (Fleet Overview), `/routes` (Routes & PostGIS Map), `/vehicles` (Vehicle Health & ML), `/financials` (visible only if `canViewFinancials`), `/copilot` (AI Multi-Agent Copilot), `/bi` (Power BI Layer), `/admin` (visible only if `isAdmin`).
    - Role-styled badge (`admin` amber, `ops_manager` sky, `analyst` emerald) and Sign Out button.
    - Top header with `#hub-select` bound to `hubFilter` / `setHubFilter`.
- **Inputs / API Calls / Env Vars / Outputs**: Consumes `useAuth()`, `usePathname()`, `useRouter()`. Triggers `logout()` -> `router.replace("/login")`.
- **Dependencies**: `next/link`, `next/navigation`, `lucide-react`, `@/context/AuthContext`.
- **Invariants & Gotchas**:
  - `HUBS` values must exactly match the `hub_city` strings stored in PostgreSQL `ops.zones` / `analytics.fact_deliveries` (`Bengaluru`, `Mumbai`, `Delhi NCR`, `Hyderabad`, `Chennai`, `Pune`).
  - Hiding `/financials` and `/admin` in the sidebar does not prevent direct URL entry; those pages also implement local RBAC fallback banners and rely on backend 403 enforcement.
- **How to Run / Verify**: Visit `http://localhost:3410/` unauthenticated (redirects to `/login`); log in as `analyst@fleetiq.in` and verify Financial Analytics and Admin links are hidden.

---

## frontend/src/components/PostGISMap.tsx

- **Path & Layer**: `frontend/src/components/PostGISMap.tsx` — Interactive PostGIS GeoJSON Leaflet Map Component.
- **Purpose**: Renders a dark-themed interactive Leaflet map centered on India displaying color-coded PostGIS operational zone polygons and dashed corridor LineStrings with rich SLA popups.
- **Key Components / Exports / Sections / Resources**:
  - `getZoneColor(otd)`: Threshold color mapper — `< 78%` Rose (`#f43f5e`, critical delay hotspot), `< 86%` Amber (`#f59e0b`, moderate congestion), `>= 86%` Emerald (`#10b981`, healthy SLA).
  - Default export `PostGISMap({ zones, corridors })`:
    - Mount effect: Creates `L.map` centered at India centroid `[20.5937, 78.9629]` (zoom `5`) with CARTO Dark All tiles (`https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png`), creates a managed `L.layerGroup()`, and cleans up via `map.remove()` on unmount.
    - Data effect (`[zones, corridors]`): Clears layers, renders `zones` GeoJSON polygons styled by `latest_otd_pct` with popups (`zone_code`, `zone_name`, `hub_city`, `zone_type`, `latest_otd_pct`, `avg_delay_mins`, `latest_deliveries`, `failed_deliveries`), renders `corridors` GeoJSON dashed sky-blue LineStrings (`#38bdf8`, `dashArray: "5 4"`) with popups (`route_code`, `route_name`, `planned_distance_km`), and auto-fits bounds (`padding: [24, 24], maxZoom: 11`).
- **Inputs / API Calls / Env Vars / Outputs**:
  - Props: `zones: GeoJSONFeatureCollection | null`, `corridors: GeoJSONFeatureCollection | null` (sourced by `/routes` page from `/api/routes/zones-geojson` and `/api/routes/corridors-geojson`).
  - External network tiles: CARTO dark basemap tiles (requires browser internet access to display basemap imagery).
- **Dependencies**: `react`, `leaflet` (`^1.9.4`), Leaflet CSS loaded in `frontend/src/app/layout.tsx`, dark popup styles in `frontend/src/app/globals.css`.
- **Invariants & Gotchas**:
  - Must ALWAYS be imported via `next/dynamic(..., { ssr: false })` because Leaflet accesses `window`/`document` at import time.
  - Popup HTML strings interpolate feature properties directly; backend GeoJSON properties originate from trusted PostgreSQL `ops.zones`/`ops.routes` tables, not arbitrary user input.
  - When `hubFilter` changes in `AppShell`, `bounds.extend(zoneLayer.getBounds())` automatically zooms the map into that single hub's polygons.
- **How to Run / Verify**: Open `http://localhost:3410/routes`, click a polygon and dashed corridor, then switch the top Hub Filter to `Mumbai` and verify auto-zoom.

---

## frontend/src/app/globals.css

- **Path & Layer**: `frontend/src/app/globals.css` — Global Stylesheet.
- **Purpose**: Imports Tailwind CSS layers, configures the FleetIQ dark slate base theme (`#090d16` / `#e2e8f0`), and overrides Leaflet popup chrome to match the dark UI.
- **Key Components / Exports / Sections / Resources**:
  - `@tailwind base; @tailwind components; @tailwind utilities;`
  - `body`: Dark navy background `#090d16`, light slate text `#e2e8f0`, OpenType stylistic sets `font-feature-settings: "cv02", "cv03", "cv04", "cv11"`.
  - `.leaflet-popup-content-wrapper` and `.leaflet-popup-tip`: `!important` dark `#0f172a` background and `#334155` border overrides.
- **Inputs / API Calls / Env Vars / Outputs**: Imported once in `frontend/src/app/layout.tsx`.
- **Dependencies**: `tailwindcss`, `frontend/postcss.config.mjs`, Leaflet CSS stylesheet.
- **Invariants & Gotchas**:
  - `!important` is required on Leaflet popup classes because the Leaflet stylesheet is loaded via CDN `<link>` in `layout.tsx` and can otherwise override Tailwind-bundled styles.
- **How to Run / Verify**: Verified visually on `http://localhost:3410/routes` and during `npm --prefix frontend run build`.

---

## frontend/src/app/layout.tsx

- **Path & Layer**: `frontend/src/app/layout.tsx` — Next.js App Router Root Layout (Server Component).
- **Purpose**: Defines page metadata, injects the Leaflet 1.9.4 stylesheet with SRI hash, and wraps every route in `AuthProvider` and `AppShell`.
- **Key Components / Exports / Sections / Resources**:
  - `metadata`: Title `"FleetIQ — AI-Powered Fleet Operations & Logistics Intelligence"` and platform description.
  - Default export `RootLayout({ children })`: `<html lang="en">` with `<head>` linking `https://unpkg.com/leaflet@1.9.4/dist/leaflet.css` (`integrity="sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY="`), and `<body>` nesting `<AuthProvider><AppShell>{children}</AppShell></AuthProvider>`.
- **Inputs / API Calls / Env Vars / Outputs**: Wraps all App Router pages (`/`, `/login`, `/routes`, `/vehicles`, `/financials`, `/copilot`, `/bi`, `/admin`).
- **Dependencies**: `next`, `./globals.css`, `@/context/AuthContext`, `@/components/AppShell`.
- **Invariants & Gotchas**:
  - Keep `RootLayout` as a Server Component so `export const metadata` remains valid; client-side hooks stay isolated inside `AuthProvider` and `AppShell`.
  - If Leaflet is upgraded beyond `1.9.4` in `package.json`, update both the CDN URL and SRI `integrity` hash here (or import `leaflet/dist/leaflet.css` locally).
- **How to Run / Verify**:
  ```powershell
  npm --prefix frontend run build
  ```

---

## frontend/src/app/page.tsx

- **Path & Layer**: `frontend/src/app/page.tsx` — Module A Dashboard (`/` — Fleet Performance Intelligence).
- **Purpose**: Renders the executive fleet overview with 18-month KPI cards, an automated MoM OTD drop alert banner linking into the AI Copilot, trend and hub charts, and the top drivers scorecard.
- **Key Components / Exports / Sections / Resources**:
  - Default export `FleetOverviewPage`:
    - Conditional **Executive Alert Banner** displayed whenever `latest.mom_otd_delta_pp < -2`, with a deep-link `/copilot?q=Why%20did%20on-time%20delivery%20performance%20decline%20this%20month%3F`.
    - **4 KPI Cards**: Total Deliveries (18M, completed/failed split), Latest Month OTD % + MoM pp delta vs 18M avg, Avg Delivery Delay + Route Efficiency %, Active Vehicles / Active Drivers / Avg trip mins.
    - **ComposedChart (Recharts)**: 18-month monthly delivery volume bars (right Y-axis) overlaid with OTD % line (left Y-axis, domain `65..100`).
    - **Horizontal BarChart (Recharts)**: Latest month OTD % across metro hubs (domain `60..100`).
    - **Top Performing Drivers Scorecard Table**: Up to 10 drivers (`employee_code`, `hub_city`, `experience_years`, `safety_rating`, `total_deliveries`, `deliveries_per_day`, `otd_pct`, `avg_delay_mins`).
- **Inputs / API Calls / Env Vars / Outputs**:
  - Reads `hubFilter` from `useAuth()`.
  - Parallel `apiFetch` calls on mount / `hubFilter` change:
    1. `GET /api/fleet/overview[?hub_city=...]`
    2. `GET /api/fleet/monthly-trends[?hub_city=...]`
    3. `GET /api/fleet/drivers?limit=10[&hub_city=...]`
- **Dependencies**: `react`, `next/link`, `lucide-react`, `recharts`, `@/context/AuthContext`, `@/lib/api`.
- **Invariants & Gotchas**:
  - Expects `overview.latest_vs_prior[0]` to be the most recent calendar month (`2026-11` in seeded dataset, where MoM OTD drop is `-10.98 pp`, triggering the alert banner).
  - Uses Indian locale formatting (`toLocaleString("en-IN")`) for delivery counts.
- **How to Run / Verify**: Log in and navigate to `http://localhost:3410/`; confirm all 4 KPI cards, both charts, alert banner, and 10 driver rows render without console errors.

---

## frontend/src/app/login/page.tsx

- **Path & Layer**: `frontend/src/app/login/page.tsx` — Authentication & Demo RBAC Onboarding (`/login`).
- **Purpose**: Provides email/password sign-in, self-service `analyst` account creation, and 1-click credential quick-fill buttons for FleetIQ's three seeded RBAC demo roles.
- **Key Components / Exports / Sections / Resources**:
  - `DEMO_ACCOUNTS` constant:
    - `admin`: `admin@fleetiq.in` / `Admin@123` (VP Fleet Ops — full platform)
    - `ops_manager`: `ops@fleetiq.in` / `Ops@123` (Mumbai Hub — Ops, Maps, ML, AI, Financials, Refresh)
    - `analyst`: `analyst@fleetiq.in` / `Analyst@123` (Bengaluru — Ops, Maps, ML, AI; Financials/Admin restricted)
  - Default export `LoginPage`:
    - Left panel: Brand summary, 3 quick-fill role buttons (`quickFill`), data provenance notice.
    - Right panel: `Sign In` / `Create Analyst Account` mode toggle, controlled form (`fullName`, `email`, `password`), error alert, submit button redirecting via `router.replace("/")`.
- **Inputs / API Calls / Env Vars / Outputs**:
  - Calls `login(email, password)` (`POST /auth/login`) or `signup(email, fullName, password)` (`POST /auth/signup`) via `useAuth()`.
- **Dependencies**: `react`, `next/navigation`, `lucide-react`, `@/context/AuthContext`.
- **Invariants & Gotchas**:
  - Form defaults to `admin@fleetiq.in` / `Admin@123` pre-filled for frictionless local evaluation; demo credentials must match those seeded by `data_pipeline/etl_load.py`.
  - Self-signup always assigns the lowest-privilege `analyst` role server-side; upgrading roles requires an `admin` on `/admin`.
- **How to Run / Verify**: Visit `http://localhost:3410/login`, click each quick-fill button, submit, and confirm redirect to `/` with matching sidebar role badge.

---

## frontend/src/app/routes/page.tsx

- **Path & Layer**: `frontend/src/app/routes/page.tsx` — Module B Dashboard (`/routes` — Route & PostGIS Geospatial Intelligence).
- **Purpose**: Visualizes live PostGIS zone polygons and corridor LineStrings on a Leaflet map alongside delay root-cause distribution, SQL `LEAD()` lifecycle bottlenecks, and route efficiency metrics.
- **Key Components / Exports / Sections / Resources**:
  - Dynamic import `PostGISMap = dynamic(() => import("@/components/PostGISMap"), { ssr: false })` with dark skeleton loader.
  - Default export `RoutesPage`:
    - **Map Card**: OTD legend (`< 78%` Rose, `78%–86%` Amber, `> 86%` Emerald) + `<PostGISMap zones={zonesGeo} corridors={corridorsGeo} />`.
    - **Delay Root-Cause Breakdown**: Horizontal Recharts `BarChart` of delayed delivery counts by `delay_reason`.
    - **Delivery Event Stage Bottlenecks Table**: Displays `transition`, `count`, `avg_mins`, and `p90_mins` from backend SQL `LEAD()` analysis.
    - **Route Efficiency & Corridor SLA Comparison Table**: Displays top 15 routes (`route_code`, `route_name`, `hub_city`, `planned_distance_km`, `avg_actual_km`, `route_efficiency_pct`, `avg_delay_mins`, color-coded `latest_month_otd_pct`).
- **Inputs / API Calls / Env Vars / Outputs**:
  - Reads `hubFilter` from `useAuth()`.
  - Parallel `apiFetch` calls:
    1. `GET /api/routes/performance[?hub_city=...]`
    2. `GET /api/routes/zones-geojson[?hub_city=...]`
    3. `GET /api/routes/corridors-geojson[?hub_city=...]`
    4. `GET /api/routes/event-bottlenecks` (network-wide, not hub-filtered).
- **Dependencies**: `react`, `next/dynamic`, `recharts`, `@/context/AuthContext`, `@/lib/api`, `@/components/PostGISMap`.
- **Invariants & Gotchas**:
  - `/api/routes/event-bottlenecks` intentionally queries global lifecycle transitions without `hub_city`.
  - OTD color thresholds (`78` / `86`) are duplicated between `RoutesPage` table styling and `PostGISMap.getZoneColor`; keep both in sync if SLA targets change.
- **How to Run / Verify**: Visit `http://localhost:3410/routes` and confirm polygons, dashed corridors, delay chart, event table, and corridor SLA table all populate.

---

## frontend/src/app/vehicles/page.tsx

- **Path & Layer**: `frontend/src/app/vehicles/page.tsx` — Module C Dashboard (`/vehicles` — Vehicle Health & Predictive ML Intelligence).
- **Purpose**: Surfaces fuel spend, unplanned breakdown downtime, ML training run evaluation benchmarks (baseline vs model), the 30-day preventive maintenance risk watchlist, and Isolation Forest fuel anomalies.
- **Key Components / Exports / Sections / Resources**:
  - Default export `VehiclesAndMLPage`:
    - **4 Summary KPI Cards**: Total Fuel Expenditure + avg ₹/km, Unplanned Breakdowns + downtime hours + repair spend, HIGH Maintenance Risk vehicle count (30d), Flagged Fuel Anomalies count (up to 25 fetched).
    - **ML Evaluation Benchmark Cards**: Iterates over `runs` from `ml.model_runs`, displaying `model_name`, `model_version`, `algorithm`, train/holdout date windows, and side-by-side `baseline_metrics` vs `model_metrics` (`pr_auc`, `roc_auc`, `f1`).
    - **Monthly Unplanned Breakdowns & Downtime Hours Chart**: Recharts `BarChart` of `downtime_hrs` by `year_month`.
    - **30-Day Preventive Maintenance Risk Watchlist Table**: Top 15 vehicles (`registration_no`, `hub_city`, `vehicle_type`, `model_year`, `risk_probability` %, tier badge `HIGH`/`MEDIUM`/`LOW`, `days_since_service`, `km_since_service`, `recent_fuel_drop_pct`, `recommended_action`).
    - **Detected Fuel Consumption Anomalies Table**: Top 12 anomalies (`refuel_date`, `registration_no`, `hub_city`, `km_per_unit` vs `expected_km_per_unit`, `severity`, `explanation`).
- **Inputs / API Calls / Env Vars / Outputs**:
  - Reads `hubFilter` from `useAuth()`.
  - Parallel `apiFetch` calls:
    1. `GET /api/vehicles/health[?hub_city=...]`
    2. `GET /api/ml/runs`
    3. `GET /api/ml/maintenance-risk[?hub_city=...]`
    4. `GET /api/ml/fuel-anomalies?limit=25[&hub_city=...]`
- **Dependencies**: `react`, `lucide-react`, `recharts`, `@/context/AuthContext`, `@/lib/api`.
- **Invariants & Gotchas**:
  - Requires `python -m ml.score_and_persist` to have populated `ml.model_runs`, `ml.maintenance_risk`, and `ml.fuel_anomalies`; otherwise ML tables and benchmark cards render empty.
  - Displays up to 15 maintenance risk rows and 12 anomaly rows in the UI tables (even though 25 anomalies are fetched).
- **How to Run / Verify**: Visit `http://localhost:3410/vehicles` after running ML scoring and verify both benchmark cards (`maintenance_risk_hgb`, `fuel_anomaly_iforest`), downtime bar chart, and both ML tables render.

---

## frontend/src/app/financials/page.tsx

- **Path & Layer**: `frontend/src/app/financials/page.tsx` — Module D Dashboard (`/financials` — Financial & Unit Economics Analytics).
- **Purpose**: Displays RBAC-restricted INR revenue, cost per delivery vs cost per successful delivery, gross contribution margins, regional hub P&L, and the financial cost of failed and delayed deliveries.
- **Key Components / Exports / Sections / Resources**:
  - Default export `FinancialsPage`:
    - **RBAC Guard**: Checks `canViewFinancials` (`admin` or `ops_manager`); skips API call and renders a "Restricted Module (RBAC Enforced)" lock screen for `analyst` users.
    - **4 Financial KPI Cards**: Total Realized Revenue (18M, summed from `hub_pnl`), Latest Cost/Delivery (₹), Cost/Successful Delivery (₹), Total SLA & Failure Penalties (₹).
    - **Monthly Revenue vs. Gross Contribution Margin Chart**: Recharts `AreaChart` (`revenue_inr` vs `gross_margin_inr`).
    - **Regional Hub P&L & Unit Economics Table**: Per-hub revenue, fuel spend, maintenance spend, SLA penalties, cost/success, and contribution margin %.
    - **Financial Cost of Failed & Delayed Deliveries Table**: Breakdown by `outcome_category` (`deliveries`, `avg_delay_mins`, `direct_cost_inr`, `penalty_cost_inr`, `gross_margin_inr`).
- **Inputs / API Calls / Env Vars / Outputs**:
  - Reads `hubFilter` and `canViewFinancials` from `useAuth()`.
  - Calls `GET /api/financials/summary[?hub_city=...]` only when `canViewFinancials === true`.
- **Dependencies**: `react`, `lucide-react`, `recharts`, `@/context/AuthContext`, `@/lib/api`.
- **Invariants & Gotchas**:
  - Both client UI guard and FastAPI endpoint guard (`require_roles("admin", "ops_manager")`) enforce restriction — an `analyst` direct-calling the API still receives HTTP `403`.
  - `latest` KPI card reads the last element of `data.monthly_financials` (assumes ascending `year_month` ordering from the backend).
- **How to Run / Verify**: Visit `http://localhost:3410/financials` as `admin@fleetiq.in` (full P&L renders) and as `analyst@fleetiq.in` (lock banner renders, no `/api/financials/summary` network call fired).

---

## frontend/src/app/copilot/page.tsx

- **Path & Layer**: `frontend/src/app/copilot/page.tsx` — Module E Interface (`/copilot` — LangGraph Multi-Agent AI Copilot & Read-Only SQL Sandbox).
- **Purpose**: Provides a persistent multi-turn AI investigation workspace with live SSE parallel-agent execution traces, structured evidence/chart/recommendation cards, and a toggleable AST-validated read-only SQL sandbox.
- **Key Components / Exports / Sections / Resources**:
  - `STARTER_PROMPTS`: 4 curated executive logistics questions covering OTD drop, fuel/maintenance risk, Mumbai PostGIS delays, and failure costs.
  - `CopilotInner`:
    - **Sessions Sidebar**: "New Investigation" reset button, scrollable list of saved per-user threads (`GET /api/ai/sessions`), and Read-Only SQL Sandbox toggle button.
    - **Read-Only SQL Sandbox Drawer**: Editable SQL `<textarea>` preloaded with an `analytics.fact_deliveries` aggregation, executing via `POST /api/ai/sql` and showing row count, rewritten SQL (with `LIMIT 100`), JSON preview (first 8 rows), or guardrail block reason.
    - **Chat Thread & Structured Report Renderer**: Renders user prompts and assistant reports including `executive_summary`, `root_causes` bullet list, dynamic inline Recharts `BarChart` from `structured_payload.chart_spec` (`title`, `data`, `xKey`, `yKey`), numbered `recommendations`, and `grounding_note`.
    - **Live SSE Execution Trace Panel**: Streams real-time LangGraph events (`session`, `plan`, `agent_finding`, `done`) with spinner/completion indicators and latency/provider metadata.
    - Reads optional `?q=` query parameter from `useSearchParams()` (used by Module A's MoM OTD alert banner).
  - Default export `CopilotPage`: Wraps `CopilotInner` inside `<Suspense>` (required by Next.js 15 static build checks for `useSearchParams()`).
- **Inputs / API Calls / Env Vars / Outputs**:
  - Reads `hubFilter` from `useAuth()` and `q` from URL search params.
  - API calls: `GET /api/ai/sessions`, `GET /api/ai/sessions/{sid}/messages`, `POST /api/ai/investigate/stream` (via `streamInvestigationSSE`), `POST /api/ai/sql`.
- **Dependencies**: `react`, `next/navigation`, `lucide-react`, `recharts`, `@/context/AuthContext`, `@/lib/api`.
- **Invariants & Gotchas**:
  - `<Suspense>` wrapper around `CopilotInner` is mandatory in Next.js 15; removing it causes `next build` to fail on `useSearchParams()`.
  - SQL Sandbox executes against the `fleetiq_readonly` database role (`ops`/`analytics`/`ml` only, `SELECT`-only AST check, `LIMIT 100`, 5s timeout); `app.*` and DDL/DML queries are rejected with clear error messages.
  - `hubFilter` is passed as `hub_filter` in the SSE payload so the AI agents automatically scope SQL queries to the selected hub.
- **How to Run / Verify**: Open `http://localhost:3410/copilot`, click a starter prompt to watch the SSE parallel trace and synthesized report, then open the SQL sandbox and test both a valid `SELECT` and a blocked `DROP TABLE` / `SELECT * FROM app.users`.

---

## frontend/src/app/bi/page.tsx

- **Path & Layer**: `frontend/src/app/bi/page.tsx` — Module F Dashboard (`/bi` — Power BI Enterprise Reporting Layer).
- **Purpose**: Embeds a live Power BI Service report via `<iframe>` when `NEXT_PUBLIC_POWERBI_EMBED_URL` is configured, or displays a complete star-schema PostgreSQL connection & 4-page dashboard architecture guide when running locally.
- **Key Components / Exports / Sections / Resources**:
  - `EMBED_URL = process.env.NEXT_PUBLIC_POWERBI_EMBED_URL || ""`.
  - Default export `PowerBIPage`:
    - Embedded mode: Renders full-width 680px `<iframe>` pointing to `EMBED_URL`.
    - Local guide mode (default): Two-column card layout detailing PostgreSQL connection parameters (`localhost:55432` / `fleetiq`), all `analytics` dimension/fact tables (`dim_date`, `dim_zone`, `dim_vehicle`, `dim_driver`, `dim_route`, `dim_customer`, `fact_deliveries`, `fact_fuel`, `fact_maintenance`, `fact_daily_fleet_kpis`) + `ml.*` prediction tables, and the 4 flagship Power BI report pages with pointers to `bi/dax_measures.md` and `bi/powerbi_setup_guide.md`.
- **Inputs / API Calls / Env Vars / Outputs**:
  - Env var: `NEXT_PUBLIC_POWERBI_EMBED_URL` (optional build-time env var). No backend API calls required.
- **Dependencies**: `react`, `lucide-react`.
- **Invariants & Gotchas**:
  - Because `NEXT_PUBLIC_POWERBI_EMBED_URL` is evaluated at Next.js build time, setting it in `.env` requires restarting `next dev` or rebuilding the Docker image.
  - Connection port displayed for local Power BI Desktop must match the host PostgreSQL mapping (`localhost:55432`).
- **How to Run / Verify**: Visit `http://localhost:3410/bi` and verify the star-schema connection guide (or iframe if `NEXT_PUBLIC_POWERBI_EMBED_URL` is set) renders cleanly.

---

## frontend/src/app/admin/page.tsx

- **Path & Layer**: `frontend/src/app/admin/page.tsx` — Admin Control Plane & AI Governance (`/admin`).
- **Purpose**: Enables `admin` users to manage user RBAC roles, manually trigger PostgreSQL analytics star-schema refreshes and ML model re-scoring, and audit all LangGraph AI & SQL sandbox executions.
- **Key Components / Exports / Sections / Resources**:
  - Default export `AdminPage`:
    - **RBAC Guard**: Checks `isAdmin` from `useAuth()`; renders an "Admin Access Only" lock banner and skips admin API calls for non-admin users.
    - **Action Toolbar**: Two buttons (`Refresh Star Schema` -> `POST /api/admin/refresh-analytics`; `Re-Score ML Models` -> `POST /api/ml/rescore`) sharing a `busy` spinner state and status banner.
    - **Registered Users & RBAC Roles Table**: Lists users (`full_name`, `email`, `assigned_hub`) with an inline `<select>` (`admin` / `ops_manager` / `analyst`) calling `PATCH /api/admin/users/{userId}/role` with `{ role, is_active: true }`.
    - **Multi-Agent AI & SQL Sandbox Audit Logs Table**: Displays the 30 most recent audit rows (`user_email`, `prompt`, `agents_invoked`, `llm_provider`, `latency_ms`, `status` badge).
- **Inputs / API Calls / Env Vars / Outputs**:
  - Reads `isAdmin` from `useAuth()`.
  - API calls:
    - `GET /api/admin/users`
    - `GET /api/admin/audit-logs?limit=30`
    - `PATCH /api/admin/users/{userId}/role`
    - `POST /api/admin/refresh-analytics`
    - `POST /api/ml/rescore`
- **Dependencies**: `react`, `lucide-react`, `@/context/AuthContext`, `@/lib/api`.
- **Invariants & Gotchas**:
  - Both `/api/admin/*` and `/api/ml/rescore` enforce server-side RBAC; `admin` is strictly required for user/audit management.
  - `Re-Score ML Models` executes synchronous Scikit-learn scoring on the backend (`ml/score_and_persist.py`) and can take several seconds; the `busy` flag disables both action buttons during execution to prevent concurrent writes.
- **How to Run / Verify**: Log in as `admin@fleetiq.in`, navigate to `http://localhost:3410/admin`, inspect users & audit logs, and test clicking **Refresh Star Schema**.
