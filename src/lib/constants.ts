import { ParkAndRide, Place } from "./types";

export const OBA_BASE_URL = "https://api.pugetsound.onebusaway.org/api/where";

export const OBA_IDS = {
  // Washington State Ferries
  CLINTON_FERRY_STOP: "95_5",
  MUKILTEO_FERRY_STOP: "95_14",
  ROUTE_CLINTON_MUKILTEO: "95_514",
  ROUTE_MUKILTEO_CLINTON: "95_145",

  // Sound Transit Sounder N Line
  ROUTE_SOUNDER_N: "40_SNDR_EV",
  MUKILTEO_SOUNDER_STOP: "40_S_MU",
  MUKILTEO_SOUNDER_STOP_ALT: "40_SN03",
  KING_STREET_STOP: "40_S_KS_T3",
  KING_STREET_STOP_ALT: "40_SS01",

  // Community Transit Route 117 (Mukilteo Ferry <-> Lynnwood City Center)
  ROUTE_CT_117: "29_117",
  MUKILTEO_CT117_STOP_SB: "29_3274",
  MUKILTEO_CT117_STOP_NB: "29_3275",
  LYNNWOOD_TC_STOP: "29_2035",

  // Sound Transit Link 1 Line
  ROUTE_LINK_1: "40_100479",
} as const;

export const KEY_HUBS = {
  clintonFerry: {
    name: "Clinton Ferry Terminal",
    lat: 47.9752,
    lon: -122.3507,
  },
  mukilteoFerry: {
    name: "Mukilteo Ferry Terminal",
    lat: 47.9495,
    lon: -122.3046,
  },
  mukilteoSounder: {
    name: "Mukilteo Sounder Station",
    lat: 47.9491,
    lon: -122.299,
  },
  lynnwoodStation: {
    name: "Lynnwood City Center Station",
    lat: 47.8147,
    lon: -122.2953,
  },
  kingStreetStation: {
    name: "King Street Station (Seattle)",
    lat: 47.5984,
    lon: -122.3299,
  },
  westlakeStation: {
    name: "Westlake Station (Downtown Seattle)",
    lat: 47.6114,
    lon: -122.3375,
  },
} as const;

// South & Central Whidbey Park & Rides served by Island Transit Route 1
export const WHIDBEY_PARK_AND_RIDES: ParkAndRide[] = [
  {
    id: "clinton-pr",
    name: "Clinton Park & Ride",
    address: "SR 525 & Deer Lake Rd, Clinton, WA",
    lat: 47.9768,
    lon: -122.3627,
    route1MinutesToClinton: 5,
    hasRoute1: true,
    notes: "Closest P&R to ferry (free parking, fills early on weekday mornings)",
  },
  {
    id: "kens-korner",
    name: "Ken's Korner / Langley Rd",
    address: "SR 525 & Langley Rd, Clinton, WA",
    lat: 47.9977,
    lon: -122.4119,
    route1MinutesToClinton: 11,
    hasRoute1: true,
    notes: "Major South Whidbey Route 1 stop near Langley Rd & SR 525",
  },
  {
    id: "bayview-pr",
    name: "Bayview Park & Ride",
    address: "SR 525 & Bayview Rd, Langley, WA",
    lat: 48.0112,
    lon: -122.4446,
    route1MinutesToClinton: 15,
    hasRoute1: true,
    notes: "Full free Park & Ride lot directly on Island Transit Route 1",
  },
  {
    id: "noble-creek",
    name: "Langley Noble Creek Transit Park",
    address: "Camano Ave & 6th St, Langley, WA",
    lat: 48.0342,
    lon: -122.4058,
    route1MinutesToClinton: 18,
    hasRoute1: true,
    notes: "Served by Island Transit Route 60 / connections to Route 1",
  },
  {
    id: "freeland-pr",
    name: "Freeland Park & Ride",
    address: "SR 525 & Woodard Ave, Freeland, WA",
    lat: 48.0099,
    lon: -122.5262,
    route1MinutesToClinton: 22,
    hasRoute1: true,
    notes: "Large free Park & Ride lot on Route 1",
  },
  {
    id: "coupeville-pr",
    name: "Coupeville Park & Ride",
    address: "SR 20 & Main St, Coupeville, WA",
    lat: 48.2155,
    lon: -122.6866,
    route1MinutesToClinton: 48,
    hasRoute1: true,
    notes: "Central Whidbey Route 1 transfer point",
  },
  {
    id: "oak-harbor-station",
    name: "Harbor Station (Oak Harbor)",
    address: "1105 SE Bayshore Dr, Oak Harbor, WA",
    lat: 48.2932,
    lon: -122.6431,
    route1MinutesToClinton: 65,
    hasRoute1: true,
    notes: "North terminus of Island Transit Route 1",
  },
];

export const DEFAULT_SAVED_PLACES: Place[] = [
  {
    id: "langley-village",
    label: "Langley Village",
    address: "1st St & Anthes Ave, Langley, WA 98260",
    lat: 48.0398,
    lon: -122.4063,
    region: "whidbey",
    isSaved: true,
  },
  {
    id: "downtown-seattle",
    label: "Downtown Seattle (Westlake)",
    address: "Westlake Center, 400 Pine St, Seattle, WA",
    lat: 47.6114,
    lon: -122.3375,
    region: "mainland",
    isSaved: true,
  },
  {
    id: "king-street",
    label: "King Street Station",
    address: "303 S Jackson St, Seattle, WA 98104",
    lat: 47.5984,
    lon: -122.3299,
    region: "mainland",
    isSaved: true,
  },
  {
    id: "clinton-ferry",
    label: "Clinton Ferry Terminal",
    address: "10180 SR 525, Clinton, WA 98236",
    lat: 47.9752,
    lon: -122.3507,
    region: "whidbey",
    isSaved: true,
  },
  {
    id: "mukilteo-ferry",
    label: "Mukilteo Ferry Terminal",
    address: "910 First St, Mukilteo, WA 98275",
    lat: 47.9495,
    lon: -122.3046,
    region: "mainland",
    isSaved: true,
  },
];
