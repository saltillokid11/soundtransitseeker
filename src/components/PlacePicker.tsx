"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUpDown, Bookmark, Loader2, MapPin, Navigation, Search, Star, X } from "lucide-react";
import { Place } from "@/lib/types";

interface PlacePickerProps {
  origin: Place;
  destination: Place;
  savedPlaces: Place[];
  onOriginChange: (place: Place) => void;
  onDestinationChange: (place: Place) => void;
  onSwap: () => void;
  onToggleSave: (place: Place) => void;
}

export function PlacePicker({
  origin,
  destination,
  savedPlaces,
  onOriginChange,
  onDestinationChange,
  onSwap,
  onToggleSave,
}: PlacePickerProps) {
  const [activeField, setActiveField] = useState<"origin" | "destination" | null>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Place[]>([]);
  const [loading, setLoading] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!activeField) return;
    if (query.trim().length < 2) {
      setResults([]);
      return;
    }

    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/geocode?q=${encodeURIComponent(query.trim())}`);
        if (res.ok) {
          const data = await res.json();
          setResults(data.results ?? []);
        }
      } catch {
        setResults([]);
      } finally {
        setLoading(false);
      }
    }, 320);

    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [query, activeField]);

  const openEditor = (field: "origin" | "destination") => {
    setActiveField(field);
    setQuery("");
    setResults([]);
  };

  const selectPlace = (place: Place) => {
    if (activeField === "origin") onOriginChange(place);
    if (activeField === "destination") onDestinationChange(place);
    setActiveField(null);
    setQuery("");
    setResults([]);
  };

  const isSaved = (place: Place) =>
    savedPlaces.some((p) => p.id === place.id || p.address === place.address);

  return (
    <div className="relative rounded-2xl border border-slate-700/70 bg-slate-900/80 p-3 shadow-lg backdrop-blur-md">
      <div className="flex items-center gap-2">
        <div className="flex-1 space-y-2">
          {/* Origin Row */}
          <button
            type="button"
            onClick={() => openEditor("origin")}
            className="flex w-full items-center gap-2.5 rounded-xl border border-slate-700/60 bg-slate-800/70 px-3 py-2.5 text-left transition hover:border-teal-500/60 active:scale-[0.99]"
          >
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-teal-500/20 text-teal-300">
              <Navigation className="h-3.5 w-3.5" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Start
              </div>
              <div className="truncate text-sm font-medium text-white">{origin.label}</div>
              <div className="truncate text-xs text-slate-400">{origin.address}</div>
            </div>
          </button>

          {/* Destination Row */}
          <button
            type="button"
            onClick={() => openEditor("destination")}
            className="flex w-full items-center gap-2.5 rounded-xl border border-slate-700/60 bg-slate-800/70 px-3 py-2.5 text-left transition hover:border-emerald-500/60 active:scale-[0.99]"
          >
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-300">
              <MapPin className="h-3.5 w-3.5" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Destination
              </div>
              <div className="truncate text-sm font-medium text-white">{destination.label}</div>
              <div className="truncate text-xs text-slate-400">{destination.address}</div>
            </div>
          </button>
        </div>

        {/* Swap Button */}
        <button
          type="button"
          onClick={onSwap}
          aria-label="Swap start and destination"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-700/80 bg-slate-800/90 text-teal-300 transition hover:bg-slate-700 active:scale-95"
        >
          <ArrowUpDown className="h-4 w-4" />
        </button>
      </div>

      {/* Search Modal / Drawer */}
      {activeField && (
        <div className="fixed inset-0 z-50 flex flex-col bg-[#08121e]/95 p-4 pt-6 backdrop-blur-xl sm:items-center sm:justify-center">
          <div className="flex h-full w-full max-w-lg flex-col rounded-2xl border border-slate-700/80 bg-slate-900 p-4 shadow-2xl sm:max-h-[85vh]">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-base font-semibold text-white">
                Choose {activeField === "origin" ? "Start Location" : "Destination"}
              </h2>
              <button
                type="button"
                onClick={() => setActiveField(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="relative mb-3">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                autoFocus
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search any address, e.g. 112 2nd St Langley WA..."
                className="w-full rounded-xl border border-slate-700 bg-slate-800/90 py-2.5 pl-9 pr-9 text-sm text-white placeholder-slate-400 focus:border-teal-400 focus:outline-none"
              />
              {loading && (
                <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-teal-400" />
              )}
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto pr-1">
              {/* Search Results */}
              {query.trim().length >= 2 && (
                <div>
                  <div className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Address Matches
                  </div>
                  {results.length === 0 && !loading ? (
                    <p className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs text-slate-400">
                      No matches found yet. Try adding city or state (e.g. &quot;Langley WA&quot; or &quot;Seattle WA&quot;).
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {results.map((r) => (
                        <div
                          key={r.id}
                          className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-800/60 p-2.5 hover:border-teal-500/50"
                        >
                          <button
                            type="button"
                            onClick={() => selectPlace(r)}
                            className="min-w-0 flex-1 text-left"
                          >
                            <div className="truncate text-sm font-medium text-white">{r.label}</div>
                            <div className="truncate text-xs text-slate-400">{r.address}</div>
                          </button>
                          <button
                            type="button"
                            onClick={() => onToggleSave(r)}
                            title={isSaved(r) ? "Remove saved place" : "Save place"}
                            className={`rounded-lg p-2 transition ${
                              isSaved(r)
                                ? "bg-amber-500/20 text-amber-300"
                                : "text-slate-400 hover:bg-slate-700 hover:text-amber-300"
                            }`}
                          >
                            <Star className={`h-4 w-4 ${isSaved(r) ? "fill-amber-300" : ""}`} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Saved Places */}
              <div>
                <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
                  <Bookmark className="h-3.5 w-3.5 text-teal-400" />
                  Saved Places (On This Device)
                </div>
                <div className="space-y-1.5">
                  {savedPlaces.map((p) => (
                    <div
                      key={p.id}
                      className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-800/40 p-2.5 hover:border-teal-500/50"
                    >
                      <button
                        type="button"
                        onClick={() => selectPlace(p)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="flex items-center gap-2">
                          <span className="truncate text-sm font-medium text-white">{p.label}</span>
                          {p.region && (
                            <span className="rounded-full bg-slate-700/80 px-2 py-0.5 text-[10px] uppercase tracking-wide text-slate-300">
                              {p.region}
                            </span>
                          )}
                        </div>
                        <div className="truncate text-xs text-slate-400">{p.address}</div>
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleSave(p)}
                        title="Remove from saved places"
                        className="rounded-lg p-1.5 text-amber-300 hover:bg-slate-700"
                      >
                        <Star className="h-4 w-4 fill-amber-300" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
