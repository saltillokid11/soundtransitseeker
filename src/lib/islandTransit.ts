import { LiveDeparture, ParkAndRide, ServiceHealth } from "./types";

/**
 * Island Transit Route 1 (Oak Harbor <-> Clinton Ferry) operates fare-free Mon-Sat,
 * synchronized to arrive at Clinton Ferry ~6-10 minutes before ferry departures
 * and depart Clinton Ferry ~5-8 minutes after Mukilteo ferry arrivals.
 * Island Transit does not operate Sunday fixed-route service.
 */
export function isIslandTransitOperating(timestampMs = Date.now()): {
  operating: boolean;
  dayName: string;
  hourPT: number;
} {
  const d = new Date(timestampMs);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    weekday: "short",
    hour: "2-digit",
    hour12: false,
  }).formatToParts(d);

  const dayName = parts.find((p) => p.type === "weekday")?.value || "Mon";
  const hourStr = parts.find((p) => p.type === "hour")?.value || "12";
  const hourPT = parseInt(hourStr, 10);

  if (dayName === "Sun") {
    return { operating: false, dayName, hourPT };
  }
  // Route 1 runs roughly 5:00 AM - 7:45 PM Mon-Fri, 7:30 AM - 6:30 PM Sat
  const isSat = dayName === "Sat";
  const inHours = isSat ? hourPT >= 7 && hourPT <= 18 : hourPT >= 5 && hourPT <= 20;
  return { operating: inHours, dayName, hourPT };
}

/**
 * Generate Route 1 departures from a specific Whidbey Park & Ride to Clinton Ferry,
 * timed to connect with upcoming Clinton -> Mukilteo ferry sailings.
 */
export function buildRoute1ToClintonDepartures(
  parkAndRide: ParkAndRide,
  clintonFerries: LiveDeparture[],
  referenceTimeMs = Date.now()
): LiveDeparture[] {
  const op = isIslandTransitOperating(referenceTimeMs);
  if (op.dayName === "Sun") return [];

  // Route 1 runs roughly hourly/every 30-60 min connecting to Clinton ferries
  // Filter to sailings during Island Transit operating window (approx 5:30am - 8:00pm PT)
  const departures: LiveDeparture[] = [];

  for (const ferry of clintonFerries) {
    const ferryCheck = isIslandTransitOperating(ferry.scheduledTime);
    if (!ferryCheck.operating) continue;

    // Bus arrives at Clinton Ferry 8 min before scheduled sailing
    const busArriveClinton = ferry.scheduledTime - 8 * 60_000;
    const busDepartPR = busArriveClinton - parkAndRide.route1MinutesToClinton * 60_000;

    if (busDepartPR >= referenceTimeMs - 2 * 60_000) {
      departures.push({
        id: `it-r1-sb-${parkAndRide.id}-${busDepartPR}`,
        routeName: "Island Transit Route 1",
        headsign: "Clinton Ferry Terminal (Fare-Free)",
        scheduledTime: busDepartPR,
        predictedTime: busDepartPR,
        delayMinutes: 0,
        isLive: false,
        status: "scheduled",
      });
    }
  }

  return departures.slice(0, 6);
}

/**
 * Generate Route 1 departures northbound from Clinton Ferry to a Whidbey Park & Ride,
 * timed ~7 minutes after Mukilteo -> Clinton ferry arrivals (20 min crossing).
 */
export function buildRoute1FromClintonDepartures(
  mukilteoFerries: LiveDeparture[],
  referenceTimeMs = Date.now()
): LiveDeparture[] {
  const op = isIslandTransitOperating(referenceTimeMs);
  if (op.dayName === "Sun") return [];

  const departures: LiveDeparture[] = [];

  for (const ferry of mukilteoFerries) {
    const ferryArriveClinton = ferry.scheduledTime + 20 * 60_000;
    const check = isIslandTransitOperating(ferryArriveClinton);
    if (!check.operating) continue;

    const busDepartClinton = ferryArriveClinton + 7 * 60_000;
    if (busDepartClinton >= referenceTimeMs - 2 * 60_000) {
      departures.push({
        id: `it-r1-nb-${busDepartClinton}`,
        routeName: "Island Transit Route 1",
        headsign: "Langley / Bayview / Oak Harbor (Fare-Free)",
        scheduledTime: busDepartClinton,
        predictedTime: busDepartClinton,
        delayMinutes: 0,
        isLive: false,
        status: "scheduled",
      });
    }
  }

  return departures.slice(0, 6);
}

export function getRoute1Summary(referenceTimeMs = Date.now()): {
  health: ServiceHealth;
  summary: string;
  operatingToday: boolean;
} {
  const { operating, dayName } = isIslandTransitOperating(referenceTimeMs);
  if (dayName === "Sun") {
    return {
      health: "no-service",
      summary: "No Sunday fixed-route service — drive to Clinton P&R or walk-on/drive-on ferry",
      operatingToday: false,
    };
  }
  if (!operating) {
    return {
      health: "no-service",
      summary: "Outside Route 1 hours (runs ~5:00 AM–8:00 PM Mon–Fri, ~7:30 AM–6:30 PM Sat)",
      operatingToday: true,
    };
  }
  return {
    health: "scheduled",
    summary: "Fare-free service synchronized to Clinton–Mukilteo ferry sailings",
    operatingToday: true,
  };
}
