import { WHIDBEY_PARK_AND_RIDES } from "./constants";
import {
  buildRoute1FromClintonDepartures,
  buildRoute1ToClintonDepartures,
  getRoute1Summary,
} from "./islandTransit";
import {
  fetchCommunityTransit117,
  fetchLiveFerryDepartures,
  fetchSounderNLine,
} from "./oba";
import { CorridorLiveStatus, LiveDeparture, ServiceHealth } from "./types";
import { fetchFerryWaitInfo, fetchWsfVesselSummary, isWsfApiConfigured } from "./wsf";

function worstHealth(items: LiveDeparture[], fallback: ServiceHealth = "on-time"): ServiceHealth {
  if (items.length === 0) return fallback;
  if (items.some((i) => i.status === "disrupted")) return "disrupted";
  if (items.some((i) => i.status === "delayed")) return "delayed";
  if (items.some((i) => i.isLive)) return "on-time";
  return "scheduled";
}

/**
 * Fallback 30-minute ferry schedule generator if OBA returns no upcoming sailings
 * (e.g. querying far in advance or during an OBA outage).
 */
function generateFallbackFerries(
  direction: "clinton-to-mukilteo" | "mukilteo-to-clinton",
  startMs: number
): LiveDeparture[] {
  const results: LiveDeparture[] = [];
  const d = new Date(startMs);
  // Clinton normally departs at :00 and :30; Mukilteo at :05/:35 or :20/:50
  const baseMinute = direction === "clinton-to-mukilteo" ? 0 : 20;
  d.setSeconds(0, 0);
  const mins = d.getMinutes();
  const nextSlot = mins <= baseMinute ? baseMinute : mins <= baseMinute + 30 ? baseMinute + 30 : baseMinute + 60;
  d.setMinutes(nextSlot);

  for (let i = 0; i < 8; i++) {
    const t = d.getTime() + i * 30 * 60_000;
    results.push({
      id: `fallback-${direction}-${t}`,
      routeName: direction === "clinton-to-mukilteo" ? "Clinton - Mukilteo" : "Mukilteo - Clinton",
      headsign: direction === "clinton-to-mukilteo" ? "Mukilteo" : "Clinton",
      scheduledTime: t,
      predictedTime: t,
      delayMinutes: 0,
      isLive: false,
      status: "scheduled",
    });
  }
  return results;
}

export async function getCorridorLiveStatus(referenceTimeMs = Date.now()): Promise<CorridorLiveStatus> {
  const [ferryData, sounderData, ct117Data, clintonWait, mukilteoWait, vesselSummary] =
    await Promise.all([
      fetchLiveFerryDepartures(),
      fetchSounderNLine(),
      fetchCommunityTransit117(),
      fetchFerryWaitInfo("Clinton"),
      fetchFerryWaitInfo("Mukilteo"),
      fetchWsfVesselSummary(),
    ]);

  if (vesselSummary) {
    clintonWait.vesselStatus = vesselSummary;
    mukilteoWait.vesselStatus = vesselSummary;
  }

  const clintonToMukilteo =
    ferryData.clintonToMukilteo.length > 0
      ? ferryData.clintonToMukilteo
      : generateFallbackFerries("clinton-to-mukilteo", referenceTimeMs);

  const mukilteoToClinton =
    ferryData.mukilteoToClinton.length > 0
      ? ferryData.mukilteoToClinton
      : generateFallbackFerries("mukilteo-to-clinton", referenceTimeMs);

  const defaultPR = WHIDBEY_PARK_AND_RIDES.find((p) => p.id === "kens-korner") ?? WHIDBEY_PARK_AND_RIDES[0];
  const r1Info = getRoute1Summary(referenceTimeMs);
  const nextToClinton = buildRoute1ToClintonDepartures(defaultPR, clintonToMukilteo, referenceTimeMs);
  const nextFromClinton = buildRoute1FromClintonDepartures(mukilteoToClinton, referenceTimeMs);

  const sounderAll = [...sounderData.southbound, ...sounderData.northbound];
  const sounderHealth: ServiceHealth =
    sounderAll.length === 0 ? "no-service" : worstHealth(sounderAll, "scheduled");
  const sounderSummary =
    sounderAll.length === 0
      ? "Weekday peak service only (4 AM southbound / 4 PM northbound trips)"
      : sounderHealth === "delayed" || sounderHealth === "disrupted"
      ? "Delays reported on Sounder N Line — check CT 117 + Link 1 Line"
      : `${sounderData.southbound.length} southbound • ${sounderData.northbound.length} northbound upcoming`;

  const ctAll = [...ct117Data.southbound, ...ct117Data.northbound];
  const ctHealth: ServiceHealth = ctAll.length === 0 ? "scheduled" : worstHealth(ctAll, "scheduled");
  const ctSummary =
    ctAll.length === 0
      ? "Runs every ~30 min connecting Mukilteo Ferry ↔ Lynnwood City Center"
      : ctHealth === "delayed" || ctHealth === "disrupted"
      ? "Delays reported on Community Transit 117"
      : "Running normally between Mukilteo Ferry & Lynnwood Link Station";

  // Link 1 Line runs every 8–10 minutes during day, 12–15 min late evening
  const hourPT = parseInt(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Los_Angeles",
      hour: "2-digit",
      hour12: false,
    }).format(new Date(referenceTimeMs)),
    10
  );
  const linkHeadway = hourPT >= 6 && hourPT <= 20 ? 8 : 12;

  const ferryHealth = worstHealth([...clintonToMukilteo, ...mukilteoToClinton], "scheduled");

  return {
    updatedAt: Date.now(),
    wsfApiConfigured: isWsfApiConfigured(),
    ferry: {
      clintonToMukilteo,
      mukilteoToClinton,
      clintonWait,
      mukilteoWait,
      health: ferryHealth,
    },
    islandTransitRoute1: {
      health: r1Info.health,
      summary: r1Info.summary,
      nextToClinton,
      nextFromClinton,
      operatingToday: r1Info.operatingToday,
    },
    sounderNLine: {
      health: sounderHealth,
      summary: sounderSummary,
      southbound: sounderData.southbound,
      northbound: sounderData.northbound,
    },
    communityTransit117: {
      health: ctHealth,
      summary: ctSummary,
      southbound: ct117Data.southbound,
      northbound: ct117Data.northbound,
    },
    link1Line: {
      health: "on-time",
      summary: `Every ~${linkHeadway} min (Lynnwood City Center ↔ Downtown Seattle)`,
      headwayMinutes: linkHeadway,
    },
    alerts: [...ferryData.alerts, ...sounderData.alerts, ...ct117Data.alerts],
  };
}
