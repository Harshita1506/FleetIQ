"""Deterministic Real-Geo Hybrid Synthetic Data Generator for FleetIQ.

Generates 18 full months (2025-06-01 to 2026-11-30) of India multi-region fleet
operations across 6 metro hubs (Bengaluru, Mumbai, Delhi NCR, Hyderabad, Chennai, Pune)
in INR (₹) with metric units (km, liters/kWh).

Explicit provenance:
  - Geographic hub coordinates, zone polygons & route corridors: real_geo_india_v1
  - Operational entities, deliveries, fuel, maintenance & costs: synthetic_calibrated_v1
"""

from __future__ import annotations

import json
import math
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta, timezone
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

SEED = 42
START_DATE = date(2025, 6, 1)
END_DATE = date(2026, 11, 30)  # 18 complete calendar months (548 days)
IST = timezone(timedelta(hours=5, minutes=30))

GEO_FILE = Path(__file__).parent / "geo" / "india_hubs_zones.json"
DEFAULT_OUT_DIR = Path(__file__).parent / "generated_raw"


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def polygon_wkt(coords: list[list[float]]) -> str:
    pts = ", ".join(f"{lon:.6f} {lat:.6f}" for lon, lat in coords)
    return f"SRID=4326;POLYGON(({pts}))"


def point_wkt(lon: float, lat: float) -> str:
    return f"SRID=4326;POINT({lon:.6f} {lat:.6f})"


def linestring_wkt(coords: list[tuple[float, float]]) -> str:
    pts = ", ".join(f"{lon:.6f} {lat:.6f}" for lon, lat in coords)
    return f"SRID=4326;LINESTRING({pts})"


def sample_point_in_box(poly: list[list[float]], rng: np.random.Generator) -> tuple[float, float]:
    lons = [p[0] for p in poly]
    lats = [p[1] for p in poly]
    # Stay strictly inside polygon boundaries (10% inset) so PostGIS ST_Contains is 100% TRUE
    lon_min, lon_max = min(lons), max(lons)
    lat_min, lat_max = min(lats), max(lats)
    pad_lon = (lon_max - lon_min) * 0.12
    pad_lat = (lat_max - lat_min) * 0.12
    lon = float(rng.uniform(lon_min + pad_lon, lon_max - pad_lon))
    lat = float(rng.uniform(lat_min + pad_lat, lat_max - pad_lat))
    return round(lon, 6), round(lat, 6)


@dataclass
class GeneratedDataset:
    zones: pd.DataFrame
    locations: pd.DataFrame
    vehicles: pd.DataFrame
    drivers: pd.DataFrame
    customers: pd.DataFrame
    routes: pd.DataFrame
    route_stops: pd.DataFrame
    deliveries: pd.DataFrame
    delivery_events: pd.DataFrame
    fuel_records: pd.DataFrame
    maintenance_records: pd.DataFrame
    operating_costs: pd.DataFrame


def generate_all(seed: int = SEED) -> GeneratedDataset:
    rng = np.random.default_rng(seed)
    geo = json.loads(GEO_FILE.read_text(encoding="utf-8"))

    # ------------------------------------------------------------------
    # 1. ZONES (24 zones across 6 Indian metro hubs)
    # ------------------------------------------------------------------
    zone_rows: list[dict[str, Any]] = []
    zone_poly_map: dict[int, list[list[float]]] = {}
    zone_center_map: dict[int, tuple[float, float]] = {}
    hub_state_map: dict[str, str] = {}
    hub_prefix_map: dict[str, str] = {}
    hub_coords_map: dict[str, tuple[float, float]] = {}

    zid = 1
    for hub in geo["hubs"]:
        hc = hub["hub_city"]
        hub_state_map[hc] = hub["state"]
        hub_prefix_map[hc] = hub["reg_prefix"]
        hub_coords_map[hc] = (hub["hub_lon"], hub["hub_lat"])
        for z in hub["zones"]:
            zone_rows.append(
                {
                    "zone_id": zid,
                    "zone_code": z["zone_code"],
                    "zone_name": z["zone_name"],
                    "hub_city": hc,
                    "region": hub["region"],
                    "zone_type": z["zone_type"],
                    "base_congestion_idx": z["base_congestion_idx"],
                    "boundary_geom": polygon_wkt(z["polygon"]),
                    "centroid_geog": point_wkt(z["center"][0], z["center"][1]),
                    "data_source": "real_geo_india_v1",
                }
            )
            zone_poly_map[zid] = z["polygon"]
            zone_center_map[zid] = (z["center"][0], z["center"][1])
            zid += 1
    zones_df = pd.DataFrame(zone_rows)

    # ------------------------------------------------------------------
    # 2. LOCATIONS (6 main hubs + 24 zone warehouses + 96 customer sites + 12 service/fuel)
    # ------------------------------------------------------------------
    loc_rows: list[dict[str, Any]] = []
    lid = 1
    hub_main_loc: dict[str, int] = {}
    zone_wh_loc: dict[int, int] = {}
    zone_cust_locs: dict[int, list[int]] = {}

    pincodes = {
        "Bengaluru": "5600",
        "Mumbai": "4000",
        "Delhi NCR": "1100",
        "Hyderabad": "5000",
        "Chennai": "6000",
        "Pune": "4110",
    }

    for _, zrow in zones_df.iterrows():
        z_id = int(zrow["zone_id"])
        hc = str(zrow["hub_city"])
        st = hub_state_map[hc]
        poly = zone_poly_map[z_id]

        # First zone of each hub hosts the primary metro Hub
        if hc not in hub_main_loc:
            lon, lat = sample_point_in_box(poly, rng)
            loc_rows.append(
                {
                    "location_id": lid,
                    "location_code": f"HUB-{zrow['zone_code'][:3]}",
                    "location_name": f"FleetIQ {hc} Central Hub",
                    "location_type": "hub",
                    "zone_id": z_id,
                    "city": hc,
                    "state": st,
                    "pincode": f"{pincodes[hc]}01",
                    "latitude": lat,
                    "longitude": lon,
                    "geog": point_wkt(lon, lat),
                    "data_source": "real_geo_india_v1",
                }
            )
            hub_main_loc[hc] = lid
            lid += 1

        # Each zone gets a regional warehouse
        lon, lat = sample_point_in_box(poly, rng)
        loc_rows.append(
            {
                "location_id": lid,
                "location_code": f"WH-{zrow['zone_code']}",
                "location_name": f"{zrow['zone_name']} Fulfillment Center",
                "location_type": "warehouse",
                "zone_id": z_id,
                "city": hc,
                "state": st,
                "pincode": f"{pincodes[hc]}{10 + z_id:02d}",
                "latitude": lat,
                "longitude": lon,
                "geog": point_wkt(lon, lat),
                "data_source": "real_geo_india_v1",
            }
        )
        zone_wh_loc[z_id] = lid
        lid += 1

        # Each zone gets 4 customer drop sites
        zone_cust_locs[z_id] = []
        for idx in range(1, 5):
            lon, lat = sample_point_in_box(poly, rng)
            loc_rows.append(
                {
                    "location_id": lid,
                    "location_code": f"CUST-{zrow['zone_code']}-{idx:02d}",
                    "location_name": f"{zrow['zone_code']} Client Drop #{idx}",
                    "location_type": "customer_site",
                    "zone_id": z_id,
                    "city": hc,
                    "state": st,
                    "pincode": f"{pincodes[hc]}{20 + idx * 3:02d}",
                    "latitude": lat,
                    "longitude": lon,
                    "geog": point_wkt(lon, lat),
                    "data_source": "real_geo_india_v1",
                }
            )
            zone_cust_locs[z_id].append(lid)
            lid += 1

    locations_df = pd.DataFrame(loc_rows)
    loc_coord_map = {
        int(r["location_id"]): (float(r["longitude"]), float(r["latitude"]))
        for _, r in locations_df.iterrows()
    }

    # ------------------------------------------------------------------
    # 3. VEHICLES (80 vehicles across 6 hubs)
    # ------------------------------------------------------------------
    hub_vehicle_counts = {
        "Bengaluru": 16,
        "Mumbai": 16,
        "Delhi NCR": 16,
        "Hyderabad": 12,
        "Chennai": 10,
        "Pune": 10,
    }
    vehicle_specs = [
        ("cargo_van", "diesel", "Tata Ace Gold", 1200, 14.5, 680000),
        ("cargo_van", "cng", "Mahindra Supro CNG", 1100, 17.0, 740000),
        ("ev_van", "electric", "Tata Ace EV", 900, 4.2, 920000),  # km per kWh
        ("light_truck", "diesel", "Ashok Leyland Dost+", 2200, 11.8, 950000),
        ("medium_truck", "diesel", "Eicher Pro 2059XP", 5500, 8.2, 1650000),
        ("heavy_truck", "diesel", "BharatBenz 1617R", 11000, 5.4, 2850000),
    ]
    spec_probs = [0.22, 0.14, 0.12, 0.22, 0.18, 0.12]

    veh_rows: list[dict[str, Any]] = []
    vid = 1
    for hc, count in hub_vehicle_counts.items():
        hub_zids = zones_df.loc[zones_df["hub_city"] == hc, "zone_id"].tolist()
        pref = hub_prefix_map[hc]
        for i in range(count):
            # Deliberately seed 8 aging heavy/medium trucks in key hubs for realistic maintenance & Nov OTD story
            if hc in ("Mumbai", "Bengaluru", "Delhi NCR") and i < 3 and vid <= 60:
                vtype, ftype, model, cap, rated, pcost = vehicle_specs[5 if i == 0 else 4]
                model_year = int(rng.choice([2018, 2019]))
                init_odo = float(rng.uniform(135000, 185000))
            else:
                sp_idx = int(rng.choice(len(vehicle_specs), p=spec_probs))
                vtype, ftype, model, cap, rated, pcost = vehicle_specs[sp_idx]
                model_year = int(rng.choice([2019, 2020, 2021, 2022, 2023, 2024, 2025], p=[0.08, 0.10, 0.14, 0.18, 0.22, 0.18, 0.10]))
                age_yrs = max(1, 2025 - model_year)
                init_odo = float(age_yrs * rng.uniform(22000, 34000))

            series_letters = chr(65 + (vid % 20)) + chr(65 + ((vid * 7) % 20))
            reg_no = f"{pref}{series_letters}{1000 + vid * 37 % 8999}"
            veh_rows.append(
                {
                    "vehicle_id": vid,
                    "registration_no": reg_no,
                    "hub_city": hc,
                    "home_zone_id": int(hub_zids[i % len(hub_zids)]),
                    "vehicle_type": vtype,
                    "fuel_type": ftype,
                    "make_model": model,
                    "model_year": model_year,
                    "payload_capacity_kg": cap,
                    "rated_km_per_unit": rated,
                    "odometer_km": round(init_odo, 2),
                    "purchase_cost_inr": pcost,
                    "status": "active",
                    "commissioned_date": date(model_year, int(rng.integers(1, 13)), int(rng.integers(1, 28))),
                    "data_source": "synthetic_calibrated_v1",
                }
            )
            vid += 1
    vehicles_df = pd.DataFrame(veh_rows)

    # ------------------------------------------------------------------
    # 4. DRIVERS (120 drivers across 6 hubs)
    # ------------------------------------------------------------------
    first_names = [
        "Rajesh", "Suresh", "Vikram", "Amit", "Deepak", "Manoj", "Karthik", "Arjun",
        "Prakash", "Ramesh", "Sanjay", "Nitin", "Anil", "Venkat", "Harish", "Ganesh",
        "Naveen", "Rohan", "Pavan", "Sandeep", "Mahesh", "Kiran", "Vinod", "Ashok",
    ]
    last_names = [
        "Sharma", "Patel", "Reddy", "Nair", "Kumar", "Deshmukh", "Rao", "Iyer",
        "Verma", "Joshi", "Yadav", "Kulkarni", "Gowda", "Pillai", "Chauhan", "Das",
    ]
    hub_driver_counts = {
        "Bengaluru": 24,
        "Mumbai": 24,
        "Delhi NCR": 24,
        "Hyderabad": 18,
        "Chennai": 15,
        "Pune": 15,
    }
    driver_rows: list[dict[str, Any]] = []
    did = 1
    for hc, count in hub_driver_counts.items():
        hub_zids = zones_df.loc[zones_df["hub_city"] == hc, "zone_id"].tolist()
        for i in range(count):
            exp = round(float(rng.uniform(1.0, 14.0)), 1)
            lic = "HMV" if exp >= 5.0 and rng.random() < 0.55 else ("EV_CERT" if rng.random() < 0.2 else "LMV")
            rating = round(float(np.clip(rng.normal(4.25, 0.42), 2.6, 5.0)), 2)
            salary = round(float(22000 + exp * 1350 + (4500 if lic == "HMV" else 0)), 2)
            hire_dt = START_DATE - timedelta(days=int(exp * 220 + rng.integers(30, 180)))
            driver_rows.append(
                {
                    "driver_id": did,
                    "employee_code": f"DRV-{did:04d}",
                    "full_name": f"{first_names[(did * 3) % len(first_names)]} {last_names[(did * 5 + i) % len(last_names)]}",
                    "hub_city": hc,
                    "home_zone_id": int(hub_zids[i % len(hub_zids)]),
                    "license_tier": lic,
                    "experience_years": exp,
                    "hire_date": hire_dt,
                    "monthly_salary_inr": salary,
                    "safety_rating": rating,
                    "status": "active",
                    "data_source": "synthetic_calibrated_v1",
                }
            )
            did += 1
    drivers_df = pd.DataFrame(driver_rows)

    # ------------------------------------------------------------------
    # 5. CUSTOMERS (96 customer accounts linked to customer drop locations)
    # ------------------------------------------------------------------
    industries = ["ecommerce", "pharma", "fmcg", "automotive", "electronics", "industrial"]
    company_prefixes = [
        "Deccan", "Sahyadri", "Indus", "Vanguard", "Bharat", "Kaveri", "Zenith", "Apex",
        "Narmada", "Coromandel", "Pinnacle", "Trident", "Meridian", "Surya", "Nova", "Prime",
    ]
    company_suffixes = {
        "ecommerce": "Commerce Pvt Ltd",
        "pharma": "Pharma Labs",
        "fmcg": "Consumer Goods",
        "automotive": "Auto Components",
        "electronics": "Tech Systems",
        "industrial": "Industrial Supply",
    }
    cust_rows: list[dict[str, Any]] = []
    cid = 1
    for z_id, clocs in zone_cust_locs.items():
        for cloc in clocs:
            ind = industries[(cid - 1) % len(industries)]
            tier = str(rng.choice(["enterprise", "mid_market", "smb"], p=[0.25, 0.45, 0.30]))
            sla = 4.0 if tier == "enterprise" else (6.0 if tier == "mid_market" else 8.0)
            cust_rows.append(
                {
                    "customer_id": cid,
                    "customer_code": f"ACC-{cid:04d}",
                    "company_name": f"{company_prefixes[(cid * 3) % len(company_prefixes)]} {company_suffixes[ind]} #{cid}",
                    "industry_segment": ind,
                    "account_tier": tier,
                    "sla_window_hours": sla,
                    "primary_location_id": cloc,
                    "contract_start_date": START_DATE - timedelta(days=int(rng.integers(30, 500))),
                    "is_active": True,
                    "data_source": "synthetic_calibrated_v1",
                }
            )
            cid += 1
    customers_df = pd.DataFrame(cust_rows)

    # ------------------------------------------------------------------
    # 6. ROUTES & 7. ROUTE STOPS (36 routes across 6 hubs — 6 routes/hub)
    # ------------------------------------------------------------------
    route_rows: list[dict[str, Any]] = []
    stop_rows: list[dict[str, Any]] = []
    rid = 1
    rsid = 1
    for hc in hub_vehicle_counts.keys():
        origin_id = hub_main_loc[hc]
        orig_lon, orig_lat = loc_coord_map[origin_id]
        hub_zones = zones_df.loc[zones_df["hub_city"] == hc]
        for _, zrow in hub_zones.iterrows():
            z_id = int(zrow["zone_id"])
            wh_id = zone_wh_loc[z_id]
            clocs = zone_cust_locs[z_id]
            # Create 1 primary route per zone + 1 express/linehaul on suburban/industrial
            variants = [("last_mile", clocs[:3])]
            if zrow["zone_type"] in ("suburban", "industrial"):
                variants.append(("express_corridor" if zrow["zone_type"] == "suburban" else "industrial_linehaul", [wh_id, clocs[2], clocs[3]]))

            for v_idx, (rcat, stop_loc_ids) in enumerate(variants, start=1):
                coords = [(orig_lon, orig_lat)]
                total_dist = 0.0
                prev_lon, prev_lat = orig_lon, orig_lat
                offset_mins = 0
                seq = 1
                for sloc in stop_loc_ids:
                    slon, slat = loc_coord_map[sloc]
                    leg_km = max(3.5, haversine_km(prev_lat, prev_lon, slat, slon) * 1.28)
                    total_dist += leg_km
                    coords.append((slon, slat))
                    offset_mins += int(round((leg_km / 28.0) * 60))
                    stop_rows.append(
                        {
                            "route_stop_id": rsid,
                            "route_id": rid,
                            "stop_sequence": seq,
                            "location_id": sloc,
                            "planned_offset_mins": offset_mins,
                            "planned_dwell_mins": 12 if rcat == "last_mile" else 18,
                        }
                    )
                    rsid += 1
                    seq += 1
                    prev_lon, prev_lat = slon, slat

                # Ensure realistic minimum urban route length (18–65 km)
                planned_km = round(max(18.0, total_dist), 2)
                avg_speed_kmph = 24.0 if zrow["zone_type"] == "urban_core" else (30.0 if zrow["zone_type"] == "suburban" else 36.0)
                planned_mins = int(round((planned_km / avg_speed_kmph) * 60 + len(stop_loc_ids) * 14))
                toll_inr = round(float(0.0 if rcat == "last_mile" else rng.choice([65.0, 95.0, 140.0, 185.0])), 2)

                route_rows.append(
                    {
                        "route_id": rid,
                        "route_code": f"RT-{zrow['zone_code']}-{v_idx:02d}",
                        "route_name": f"{hc} Hub -> {zrow['zone_name']} ({rcat.replace('_', ' ').title()})",
                        "hub_city": hc,
                        "origin_location_id": origin_id,
                        "destination_zone_id": z_id,
                        "route_category": rcat,
                        "planned_distance_km": planned_km,
                        "planned_duration_mins": planned_mins,
                        "toll_cost_inr": toll_inr,
                        "path_geom": linestring_wkt(coords),
                        "data_source": "real_geo_india_v1",
                    }
                )
                rid += 1

    routes_df = pd.DataFrame(route_rows)
    route_stops_df = pd.DataFrame(stop_rows)

    # ------------------------------------------------------------------
    # 8, 9, 10, 11. CHRONOLOGICAL SIMULATION: DELIVERIES, EVENTS, FUEL & MAINTENANCE
    # ------------------------------------------------------------------
    # Track per-vehicle dynamic mechanical & odometer state forward in time (ZERO ML leakage)
    veh_state: dict[int, dict[str, Any]] = {}
    pilferage_vehicles = set(vehicles_df.iloc[::16]["vehicle_id"].tolist())  # 5 vehicles with periodic fuel pilferage
    degrading_candidates = set(vehicles_df.loc[vehicles_df["model_year"] <= 2019, "vehicle_id"].tolist())

    for _, v in vehicles_df.iterrows():
        v_id = int(v["vehicle_id"])
        veh_state[v_id] = {
            "odometer": float(v["odometer_km"]),
            "km_since_service": float(rng.uniform(1000, 9000)),
            "last_service_date": START_DATE - timedelta(days=int(rng.integers(5, 55))),
            "km_since_refuel": float(rng.uniform(40, 180)),
            "degradation_factor": 0.0,  # 0.0 = healthy, rises to 0.15-0.30 before engine breakdown
            "downtime_until": START_DATE - timedelta(days=1),
            "minor_alerts_60d": [],
            "hub_city": str(v["hub_city"]),
            "home_zone_id": int(v["home_zone_id"]),
            "fuel_type": str(v["fuel_type"]),
            "rated_km_per_unit": float(v["rated_km_per_unit"]),
            "model_year": int(v["model_year"]),
            "vehicle_type": str(v["vehicle_type"]),
            "payload_cap": int(v["payload_capacity_kg"]),
        }

    # Pre-group lookups by hub
    hub_routes = {hc: routes_df.loc[routes_df["hub_city"] == hc].to_dict("records") for hc in hub_vehicle_counts}
    hub_drivers = {hc: drivers_df.loc[drivers_df["hub_city"] == hc].to_dict("records") for hc in hub_vehicle_counts}
    hub_vehicles = {hc: vehicles_df.loc[vehicles_df["hub_city"] == hc, "vehicle_id"].tolist() for hc in hub_vehicle_counts}
    zone_lookup = zones_df.set_index("zone_id").to_dict("index")
    zone_customers: dict[int, list[dict[str, Any]]] = {}
    for _, c in customers_df.iterrows():
        cloc_row = locations_df.loc[locations_df["location_id"] == c["primary_location_id"]].iloc[0]
        z_id = int(cloc_row["zone_id"])
        zone_customers.setdefault(z_id, []).append(c.to_dict())

    # Hub daily delivery target -> ~92 deliveries/day across 6 hubs * 548 days ≈ 50,400 deliveries
    hub_daily_base = {
        "Bengaluru": 18,
        "Mumbai": 19,
        "Delhi NCR": 19,
        "Hyderabad": 13,
        "Chennai": 11,
        "Pune": 11,
    }
    fuel_unit_prices = {"diesel": 91.5, "cng": 78.0, "electric": 11.5}
    service_centers = {
        "Bengaluru": "Peenya Fleet Care Center",
        "Mumbai": "Bhiwandi Heavy Commercial Workshop",
        "Delhi NCR": "Okhla Commercial Auto Works",
        "Hyderabad": "Medchal Fleet Service Hub",
        "Chennai": "Sriperumbudur Commercial Garage",
        "Pune": "Chakan Fleet Maintenance Depot",
    }

    # Hot-spot disrupted zones in Nov 2026 (Flagship Case Study Scenario)
    nov_disrupted_zones = {"BOM-SUB", "BOM-CORE", "MAA-IND", "MAA-SUB", "BLR-EAST"}

    delivery_rows: list[dict[str, Any]] = []
    event_rows: list[dict[str, Any]] = []
    fuel_rows: list[dict[str, Any]] = []
    maint_rows: list[dict[str, Any]] = []

    del_id = 1
    evt_id = 1
    fuel_id = 1
    maint_id = 1

    all_days = [START_DATE + timedelta(days=i) for i in range((END_DATE - START_DATE).days + 1)]

    for cur_date in all_days:
        month = cur_date.month
        is_nov_2026 = (cur_date.year == 2026 and cur_date.month == 11)
        is_monsoon = month in (6, 7, 8, 9)
        is_festive = month in (10, 11)
        is_weekend = cur_date.weekday() >= 5
        vol_mult = (0.82 if is_weekend else 1.04) * (1.14 if is_festive else (0.96 if is_monsoon else 1.0))

        # --- Step A: Update daily mechanical degradation & maintenance triggers ---
        for v_id, st in veh_state.items():
            if cur_date <= st["downtime_until"]:
                continue

            age_yrs = max(1, 2026 - st["model_year"])
            days_since = (cur_date - st["last_service_date"]).days
            km_since = st["km_since_service"]

            # Gradual mechanical wear & fuel-injector degradation (causal precursor to failure)
            if v_id in degrading_candidates or km_since > 9500 or days_since > 65:
                wear_step = 0.0022 * (1.6 if age_yrs >= 6 else 1.0) * (1.5 if km_since > 11000 else 1.0)
                if is_nov_2026 and v_id in degrading_candidates:
                    wear_step *= 2.1
                st["degradation_factor"] = min(0.32, st["degradation_factor"] + float(rng.uniform(0.0, wear_step)))

            # Scheduled preventive maintenance (regular service around 10,000-14,000 km or 80 days)
            if (km_since >= 11500 or days_since >= 82) and rng.random() < 0.085 and not (is_nov_2026 and v_id in degrading_candidates):
                downtime_h = round(float(rng.uniform(4.0, 10.0)), 2)
                cost = round(float(rng.uniform(6500, 16500) * (1.3 if st["vehicle_type"] == "heavy_truck" else 1.0)), 2)
                maint_rows.append(
                    {
                        "maintenance_id": maint_id,
                        "vehicle_id": v_id,
                        "service_date": cur_date,
                        "completed_date": cur_date + timedelta(days=1),
                        "maintenance_type": "preventive",
                        "issue_category": "scheduled_service",
                        "severity": "low",
                        "odometer_at_service_km": round(st["odometer"], 2),
                        "downtime_hours": downtime_h,
                        "repair_cost_inr": cost,
                        "service_center_name": service_centers[st["hub_city"]],
                        "notes": "Routine scheduled preventive service and multi-point inspection.",
                        "data_source": "synthetic_calibrated_v1",
                    }
                )
                maint_id += 1
                st["km_since_service"] = 0.0
                st["last_service_date"] = cur_date
                st["degradation_factor"] = max(0.0, st["degradation_factor"] * 0.2)
                st["downtime_until"] = cur_date
                continue

            # Unplanned breakdown hazard — cleanly causal from age, km_since, days_since, fuel degradation
            logit = (
                -7.25
                + 0.34 * max(0, age_yrs - 3)
                + 0.24 * (km_since / 2500.0)
                + 0.022 * max(0, days_since - 40)
                + 7.8 * st["degradation_factor"]
                + (0.75 if (is_nov_2026 and v_id in degrading_candidates) else 0.0)
            )
            fail_prob = 1.0 / (1.0 + math.exp(-logit))
            if rng.random() < fail_prob:
                is_critical = st["degradation_factor"] > 0.16 or km_since > 14000 or rng.random() < 0.35
                sev = "critical" if is_critical else "high"
                issue = (
                    "engine_fuel_system"
                    if st["degradation_factor"] > 0.12
                    else str(rng.choice(["brake_suspension", "transmission", "electrical_battery", "cooling_system"]))
                )
                downtime_h = round(float(rng.uniform(24.0, 72.0) if is_critical else rng.uniform(12.0, 30.0)), 2)
                down_days = max(1, int(math.ceil(downtime_h / 24.0)))
                cost = round(float(rng.uniform(24000, 78000) if is_critical else rng.uniform(11000, 29000)), 2)
                maint_rows.append(
                    {
                        "maintenance_id": maint_id,
                        "vehicle_id": v_id,
                        "service_date": cur_date,
                        "completed_date": cur_date + timedelta(days=down_days),
                        "maintenance_type": "unplanned_repair",
                        "issue_category": issue,
                        "severity": sev,
                        "odometer_at_service_km": round(st["odometer"], 2),
                        "downtime_hours": downtime_h,
                        "repair_cost_inr": cost,
                        "service_center_name": service_centers[st["hub_city"]],
                        "notes": f"Unplanned {issue.replace('_', ' ')} failure after {int(km_since)} km since last service.",
                        "data_source": "synthetic_calibrated_v1",
                    }
                )
                maint_id += 1
                st["km_since_service"] = 0.0
                st["last_service_date"] = cur_date + timedelta(days=down_days)
                st["degradation_factor"] = 0.0
                st["downtime_until"] = cur_date + timedelta(days=down_days)

        # --- Step B: Generate daily deliveries per hub ---
        for hc, base_n in hub_daily_base.items():
            n_del = max(4, int(rng.poisson(base_n * vol_mult)))
            avail_vehs = [v for v in hub_vehicles[hc] if cur_date > veh_state[v]["downtime_until"]]
            if not avail_vehs:
                avail_vehs = hub_vehicles[hc][:2]
            h_routes = hub_routes[hc]
            h_drivers = hub_drivers[hc]

            for _ in range(n_del):
                route = h_routes[int(rng.integers(0, len(h_routes)))]
                z_id = int(route["destination_zone_id"])
                z_info = zone_lookup[z_id]
                z_code = str(z_info["zone_code"])
                v_id = int(avail_vehs[int(rng.integers(0, len(avail_vehs)))])
                vst = veh_state[v_id]
                drv = h_drivers[int(rng.integers(0, len(h_drivers)))]
                d_id = int(drv["driver_id"])
                custs = zone_customers[z_id]
                cust = custs[int(rng.integers(0, len(custs)))]

                # Weather regime
                if is_nov_2026 and z_code in nov_disrupted_zones and rng.random() < 0.55:
                    weather = "heavy_monsoon"
                elif is_monsoon and hc in ("Mumbai", "Bengaluru", "Pune", "Chennai") and rng.random() < 0.35:
                    weather = str(rng.choice(["rain", "heavy_monsoon"], p=[0.65, 0.35]))
                elif month in (4, 5) and hc in ("Delhi NCR", "Hyderabad") and rng.random() < 0.25:
                    weather = "heatwave"
                elif month in (12, 1) and hc == "Delhi NCR" and rng.random() < 0.30:
                    weather = "fog"
                else:
                    weather = "clear"

                # Planned vs actual distance & delay physics
                planned_km = float(route["planned_distance_km"])
                planned_mins = int(route["planned_duration_mins"])
                cong = float(z_info["base_congestion_idx"])
                nov_shock = 1.0
                if is_nov_2026 and z_code in nov_disrupted_zones:
                    nov_shock = 1.38
                elif is_nov_2026 and v_id in degrading_candidates:
                    nov_shock = 1.24

                weather_mult = {"clear": 1.0, "rain": 1.12, "heavy_monsoon": 1.32, "heatwave": 1.04, "fog": 1.18}[weather]
                driver_skill = max(0.88, 1.12 - (float(drv["safety_rating"]) - 3.0) * 0.11)
                detour_mult = float(np.clip(rng.normal(1.04 * (1.08 if nov_shock > 1.25 else 1.0), 0.06), 0.94, 1.48))
                actual_km = round(planned_km * detour_mult, 2)

                # Determine delay probability & magnitude
                delay_base_prob = 0.06 + (cong - 1.2) * 0.06 + (0.14 if weather == "heavy_monsoon" else (0.06 if weather in ("rain", "fog") else 0.0))
                if vst["degradation_factor"] > 0.12:
                    delay_base_prob += 0.18
                if is_nov_2026 and z_code in nov_disrupted_zones:
                    delay_base_prob += 0.28
                elif is_nov_2026 and hc in ("Mumbai", "Bengaluru", "Chennai"):
                    delay_base_prob += 0.09
                delay_base_prob = float(np.clip(delay_base_prob * driver_skill, 0.03, 0.72))

                is_delayed = rng.random() < delay_base_prob
                if is_delayed:
                    delay_mins = round(float(rng.gamma(shape=2.4, scale=18.0 * nov_shock * (1.15 if weather == "heavy_monsoon" else 1.0))), 2)
                    delay_mins = max(16.0, min(260.0, delay_mins))
                    if vst["degradation_factor"] > 0.14 and rng.random() < 0.45:
                        delay_reason = "vehicle_breakdown"
                    elif weather == "heavy_monsoon" and rng.random() < 0.55:
                        delay_reason = "monsoon_weather"
                    elif detour_mult > 1.14 and rng.random() < 0.45:
                        delay_reason = "route_detour"
                    else:
                        delay_reason = str(rng.choice(["traffic_congestion", "hub_bottleneck", "customer_unavailable"], p=[0.55, 0.25, 0.20]))
                else:
                    delay_mins = round(float(max(0.0, rng.normal(2.5, 4.0))), 2)
                    if delay_mins > 14.0:
                        delay_mins = 12.0
                    delay_reason = None

                # Failure & Pending status
                fail_prob = 0.022 + (0.045 if is_delayed else 0.0) + (0.055 if (is_nov_2026 and z_code in nov_disrupted_zones) else 0.0)
                if cur_date == END_DATE and rng.random() < 0.18:
                    status = "pending"
                    is_on_time = None
                    failure_reason = None
                elif rng.random() < fail_prob:
                    status = "failed"
                    is_on_time = False
                    if delay_reason == "vehicle_breakdown":
                        failure_reason = "vehicle_breakdown"
                    elif weather == "heavy_monsoon":
                        failure_reason = "severe_weather"
                    else:
                        failure_reason = str(rng.choice(["customer_unavailable", "address_issue", "damaged_goods"], p=[0.58, 0.28, 0.14]))
                else:
                    status = "completed"
                    is_on_time = delay_mins <= 15.0
                    failure_reason = None

                dispatch_hour = int(rng.integers(6, 17))
                dispatch_min = int(rng.integers(0, 60))
                dispatched_at = datetime.combine(cur_date, time(dispatch_hour, dispatch_min), tzinfo=IST)
                promised_at = dispatched_at + timedelta(minutes=planned_mins + 15)
                actual_dur = max(20, int(round(planned_mins * weather_mult * (0.95 + (detour_mult - 1.0) * 0.7) + delay_mins)))
                actual_at = None if status == "pending" else (dispatched_at + timedelta(minutes=actual_dur))

                # Economics in INR (₹)
                weight_kg = round(float(rng.uniform(45.0, min(2800.0, vst["payload_cap"] * 0.72))), 2)
                rev_inr = round(float(320.0 + planned_km * 24.5 + weight_kg * 0.85 + (250.0 if cust["account_tier"] == "enterprise" else 0.0)), 2)
                fuel_est_cost = (actual_km / max(2.5, vst["rated_km_per_unit"])) * fuel_unit_prices[vst["fuel_type"]]
                direct_cost = round(float(145.0 + fuel_est_cost + float(route["toll_cost_inr"]) + actual_dur * 1.45), 2)
                penalty = 0.0
                if status == "failed":
                    penalty = round(float(rev_inr * 0.45 + 350.0), 2)
                elif is_on_time is False and cust["account_tier"] in ("enterprise", "mid_market"):
                    penalty = round(float(min(rev_inr * 0.25, delay_mins * 4.5)), 2)

                dest_loc_id = int(cust["primary_location_id"])
                delivery_rows.append(
                    {
                        "delivery_id": del_id,
                        "tracking_no": f"FIQ-{cur_date.strftime('%y%m%d')}-{del_id:06d}",
                        "customer_id": int(cust["customer_id"]),
                        "route_id": int(route["route_id"]),
                        "vehicle_id": v_id,
                        "driver_id": d_id,
                        "origin_location_id": int(route["origin_location_id"]),
                        "destination_location_id": dest_loc_id,
                        "destination_zone_id": z_id,
                        "order_date": cur_date,
                        "dispatched_at": dispatched_at,
                        "promised_delivery_at": promised_at,
                        "actual_delivery_at": actual_at,
                        "status": status,
                        "is_on_time": is_on_time,
                        "delay_minutes": delay_mins,
                        "planned_distance_km": planned_km,
                        "actual_distance_km": None if status == "pending" else actual_km,
                        "planned_duration_mins": planned_mins,
                        "actual_duration_mins": None if status == "pending" else actual_dur,
                        "cargo_weight_kg": weight_kg,
                        "revenue_inr": rev_inr if status != "failed" else round(rev_inr * 0.15, 2),
                        "direct_cost_inr": direct_cost,
                        "penalty_cost_inr": penalty,
                        "delay_reason": delay_reason,
                        "failure_reason": failure_reason,
                        "weather_condition": weather,
                        "data_source": "synthetic_calibrated_v1",
                    }
                )

                # Lifecycle events (3 to 4 events per delivery -> ~165k events)
                orig_lon, orig_lat = loc_coord_map[int(route["origin_location_id"])]
                dst_lon, dst_lat = loc_coord_map[dest_loc_id]
                mid_lon, mid_lat = (orig_lon + dst_lon) / 2.0, (orig_lat + dst_lat) / 2.0

                event_rows.append(
                    {
                        "event_id": evt_id,
                        "delivery_id": del_id,
                        "event_type": "dispatched",
                        "event_timestamp": dispatched_at,
                        "event_geog": point_wkt(orig_lon, orig_lat),
                        "delay_delta_mins": 0.0,
                        "notes": None,
                        "data_source": "synthetic_calibrated_v1",
                    }
                )
                evt_id += 1

                mid_ts = dispatched_at + timedelta(minutes=max(10, int(actual_dur * 0.45)))
                mid_type = (
                    "breakdown_alert"
                    if delay_reason == "vehicle_breakdown"
                    else ("traffic_hold" if is_delayed else "in_transit")
                )
                event_rows.append(
                    {
                        "event_id": evt_id,
                        "delivery_id": del_id,
                        "event_type": mid_type,
                        "event_timestamp": mid_ts,
                        "event_geog": point_wkt(mid_lon, mid_lat),
                        "delay_delta_mins": round(delay_mins * 0.7, 2) if is_delayed else 0.0,
                        "notes": delay_reason,
                        "data_source": "synthetic_calibrated_v1",
                    }
                )
                evt_id += 1

                if status != "pending" and actual_at is not None:
                    event_rows.append(
                        {
                            "event_id": evt_id,
                            "delivery_id": del_id,
                            "event_type": "delivered" if status == "completed" else "failed",
                            "event_timestamp": actual_at,
                            "event_geog": point_wkt(dst_lon, dst_lat),
                            "delay_delta_mins": round(delay_mins * 0.3, 2) if is_delayed else 0.0,
                            "notes": failure_reason,
                            "data_source": "synthetic_calibrated_v1",
                        }
                    )
                    evt_id += 1

                # Advance vehicle odometer & trigger refueling every ~150-240 km (target ~15k fuel records)
                trip_km = actual_km if status != "pending" else planned_km * 0.5
                vst["odometer"] += trip_km
                vst["km_since_service"] += trip_km
                vst["km_since_refuel"] += trip_km

                refuel_threshold = 125.0 if vst["fuel_type"] == "electric" else 175.0
                if vst["km_since_refuel"] >= refuel_threshold:
                    dist_seg = round(vst["km_since_refuel"], 2)
                    # Normal efficiency affected by congestion, vehicle age & engine degradation
                    expected_eff = vst["rated_km_per_unit"] * (1.0 - vst["degradation_factor"]) * float(np.clip(rng.normal(0.96, 0.045), 0.84, 1.08))
                    is_anom = False
                    anom_pattern = None

                    # Inject clean, realistic anomalies (~3.2% overall)
                    if v_id in pilferage_vehicles and rng.random() < 0.18:
                        # Sudden fuel theft / pilferage spike (excess liters billed for km driven)
                        actual_eff = expected_eff * float(rng.uniform(0.48, 0.65))
                        is_anom = True
                        anom_pattern = "fuel_pilferage"
                    elif vst["degradation_factor"] >= 0.17:
                        # Sustained engine/injector degradation anomaly
                        actual_eff = expected_eff * float(rng.uniform(0.74, 0.86))
                        is_anom = True
                        anom_pattern = "engine_degradation"
                    elif rng.random() < 0.008:
                        # Isolated sensor / unauthorized siphon event
                        actual_eff = expected_eff * float(rng.uniform(0.50, 0.64))
                        is_anom = True
                        anom_pattern = "fuel_pilferage"
                    else:
                        actual_eff = expected_eff

                    fuel_units = round(max(2.0, dist_seg / max(1.2, actual_eff)), 2)
                    unit_px = round(fuel_unit_prices[vst["fuel_type"]] * float(rng.uniform(0.97, 1.05)), 2)
                    tot_cost = round(fuel_units * unit_px, 2)

                    fuel_rows.append(
                        {
                            "fuel_record_id": fuel_id,
                            "vehicle_id": v_id,
                            "driver_id": d_id,
                            "zone_id": z_id,
                            "refuel_timestamp": dispatched_at + timedelta(minutes=int(rng.integers(15, 180))),
                            "refuel_date": cur_date,
                            "odometer_km": round(vst["odometer"], 2),
                            "distance_since_last_km": dist_seg,
                            "fuel_units": fuel_units,
                            "unit_price_inr": unit_px,
                            "total_cost_inr": tot_cost,
                            "is_injected_anomaly": is_anom,
                            "anomaly_pattern": anom_pattern,
                            "data_source": "synthetic_calibrated_v1",
                        }
                    )
                    fuel_id += 1
                    vst["km_since_refuel"] = 0.0

                del_id += 1

    # Sync final odometers back to vehicles_df
    for idx, row in vehicles_df.iterrows():
        v_id = int(row["vehicle_id"])
        vehicles_df.at[idx, "odometer_km"] = round(veh_state[v_id]["odometer"], 2)

    deliveries_df = pd.DataFrame(delivery_rows)
    events_df = pd.DataFrame(event_rows)
    fuel_df = pd.DataFrame(fuel_rows)
    maint_df = pd.DataFrame(maint_rows)

    # ------------------------------------------------------------------
    # 12. OPERATING COSTS (Monthly hub & vehicle fixed/indirect costs in INR)
    # ------------------------------------------------------------------
    cost_rows: list[dict[str, Any]] = []
    oc_id = 1
    months = pd.date_range(START_DATE, END_DATE, freq="MS").date

    # Aggregate monthly penalties by hub from deliveries
    del_pen = (
        deliveries_df.merge(zones_df[["zone_id", "hub_city"]], left_on="destination_zone_id", right_on="zone_id")
        .assign(cost_month=lambda d: pd.to_datetime(d["order_date"]).dt.to_period("M").dt.to_timestamp().dt.date)
        .groupby(["cost_month", "hub_city"], as_index=False)["penalty_cost_inr"]
        .sum()
    )
    pen_map = {(r["cost_month"], r["hub_city"]): float(r["penalty_cost_inr"]) for _, r in del_pen.iterrows()}

    for m_date in months:
        for hc in hub_vehicle_counts.keys():
            hub_z_first = int(zones_df.loc[zones_df["hub_city"] == hc, "zone_id"].iloc[0])
            wages = float(drivers_df.loc[drivers_df["hub_city"] == hc, "monthly_salary_inr"].sum())
            hub_v_df = vehicles_df.loc[vehicles_df["hub_city"] == hc]
            lease = float((hub_v_df["purchase_cost_inr"] * 0.018).sum())
            insurance = float(len(hub_v_df) * 6200.0)
            overhead = float(rng.uniform(280000, 420000) * (1.25 if hc in ("Mumbai", "Delhi NCR", "Bengaluru") else 0.9))
            penalties = pen_map.get((m_date, hc), 0.0)

            for cat, amt in [
                ("driver_wages", wages),
                ("vehicle_lease_depreciation", lease),
                ("insurance_permits", insurance),
                ("hub_warehouse_overhead", overhead),
                ("sla_penalties", penalties),
            ]:
                cost_rows.append(
                    {
                        "cost_id": oc_id,
                        "cost_month": m_date,
                        "hub_city": hc,
                        "zone_id": hub_z_first,
                        "vehicle_id": None,
                        "cost_category": cat,
                        "amount_inr": round(amt, 2),
                        "notes": f"Monthly {cat.replace('_', ' ')} allocation for {hc}.",
                        "data_source": "synthetic_calibrated_v1",
                    }
                )
                oc_id += 1

    operating_costs_df = pd.DataFrame(cost_rows)

    return GeneratedDataset(
        zones=zones_df,
        locations=locations_df,
        vehicles=vehicles_df,
        drivers=drivers_df,
        customers=customers_df,
        routes=routes_df,
        route_stops=route_stops_df,
        deliveries=deliveries_df,
        delivery_events=events_df,
        fuel_records=fuel_df,
        maintenance_records=maint_df,
        operating_costs=operating_costs_df,
    )


def save_csv_snapshot(ds: GeneratedDataset, out_dir: Path = DEFAULT_OUT_DIR) -> None:
    out_dir.mkdir(parents=True, exist_ok=True)
    for name in (
        "zones",
        "locations",
        "vehicles",
        "drivers",
        "customers",
        "routes",
        "route_stops",
        "deliveries",
        "delivery_events",
        "fuel_records",
        "maintenance_records",
        "operating_costs",
    ):
        df: pd.DataFrame = getattr(ds, name)
        df.to_csv(out_dir / f"{name}.csv", index=False)


if __name__ == "__main__":
    dataset = generate_all()
    save_csv_snapshot(dataset)
    print("Generated FleetIQ dataset summary:")
    for field_name in dataset.__dataclass_fields__:
        df = getattr(dataset, field_name)
        print(f"  ops.{field_name:<22} -> {len(df):>8,} rows")

    # Quick sanity check on Flagship Nov 2026 vs Oct 2026 OTD story
    d = dataset.deliveries.copy()
    d["ym"] = pd.to_datetime(d["order_date"]).dt.strftime("%Y-%m")
    comp = d[d["status"] == "completed"]
    oct_otd = comp.loc[comp["ym"] == "2026-10", "is_on_time"].mean() * 100
    nov_otd = comp.loc[comp["ym"] == "2026-11", "is_on_time"].mean() * 100
    anom_rate = dataset.fuel_records["is_injected_anomaly"].mean() * 100
    unplanned = (dataset.maintenance_records["maintenance_type"] == "unplanned_repair").sum()
    print(f"\nEmbedded Scenario Verification:")
    print(f"  Oct 2026 OTD: {oct_otd:.2f}%  |  Nov 2026 OTD: {nov_otd:.2f}%  (Delta: {nov_otd - oct_otd:+.2f} pp)")
    print(f"  Fuel Injected Anomaly Rate: {anom_rate:.2f}%")
    print(f"  Unplanned Repairs: {unplanned} / {len(dataset.maintenance_records)} total maintenance logs")
