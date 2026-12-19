export interface IndiaHubNode {
  id: string;
  name: string;
  shortCode: string;
  state: string;
  region: "North" | "West" | "South";
  lat: number;
  lon: number;
  zones: string[];
}

/**
 * Real WGS84 coordinates and operational metro zones sourced from
 * data_pipeline/geo/india_hubs_zones.json (EPSG:4326).
 */
export const INDIA_HUBS: IndiaHubNode[] = [
  {
    id: "delhi",
    name: "Delhi NCR",
    shortCode: "DEL",
    state: "Delhi",
    region: "North",
    lat: 28.6139,
    lon: 77.209,
    zones: [
      "Central Delhi & Okhla",
      "Gurugram & Manesar",
      "Noida & Greater Noida",
      "IGI Airport Cargo Hub",
    ],
  },
  {
    id: "mumbai",
    name: "Mumbai",
    shortCode: "BOM",
    state: "Maharashtra",
    region: "West",
    lat: 19.076,
    lon: 72.8777,
    zones: [
      "Lower Parel & BKC Core",
      "Andheri & Thane Belt",
      "Bhiwandi & Navi Mumbai",
      "Sahar & Powai Corridor",
    ],
  },
  {
    id: "pune",
    name: "Pune",
    shortCode: "PNQ",
    state: "Maharashtra",
    region: "West",
    lat: 18.5204,
    lon: 73.8567,
    zones: [
      "Shivajinagar & Hadapsar",
      "Hinjawadi & Wakad",
      "Chakan Industrial Belt",
      "Lohegaon Airport Corridor",
    ],
  },
  {
    id: "hyderabad",
    name: "Hyderabad",
    shortCode: "HYD",
    state: "Telangana",
    region: "South",
    lat: 17.385,
    lon: 78.4867,
    zones: [
      "Hitech City & Banjara Hills",
      "Kukatpally & Secunderabad",
      "Patancheru Industrial",
      "Shamshabad Airport Hub",
    ],
  },
  {
    id: "bengaluru",
    name: "Bengaluru",
    shortCode: "BLR",
    state: "Karnataka",
    region: "South",
    lat: 12.9716,
    lon: 77.5946,
    zones: [
      "Central & Koramangala",
      "Whitefield Corridor",
      "Electronic City Industrial",
      "Devanahalli Airport Corridor",
    ],
  },
  {
    id: "chennai",
    name: "Chennai",
    shortCode: "MAA",
    state: "Tamil Nadu",
    region: "South",
    lat: 13.0827,
    lon: 80.2707,
    zones: [
      "Guindy & T Nagar Core",
      "OMR & Tambaram",
      "Sriperumbudur Industrial",
      "Chennai Port Corridor",
    ],
  },
];

export const INTER_HUB_CORRIDORS: Array<[string, string]> = [
  ["delhi", "mumbai"],
  ["delhi", "hyderabad"],
  ["mumbai", "pune"],
  ["pune", "hyderabad"],
  ["pune", "bengaluru"],
  ["hyderabad", "bengaluru"],
  ["hyderabad", "chennai"],
  ["bengaluru", "chennai"],
];

/**
 * Simplified geographical outline of India in [lon, lat] (EPSG:4326)
 * for accurate cartographic projection of the 6 operational metro hubs.
 */
export const INDIA_OUTLINE_LON_LAT: Array<[number, number]> = [
  [74.4, 37.0],
  [76.2, 36.7],
  [77.8, 35.5],
  [79.4, 34.0],
  [78.9, 32.5],
  [78.5, 31.3],
  [80.2, 30.2],
  [81.1, 29.0],
  [82.8, 27.9],
  [84.9, 27.4],
  [87.4, 26.5],
  [88.2, 27.8],
  [89.0, 27.3],
  [91.6, 27.8],
  [94.2, 29.1],
  [96.6, 28.2],
  [97.2, 27.1],
  [95.2, 26.0],
  [94.4, 24.4],
  [93.2, 22.8],
  [92.7, 21.9],
  [92.2, 23.6],
  [91.4, 24.1],
  [90.2, 25.2],
  [89.8, 25.8],
  [88.9, 25.1],
  [88.6, 23.2],
  [89.0, 21.8],
  [87.9, 21.6],
  [86.9, 20.8],
  [85.8, 19.7],
  [84.4, 18.6],
  [83.3, 17.7],
  [82.2, 16.5],
  [80.9, 15.8],
  [80.2, 14.3],
  [80.3, 13.0],
  [79.9, 11.4],
  [79.8, 10.2],
  [79.0, 9.2],
  [78.2, 8.7],
  [77.5, 8.1],
  [76.8, 8.6],
  [76.2, 9.9],
  [75.4, 11.5],
  [74.8, 13.2],
  [74.0, 15.2],
  [73.3, 17.0],
  [72.8, 19.0],
  [72.9, 20.6],
  [72.6, 21.7],
  [71.6, 21.0],
  [70.1, 20.9],
  [69.0, 22.3],
  [69.8, 22.9],
  [68.6, 23.5],
  [69.4, 24.4],
  [70.9, 24.7],
  [70.2, 26.8],
  [71.0, 27.9],
  [73.2, 29.5],
  [74.5, 31.1],
  [74.9, 32.5],
  [73.9, 34.1],
  [74.4, 35.7],
];

export function projectIndiaPoint(
  lon: number,
  lat: number,
  width = 560,
  height = 600,
  padX = 36,
  padY = 28
): { x: number; y: number } {
  const minLon = 68.0;
  const maxLon = 97.6;
  const minLat = 7.2;
  const maxLat = 37.4;

  const x = padX + ((lon - minLon) / (maxLon - minLon)) * (width - padX * 2);
  const y = height - padY - ((lat - minLat) / (maxLat - minLat)) * (height - padY * 2);
  return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)) };
}

export function buildIndiaSvgPath(
  width = 560,
  height = 600,
  padX = 36,
  padY = 28
): string {
  return (
    INDIA_OUTLINE_LON_LAT.map(([lon, lat], idx) => {
      const { x, y } = projectIndiaPoint(lon, lat, width, height, padX, padY);
      return `${idx === 0 ? "M" : "L"}${x},${y}`;
    }).join(" ") + " Z"
  );
}
