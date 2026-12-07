"use client";

import { useState } from "react";
import {
  AlertTriangle,
  Bus,
  Camera,
  ChevronDown,
  ChevronUp,
  Ship,
  TrainFront,
  TramFront,
} from "lucide-react";
import { CorridorLiveStatus, ServiceHealth, TravelMode } from "@/lib/types";

interface LiveStatusStripProps {
  status: CorridorLiveStatus;
  mode: TravelMode;
}

function healthBadge(health: ServiceHealth) {
  switch (health) {
    case "on-time":
      return {
        label: "Live • On Time",
        cls: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
        dot: "bg-emerald-400",
      };
    case "scheduled":
      return {
        label: "Scheduled",
        cls: "bg-sky-500/15 text-sky-300 border-sky-500/30",
        dot: "bg-sky-400",
      };
    case "delayed":
      return {
        label: "Delayed",
        cls: "bg-amber-500/15 text-amber-300 border-amber-500/40",
        dot: "bg-amber-400 animate-pulse",
      };
    case "disrupted":
      return {
        label: "Disrupted",
        cls: "bg-rose-500/15 text-rose-300 border-rose-500/40",
        dot: "bg-rose-400 animate-pulse",
      };
    case "no-service":
      return {
        label: "Off-Hours",
        cls: "bg-slate-500/15 text-slate-300 border-slate-500/30",
        dot: "bg-slate-400",
      };
  }
}

function fmtTime(ms: number) {
  return new Date(ms).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });
}

export function LiveStatusStrip({ status, mode }: LiveStatusStripProps) {
  const [expanded, setExpanded] = useState(mode === "driving");

  const ferryBadge = healthBadge(status.ferry.health);
  const r1Badge = healthBadge(status.islandTransitRoute1.health);
  const sounderBadge = healthBadge(status.sounderNLine.health);
  const busBadge = healthBadge(status.communityTransit117.health);

  return (
    <div className="rounded-2xl border border-slate-700/70 bg-slate-900/75 p-3.5 backdrop-blur-md">
      <button
        type="button"
        onClick={() => setExpanded((e) => !e)}
        className="flex w-full items-center justify-between text-left"
      >
        <div>
          <div className="text-xs font-semibold uppercase tracking-wider text-teal-300">
            Live Corridor Pulse
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium ${ferryBadge.cls}`}>
              <span className={`h-1.5 w-1.5 rounded-full ${ferryBadge.dot}`} />
              WSF Ferry
            </span>
            {mode === "transit" && (
              <>
                <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium ${r1Badge.cls}`}>
                  <span className={`h-1.5 w-1.5 rounded-full ${r1Badge.dot}`} />
                  Route 1
                </span>
                <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium ${sounderBadge.cls}`}>
                  <span className={`h-1.5 w-1.5 rounded-full ${sounderBadge.dot}`} />
                  Sounder N
                </span>
                <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium ${busBadge.cls}`}>
                  <span className={`h-1.5 w-1.5 rounded-full ${busBadge.dot}`} />
                  CT 117
                </span>
              </>
            )}
          </div>
        </div>
        <span className="rounded-lg p-1 text-slate-400">
          {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </span>
      </button>

      {expanded && (
        <div className="mt-3.5 space-y-3 border-t border-slate-800 pt-3">
          {/* Ferry Line Card */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <Ship className="h-4 w-4 text-teal-400" />
                Clinton ↔ Mukilteo Ferry
              </div>
              <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${ferryBadge.cls}`}>
                {ferryBadge.label}
              </span>
            </div>

            <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="rounded-lg bg-slate-900/90 p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-[11px] font-semibold text-slate-400">
                    Clinton → Mukilteo
                  </div>
                  <a
                    href={status.ferry.clintonWait.cameraUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[10px] font-medium text-teal-300 hover:underline"
                  >
                    <Camera className="h-3 w-3" />
                    Line Cam
                  </a>
                </div>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {status.ferry.clintonToMukilteo.slice(0, 4).map((d) => {
                    const space = status.ferry.clintonWait.upcomingSpaces?.find(
                      (s) => Math.abs(s.departureTime - d.scheduledTime) <= 10 * 60_000
                    );
                    const spaceColor =
                      space && space.driveUpSpaces <= 5
                        ? "text-rose-300"
                        : space && space.percentFull >= 80
                        ? "text-amber-300"
                        : "text-emerald-300";
                    return (
                      <span
                        key={d.id}
                        className="rounded-md bg-slate-800 px-2 py-0.5 text-xs font-medium text-teal-200"
                      >
                        {fmtTime(d.predictedTime)}
                        {space ? (
                          <span className={`ml-1 text-[10px] ${spaceColor}`}>
                            ({space.driveUpSpaces <= 5 ? "FULL" : `${space.driveUpSpaces} sp`})
                          </span>
                        ) : null}
                        {d.delayMinutes >= 3 ? ` +${d.delayMinutes}m` : ""}
                      </span>
                    );
                  })}
                </div>
                <p className="mt-1.5 text-[11px] text-slate-400">
                  <span className="font-semibold text-slate-200">
                    ~{status.ferry.clintonWait.waitMinutes}m wait
                  </span>{" "}
                  — {status.ferry.clintonWait.waitDescription}
                </p>
              </div>

              <div className="rounded-lg bg-slate-900/90 p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-[11px] font-semibold text-slate-400">
                    Mukilteo → Clinton
                  </div>
                  <a
                    href={status.ferry.mukilteoWait.cameraUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-300 hover:underline"
                  >
                    <Camera className="h-3 w-3" />
                    Line Cam
                  </a>
                </div>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {status.ferry.mukilteoToClinton.slice(0, 4).map((d) => {
                    const space = status.ferry.mukilteoWait.upcomingSpaces?.find(
                      (s) => Math.abs(s.departureTime - d.scheduledTime) <= 10 * 60_000
                    );
                    const spaceColor =
                      space && space.driveUpSpaces <= 5
                        ? "text-rose-300"
                        : space && space.percentFull >= 80
                        ? "text-amber-300"
                        : "text-emerald-300";
                    return (
                      <span
                        key={d.id}
                        className="rounded-md bg-slate-800 px-2 py-0.5 text-xs font-medium text-emerald-200"
                      >
                        {fmtTime(d.predictedTime)}
                        {space ? (
                          <span className={`ml-1 text-[10px] ${spaceColor}`}>
                            ({space.driveUpSpaces <= 5 ? "FULL" : `${space.driveUpSpaces} sp`})
                          </span>
                        ) : null}
                        {d.delayMinutes >= 3 ? ` +${d.delayMinutes}m` : ""}
                      </span>
                    );
                  })}
                </div>
                <p className="mt-1.5 text-[11px] text-slate-400">
                  <span className="font-semibold text-slate-200">
                    ~{status.ferry.mukilteoWait.waitMinutes}m wait
                  </span>{" "}
                  — {status.ferry.mukilteoWait.waitDescription}
                </p>
              </div>
            </div>

            {status.ferry.clintonWait.vesselStatus && (
              <div className="mt-2 text-[11px] text-slate-400">
                Live vessels: <span className="text-slate-200">{status.ferry.clintonWait.vesselStatus}</span>
              </div>
            )}
          </div>

          {/* Transit Lines Status (shown in Transit mode or always for reference) */}
          {mode === "transit" && (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-2.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                  <Bus className="h-3.5 w-3.5 text-emerald-400" />
                  Island Transit Route 1
                </div>
                <p className="mt-1 text-[11px] text-slate-400">
                  {status.islandTransitRoute1.summary}
                </p>
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-2.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                  <TrainFront className="h-3.5 w-3.5 text-sky-400" />
                  Sounder N Line
                </div>
                <p className="mt-1 text-[11px] text-slate-400">{status.sounderNLine.summary}</p>
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-2.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                  <TramFront className="h-3.5 w-3.5 text-teal-400" />
                  CT 117 + Link 1 Line
                </div>
                <p className="mt-1 text-[11px] text-slate-400">
                  {status.communityTransit117.summary}. Link: {status.link1Line.summary}.
                </p>
              </div>
            </div>
          )}

          {/* Active Service Alerts */}
          {status.alerts.length > 0 && (
            <div className="space-y-1.5">
              {status.alerts.slice(0, 3).map((alert) => (
                <div
                  key={alert.id}
                  className={`flex items-start gap-2 rounded-xl border p-2.5 text-xs ${
                    alert.severity === "critical"
                      ? "border-rose-500/40 bg-rose-500/10 text-rose-200"
                      : "border-amber-500/40 bg-amber-500/10 text-amber-200"
                  }`}
                >
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <div>
                    <span className="font-semibold">[{alert.agency}] {alert.title}: </span>
                    <span className="opacity-90">{alert.description}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
