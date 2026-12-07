import { BackupSeverity, FerrySailingSpace, FerryWaitInfo } from "./types";

const WSF_TERMINALS_BASE = "https://wsdot.wa.gov/ferries/api/terminals/rest";
const WSF_VESSELS_BASE = "https://wsdot.wa.gov/ferries/api/vessels/rest";

const TERMINAL_IDS = {
  Clinton: 5,
  Mukilteo: 14,
} as const;

const CAMERA_URLS = {
  Clinton: "https://wsdot.com/ferries/vesselwatch/TerminalDetail.aspx?terminalid=5",
  Mukilteo: "https://wsdot.com/ferries/vesselwatch/TerminalDetail.aspx?terminalid=14",
} as const;

export function isWsfApiConfigured(): boolean {
  // WSDOT public REST endpoints for terminal space/wait/vessels are live without a key,
  // and optionally accept WSF_API_ACCESS_CODE if provided.
  return true;
}

function withOptionalKey(url: string): string {
  const code = process.env.WSF_API_ACCESS_CODE?.trim();
  return code ? `${url}?apiaccesscode=${encodeURIComponent(code)}` : url;
}

function parseDotNetDate(raw?: string): number | null {
  if (!raw) return null;
  const match = raw.match(/\/Date\((\d+)/);
  return match ? parseInt(match[1], 10) : null;
}

/**
 * Fallback estimate if WSDOT REST API is unreachable.
 */
function estimateWaitInfo(terminal: "Clinton" | "Mukilteo"): FerryWaitInfo {
  const now = new Date();
  const ptStr = now.toLocaleString("en-US", {
    timeZone: "America/Los_Angeles",
    hour12: false,
    weekday: "short",
    hour: "2-digit",
  });
  const isWeekend = /Sat|Sun/i.test(ptStr);
  const hourMatch = ptStr.match(/(\d{2})$/);
  const hour = hourMatch ? parseInt(hourMatch[1], 10) : now.getHours();

  let waitMinutes = 15;
  let extraBackupMinutes = 0;
  let backupBoats = 0;
  let backupLevel: BackupSeverity = "light";
  let desc = "Normal drive-up queue (~15 min)";

  if (!isWeekend) {
    if (terminal === "Clinton" && hour >= 6 && hour <= 9) {
      waitMinutes = 35;
      extraBackupMinutes = 20;
      backupBoats = 1;
      backupLevel = "heavy";
      desc = "Morning commuter peak — expect ~1 boat wait (~35 min)";
    } else if (terminal === "Mukilteo" && hour >= 15 && hour <= 18) {
      waitMinutes = 40;
      extraBackupMinutes = 25;
      backupBoats = 1;
      backupLevel = "heavy";
      desc = "Evening commuter peak — expect 1–2 boat wait (~40 min)";
    }
  } else if (hour >= 10 && hour <= 18) {
    waitMinutes = 45;
    extraBackupMinutes = 30;
    backupBoats = 1;
    backupLevel = "heavy";
    desc = "Weekend daytime peak — expect 1–2 boat wait (~45 min)";
  }

  return {
    terminal,
    waitMinutes,
    extraBackupMinutes,
    backupBoats,
    backupLevel,
    waitDescription: `${desc} (estimated — live WSDOT feed temporarily unavailable)`,
    isLiveWsfApi: false,
    cameraUrl: CAMERA_URLS[terminal],
  };
}

interface WsfSailingSpaceResponse {
  DepartingSpaces?: Array<{
    Departure?: string;
    DriveUpSpaceCount?: number;
    MaxSpaceCount?: number;
    SpaceForArrivalTerminals?: Array<{
      TerminalName?: string;
      DriveUpSpaceCount?: number;
      MaxSpaceCount?: number;
    }>;
  }>;
}

export async function fetchFerryWaitInfo(terminal: "Clinton" | "Mukilteo"): Promise<FerryWaitInfo> {
  const termId = TERMINAL_IDS[terminal];
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4500);

    const spacesRes = await fetch(
      withOptionalKey(`${WSF_TERMINALS_BASE}/terminalsailingspace/${termId}`),
      {
        signal: controller.signal,
        next: { revalidate: 60 },
      }
    );
    clearTimeout(timeout);

    if (!spacesRes.ok) {
      return estimateWaitInfo(terminal);
    }

    const spaceData = (await spacesRes.json()) as WsfSailingSpaceResponse;
    const rawSailings = spaceData?.DepartingSpaces ?? [];

    const upcomingSpaces: FerrySailingSpace[] = [];
    for (const s of rawSailings.slice(0, 6)) {
      const depMs = parseDotNetDate(s.Departure);
      const arrival = s.SpaceForArrivalTerminals?.[0];
      const driveUp = arrival?.DriveUpSpaceCount ?? s.DriveUpSpaceCount;
      const max = arrival?.MaxSpaceCount ?? s.MaxSpaceCount;
      if (depMs && typeof driveUp === "number" && typeof max === "number" && max > 0) {
        const clamped = Math.max(0, Math.min(max, driveUp));
        const percentFull = Math.round(((max - clamped) / max) * 100);
        upcomingSpaces.push({
          departureTime: depMs,
          driveUpSpaces: clamped,
          maxSpaces: max,
          percentFull,
        });
      }
    }

    if (upcomingSpaces.length === 0) {
      return estimateWaitInfo(terminal);
    }

    const first = upcomingSpaces[0];
    // Count how many consecutive upcoming sailings are effectively full (<= 5 spaces left)
    let fullBoats = 0;
    for (const s of upcomingSpaces) {
      if (s.driveUpSpaces <= 5) {
        fullBoats++;
      } else {
        break;
      }
    }

    const baseBoardingMin = 15;
    let extraBackupMinutes = 0;
    let backupLevel: BackupSeverity = "light";
    let statusLabel = "";

    if (fullBoats >= 2) {
      extraBackupMinutes = fullBoats * 30;
      backupLevel = "severe";
      statusLabel = `Severe backup: ${fullBoats} boats full (+${extraBackupMinutes}m wait)`;
    } else if (fullBoats === 1) {
      extraBackupMinutes = 30;
      backupLevel = "severe";
      statusLabel = `1 boat full — next sailing has ${upcomingSpaces[1]?.driveUpSpaces ?? "?"} spaces (+30m wait)`;
    } else if (first.percentFull >= 80) {
      extraBackupMinutes = 20;
      backupLevel = "heavy";
      statusLabel = `Heavy line: only ${first.driveUpSpaces}/${first.maxSpaces} spaces left on next boat (+20m)`;
    } else if (first.percentFull >= 50) {
      extraBackupMinutes = 10;
      backupLevel = "moderate";
      statusLabel = `Moderate line: ${first.driveUpSpaces}/${first.maxSpaces} spaces open (+10m)`;
    } else {
      extraBackupMinutes = 0;
      backupLevel = "light";
      statusLabel = `Light traffic: ${first.driveUpSpaces}/${first.maxSpaces} drive-up spaces open`;
    }

    const waitMinutes = baseBoardingMin + extraBackupMinutes;

    return {
      terminal,
      waitMinutes,
      extraBackupMinutes,
      backupBoats: fullBoats,
      backupLevel,
      waitDescription: statusLabel,
      nextSailingSpaces: first.driveUpSpaces,
      maxSpaces: first.maxSpaces,
      upcomingSpaces,
      isLiveWsfApi: true,
      cameraUrl: CAMERA_URLS[terminal],
    };
  } catch {
    return estimateWaitInfo(terminal);
  }
}

export async function fetchWsfVesselSummary(): Promise<string | undefined> {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4000);
    const res = await fetch(withOptionalKey(`${WSF_VESSELS_BASE}/vessellocations`), {
      signal: controller.signal,
      next: { revalidate: 60 },
    });
    clearTimeout(timeout);
    if (!res.ok) return undefined;

    const vessels = (await res.json()) as Array<{
      VesselName?: string;
      DepartingTerminalID?: number;
      ArrivingTerminalID?: number;
      AtDock?: boolean;
      InService?: boolean;
    }>;

    const routeVessels = vessels.filter(
      (v) =>
        v.InService &&
        ((v.DepartingTerminalID === 5 && v.ArrivingTerminalID === 14) ||
          (v.DepartingTerminalID === 14 && v.ArrivingTerminalID === 5))
    );

    if (routeVessels.length === 0) return undefined;
    return routeVessels
      .map((v) => `${v.VesselName} (${v.AtDock ? "at dock" : "underway"})`)
      .join(" • ");
  } catch {
    return undefined;
  }
}
