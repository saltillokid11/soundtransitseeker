import { OBA_BASE_URL, OBA_IDS } from "./constants";
import { LiveDeparture, ServiceAlert, ServiceHealth } from "./types";

interface ObaArrival {
  tripId: string;
  routeId: string;
  routeShortName?: string;
  routeLongName?: string;
  tripHeadsign?: string;
  scheduledDepartureTime: number;
  predictedDepartureTime: number;
  predicted: boolean;
  status?: string;
}

interface ObaSituation {
  id: string;
  summary?: { value: string };
  description?: { value: string };
  severity?: string;
  allAffects?: Array<{ agencyId?: string; routeId?: string }>;
}

interface ObaStopResponse {
  code: number;
  data?: {
    entry?: {
      arrivalsAndDepartures?: ObaArrival[];
    };
    references?: {
      situations?: ObaSituation[];
    };
  };
}

function getObaKey(): string | null {
  const key = process.env.OBA_API_KEY?.trim();
  return key && key.length > 0 ? key : null;
}

async function fetchObaStop(
  stopId: string,
  minutesAfter = 240,
  minutesBefore = 5
): Promise<{ arrivals: ObaArrival[]; situations: ObaSituation[] }> {
  const key = getObaKey();
  if (!key) return { arrivals: [], situations: [] };

  const url = `${OBA_BASE_URL}/arrivals-and-departures-for-stop/${encodeURIComponent(
    stopId
  )}.json?key=${encodeURIComponent(key)}&minutesAfter=${minutesAfter}&minutesBefore=${minutesBefore}`;

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(url, {
      signal: controller.signal,
      next: { revalidate: 60 },
    });
    clearTimeout(timeout);

    if (!res.ok) return { arrivals: [], situations: [] };
    const json = (await res.json()) as ObaStopResponse;
    if (json.code !== 200 || !json.data?.entry) {
      return { arrivals: [], situations: [] };
    }
    return {
      arrivals: json.data.entry.arrivalsAndDepartures ?? [],
      situations: json.data.references?.situations ?? [],
    };
  } catch {
    return { arrivals: [], situations: [] };
  }
}

function mapObaArrival(a: ObaArrival, fallbackRouteName: string): LiveDeparture {
  const scheduled = a.scheduledDepartureTime;
  const predicted = a.predicted && a.predictedDepartureTime > 0 ? a.predictedDepartureTime : scheduled;
  const delayMinutes = Math.round((predicted - scheduled) / 60000);

  let status: ServiceHealth = a.predicted ? "on-time" : "scheduled";
  if (a.status === "CANCELED") {
    status = "disrupted";
  } else if (delayMinutes >= 10) {
    status = "disrupted";
  } else if (delayMinutes >= 4) {
    status = "delayed";
  }

  return {
    id: `${a.tripId}-${scheduled}`,
    routeName: a.routeShortName || a.routeLongName || fallbackRouteName,
    headsign: a.tripHeadsign || fallbackRouteName,
    scheduledTime: scheduled,
    predictedTime: predicted,
    delayMinutes,
    isLive: Boolean(a.predicted && a.predictedDepartureTime > 0),
    status,
  };
}

function mapSituations(situations: ObaSituation[], defaultAgency: ServiceAlert["agency"]): ServiceAlert[] {
  return situations.map((s) => {
    const title = s.summary?.value?.trim() || "Service Advisory";
    const description = s.description?.value?.trim() || title;
    const isCritical = /cancel|suspend|closed|out of service|major delay/i.test(`${title} ${description}`);
    const isWarning = /delay|late|reroute|detour|single track|wait/i.test(`${title} ${description}`);

    return {
      id: s.id,
      agency: defaultAgency,
      severity: isCritical ? "critical" : isWarning ? "warning" : "info",
      title,
      description: description.slice(0, 280),
      affectedRoutes: (s.allAffects ?? []).map((a) => a.routeId || "").filter(Boolean),
    };
  });
}

export async function fetchLiveFerryDepartures(): Promise<{
  clintonToMukilteo: LiveDeparture[];
  mukilteoToClinton: LiveDeparture[];
  alerts: ServiceAlert[];
}> {
  const [clintonData, mukilteoData] = await Promise.all([
    fetchObaStop(OBA_IDS.CLINTON_FERRY_STOP, 300, 5),
    fetchObaStop(OBA_IDS.MUKILTEO_FERRY_STOP, 300, 5),
  ]);

  const now = Date.now();
  const clintonToMukilteo = clintonData.arrivals
    .filter((a) => a.routeId === OBA_IDS.ROUTE_CLINTON_MUKILTEO || /mukilteo/i.test(a.tripHeadsign || ""))
    .map((a) => mapObaArrival(a, "Clinton - Mukilteo Ferry"))
    .filter((d) => d.predictedTime >= now - 60_000)
    .sort((a, b) => a.predictedTime - b.predictedTime);

  const mukilteoToClinton = mukilteoData.arrivals
    .filter((a) => a.routeId === OBA_IDS.ROUTE_MUKILTEO_CLINTON || /clinton/i.test(a.tripHeadsign || ""))
    .map((a) => mapObaArrival(a, "Mukilteo - Clinton Ferry"))
    .filter((d) => d.predictedTime >= now - 60_000)
    .sort((a, b) => a.predictedTime - b.predictedTime);

  const alertMap = new Map<string, ServiceAlert>();
  for (const alert of [
    ...mapSituations(clintonData.situations, "WSF"),
    ...mapSituations(mukilteoData.situations, "WSF"),
  ]) {
    alertMap.set(alert.id, alert);
  }

  return {
    clintonToMukilteo,
    mukilteoToClinton,
    alerts: Array.from(alertMap.values()),
  };
}

export async function fetchSounderNLine(): Promise<{
  southbound: LiveDeparture[];
  northbound: LiveDeparture[];
  alerts: ServiceAlert[];
}> {
  const [mukilteoPrimary, mukilteoAlt, kingPrimary, kingAlt] = await Promise.all([
    fetchObaStop(OBA_IDS.MUKILTEO_SOUNDER_STOP, 720, 5),
    fetchObaStop(OBA_IDS.MUKILTEO_SOUNDER_STOP_ALT, 720, 5),
    fetchObaStop(OBA_IDS.KING_STREET_STOP, 720, 5),
    fetchObaStop(OBA_IDS.KING_STREET_STOP_ALT, 720, 5),
  ]);

  const now = Date.now();
  const dedupe = (items: LiveDeparture[]) => {
    const seen = new Map<string, LiveDeparture>();
    for (const d of items) {
      seen.set(`${d.scheduledTime}-${d.headsign}`, d);
    }
    return Array.from(seen.values())
      .filter((d) => d.predictedTime >= now - 60_000)
      .sort((a, b) => a.predictedTime - b.predictedTime);
  };

  const mukilteoArrivals = [...mukilteoPrimary.arrivals, ...mukilteoAlt.arrivals].filter(
    (a) => a.routeId === OBA_IDS.ROUTE_SOUNDER_N || /N Line|Sounder/i.test(`${a.routeShortName} ${a.routeLongName}`)
  );

  const kingArrivals = [...kingPrimary.arrivals, ...kingAlt.arrivals].filter(
    (a) => a.routeId === OBA_IDS.ROUTE_SOUNDER_N || /N Line|Everett/i.test(`${a.routeShortName} ${a.tripHeadsign}`)
  );

  const southbound = dedupe(
    mukilteoArrivals
      .filter((a) => /seattle|king st/i.test(a.tripHeadsign || ""))
      .map((a) => mapObaArrival(a, "Sounder N Line"))
  );

  const northbound = dedupe(
    kingArrivals
      .filter((a) => /everett|mukilteo/i.test(a.tripHeadsign || ""))
      .map((a) => mapObaArrival(a, "Sounder N Line"))
  );

  const alertMap = new Map<string, ServiceAlert>();
  for (const s of [
    ...mukilteoPrimary.situations,
    ...mukilteoAlt.situations,
    ...kingPrimary.situations,
    ...kingAlt.situations,
  ]) {
    const mapped = mapSituations([s], "Sound Transit")[0];
    if (mapped) alertMap.set(mapped.id, mapped);
  }

  return {
    southbound,
    northbound,
    alerts: Array.from(alertMap.values()),
  };
}

export async function fetchCommunityTransit117(): Promise<{
  southbound: LiveDeparture[];
  northbound: LiveDeparture[];
  alerts: ServiceAlert[];
}> {
  const [mukSb, mukNb, lynnwood] = await Promise.all([
    fetchObaStop(OBA_IDS.MUKILTEO_CT117_STOP_SB, 240, 5),
    fetchObaStop(OBA_IDS.MUKILTEO_CT117_STOP_NB, 240, 5),
    fetchObaStop(OBA_IDS.LYNNWOOD_TC_STOP, 240, 5),
  ]);

  const now = Date.now();
  const is117 = (a: ObaArrival) => a.routeId === OBA_IDS.ROUTE_CT_117 || a.routeShortName === "117";

  const southbound = [...mukSb.arrivals, ...mukNb.arrivals]
    .filter((a) => is117(a) && /lynnwood/i.test(a.tripHeadsign || ""))
    .map((a) => mapObaArrival(a, "CT 117"))
    .filter((d) => d.predictedTime >= now - 60_000)
    .sort((a, b) => a.predictedTime - b.predictedTime);

  const northbound = lynnwood.arrivals
    .filter((a) => is117(a) && /mukilteo/i.test(a.tripHeadsign || ""))
    .map((a) => mapObaArrival(a, "CT 117"))
    .filter((d) => d.predictedTime >= now - 60_000)
    .sort((a, b) => a.predictedTime - b.predictedTime);

  const alertMap = new Map<string, ServiceAlert>();
  for (const s of [...mukSb.situations, ...mukNb.situations, ...lynnwood.situations]) {
    const mapped = mapSituations([s], "Community Transit")[0];
    if (mapped) alertMap.set(mapped.id, mapped);
  }

  return {
    southbound,
    northbound,
    alerts: Array.from(alertMap.values()),
  };
}
