import { Coordinates, CorridorDirection, Place } from "./types";

const NOMINATIM_URL = "https://nominatim.openstreetmap.org/search";
const OSRM_URL = "https://router.project-osrm.org/route/v1/driving";

export function haversineMiles(a: Coordinates, b: Coordinates): number {
  const R = 3958.8;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLon = ((b.lon - a.lon) * Math.PI) / 180;
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const sinDLat = Math.sin(dLat / 2);
  const sinDLon = Math.sin(dLon / 2);
  const h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLon * sinDLon;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Determine whether a coordinate is on Whidbey Island vs Puget Sound mainland.
 * Uses a clean bounding polygon/split along Possession Sound / Saratoga Passage.
 */
export function detectRegion(coord: Coordinates): "whidbey" | "mainland" {
  // Whidbey Island sits roughly between lat 47.90..48.42 and west of the Mukilteo/Everett shoreline
  if (coord.lat >= 47.89 && coord.lat <= 48.45 && coord.lon <= -122.33 && coord.lon >= -122.85) {
    // Exclude Camano Island (east of -122.52 north of 48.08) roughly, though Whidbey South is west of -122.33
    if (coord.lat > 48.07 && coord.lon > -122.53) {
      return "mainland";
    }
    return "whidbey";
  }
  return "mainland";
}

export function detectDirection(origin: Coordinates, destination: Coordinates): CorridorDirection {
  const origRegion = detectRegion(origin);
  const destRegion = detectRegion(destination);
  if (origRegion === "whidbey" && destRegion === "mainland") {
    return "whidbey-to-mainland";
  }
  if (origRegion === "mainland" && destRegion === "whidbey") {
    return "mainland-to-whidbey";
  }
  // If both appear on same side, infer from latitude/longitude relative to Seattle
  return origin.lat > destination.lat ? "whidbey-to-mainland" : "mainland-to-whidbey";
}

export interface DriveEstimate {
  durationMinutes: number;
  distanceMiles: number;
  source: "osrm" | "estimate";
}

export async function getDriveEstimate(from: Coordinates, to: Coordinates): Promise<DriveEstimate> {
  const straightMiles = haversineMiles(from, to);
  if (straightMiles < 0.05) {
    return { durationMinutes: 1, distanceMiles: 0.1, source: "estimate" };
  }

  try {
    const url = `${OSRM_URL}/${from.lon},${from.lat};${to.lon},${to.lat}?overview=false`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { "User-Agent": "SoundTransitSeeker/1.0" },
      next: { revalidate: 300 },
    });
    clearTimeout(timeout);

    if (res.ok) {
      const data = await res.json();
      const route = data?.routes?.[0];
      if (route && typeof route.duration === "number" && typeof route.distance === "number") {
        // Add a modest 10% real-world traffic buffer over free-flow OSRM
        const minutes = Math.max(2, Math.round((route.duration / 60) * 1.1));
        const miles = Math.round((route.distance / 1609.34) * 10) / 10;
        return { durationMinutes: minutes, distanceMiles: miles, source: "osrm" };
      }
    }
  } catch {
    // Fall back to road-factor Haversine estimate below
  }

  // Fallback: road distance ~1.28x straight line, average 32 mph on island/suburban roads
  const roadMiles = Math.round(straightMiles * 1.28 * 10) / 10;
  const avgMph = roadMiles > 15 ? 42 : 30;
  const durationMinutes = Math.max(3, Math.round((roadMiles / avgMph) * 60));
  return { durationMinutes, distanceMiles: roadMiles, source: "estimate" };
}

interface NominatimResult {
  place_id: number;
  display_name: string;
  lat: string;
  lon: string;
  name?: string;
}

interface CensusMatch {
  matchedAddress: string;
  coordinates: { x: number; y: number };
}

async function geocodeWithCensus(query: string): Promise<Place[]> {
  // Census geocoder excels at US street addresses (including rural Whidbey Island house numbers)
  if (!/\d/.test(query)) return [];
  const withState = /\bWA\b|Washington/i.test(query) ? query : `${query}, WA`;
  const url = `https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?benchmark=Public_AR_Current&format=json&address=${encodeURIComponent(
    withState
  )}`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4500);
  try {
    const res = await fetch(url, { signal: controller.signal, cache: "no-store" });
    clearTimeout(timeout);
    if (!res.ok) return [];
    const data = await res.json();
    const matches = (data?.result?.addressMatches ?? []) as CensusMatch[];
    return matches.slice(0, 4).map((m, idx) => {
      const lat = m.coordinates.y;
      const lon = m.coordinates.x;
      const parts = m.matchedAddress.split(",").map((p) => p.trim());
      return {
        id: `census-${idx}-${lat.toFixed(5)}-${lon.toFixed(5)}`,
        label: parts[0] || m.matchedAddress,
        address: m.matchedAddress,
        lat,
        lon,
        region: detectRegion({ lat, lon }),
      };
    });
  } catch {
    clearTimeout(timeout);
    return [];
  }
}

export async function geocodeAddress(query: string): Promise<Place[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];

  // Bias Nominatim search toward Puget Sound / Whidbey Island / Seattle bounding box
  const params = new URLSearchParams({
    q: trimmed,
    format: "json",
    limit: "6",
    countrycodes: "us",
    viewbox: "-122.90,48.45,-121.95,47.35",
    bounded: "0",
    addressdetails: "1",
  });

  const fetchNominatim = async (): Promise<Place[]> => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4500);
    try {
      const res = await fetch(`${NOMINATIM_URL}?${params.toString()}`, {
        signal: controller.signal,
        headers: {
          "User-Agent": "SoundTransitSeeker/1.0 (Whidbey-Seattle Commuter PWA)",
          Accept: "application/json",
        },
        cache: "no-store",
      });
      clearTimeout(timeout);

      if (!res.ok) return [];
      const items = (await res.json()) as NominatimResult[];

      return items.map((item) => {
        const lat = parseFloat(item.lat);
        const lon = parseFloat(item.lon);
        const parts = item.display_name.split(",").map((p) => p.trim());
        const shortLabel = item.name || parts.slice(0, 2).join(", ");
        return {
          id: `osm-${item.place_id}`,
          label: shortLabel,
          address: parts.slice(0, 4).join(", "),
          lat,
          lon,
          region: detectRegion({ lat, lon }),
        };
      });
    } catch {
      clearTimeout(timeout);
      return [];
    }
  };

  const [censusResults, osmResults] = await Promise.all([
    geocodeWithCensus(trimmed),
    fetchNominatim(),
  ]);

  return [...censusResults, ...osmResults].slice(0, 8);
}
