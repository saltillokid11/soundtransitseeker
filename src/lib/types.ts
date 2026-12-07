export interface Coordinates {
  lat: number;
  lon: number;
}

export interface Place extends Coordinates {
  id: string;
  label: string;
  address: string;
  region?: "whidbey" | "mainland";
  isSaved?: boolean;
}

export type TravelMode = "transit" | "driving";
export type TimeMode = "leave-now" | "depart-at" | "arrive-by";
export type CorridorDirection = "whidbey-to-mainland" | "mainland-to-whidbey";

export type ServiceHealth = "on-time" | "delayed" | "disrupted" | "no-service" | "scheduled";

export interface ParkAndRide extends Coordinates {
  id: string;
  name: string;
  address: string;
  route1MinutesToClinton: number;
  hasRoute1: boolean;
  notes?: string;
}

export interface LiveDeparture {
  id: string;
  routeName: string;
  headsign: string;
  scheduledTime: number; // epoch ms
  predictedTime: number; // epoch ms
  delayMinutes: number;
  isLive: boolean;
  status: ServiceHealth;
  vehicleSpacesRemaining?: number;
  maxVehicleSpaces?: number;
  vesselName?: string;
}

export interface ServiceAlert {
  id: string;
  agency: "WSF" | "Island Transit" | "Sound Transit" | "Community Transit";
  severity: "info" | "warning" | "critical";
  title: string;
  description: string;
  affectedRoutes: string[];
}

export interface FerrySailingSpace {
  departureTime: number; // epoch ms
  driveUpSpaces: number;
  maxSpaces: number;
  percentFull: number;
}

export type BackupSeverity = "light" | "moderate" | "heavy" | "severe";

export interface FerryWaitInfo {
  terminal: "Clinton" | "Mukilteo";
  waitMinutes: number;
  extraBackupMinutes: number;
  backupBoats: number;
  backupLevel: BackupSeverity;
  waitDescription: string;
  nextSailingSpaces?: number;
  maxSpaces?: number;
  upcomingSpaces?: FerrySailingSpace[];
  isLiveWsfApi: boolean;
  vesselStatus?: string;
  cameraUrl: string;
}

export interface CorridorLiveStatus {
  updatedAt: number;
  wsfApiConfigured: boolean;
  ferry: {
    clintonToMukilteo: LiveDeparture[];
    mukilteoToClinton: LiveDeparture[];
    clintonWait: FerryWaitInfo;
    mukilteoWait: FerryWaitInfo;
    health: ServiceHealth;
  };
  islandTransitRoute1: {
    health: ServiceHealth;
    summary: string;
    nextToClinton: LiveDeparture[];
    nextFromClinton: LiveDeparture[];
    operatingToday: boolean;
  };
  sounderNLine: {
    health: ServiceHealth;
    summary: string;
    southbound: LiveDeparture[];
    northbound: LiveDeparture[];
  };
  communityTransit117: {
    health: ServiceHealth;
    summary: string;
    southbound: LiveDeparture[];
    northbound: LiveDeparture[];
  };
  link1Line: {
    health: ServiceHealth;
    summary: string;
    headwayMinutes: number;
  };
  alerts: ServiceAlert[];
}

export type LegType = "drive" | "bus" | "ferry-walk" | "ferry-drive" | "train" | "light-rail" | "walk";

export interface RouteLeg {
  id: string;
  type: LegType;
  agency?: string;
  lineName: string;
  from: string;
  to: string;
  departTime: number;
  arriveTime: number;
  durationMinutes: number;
  distanceMiles?: number;
  delayMinutes: number;
  status: ServiceHealth;
  isLive: boolean;
  notes?: string;
  waitMinutesBefore?: number;
}

export interface RerouteAdvisory {
  severity: "info" | "warning" | "critical";
  title: string;
  message: string;
  suggestedAction: string;
}

export interface PlannedRoute {
  id: string;
  title: string;
  subtitle: string;
  badge?: string;
  recommended: boolean;
  mode: TravelMode;
  leaveAt: number;
  arriveAt: number;
  totalMinutes: number;
  leaveInMinutes: number; // relative to now
  urgency: "leave-now" | "soon" | "on-track" | "missed";
  status: ServiceHealth;
  legs: RouteLeg[];
  advisories: RerouteAdvisory[];
  parkAndRide?: ParkAndRide;
  ferryWait?: FerryWaitInfo;
}

export interface PlanRequest {
  origin: Place;
  destination: Place;
  mode: TravelMode;
  timeMode: TimeMode;
  targetTime?: number; // epoch ms, used for depart-at or arrive-by
  preferredParkAndRideId?: string;
  extraFerryBackupMinutes?: number; // optional manual tollbooth backup override
}

export interface PlanResponse {
  updatedAt: number;
  direction: CorridorDirection;
  mode: TravelMode;
  timeMode: TimeMode;
  origin: Place;
  destination: Place;
  nearestParkAndRides: Array<ParkAndRide & { driveMinutes: number; distanceMiles: number }>;
  routes: PlannedRoute[];
  corridorStatus: CorridorLiveStatus;
  globalAdvisories: RerouteAdvisory[];
}
