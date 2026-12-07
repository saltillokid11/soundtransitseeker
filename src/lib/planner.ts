import { KEY_HUBS, WHIDBEY_PARK_AND_RIDES } from "./constants";
import { getCorridorLiveStatus } from "./corridorStatus";
import { detectDirection, getDriveEstimate, haversineMiles } from "./geo";
import {
  buildRoute1FromClintonDepartures,
  buildRoute1ToClintonDepartures,
  isIslandTransitOperating,
} from "./islandTransit";
import {
  CorridorLiveStatus,
  LiveDeparture,
  ParkAndRide,
  PlanRequest,
  PlanResponse,
  PlannedRoute,
  RerouteAdvisory,
  RouteLeg,
  ServiceHealth,
} from "./types";

const FERRY_CROSSING_MIN = 20;
const SOUNDER_MUKILTEO_TO_SEATTLE_MIN = 47;
const CT117_MUKILTEO_TO_LYNNWOOD_MIN = 30;
const LINK_LYNNWOOD_TO_WESTLAKE_MIN = 28;
const WALK_FERRY_BOARDING_MIN = 6;
const WALK_FERRY_TO_SOUNDER_MIN = 6;
const WALK_FERRY_TO_BUS_MIN = 4;

function computeUrgency(leaveInMinutes: number): PlannedRoute["urgency"] {
  if (leaveInMinutes < -2) return "missed";
  if (leaveInMinutes <= 10) return "leave-now";
  if (leaveInMinutes <= 25) return "soon";
  return "on-track";
}

function worstLegStatus(legs: RouteLeg[]): ServiceHealth {
  if (legs.some((l) => l.status === "disrupted")) return "disrupted";
  if (legs.some((l) => l.status === "delayed")) return "delayed";
  if (legs.some((l) => l.isLive)) return "on-time";
  return "scheduled";
}

function findNextDeparture(departures: LiveDeparture[], earliestMs: number): LiveDeparture | null {
  return departures.find((d) => d.predictedTime >= earliestMs) ?? null;
}

/**
 * Estimate a fallback CT 117 departure every 30 min if OBA doesn't cover a future targetTime.
 */
function findOrEstimateCT117(departures: LiveDeparture[], earliestMs: number, headsign: string): LiveDeparture {
  const real = findNextDeparture(departures, earliestMs);
  if (real) return real;
  // Estimate next :05 or :35 slot
  const d = new Date(earliestMs);
  d.setSeconds(0, 0);
  const mins = d.getMinutes();
  const nextMin = mins <= 5 ? 5 : mins <= 35 ? 35 : 65;
  d.setMinutes(nextMin);
  return {
    id: `est-ct117-${d.getTime()}`,
    routeName: "CT 117",
    headsign,
    scheduledTime: d.getTime(),
    predictedTime: d.getTime(),
    delayMinutes: 0,
    isLive: false,
    status: "scheduled",
  };
}

/**
 * Estimate a fallback ferry sailing if user is planning for a custom future time outside OBA's 5-hour window.
 */
function findOrEstimateFerry(
  departures: LiveDeparture[],
  earliestMs: number,
  direction: "clinton-to-mukilteo" | "mukilteo-to-clinton"
): LiveDeparture {
  const real = findNextDeparture(departures, earliestMs);
  if (real) return real;

  const d = new Date(earliestMs);
  d.setSeconds(0, 0);
  const base = direction === "clinton-to-mukilteo" ? 0 : 20;
  const mins = d.getMinutes();
  const nextMin = mins <= base ? base : mins <= base + 30 ? base + 30 : base + 60;
  d.setMinutes(nextMin);

  return {
    id: `est-ferry-${direction}-${d.getTime()}`,
    routeName: direction === "clinton-to-mukilteo" ? "Clinton - Mukilteo" : "Mukilteo - Clinton",
    headsign: direction === "clinton-to-mukilteo" ? "Mukilteo" : "Clinton",
    scheduledTime: d.getTime(),
    predictedTime: d.getTime(),
    delayMinutes: 0,
    isLive: false,
    status: "scheduled",
  };
}

async function getNearestParkAndRides(
  whidbeyPoint: { lat: number; lon: number }
): Promise<Array<ParkAndRide & { driveMinutes: number; distanceMiles: number }>> {
  const ranked = [...WHIDBEY_PARK_AND_RIDES]
    .map((pr) => ({ pr, straight: haversineMiles(whidbeyPoint, pr) }))
    .sort((a, b) => a.straight - b.straight);

  // Query OSRM for top 4 closest P&Rs (plus ensure Clinton P&R is always included)
  const top = ranked.slice(0, 4).map((r) => r.pr);
  if (!top.some((p) => p.id === "clinton-pr")) {
    const clinton = WHIDBEY_PARK_AND_RIDES.find((p) => p.id === "clinton-pr");
    if (clinton) top.push(clinton);
  }

  const withDrives = await Promise.all(
    top.map(async (pr) => {
      const est = await getDriveEstimate(whidbeyPoint, pr);
      return {
        ...pr,
        driveMinutes: est.durationMinutes,
        distanceMiles: est.distanceMiles,
      };
    })
  );

  return withDrives.sort((a, b) => a.driveMinutes - b.driveMinutes);
}

export async function planMultimodalTrip(req: PlanRequest): Promise<PlanResponse> {
  const now = Date.now();
  const direction = detectDirection(req.origin, req.destination);
  const whidbeyPoint = direction === "whidbey-to-mainland" ? req.origin : req.destination;
  const mainlandPoint = direction === "whidbey-to-mainland" ? req.destination : req.origin;

  const referenceTime =
    req.timeMode === "depart-at" && req.targetTime
      ? req.targetTime
      : req.timeMode === "arrive-by" && req.targetTime
      ? Math.max(now, req.targetTime - 150 * 60_000)
      : now;

  const [corridorStatus, nearestParkAndRides, driveWhidbeyToClinton, driveMukilteoToMainland] =
    await Promise.all([
      getCorridorLiveStatus(referenceTime),
      getNearestParkAndRides(whidbeyPoint),
      getDriveEstimate(whidbeyPoint, KEY_HUBS.clintonFerry),
      getDriveEstimate(KEY_HUBS.mukilteoFerry, mainlandPoint),
    ]);

  const selectedPR =
    (req.preferredParkAndRideId
      ? nearestParkAndRides.find((p) => p.id === req.preferredParkAndRideId)
      : null) ?? nearestParkAndRides[0];

  const clintonPR =
    nearestParkAndRides.find((p) => p.id === "clinton-pr") ??
    WHIDBEY_PARK_AND_RIDES.find((p) => p.id === "clinton-pr")!;

  const globalAdvisories: RerouteAdvisory[] = [];

  // Global delay / disruption checks
  if (corridorStatus.ferry.health === "delayed" || corridorStatus.ferry.health === "disrupted") {
    globalAdvisories.push({
      severity: "critical",
      title: "Clinton–Mukilteo Ferry Delay Detected",
      message: "Live WSF departures are running behind schedule.",
      suggestedAction: "Allow extra transfer buffer at Mukilteo or consider taking CT 117 → Link 1 Line if Sounder N Line is missed.",
    });
  }

  const activeFerryWait =
    direction === "whidbey-to-mainland"
      ? corridorStatus.ferry.clintonWait
      : corridorStatus.ferry.mukilteoWait;

  if (activeFerryWait.backupLevel === "heavy" || activeFerryWait.backupLevel === "severe") {
    globalAdvisories.push({
      severity: activeFerryWait.backupLevel === "severe" ? "critical" : "warning",
      title: `${activeFerryWait.terminal} Ferry Vehicle Backup (${activeFerryWait.waitMinutes}m wait)`,
      message: activeFerryWait.waitDescription,
      suggestedAction:
        req.mode === "driving"
          ? "Extra wait time has been added to your trip plan. Consider switching to Transit (walk-on) to skip the car line."
          : "Walk-on ferry skips the vehicle line, though SR 525 / Mukilteo Speedway approach traffic may be slower.",
    });
  }

  if (req.mode === "transit" && !corridorStatus.islandTransitRoute1.operatingToday) {
    globalAdvisories.push({
      severity: "warning",
      title: "Island Transit Route 1 Not Running Today",
      message: "Island Transit does not run fixed-route bus service on Sundays.",
      suggestedAction: "Drive directly to Clinton Park & Ride (free) and walk onto the ferry, or switch to Driving mode.",
    });
  }

  const routes: PlannedRoute[] = [];

  if (req.mode === "driving") {
    routes.push(
      ...buildDrivingRoutes({
        direction,
        req,
        now,
        referenceTime,
        corridorStatus,
        driveWhidbeyToClinton,
        driveMukilteoToMainland,
      })
    );
  } else if (direction === "whidbey-to-mainland") {
    routes.push(
      ...buildWhidbeyToMainlandTransitRoutes({
        req,
        now,
        referenceTime,
        corridorStatus,
        selectedPR,
        clintonPR: {
          ...clintonPR,
          driveMinutes:
            nearestParkAndRides.find((p) => p.id === "clinton-pr")?.driveMinutes ??
            driveWhidbeyToClinton.durationMinutes,
          distanceMiles:
            nearestParkAndRides.find((p) => p.id === "clinton-pr")?.distanceMiles ??
            driveWhidbeyToClinton.distanceMiles,
        },
        mainlandPoint,
      })
    );
  } else {
    routes.push(
      ...buildMainlandToWhidbeyTransitRoutes({
        req,
        now,
        referenceTime,
        corridorStatus,
        selectedPR,
        mainlandPoint,
      })
    );
  }

  // Filter / rank routes for arrive-by vs leave-now
  routes.sort((a, b) => {
    if (req.timeMode === "arrive-by" && req.targetTime) {
      const aMeets = a.arriveAt <= req.targetTime ? 0 : 1;
      const bMeets = b.arriveAt <= req.targetTime ? 0 : 1;
      if (aMeets !== bMeets) return aMeets - bMeets;
      // Among routes that meet arrive-by, prefer leaving later (less waiting)
      if (aMeets === 0) return b.leaveAt - a.leaveAt;
    }
    // Otherwise prefer non-disrupted, earliest arrival, then shortest duration
    const aPenalty = a.status === "disrupted" ? 30 : 0;
    const bPenalty = b.status === "disrupted" ? 30 : 0;
    return a.arriveAt + aPenalty * 60_000 - (b.arriveAt + bPenalty * 60_000);
  });

  if (routes.length > 0) {
    routes[0].recommended = true;
    if (!routes[0].badge) routes[0].badge = "Best Live Route";
  }

  return {
    updatedAt: now,
    direction,
    mode: req.mode,
    timeMode: req.timeMode,
    origin: req.origin,
    destination: req.destination,
    nearestParkAndRides,
    routes,
    corridorStatus,
    globalAdvisories,
  };
}

function buildDrivingRoutes(params: {
  direction: "whidbey-to-mainland" | "mainland-to-whidbey";
  req: PlanRequest;
  now: number;
  referenceTime: number;
  corridorStatus: CorridorLiveStatus;
  driveWhidbeyToClinton: { durationMinutes: number; distanceMiles: number };
  driveMukilteoToMainland: { durationMinutes: number; distanceMiles: number };
}): PlannedRoute[] {
  const { direction, req, now, referenceTime, corridorStatus, driveWhidbeyToClinton, driveMukilteoToMainland } =
    params;

  const isToMainland = direction === "whidbey-to-mainland";
  const firstDrive = isToMainland ? driveWhidbeyToClinton : driveMukilteoToMainland;
  const secondDrive = isToMainland ? driveMukilteoToMainland : driveWhidbeyToClinton;
  const ferryList = isToMainland
    ? corridorStatus.ferry.clintonToMukilteo
    : corridorStatus.ferry.mukilteoToClinton;
  const ferryWait = isToMainland
    ? corridorStatus.ferry.clintonWait
    : corridorStatus.ferry.mukilteoWait;
  const manualExtraMin = req.extraFerryBackupMinutes ?? 0;
  const totalWaitMin = ferryWait.waitMinutes + manualExtraMin;
  const fromTerminal = isToMainland ? "Clinton Ferry Terminal" : "Mukilteo Ferry Terminal";
  const toTerminal = isToMainland ? "Mukilteo Ferry Terminal" : "Clinton Ferry Terminal";

  // Helper to match a sailing with WSDOT live drive-up vehicle space count
  const findSpaceForFerry = (ferry: LiveDeparture) =>
    ferryWait.upcomingSpaces?.find(
      (s) => Math.abs(s.departureTime - ferry.scheduledTime) <= 10 * 60_000
    );

  // Earliest time car can be loaded onto a boat = referenceTime + drive + live queue wait + manual override
  const earliestBoardMs = referenceTime + (firstDrive.durationMinutes + totalWaitMin) * 60_000;

  // Skip sailings that WSDOT already reports as FULL (<= 5 vehicle spaces remaining)
  const nonFullFerries = ferryList.filter((f) => {
    const space = findSpaceForFerry(f);
    return !space || space.driveUpSpaces > 5;
  });

  const ferry1 = findOrEstimateFerry(
    nonFullFerries.length > 0 ? nonFullFerries : ferryList,
    earliestBoardMs,
    isToMainland ? "clinton-to-mukilteo" : "mukilteo-to-clinton"
  );
  const ferry2 = findOrEstimateFerry(
    nonFullFerries.length > 0 ? nonFullFerries : ferryList,
    ferry1.predictedTime + 25 * 60_000,
    isToMainland ? "clinton-to-mukilteo" : "mukilteo-to-clinton"
  );

  const effectiveFerryWait = {
    ...ferryWait,
    waitMinutes: totalWaitMin,
    extraBackupMinutes: ferryWait.extraBackupMinutes + manualExtraMin,
    waitDescription:
      manualExtraMin > 0
        ? `${ferryWait.waitDescription} (+${manualExtraMin}m tollbooth backup added)`
        : ferryWait.waitDescription,
  };

  const makeDrivingRoute = (ferry: LiveDeparture, idx: number): PlannedRoute => {
    const space = findSpaceForFerry(ferry);
    const arriveTerminalAt = ferry.predictedTime - totalWaitMin * 60_000;
    const leaveAt = arriveTerminalAt - firstDrive.durationMinutes * 60_000;
    const ferryArriveAt = ferry.predictedTime + FERRY_CROSSING_MIN * 60_000;
    const unloadBufferMin = 5;
    const secondDriveDepart = ferryArriveAt + unloadBufferMin * 60_000;
    const arriveAt = secondDriveDepart + secondDrive.durationMinutes * 60_000;
    const leaveInMinutes = Math.round((leaveAt - now) / 60_000);

    const advisories: RerouteAdvisory[] = [];
    if (totalWaitMin >= 30 || ferryWait.backupBoats > 0) {
      advisories.push({
        severity: totalWaitMin >= 45 || ferryWait.backupBoats >= 1 ? "critical" : "warning",
        title: `Ferry Backup Traffic (~${totalWaitMin} min wait added)`,
        message: effectiveFerryWait.waitDescription,
        suggestedAction: "Switch to Transit mode (walk-on ferry) to bypass the vehicle line.",
      });
    }
    if (ferry.delayMinutes >= 5) {
      advisories.push({
        severity: "warning",
        title: `Ferry Running ${ferry.delayMinutes} Min Late`,
        message: `${ferry.routeName} is currently delayed.`,
        suggestedAction: "Check next sailing or allow extra arrival buffer.",
      });
    }

    const ferrySpaceNote = space
      ? `Live WSDOT: ${space.driveUpSpaces}/${space.maxSpaces} vehicle spaces open (${space.percentFull}% full)`
      : effectiveFerryWait.waitDescription;

    const legs: RouteLeg[] = [
      {
        id: `drive-1-${idx}`,
        type: "drive",
        lineName: "Drive to Ferry",
        from: req.origin.label,
        to: fromTerminal,
        departTime: leaveAt,
        arriveTime: arriveTerminalAt,
        durationMinutes: firstDrive.durationMinutes,
        distanceMiles: firstDrive.distanceMiles,
        delayMinutes: 0,
        status: "on-time",
        isLive: false,
        notes: `Arrive ${totalWaitMin} min before sailing (${
          manualExtraMin > 0 ? `includes +${manualExtraMin}m tollbooth backup` : "live WSDOT queue"
        })`,
      },
      {
        id: `ferry-drive-${idx}`,
        type: "ferry-drive",
        agency: "WSF",
        lineName: ferry.routeName,
        from: fromTerminal,
        to: toTerminal,
        departTime: ferry.predictedTime,
        arriveTime: ferryArriveAt,
        durationMinutes: FERRY_CROSSING_MIN,
        delayMinutes: ferry.delayMinutes,
        status: ferry.status,
        isLive: ferry.isLive || Boolean(space),
        waitMinutesBefore: totalWaitMin,
        notes: ferrySpaceNote,
      },
      {
        id: `drive-2-${idx}`,
        type: "drive",
        lineName: "Drive to Destination",
        from: toTerminal,
        to: req.destination.label,
        departTime: secondDriveDepart,
        arriveTime: arriveAt,
        durationMinutes: secondDrive.durationMinutes,
        distanceMiles: secondDrive.distanceMiles,
        delayMinutes: 0,
        status: "on-time",
        isLive: false,
        notes: "Includes 5 min ferry offload",
      },
    ];

    return {
      id: `driving-${idx}-${ferry.id}`,
      title: idx === 0 ? `Drive via ${fromTerminal.split(" ")[0]} Ferry` : `Next Sailing Backup`,
      subtitle: `${totalWaitMin}m queue${
        space ? ` • ${space.driveUpSpaces}/${space.maxSpaces} spaces` : ""
      } • ${Math.round((arriveAt - leaveAt) / 60_000)} min door-to-door`,
      badge: idx === 0 ? "Next Catchable Boat" : "Backup Sailing",
      recommended: false,
      mode: "driving",
      leaveAt,
      arriveAt,
      totalMinutes: Math.round((arriveAt - leaveAt) / 60_000),
      leaveInMinutes,
      urgency: computeUrgency(leaveInMinutes),
      status: worstLegStatus(legs),
      legs,
      advisories,
      ferryWait: effectiveFerryWait,
    };
  };

  return [makeDrivingRoute(ferry1, 0), makeDrivingRoute(ferry2, 1)];
}

function buildWhidbeyToMainlandTransitRoutes(params: {
  req: PlanRequest;
  now: number;
  referenceTime: number;
  corridorStatus: CorridorLiveStatus;
  selectedPR: ParkAndRide & { driveMinutes: number; distanceMiles: number };
  clintonPR: ParkAndRide & { driveMinutes: number; distanceMiles: number };
  mainlandPoint: { lat: number; lon: number };
}): PlannedRoute[] {
  const { req, now, referenceTime, corridorStatus, selectedPR, clintonPR, mainlandPoint } = params;
  const routes: PlannedRoute[] = [];

  const route1Op = isIslandTransitOperating(referenceTime);
  const route1Departures = buildRoute1ToClintonDepartures(
    selectedPR,
    corridorStatus.ferry.clintonToMukilteo,
    referenceTime
  );

  // Estimate last-mile walk/transit from King St or Westlake to actual destination
  const distFromWestlake = haversineMiles(KEY_HUBS.westlakeStation, mainlandPoint);
  const distFromKingSt = haversineMiles(KEY_HUBS.kingStreetStation, mainlandPoint);
  const lastMileFromWestlakeMin = Math.min(25, Math.max(4, Math.round(distFromWestlake * 12)));
  const lastMileFromKingStMin = Math.min(25, Math.max(5, Math.round(distFromKingSt * 12)));

  // Helper to build mainland legs after arriving at Mukilteo Ferry
  const attachMainlandAndCreateRoutes = (
    islandLegs: RouteLeg[],
    ferry: LiveDeparture,
    islandTitle: string,
    prUsed: ParkAndRide,
    extraAdvisories: RerouteAdvisory[] = []
  ) => {
    const ferryArriveMukilteo = ferry.predictedTime + FERRY_CROSSING_MIN * 60_000;

    // Option 1: Sounder N Line (Mukilteo Station -> King Street Station)
    const sounder = findNextDeparture(
      corridorStatus.sounderNLine.southbound,
      ferryArriveMukilteo + WALK_FERRY_TO_SOUNDER_MIN * 60_000
    );

    if (sounder && sounder.predictedTime - ferryArriveMukilteo <= 45 * 60_000) {
      const transferWait = Math.round((sounder.predictedTime - ferryArriveMukilteo) / 60_000);
      const sounderArriveKing = sounder.predictedTime + SOUNDER_MUKILTEO_TO_SEATTLE_MIN * 60_000;
      const finalArrive = sounderArriveKing + lastMileFromKingStMin * 60_000;

      const advisories = [...extraAdvisories];
      if (transferWait < 8) {
        advisories.push({
          severity: "warning",
          title: `Tight ${transferWait}-Min Transfer to Sounder`,
          message: "Walk briskly from Mukilteo Ferry to Mukilteo Sounder platform.",
          suggestedAction: "If the ferry is delayed, take CT 117 → Link 1 Line right outside the terminal.",
        });
      }
      if (sounder.delayMinutes >= 5) {
        advisories.push({
          severity: "warning",
          title: `Sounder N Line Delayed (+${sounder.delayMinutes}m)`,
          message: "Live train tracking shows a delay on Sounder N Line.",
          suggestedAction: "Compare with CT 117 → Link 1 Line below if delay worsens.",
        });
      }

      const legs: RouteLeg[] = [
        ...islandLegs,
        {
          id: `ferry-walk-${ferry.id}`,
          type: "ferry-walk",
          agency: "WSF",
          lineName: "Clinton – Mukilteo Ferry (Walk-on)",
          from: "Clinton Ferry Terminal",
          to: "Mukilteo Ferry Terminal",
          departTime: ferry.predictedTime,
          arriveTime: ferryArriveMukilteo,
          durationMinutes: FERRY_CROSSING_MIN,
          delayMinutes: ferry.delayMinutes,
          status: ferry.status,
          isLive: ferry.isLive,
          notes: "Walk-on passengers skip the car line",
        },
        {
          id: `sounder-${sounder.id}`,
          type: "train",
          agency: "Sound Transit",
          lineName: "Sounder N Line",
          from: "Mukilteo Station",
          to: "King Street Station",
          departTime: sounder.predictedTime,
          arriveTime: sounderArriveKing,
          durationMinutes: SOUNDER_MUKILTEO_TO_SEATTLE_MIN,
          delayMinutes: sounder.delayMinutes,
          status: sounder.status,
          isLive: sounder.isLive,
          waitMinutesBefore: transferWait,
          notes: "6 min walk from ferry dock to Sounder platform",
        },
        {
          id: `final-walk-king-${sounder.id}`,
          type: "walk",
          lineName: distFromKingSt > 1.2 ? "Local Transit / Walk" : "Walk to Destination",
          from: "King Street Station",
          to: req.destination.label,
          departTime: sounderArriveKing,
          arriveTime: finalArrive,
          durationMinutes: lastMileFromKingStMin,
          delayMinutes: 0,
          status: "on-time",
          isLive: false,
        },
      ];

      const leaveAt = legs[0].departTime;
      const leaveInMinutes = Math.round((leaveAt - now) / 60_000);
      routes.push({
        id: `whidbey-sounder-${prUsed.id}-${ferry.id}`,
        title: `${islandTitle} → Ferry → Sounder N Line`,
        subtitle: `Direct train to Downtown Seattle • ${Math.round((finalArrive - leaveAt) / 60_000)} min total`,
        badge: "Fastest Peak Train",
        recommended: false,
        mode: "transit",
        leaveAt,
        arriveAt: finalArrive,
        totalMinutes: Math.round((finalArrive - leaveAt) / 60_000),
        leaveInMinutes,
        urgency: computeUrgency(leaveInMinutes),
        status: worstLegStatus(legs),
        legs,
        advisories,
        parkAndRide: prUsed,
      });
    }

    // Option 2: Community Transit 117 -> Link 1 Line (all-day reliable backbone)
    const ct117 = findOrEstimateCT117(
      corridorStatus.communityTransit117.southbound,
      ferryArriveMukilteo + WALK_FERRY_TO_BUS_MIN * 60_000,
      "Lynnwood City Center Station"
    );
    const ctWait = Math.round((ct117.predictedTime - ferryArriveMukilteo) / 60_000);
    const ctArriveLynnwood = ct117.predictedTime + CT117_MUKILTEO_TO_LYNNWOOD_MIN * 60_000;
    const linkDepart = ctArriveLynnwood + Math.ceil(corridorStatus.link1Line.headwayMinutes / 2) * 60_000;
    const linkArriveWestlake = linkDepart + LINK_LYNNWOOD_TO_WESTLAKE_MIN * 60_000;
    const finalArriveBus = linkArriveWestlake + lastMileFromWestlakeMin * 60_000;

    const busAdvisories = [...extraAdvisories];
    if (ct117.delayMinutes >= 5) {
      busAdvisories.push({
        severity: "warning",
        title: `CT Route 117 Delayed (+${ct117.delayMinutes}m)`,
        message: "Live bus tracking shows Route 117 is behind schedule.",
        suggestedAction: "Link 1 Line runs every 8–10 min at Lynnwood so your rail transfer remains safe.",
      });
    }

    const busLegs: RouteLeg[] = [
      ...islandLegs,
      {
        id: `ferry-walk-bus-${ferry.id}`,
        type: "ferry-walk",
        agency: "WSF",
        lineName: "Clinton – Mukilteo Ferry (Walk-on)",
        from: "Clinton Ferry Terminal",
        to: "Mukilteo Ferry Terminal",
        departTime: ferry.predictedTime,
        arriveTime: ferryArriveMukilteo,
        durationMinutes: FERRY_CROSSING_MIN,
        delayMinutes: ferry.delayMinutes,
        status: ferry.status,
        isLive: ferry.isLive,
        notes: "Walk-on passengers skip the car line",
      },
      {
        id: `ct117-${ct117.id}`,
        type: "bus",
        agency: "Community Transit",
        lineName: "Route 117",
        from: "Mukilteo Ferry / Station",
        to: "Lynnwood City Center Station",
        departTime: ct117.predictedTime,
        arriveTime: ctArriveLynnwood,
        durationMinutes: CT117_MUKILTEO_TO_LYNNWOOD_MIN,
        delayMinutes: ct117.delayMinutes,
        status: ct117.status,
        isLive: ct117.isLive,
        waitMinutesBefore: ctWait,
        notes: "Board at 1st St & Mukilteo Station outside terminal",
      },
      {
        id: `link1-${linkDepart}`,
        type: "light-rail",
        agency: "Sound Transit",
        lineName: "Link 1 Line",
        from: "Lynnwood City Center Station",
        to: "Westlake Station (Downtown Seattle)",
        departTime: linkDepart,
        arriveTime: linkArriveWestlake,
        durationMinutes: LINK_LYNNWOOD_TO_WESTLAKE_MIN,
        delayMinutes: 0,
        status: corridorStatus.link1Line.health,
        isLive: true,
        waitMinutesBefore: Math.ceil(corridorStatus.link1Line.headwayMinutes / 2),
        notes: `Trains every ${corridorStatus.link1Line.headwayMinutes} min`,
      },
      {
        id: `final-walk-westlake-${linkDepart}`,
        type: "walk",
        lineName: distFromWestlake > 1.2 ? "Local Transit / Walk" : "Walk to Destination",
        from: "Westlake Station",
        to: req.destination.label,
        departTime: linkArriveWestlake,
        arriveTime: finalArriveBus,
        durationMinutes: lastMileFromWestlakeMin,
        delayMinutes: 0,
        status: "on-time",
        isLive: false,
      },
    ];

    const leaveAtBus = busLegs[0].departTime;
    const leaveInMinBus = Math.round((leaveAtBus - now) / 60_000);

    routes.push({
      id: `whidbey-bus-link-${prUsed.id}-${ferry.id}`,
      title: `${islandTitle} → Ferry → CT 117 + Link 1 Line`,
      subtitle: `All-day bus + light rail • ${Math.round((finalArriveBus - leaveAtBus) / 60_000)} min total`,
      badge: corridorStatus.sounderNLine.southbound.length === 0 ? "Best All-Day Transit" : "All-Day Rail Backup",
      recommended: false,
      mode: "transit",
      leaveAt: leaveAtBus,
      arriveAt: finalArriveBus,
      totalMinutes: Math.round((finalArriveBus - leaveAtBus) / 60_000),
      leaveInMinutes: leaveInMinBus,
      urgency: computeUrgency(leaveInMinBus),
      status: worstLegStatus(busLegs),
      legs: busLegs,
      advisories: busAdvisories,
      parkAndRide: prUsed,
    });
  };

  // Path 1: Drive to nearest Park & Ride -> Island Transit Route 1 -> Ferry
  if (route1Op.operating && route1Departures.length > 0) {
    const earliestBusMs = referenceTime + (selectedPR.driveMinutes + 4) * 60_000;
    const bus = findNextDeparture(route1Departures, earliestBusMs);
    if (bus) {
      const busArriveClinton = bus.predictedTime + selectedPR.route1MinutesToClinton * 60_000;
      const ferry = findOrEstimateFerry(
        corridorStatus.ferry.clintonToMukilteo,
        busArriveClinton + 4 * 60_000,
        "clinton-to-mukilteo"
      );
      const parkBufferMin = 4;
      const leaveHomeAt = bus.predictedTime - (selectedPR.driveMinutes + parkBufferMin) * 60_000;

      const islandLegs: RouteLeg[] = [
        {
          id: `drive-pr-${selectedPR.id}`,
          type: "drive",
          lineName: "Drive to Park & Ride",
          from: req.origin.label,
          to: selectedPR.name,
          departTime: leaveHomeAt,
          arriveTime: bus.predictedTime - parkBufferMin * 60_000,
          durationMinutes: selectedPR.driveMinutes,
          distanceMiles: selectedPR.distanceMiles,
          delayMinutes: 0,
          status: "on-time",
          isLive: false,
          notes: "Includes 4 min buffer to park & walk to Route 1 stop",
        },
        {
          id: `island-r1-${bus.id}`,
          type: "bus",
          agency: "Island Transit",
          lineName: "Route 1 (Fare-Free)",
          from: selectedPR.name,
          to: "Clinton Ferry Terminal",
          departTime: bus.predictedTime,
          arriveTime: busArriveClinton,
          durationMinutes: selectedPR.route1MinutesToClinton,
          delayMinutes: bus.delayMinutes,
          status: bus.status,
          isLive: bus.isLive,
          waitMinutesBefore: parkBufferMin,
          notes: "Drops off directly at Clinton Ferry walk-on lane",
        },
      ];

      attachMainlandAndCreateRoutes(islandLegs, ferry, `Route 1 (${selectedPR.name.split(" ")[0]})`, selectedPR);
    }
  }

  // Path 2: Direct drive to Clinton Park & Ride (or drop-off) -> Walk-on Ferry
  // Account for SR 525 ferry-queue spillover when Clinton has heavy/severe vehicle backups
  const sr525SpilloverMin =
    corridorStatus.ferry.clintonWait.backupLevel === "severe"
      ? 10
      : corridorStatus.ferry.clintonWait.backupLevel === "heavy"
      ? 6
      : 0;
  const clintonApproachMin = clintonPR.driveMinutes + sr525SpilloverMin;
  const earliestClintonFerry = referenceTime + (clintonApproachMin + WALK_FERRY_BOARDING_MIN + 4) * 60_000;
  const directFerry = findOrEstimateFerry(
    corridorStatus.ferry.clintonToMukilteo,
    earliestClintonFerry,
    "clinton-to-mukilteo"
  );
  const directLeaveAt = directFerry.predictedTime - (clintonApproachMin + WALK_FERRY_BOARDING_MIN + 4) * 60_000;
  const directIslandLegs: RouteLeg[] = [
    {
      id: "drive-clinton-pr",
      type: "drive",
      lineName: "Drive to Clinton P&R / Walk-on",
      from: req.origin.label,
      to: "Clinton Park & Ride / Ferry",
      departTime: directLeaveAt,
      arriveTime: directFerry.predictedTime - (WALK_FERRY_BOARDING_MIN + 4) * 60_000,
      durationMinutes: clintonApproachMin,
      distanceMiles: clintonPR.distanceMiles,
      delayMinutes: sr525SpilloverMin,
      status: sr525SpilloverMin > 0 ? "delayed" : "on-time",
      isLive: sr525SpilloverMin > 0,
      notes:
        sr525SpilloverMin > 0
          ? `Includes +${sr525SpilloverMin}m SR 525 ferry backup traffic; park at Clinton P&R & walk on`
          : "Park at Clinton P&R or quick drop-off; 6 min walk/shuttle to terminal",
    },
  ];

  attachMainlandAndCreateRoutes(
    directIslandLegs,
    directFerry,
    "Clinton P&R Walk-on",
    clintonPR,
    !route1Op.operating
      ? [
          {
            severity: "info",
            title: "Route 1 Outside Operating Hours",
            message: corridorStatus.islandTransitRoute1.summary,
            suggestedAction: "Using Clinton Park & Ride walk-on option.",
          },
        ]
      : []
  );

  return routes;
}

function buildMainlandToWhidbeyTransitRoutes(params: {
  req: PlanRequest;
  now: number;
  referenceTime: number;
  corridorStatus: CorridorLiveStatus;
  selectedPR: ParkAndRide & { driveMinutes: number; distanceMiles: number };
  mainlandPoint: { lat: number; lon: number };
}): PlannedRoute[] {
  const { req, now, referenceTime, corridorStatus, selectedPR, mainlandPoint } = params;
  const routes: PlannedRoute[] = [];

  const distToWestlake = haversineMiles(mainlandPoint, KEY_HUBS.westlakeStation);
  const distToKingSt = haversineMiles(mainlandPoint, KEY_HUBS.kingStreetStation);
  const firstMileWestlakeMin = Math.min(25, Math.max(5, Math.round(distToWestlake * 12)));
  const firstMileKingStMin = Math.min(25, Math.max(5, Math.round(distToKingSt * 12)));

  const buildReturnFromMukilteo = (
    mainlandLegs: RouteLeg[],
    arriveMukilteoMs: number,
    titlePrefix: string
  ) => {
    const ferry = findOrEstimateFerry(
      corridorStatus.ferry.mukilteoToClinton,
      arriveMukilteoMs + WALK_FERRY_BOARDING_MIN * 60_000,
      "mukilteo-to-clinton"
    );
    const ferryWait = Math.round((ferry.predictedTime - arriveMukilteoMs) / 60_000);
    const ferryArriveClinton = ferry.predictedTime + FERRY_CROSSING_MIN * 60_000;

    const r1FromClinton = buildRoute1FromClintonDepartures(
      [ferry],
      ferryArriveClinton - 5 * 60_000
    );
    const r1Bus = r1FromClinton[0];

    const whidbeyLegs: RouteLeg[] = [
      {
        id: `ferry-ret-${ferry.id}`,
        type: "ferry-walk",
        agency: "WSF",
        lineName: "Mukilteo – Clinton Ferry (Walk-on)",
        from: "Mukilteo Ferry Terminal",
        to: "Clinton Ferry Terminal",
        departTime: ferry.predictedTime,
        arriveTime: ferryArriveClinton,
        durationMinutes: FERRY_CROSSING_MIN,
        delayMinutes: ferry.delayMinutes,
        status: ferry.status,
        isLive: ferry.isLive,
        waitMinutesBefore: ferryWait,
      },
    ];

    let finalArrive = ferryArriveClinton;
    const advisories: RerouteAdvisory[] = [];

    if (r1Bus) {
      const busArrivePR = r1Bus.predictedTime + selectedPR.route1MinutesToClinton * 60_000;
      const driveHomeStart = busArrivePR + 3 * 60_000;
      finalArrive = driveHomeStart + selectedPR.driveMinutes * 60_000;
      whidbeyLegs.push(
        {
          id: `r1-ret-${r1Bus.id}`,
          type: "bus",
          agency: "Island Transit",
          lineName: "Route 1 (Fare-Free)",
          from: "Clinton Ferry Terminal",
          to: selectedPR.name,
          departTime: r1Bus.predictedTime,
          arriveTime: busArrivePR,
          durationMinutes: selectedPR.route1MinutesToClinton,
          delayMinutes: 0,
          status: r1Bus.status,
          isLive: false,
          waitMinutesBefore: Math.round((r1Bus.predictedTime - ferryArriveClinton) / 60_000),
        },
        {
          id: `drive-home-${selectedPR.id}`,
          type: "drive",
          lineName: "Drive from Park & Ride",
          from: selectedPR.name,
          to: req.destination.label,
          departTime: driveHomeStart,
          arriveTime: finalArrive,
          durationMinutes: selectedPR.driveMinutes,
          distanceMiles: selectedPR.distanceMiles,
          delayMinutes: 0,
          status: "on-time",
          isLive: false,
        }
      );
    } else {
      advisories.push({
        severity: "info",
        title: "No Route 1 Bus After This Ferry",
        message: "Island Transit Route 1 is outside operating hours when this ferry lands at Clinton.",
        suggestedAction: "Plan a pickup or parked car at Clinton Park & Ride.",
      });
      const driveStart = ferryArriveClinton + 5 * 60_000;
      finalArrive = driveStart + selectedPR.driveMinutes * 60_000;
      whidbeyLegs.push({
        id: "drive-home-clinton",
        type: "drive",
        lineName: "Drive from Clinton Ferry / P&R",
        from: "Clinton Ferry Terminal",
        to: req.destination.label,
        departTime: driveStart,
        arriveTime: finalArrive,
        durationMinutes: selectedPR.driveMinutes,
        distanceMiles: selectedPR.distanceMiles,
        delayMinutes: 0,
        status: "on-time",
        isLive: false,
      });
    }

    const legs = [...mainlandLegs, ...whidbeyLegs];
    const leaveAt = legs[0].departTime;
    const leaveInMinutes = Math.round((leaveAt - now) / 60_000);

    routes.push({
      id: `ret-${titlePrefix}-${ferry.id}`,
      title: `${titlePrefix} → Ferry → ${r1Bus ? "Route 1" : "Clinton Pickup"}`,
      subtitle: `${Math.round((finalArrive - leaveAt) / 60_000)} min total`,
      recommended: false,
      mode: "transit",
      leaveAt,
      arriveAt: finalArrive,
      totalMinutes: Math.round((finalArrive - leaveAt) / 60_000),
      leaveInMinutes,
      urgency: computeUrgency(leaveInMinutes),
      status: worstLegStatus(legs),
      legs,
      advisories,
      parkAndRide: selectedPR,
    });
  };

  // Return Option 1: Sounder N Line northbound (King Street -> Mukilteo)
  const sounderNB = findNextDeparture(
    corridorStatus.sounderNLine.northbound,
    referenceTime + firstMileKingStMin * 60_000
  );
  if (sounderNB && sounderNB.predictedTime - referenceTime <= 90 * 60_000) {
    const leaveAt = sounderNB.predictedTime - firstMileKingStMin * 60_000;
    const arriveMukilteo = sounderNB.predictedTime + SOUNDER_MUKILTEO_TO_SEATTLE_MIN * 60_000;
    buildReturnFromMukilteo(
      [
        {
          id: "walk-to-king",
          type: "walk",
          lineName: distToKingSt > 1.2 ? "Local Transit / Walk" : "Walk to King Street",
          from: req.origin.label,
          to: "King Street Station",
          departTime: leaveAt,
          arriveTime: sounderNB.predictedTime,
          durationMinutes: firstMileKingStMin,
          delayMinutes: 0,
          status: "on-time",
          isLive: false,
        },
        {
          id: `sounder-nb-${sounderNB.id}`,
          type: "train",
          agency: "Sound Transit",
          lineName: "Sounder N Line (Northbound)",
          from: "King Street Station",
          to: "Mukilteo Station",
          departTime: sounderNB.predictedTime,
          arriveTime: arriveMukilteo,
          durationMinutes: SOUNDER_MUKILTEO_TO_SEATTLE_MIN,
          delayMinutes: sounderNB.delayMinutes,
          status: sounderNB.status,
          isLive: sounderNB.isLive,
        },
      ],
      arriveMukilteo,
      "Sounder N Line"
    );
  }

  // Return Option 2: Link 1 Line -> CT 117 -> Mukilteo Ferry
  const linkDepart = referenceTime + (firstMileWestlakeMin + 4) * 60_000;
  const linkArriveLynnwood = linkDepart + LINK_LYNNWOOD_TO_WESTLAKE_MIN * 60_000;
  const ct117NB = findOrEstimateCT117(
    corridorStatus.communityTransit117.northbound,
    linkArriveLynnwood + 5 * 60_000,
    "Mukilteo Ferry"
  );
  const ctArriveMukilteo = ct117NB.predictedTime + CT117_MUKILTEO_TO_LYNNWOOD_MIN * 60_000;

  buildReturnFromMukilteo(
    [
      {
        id: "walk-to-westlake",
        type: "walk",
        lineName: distToWestlake > 1.2 ? "Local Transit / Walk" : "Walk to Link Station",
        from: req.origin.label,
        to: "Westlake Station",
        departTime: linkDepart - firstMileWestlakeMin * 60_000,
        arriveTime: linkDepart,
        durationMinutes: firstMileWestlakeMin,
        delayMinutes: 0,
        status: "on-time",
        isLive: false,
      },
      {
        id: `link-nb-${linkDepart}`,
        type: "light-rail",
        agency: "Sound Transit",
        lineName: "Link 1 Line (Northbound)",
        from: "Westlake Station",
        to: "Lynnwood City Center Station",
        departTime: linkDepart,
        arriveTime: linkArriveLynnwood,
        durationMinutes: LINK_LYNNWOOD_TO_WESTLAKE_MIN,
        delayMinutes: 0,
        status: corridorStatus.link1Line.health,
        isLive: true,
      },
      {
        id: `ct117-nb-${ct117NB.id}`,
        type: "bus",
        agency: "Community Transit",
        lineName: "Route 117",
        from: "Lynnwood City Center Station",
        to: "Mukilteo Ferry Terminal",
        departTime: ct117NB.predictedTime,
        arriveTime: ctArriveMukilteo,
        durationMinutes: CT117_MUKILTEO_TO_LYNNWOOD_MIN,
        delayMinutes: ct117NB.delayMinutes,
        status: ct117NB.status,
        isLive: ct117NB.isLive,
        waitMinutesBefore: Math.round((ct117NB.predictedTime - linkArriveLynnwood) / 60_000),
      },
    ],
    ctArriveMukilteo,
    "Link 1 Line + CT 117"
  );

  return routes;
}
