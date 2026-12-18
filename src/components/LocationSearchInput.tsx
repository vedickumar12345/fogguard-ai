import React, { useEffect, useRef, useState } from 'react';
import { LocateFixed, Search, Loader2 } from 'lucide-react';
import { searchLocationsApi } from '../services/api';
import type { GeoLocation } from '../types/fogguard';

interface LocationSearchInputProps {
  initialValue?: string;
  placeholder?: string;
  onSelectLocation: (selection: {
    locationName: string;
    latitude?: number;
    longitude?: number;
    label?: string;
  }) => void;
  showGeolocate?: boolean;
  compact?: boolean;
}

export function LocationSearchInput({
  initialValue = '',
  placeholder = 'Search city or highway town (e.g. Deoghar, Bhagalpur, Delhi)',
  onSelectLocation,
  showGeolocate = true,
  compact = false,
}: LocationSearchInputProps) {
  const [query, setQuery] = useState(initialValue);
  const [suggestions, setSuggestions] = useState<GeoLocation[]>([]);
  const [open, setOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setQuery(initialValue);
  }, [initialValue]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setSuggestions([]);
      return;
    }

    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const res = await searchLocationsApi(trimmed);
        setSuggestions(res);
      } catch {
        setSuggestions([]);
      } finally {
        setSearching(false);
      }
    }, 260);

    return () => clearTimeout(timer);
  }, [query]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) return;
    setOpen(false);
    onSelectLocation({ locationName: trimmed });
  };

  const handleUseMyLocation = () => {
    setGeoError(null);
    if (!('geolocation' in navigator)) {
      setGeoError('Browser geolocation is unavailable on this device.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const latitude = Number(pos.coords.latitude.toFixed(4));
        const longitude = Number(pos.coords.longitude.toFixed(4));
        const label = `My Location (${latitude.toFixed(2)}, ${longitude.toFixed(2)})`;
        setQuery(label);
        setOpen(false);
        onSelectLocation({ locationName: label, latitude, longitude, label });
      },
      (err) => {
        setLocating(false);
        setGeoError(
          err.code === err.PERMISSION_DENIED
            ? 'Location permission was declined. Search any city manually.'
            : 'Unable to determine your coordinates. Search any city manually.'
        );
      },
      { enableHighAccuracy: false, timeout: 8000 }
    );
  };

  return (
    <div ref={containerRef} className="relative w-full">
      <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onFocus={() => setOpen(true)}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
              setGeoError(null);
            }}
            placeholder={placeholder}
            aria-label="Search city or location"
            className={`w-full bg-[#08111E] border border-sky-200/18 rounded-lg pl-10 pr-9 text-sm text-white placeholder:text-slate-400 focus:outline-none focus:border-sky-300 focus:ring-1 focus:ring-sky-300/40 transition-colors ${
              compact ? 'py-2' : 'py-2.5'
            }`}
          />
          {searching && (
            <Loader2 className="w-4 h-4 text-sky-300 animate-spin absolute right-3 top-1/2 -translate-y-1/2" />
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="submit"
            className={`px-4 ${
              compact ? 'py-2' : 'py-2.5'
            } text-sm font-semibold rounded-lg bg-sky-300 text-slate-950 hover:bg-sky-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer`}
          >
            Assess Risk
          </button>

          {showGeolocate && (
            <button
              type="button"
              onClick={handleUseMyLocation}
              disabled={locating}
              title="Use current GPS location"
              className={`inline-flex items-center gap-1.5 px-3.5 ${
                compact ? 'py-2' : 'py-2.5'
              } text-sm font-medium rounded-lg bg-[#0D1A2D] border border-sky-200/18 text-slate-200 hover:border-sky-300/60 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60`}
            >
              {locating ? (
                <Loader2 className="w-4 h-4 animate-spin text-sky-300" />
              ) : (
                <LocateFixed className="w-4 h-4 text-sky-300" />
              )}
              <span className="hidden sm:inline">My Location</span>
            </button>
          )}
        </div>
      </form>

      {geoError && (
        <p className="mt-1.5 text-xs text-amber-400" role="alert">
          {geoError}
        </p>
      )}

      {open && suggestions.length > 0 && (
        <ul
          role="listbox"
          className="absolute z-40 mt-1.5 w-full bg-[#0D1A2D] border border-sky-200/20 rounded-lg shadow-2xl overflow-hidden divide-y divide-sky-200/10"
        >
          {suggestions.map((loc) => (
            <li key={`${loc.latitude}-${loc.longitude}-${loc.name}`}>
              <button
                type="button"
                onClick={() => {
                  setQuery(loc.display_name);
                  setOpen(false);
                  onSelectLocation({
                    locationName: loc.display_name,
                    latitude: loc.latitude,
                    longitude: loc.longitude,
                    label: loc.display_name,
                  });
                }}
                className="w-full text-left px-4 py-2.5 hover:bg-slate-800/80 transition-colors flex items-center justify-between gap-4 cursor-pointer"
              >
                <span className="text-sm text-white truncate">{loc.display_name}</span>
                <span className="text-xs font-mono text-slate-400 shrink-0 tabular-nums">
                  {loc.latitude.toFixed(2)}, {loc.longitude.toFixed(2)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
