"use client";

import {
  AlertTriangle,
  Bus,
  Car,
  Clock,
  Footprints,
  Ship,
  Sparkles,
  TrainFront,
  TramFront,
} from "lucide-react";
import { LegType, PlannedRoute } from "@/lib/types";

interface RouteCardProps {
  route: PlannedRoute;
  nowMs: number;
}

function fmtTime(ms: number) {
  return new Date(ms).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });
}

function fmtDuration(totalMin: number) {
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

function legIcon(type: LegType) {
  switch (type) {
    case "drive":
      return <Car className="h-4 w-4 text-sky-300" />;
    case "bus":
      return <Bus className="h-4 w-4 text-emerald-300" />;
    case "ferry-walk":
    case "ferry-drive":
      return <Ship className="h-4 w-4 text-teal-300" />;
    case "train":
      return <TrainFront className="h-4 w-4 text-indigo-300" />;
    case "light-rail":
      return <TramFront className="h-4 w-4 text-cyan-300" />;
    case "walk":
      return <Footprints className="h-4 w-4 text-slate-300" />;
  }
}

export function RouteCard({ route, nowMs }: RouteCardProps) {
  const liveLeaveInMin = Math.round((route.leaveAt - nowMs) / 60_000);

  let urgencyBanner = {
    text: `Leave in ${liveLeaveInMin} min`,
    sub: `Depart at ${fmtTime(route.leaveAt)}`,
    cls: "border-emerald-500/35 bg-emerald-500/15 text-emerald-200",
  };

  if (liveLeaveInMin <= 0 && liveLeaveInMin >= -3) {
    urgencyBanner = {
      text: "LEAVE NOW!",
      sub: `Target departure ${fmtTime(route.leaveAt)}`,
      cls: "border-rose-500/60 bg-rose-500/20 text-rose-100 animate-pulse",
    };
  } else if (liveLeaveInMin < -3) {
    urgencyBanner = {
      text: "Departure Passed",
      sub: "Refresh for next sailing / bus",
      cls: "border-slate-600 bg-slate-800/80 text-slate-300",
    };
  } else if (liveLeaveInMin <= 10) {
    urgencyBanner = {
      text: `Leave in ${liveLeaveInMin} min — Get Ready!`,
      sub: `Depart by ${fmtTime(route.leaveAt)}`,
      cls: "border-amber-500/50 bg-amber-500/20 text-amber-100",
    };
  } else if (liveLeaveInMin > 120) {
    const hrs = Math.floor(liveLeaveInMin / 60);
    const rem = liveLeaveInMin % 60;
    urgencyBanner = {
      text: `Leave at ${fmtTime(route.leaveAt)}`,
      sub: `In ${hrs}h ${rem}m`,
      cls: "border-sky-500/35 bg-sky-500/15 text-sky-100",
    };
  }

  return (
    <div
      className={`rounded-2xl border p-4 shadow-lg backdrop-blur-md transition ${
        route.recommended
          ? "border-teal-400/60 bg-slate-900/90 ring-1 ring-teal-400/20"
          : "border-slate-700/70 bg-slate-900/70"
      }`}
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-1.5">
            {route.recommended && (
              <span className="inline-flex items-center gap-1 rounded-full bg-teal-500/20 px-2.5 py-0.5 text-[11px] font-semibold text-teal-200">
                <Sparkles className="h-3 w-3" />
                {route.badge || "Recommended"}
              </span>
            )}
            {!route.recommended && route.badge && (
              <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-[11px] font-medium text-slate-300">
                {route.badge}
              </span>
            )}
            {route.status === "delayed" && (
              <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[11px] font-semibold text-amber-300">
                Delay Detected
              </span>
            )}
          </div>
          <h3 className="mt-1.5 text-base font-semibold text-white">{route.title}</h3>
          <p className="text-xs text-slate-400">{route.subtitle}</p>
        </div>

        <div className="shrink-0 text-right">
          <div className="text-lg font-bold text-white">{fmtTime(route.arriveAt)}</div>
          <div className="text-[11px] text-slate-400">ETA • {fmtDuration(route.totalMinutes)}</div>
        </div>
      </div>

      {/* Live Leave Countdown Banner */}
      <div
        className={`mt-3 flex items-center justify-between rounded-xl border px-3 py-2 ${urgencyBanner.cls}`}
      >
        <div className="flex items-center gap-2">
          <Clock className="h-4 w-4 shrink-0" />
          <span className="text-sm font-bold">{urgencyBanner.text}</span>
        </div>
        <span className="text-xs opacity-90">{urgencyBanner.sub}</span>
      </div>

      {/* Delay / Reroute Advisories */}
      {route.advisories.length > 0 && (
        <div className="mt-3 space-y-2">
          {route.advisories.map((adv, idx) => (
            <div
              key={idx}
              className={`rounded-xl border p-2.5 text-xs ${
                adv.severity === "critical"
                  ? "border-rose-500/40 bg-rose-500/10 text-rose-200"
                  : adv.severity === "warning"
                  ? "border-amber-500/40 bg-amber-500/10 text-amber-200"
                  : "border-sky-500/30 bg-sky-500/10 text-sky-200"
              }`}
            >
              <div className="flex items-center gap-1.5 font-semibold">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                {adv.title}
              </div>
              <p className="mt-0.5 opacity-90">{adv.message}</p>
              <p className="mt-1 font-medium text-white/95">→ {adv.suggestedAction}</p>
            </div>
          ))}
        </div>
      )}

      {/* Step-by-Step Timeline */}
      <div className="mt-4 space-y-0">
        {route.legs.map((leg, i) => {
          const isLast = i === route.legs.length - 1;
          return (
            <div key={leg.id} className="relative flex gap-3 pb-3.5 last:pb-0">
              {!isLast && (
                <div className="absolute left-[15px] top-8 bottom-0 w-px bg-slate-700/80" />
              )}
              <div className="relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-slate-700 bg-slate-800">
                {legIcon(leg.type)}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-sm font-semibold text-white">{leg.lineName}</span>
                    {leg.isLive && (
                      <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                        LIVE
                      </span>
                    )}
                    {leg.delayMinutes >= 3 && (
                      <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                        +{leg.delayMinutes}m late
                      </span>
                    )}
                  </div>
                  <span className="shrink-0 text-xs font-medium text-slate-300">
                    {fmtTime(leg.departTime)} → {fmtTime(leg.arriveTime)}
                  </span>
                </div>

                <div className="mt-0.5 text-xs text-slate-400">
                  {leg.from} → {leg.to} • {leg.durationMinutes} min
                  {typeof leg.distanceMiles === "number" ? ` (${leg.distanceMiles} mi)` : ""}
                  {typeof leg.waitMinutesBefore === "number" && leg.waitMinutesBefore > 0
                    ? ` • ${leg.waitMinutesBefore}m wait`
                    : ""}
                </div>
                {leg.notes && <div className="mt-0.5 text-[11px] text-teal-300/80">{leg.notes}</div>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
