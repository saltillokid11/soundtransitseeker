"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Bus,
  Car,
  Clock,
  Loader2,
  ParkingCircle,
  RefreshCw,
  Share,
  Ship,
  X,
} from "lucide-react";
import { DEFAULT_SAVED_PLACES } from "@/lib/constants";
import { Place, PlanResponse, TimeMode, TravelMode } from "@/lib/types";
import { LiveStatusStrip } from "./LiveStatusStrip";
import { PlacePicker } from "./PlacePicker";
import { RouteCard } from "./RouteCard";

const REFRESH_INTERVAL_SEC = 300; // 5 minutes
const SAVED_PLACES_KEY = "sts_saved_places_v1";

function toTimeInputValue(date: Date): string {
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

function parseTimeInputToEpoch(hhmm: string): number {
  const [h, m] = hhmm.split(":").map((n) => parseInt(n, 10));
  const d = new Date();
  d.setHours(isNaN(h) ? d.getHours() : h, isNaN(m) ? d.getMinutes() : m, 0, 0);
  // If chosen time is more than 30 min in the past, assume tomorrow
  if (d.getTime() < Date.now() - 30 * 60_000) {
    d.setDate(d.getDate() + 1);
  }
  return d.getTime();
}

export function CommuterApp() {
  const [savedPlaces, setSavedPlaces] = useState<Place[]>(DEFAULT_SAVED_PLACES);
  const [origin, setOrigin] = useState<Place>(DEFAULT_SAVED_PLACES[0]);
  const [destination, setDestination] = useState<Place>(DEFAULT_SAVED_PLACES[1]);
  const [mode, setMode] = useState<TravelMode>("transit");
  const [timeMode, setTimeMode] = useState<TimeMode>("leave-now");
  const [customTime, setCustomTime] = useState<string>(() => {
    const d = new Date(Date.now() + 90 * 60_000);
    return toTimeInputValue(d);
  });
  const [preferredPRId, setPreferredPRId] = useState<string | undefined>(undefined);
  const [extraBackupMin, setExtraBackupMin] = useState<number>(0);

  const [plan, setPlan] = useState<PlanResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [secondsUntilRefresh, setSecondsUntilRefresh] = useState<number>(REFRESH_INTERVAL_SEC);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [showIosInstallTip, setShowIosInstallTip] = useState<boolean>(false);

  const abortRef = useRef<AbortController | null>(null);

  // Register Service Worker & detect iOS Safari non-standalone mode
  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }

    try {
      const raw = localStorage.getItem(SAVED_PLACES_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Place[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          setSavedPlaces(parsed);
        }
      }
    } catch {
      // ignore storage errors
    }

    const ua = navigator.userAgent;
    const isIos = /iPhone|iPad|iPod/i.test(ua);
    const isStandalone =
      window.matchMedia?.("(display-mode: standalone)").matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true;
    if (isIos && !isStandalone) {
      setShowIosInstallTip(true);
    }
  }, []);

  const fetchPlan = useCallback(async () => {
    if (abortRef.current) abortRef.current.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setError(null);

    try {
      const res = await fetch("/api/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          origin,
          destination,
          mode,
          timeMode,
          targetTime: timeMode === "leave-now" ? undefined : parseTimeInputToEpoch(customTime),
          preferredParkAndRideId: preferredPRId,
          extraFerryBackupMinutes: mode === "driving" ? extraBackupMin : 0,
        }),
      });

      if (!res.ok) {
        throw new Error(`Planner returned ${res.status}`);
      }
      const data = (await res.json()) as PlanResponse;
      setPlan(data);
      setSecondsUntilRefresh(REFRESH_INTERVAL_SEC);
      setNowMs(Date.now());
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        setError("Could not refresh live transit data. Tap Refresh to try again.");
      }
    } finally {
      setLoading(false);
    }
  }, [origin, destination, mode, timeMode, customTime, preferredPRId, extraBackupMin]);

  // Fetch whenever trip inputs change
  useEffect(() => {
    fetchPlan();
  }, [fetchPlan]);

  // 1-second live clock + 5-minute auto-refresh countdown
  useEffect(() => {
    const timer = setInterval(() => {
      setNowMs(Date.now());
      setSecondsUntilRefresh((prev) => {
        if (prev <= 1) {
          fetchPlan();
          return REFRESH_INTERVAL_SEC;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [fetchPlan]);

  const handleSwap = () => {
    setOrigin(destination);
    setDestination(origin);
    setPreferredPRId(undefined);
  };

  const handleToggleSave = (place: Place) => {
    setSavedPlaces((prev) => {
      const exists = prev.some((p) => p.id === place.id || p.address === place.address);
      const next = exists
        ? prev.filter((p) => p.id !== place.id && p.address !== place.address)
        : [{ ...place, isSaved: true }, ...prev];
      try {
        localStorage.setItem(SAVED_PLACES_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const minsLeft = Math.floor(secondsUntilRefresh / 60);
  const secsLeft = String(secondsUntilRefresh % 60).padStart(2, "0");

  const topRoute = plan?.routes?.[0] ?? null;
  const topLeaveInMin = topRoute ? Math.round((topRoute.leaveAt - nowMs) / 60_000) : null;

  const fmtClock = (ms: number) =>
    new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

  const fmtDuration = (totalMin: number) => {
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    if (h === 0) return `${m}m`;
    if (m === 0) return `${h}h`;
    return `${h}h ${m}m`;
  };

  const getCountdownDisplay = (leaveInMin: number, leaveAtMs: number) => {
    if (leaveInMin <= 0 && leaveInMin >= -3) {
      return {
        headline: "LEAVE NOW!",
        tone: "border-rose-500/60 bg-rose-500/20 text-rose-100",
        pill: "bg-rose-500 text-white animate-pulse",
      };
    }
    if (leaveInMin < -3) {
      return {
        headline: "Passed — Refreshing",
        tone: "border-slate-600/80 bg-slate-800/80 text-slate-200",
        pill: "bg-slate-600 text-slate-100",
      };
    }
    if (leaveInMin <= 10) {
      return {
        headline: `Leave in ${leaveInMin} min`,
        tone: "border-amber-500/50 bg-amber-500/15 text-amber-100",
        pill: "bg-amber-400 text-slate-950",
      };
    }
    if (leaveInMin < 60) {
      return {
        headline: `Leave in ${leaveInMin} min`,
        tone: "border-teal-400/50 bg-gradient-to-br from-teal-950/90 via-slate-900/95 to-emerald-950/80 text-white",
        pill: "bg-emerald-400 text-slate-950",
      };
    }
    const hrs = Math.floor(leaveInMin / 60);
    const rem = leaveInMin % 60;
    return {
      headline: `Leave in ${hrs}h ${rem}m`,
      tone: "border-sky-500/40 bg-gradient-to-br from-slate-900/95 to-sky-950/70 text-white",
      pill: "bg-sky-400 text-slate-950",
    };
  };

  return (
    <div className="mx-auto flex min-h-screen max-w-2xl flex-col px-3.5 pb-12 pt-4 sm:px-6">
      {/* App Header */}
      <header className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-teal-400 to-emerald-600 shadow-lg shadow-teal-900/40">
            <Ship className="h-5 w-5 text-slate-950" />
          </div>
          <div>
            <h1 className="text-lg font-bold tracking-tight text-white">Sound Transit Seeker</h1>
            <p className="text-[11px] text-teal-300/90">
              Whidbey Island ↔ Seattle Live Commuter
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={fetchPlan}
          disabled={loading}
          className="flex items-center gap-1.5 rounded-xl border border-slate-700/80 bg-slate-900/80 px-2.5 py-1.5 text-xs font-medium text-slate-200 transition hover:border-teal-500/60 active:scale-95 disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 text-teal-400 ${loading ? "animate-spin" : ""}`} />
          <span>
            {minsLeft}:{secsLeft}
          </span>
        </button>
      </header>

      {/* Top Hero: Leave-By Countdown + Expected Duration + Arrive Time */}
      {topRoute && topLeaveInMin !== null && (() => {
        const cd = getCountdownDisplay(topLeaveInMin, topRoute.leaveAt);
        return (
          <div className={`mb-3 rounded-2xl border p-4 shadow-xl backdrop-blur-md ${cd.tone}`}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${cd.pill}`}>
                    Leave by {fmtClock(topRoute.leaveAt)}
                  </span>
                  {topRoute.status === "delayed" && (
                    <span className="rounded-full bg-amber-500/25 px-2 py-0.5 text-[10px] font-semibold text-amber-200">
                      Delay Detected
                    </span>
                  )}
                </div>
                <div className="mt-1.5 text-2xl font-extrabold tracking-tight">
                  {cd.headline}
                </div>
                <div className="mt-0.5 text-xs text-slate-300/90">
                  {topRoute.title}
                </div>
                {topRoute.ferryWait && (
                  <div className="mt-1.5 inline-flex items-center gap-1.5 rounded-lg bg-slate-950/45 px-2 py-1 text-[11px] text-teal-200">
                    <Ship className="h-3 w-3 shrink-0" />
                    <span>
                      {topRoute.ferryWait.isLiveWsfApi &&
                      typeof topRoute.ferryWait.nextSailingSpaces === "number"
                        ? `Live: ${topRoute.ferryWait.nextSailingSpaces}/${topRoute.ferryWait.maxSpaces} car spaces • ${topRoute.ferryWait.waitMinutes}m queue`
                        : `Ferry queue: ~${topRoute.ferryWait.waitMinutes}m added`}
                    </span>
                  </div>
                )}
              </div>

              <div className="shrink-0 rounded-xl border border-white/10 bg-slate-950/50 px-3 py-2 text-right">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Arrive
                </div>
                <div className="text-xl font-bold text-white">
                  {fmtClock(topRoute.arriveAt)}
                </div>
                <div className="text-xs font-semibold text-teal-300">
                  {fmtDuration(topRoute.totalMinutes)} total
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* iPhone PWA Install Banner */}
      {showIosInstallTip && (
        <div className="mb-3 flex items-center justify-between gap-2 rounded-xl border border-teal-500/30 bg-teal-500/10 px-3 py-2 text-xs text-teal-100">
          <div className="flex items-center gap-2">
            <Share className="h-4 w-4 shrink-0 text-teal-300" />
            <span>
              Install on iPhone: tap <strong>Share</strong> then <strong>Add to Home Screen</strong>.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowIosInstallTip(false)}
            className="rounded p-1 text-teal-300 hover:bg-teal-500/20"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Driving vs Transit Selector */}
      <div className="mb-3 grid grid-cols-2 gap-1.5 rounded-2xl border border-slate-700/70 bg-slate-900/85 p-1.5 backdrop-blur-md">
        <button
          type="button"
          onClick={() => setMode("transit")}
          className={`flex items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-semibold transition ${
            mode === "transit"
              ? "bg-gradient-to-r from-teal-500 to-emerald-500 text-slate-950 shadow-md"
              : "text-slate-300 hover:bg-slate-800/70"
          }`}
        >
          <Bus className="h-4 w-4" />
          Taking Transit
        </button>
        <button
          type="button"
          onClick={() => setMode("driving")}
          className={`flex items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-semibold transition ${
            mode === "driving"
              ? "bg-gradient-to-r from-sky-400 to-teal-400 text-slate-950 shadow-md"
              : "text-slate-300 hover:bg-slate-800/70"
          }`}
        >
          <Car className="h-4 w-4" />
          Driving + Ferry
        </button>
      </div>

      {/* Start & Destination Picker */}
      <PlacePicker
        origin={origin}
        destination={destination}
        savedPlaces={savedPlaces}
        onOriginChange={(p) => {
          setOrigin(p);
          setPreferredPRId(undefined);
        }}
        onDestinationChange={(p) => {
          setDestination(p);
          setPreferredPRId(undefined);
        }}
        onSwap={handleSwap}
        onToggleSave={handleToggleSave}
      />

      {/* Time Mode Selector */}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <div className="flex flex-1 items-center rounded-xl border border-slate-700/70 bg-slate-900/80 p-1">
          {(
            [
              { id: "leave-now", label: "Leave Now" },
              { id: "depart-at", label: "Depart At" },
              { id: "arrive-by", label: "Arrive By" },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTimeMode(item.id)}
              className={`flex-1 rounded-lg py-1.5 text-xs font-semibold transition ${
                timeMode === item.id
                  ? "bg-slate-700 text-white"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {timeMode !== "leave-now" && (
          <div className="flex items-center gap-1.5 rounded-xl border border-slate-700/70 bg-slate-900/80 px-2.5 py-1.5">
            <Clock className="h-3.5 w-3.5 text-teal-400" />
            <input
              type="time"
              value={customTime}
              onChange={(e) => setCustomTime(e.target.value)}
              className="bg-transparent text-xs font-semibold text-white focus:outline-none"
            />
          </div>
        )}
      </div>

      {/* Outside-Tollbooth Ferry Backup Override (Driving Mode) */}
      {mode === "driving" && plan && (
        <div className="mt-3">
          <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            <span className="flex items-center gap-1.5">
              <Ship className="h-3.5 w-3.5 text-sky-400" />
              Ferry Backup Traffic (Outside Tollbooth)
            </span>
            <a
              href={
                plan.direction === "whidbey-to-mainland"
                  ? plan.corridorStatus.ferry.clintonWait.cameraUrl
                  : plan.corridorStatus.ferry.mukilteoWait.cameraUrl
              }
              target="_blank"
              rel="noreferrer"
              className="text-[10px] font-semibold normal-case text-teal-300 hover:underline"
            >
              Check WSDOT Cam ↗
            </a>
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {[
              { mins: 0, label: "Live Auto" },
              { mins: 15, label: "+15m" },
              { mins: 30, label: "+30m (1 boat)" },
              { mins: 60, label: "+60m (2 boats)" },
            ].map((opt) => (
              <button
                key={opt.mins}
                type="button"
                onClick={() => setExtraBackupMin(opt.mins)}
                className={`rounded-xl border px-2 py-2 text-center text-[11px] font-semibold transition ${
                  extraBackupMin === opt.mins
                    ? "border-sky-400/70 bg-sky-500/20 text-sky-100"
                    : "border-slate-700/70 bg-slate-900/70 text-slate-300 hover:border-slate-600"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Nearest Park & Ride Selector (Transit Mode) */}
      {mode === "transit" && plan && plan.nearestParkAndRides.length > 0 && (
        <div className="mt-3">
          <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            <ParkingCircle className="h-3.5 w-3.5 text-teal-400" />
            Nearest Whidbey Park &amp; Rides
          </div>
          <div className="grid grid-cols-2 gap-2">
            {plan.nearestParkAndRides.slice(0, 4).map((pr) => {
              const active =
                (preferredPRId ?? plan.nearestParkAndRides[0].id) === pr.id;
              return (
                <button
                  key={pr.id}
                  type="button"
                  onClick={() => setPreferredPRId(pr.id)}
                  className={`rounded-xl border px-3 py-2 text-left transition ${
                    active
                      ? "border-teal-400/70 bg-teal-500/15 text-teal-100"
                      : "border-slate-700/70 bg-slate-900/70 text-slate-300 hover:border-slate-600"
                  }`}
                >
                  <div className="truncate text-xs font-semibold">{pr.name}</div>
                  <div className="mt-0.5 text-[10px] leading-snug opacity-80">
                    {pr.driveMinutes}m drive ({pr.distanceMiles} mi) • R1 {pr.route1MinutesToClinton}m
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Live Corridor Status */}
      {plan && (
        <div className="mt-3">
          <LiveStatusStrip status={plan.corridorStatus} mode={mode} />
        </div>
      )}

      {/* Global Advisories */}
      {plan && plan.globalAdvisories.length > 0 && (
        <div className="mt-3 space-y-2">
          {plan.globalAdvisories.map((adv, i) => (
            <div
              key={i}
              className={`rounded-2xl border p-3 text-xs ${
                adv.severity === "critical"
                  ? "border-rose-500/45 bg-rose-500/15 text-rose-100"
                  : "border-amber-500/45 bg-amber-500/15 text-amber-100"
              }`}
            >
              <div className="flex items-center gap-1.5 font-bold">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                {adv.title}
              </div>
              <p className="mt-0.5 opacity-90">{adv.message}</p>
              <p className="mt-1 font-semibold text-white">Action: {adv.suggestedAction}</p>
            </div>
          ))}
        </div>
      )}

      {/* Error State */}
      {error && (
        <div className="mt-4 rounded-2xl border border-rose-500/40 bg-rose-500/10 p-4 text-center text-sm text-rose-200">
          {error}
        </div>
      )}

      {/* Loading Skeleton */}
      {loading && !plan && (
        <div className="mt-6 flex flex-col items-center justify-center gap-3 rounded-2xl border border-slate-800 bg-slate-900/60 py-12 text-slate-400">
          <Loader2 className="h-7 w-7 animate-spin text-teal-400" />
          <p className="text-sm">Calculating live ferry, bus, and Sounder connections...</p>
        </div>
      )}

      {/* Planned Routes */}
      {plan && (
        <section className="mt-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              {mode === "driving" ? "Live Ferry & Drive Options" : "Best Live Multimodal Routes"}
            </h2>
            <span className="text-[11px] text-slate-500">
              Updated{" "}
              {new Date(plan.updatedAt).toLocaleTimeString([], {
                hour: "numeric",
                minute: "2-digit",
              })}
            </span>
          </div>

          {plan.routes.length === 0 ? (
            <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6 text-center text-sm text-slate-400">
              No matching sailings found for this window. Try switching to Leave Now or Driving mode.
            </div>
          ) : (
            plan.routes.map((route) => (
              <RouteCard key={route.id} route={route} nowMs={nowMs} />
            ))
          )}
        </section>
      )}

      {/* Footer */}
      <footer className="mt-8 border-t border-slate-800/80 pt-4 text-center text-[11px] text-slate-500">
        Live transit via OneBusAway Puget Sound • Routing via OpenStreetMap / OSRM • Auto-refreshes every 5 min
      </footer>
    </div>
  );
}
