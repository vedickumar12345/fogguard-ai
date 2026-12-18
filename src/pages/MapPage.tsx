import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Loader2, RefreshCw, MapPin, Route as RouteIcon, X } from 'lucide-react';
import { AgentPipelinePanel } from '../components/AgentPipelinePanel';
import { FogMapWidget } from '../components/FogMapWidget';
import { LocationSearchInput } from '../components/LocationSearchInput';
import { useToast } from '../components/ToastProvider';
import { VoiceBriefingButton } from '../components/VoiceBriefingButton';
import { analyzeRouteCorridor, fetchFullAssessment, fetchMapMarkers } from '../services/api';
import type { MapMarkerItem, RouteAnalysisResponse, RouteCheckpoint } from '../types/fogguard';
import {
  formatHourLabel,
  formatHumidity,
  formatTemperature,
  formatTimestamp,
  formatVisibility,
  getRiskTokens,
} from '../utils/formatters';

type MapFilter = 'all' | 'high-critical' | 'community' | 'weather';

const CORRIDOR_CITIES = ['Deoghar', 'Bhagalpur', 'Patna', 'Lucknow', 'New Delhi'];

export function MapPage() {
  const { pushToast } = useToast();
  const [markers, setMarkers] = useState<MapMarkerItem[]>([]);
  const [selectedMarker, setSelectedMarker] = useState<MapMarkerItem | null>(null);
  const [filter, setFilter] = useState<MapFilter>('all');
  const [center, setCenter] = useState<[number, number]>([25.6, 85.1]);
  const [zoom, setZoom] = useState(5);
  const [loading, setLoading] = useState(true);
  const [scanningCorridor, setScanningCorridor] = useState(false);
  const [originCity, setOriginCity] = useState('Deoghar');
  const [destCity, setDestCity] = useState('Bhagalpur');
  const [routeAnalysis, setRouteAnalysis] = useState<RouteAnalysisResponse | null>(null);
  const [departureOffset, setDepartureOffset] = useState<number>(0);
  const [analyzingRoute, setAnalyzingRoute] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);

  const loadMarkers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchMapMarkers();
      setMarkers(res.markers);
      if (res.markers.length > 0 && !selectedMarker) {
        setSelectedMarker(res.markers[0]);
      }
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Unable to load map markers',
        description: err instanceof Error ? err.message : 'Please try refreshing.',
      });
    } finally {
      setLoading(false);
    }
  }, [pushToast, selectedMarker]);

  useEffect(() => {
    loadMarkers();
  }, []);

  const handleSearchAndPlot = async (sel: {
    locationName: string;
    latitude?: number;
    longitude?: number;
    label?: string;
  }) => {
    try {
      const res = await fetchFullAssessment(
        sel.latitude !== undefined && sel.longitude !== undefined
          ? { latitude: sel.latitude, longitude: sel.longitude, label: sel.label }
          : { location: sel.locationName }
      );
      setCenter([res.location.latitude, res.location.longitude]);
      setZoom(9);
      const updated = await fetchMapMarkers();
      setMarkers(updated.markers);
      const match = updated.markers.find(
        (m) =>
          m.type === 'weather-assessment' &&
          m.location.toLowerCase() === res.location.display_name.toLowerCase()
      );
      if (match) setSelectedMarker(match);
      pushToast({
        variant: 'info',
        title: `Assessed ${res.location.display_name}`,
        description: `Fog risk: ${res.risk.risk_category}${res.risk.risk_score !== null ? ` (${res.risk.risk_score}/100)` : ''}`,
      });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Location lookup failed',
        description: err instanceof Error ? err.message : 'Unable to fetch weather data.',
      });
    }
  };

  const handleScanCorridor = async () => {
    setScanningCorridor(true);
    try {
      await Promise.allSettled(
        CORRIDOR_CITIES.map((city) => fetchFullAssessment({ location: city }))
      );
      const updated = await fetchMapMarkers();
      setMarkers(updated.markers);
      setCenter([25.6, 84.5]);
      setZoom(5);
      if (updated.markers.length > 0) {
        setSelectedMarker(updated.markers[0]);
      }
      pushToast({
        variant: 'success',
        title: 'Live winter corridor scan complete',
        description: `Fetched live Open-Meteo risk assessments for ${CORRIDOR_CITIES.join(', ')}.`,
      });
    } finally {
      setScanningCorridor(false);
    }
  };

  const checkpointToMarker = (cp: RouteCheckpoint, fallbackTime: string): MapMarkerItem => ({
    id: `route-cp-${cp.index}-${cp.location.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    type: 'weather-assessment',
    location: cp.location,
    latitude: cp.latitude,
    longitude: cp.longitude,
    riskLevel: cp.risk_category,
    riskScore: cp.risk_score,
    visibilityMeters: cp.visibility_meters,
    temperatureC: cp.temperature_c,
    humidityPct: cp.humidity_pct,
    explanation: cp.explanation,
    timestamp: cp.eta_time ?? fallbackTime,
  });

  const runRouteAnalysis = async (offsetHours: number) => {
    if (originCity.trim().length < 2 || destCity.trim().length < 2) {
      const msg = 'Provide both origin and destination cities (at least 2 characters each).';
      setRouteError(msg);
      pushToast({
        variant: 'warning',
        title: 'Enter origin and destination',
        description: msg,
      });
      return;
    }
    setRouteError(null);
    setAnalyzingRoute(true);
    setDepartureOffset(offsetHours);
    try {
      const res = await analyzeRouteCorridor({
        origin: originCity.trim(),
        destination: destCity.trim(),
        departureOffsetHours: offsetHours,
      });
      setRouteAnalysis(res);
      if (res.checkpoints.length > 0) {
        const originCp = res.checkpoints[0];
        const destCp = res.checkpoints[res.checkpoints.length - 1];
        const originMarker = checkpointToMarker(originCp, res.analyzed_at);
        const destMarker = checkpointToMarker(destCp, res.analyzed_at);
        const nextMarkers = [...markers];
        let syncedDestMarker = destMarker;
        for (const candidate of [originMarker, destMarker]) {
          const idx = nextMarkers.findIndex(
            (m) =>
              m.type === 'weather-assessment' &&
              m.location.toLowerCase() === candidate.location.toLowerCase()
          );
          if (idx >= 0) {
            const merged = { ...nextMarkers[idx], ...candidate, id: nextMarkers[idx].id };
            nextMarkers[idx] = merged;
            if (candidate === destMarker) syncedDestMarker = merged;
          } else {
            nextMarkers.unshift(candidate);
          }
        }
        setMarkers(nextMarkers);
        setSelectedMarker(syncedDestMarker);
      }
      pushToast({
        variant: 'success',
        title: `Route mapped: ${res.origin.name} → ${res.destination.name}`,
        description: `${res.distance_km ? `${res.distance_km} km · ` : ''}Depart +${offsetHours}h peak risk: ${res.overall_risk_category}${res.overall_risk_score !== null ? ` (${res.overall_risk_score}/100)` : ''}`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to evaluate route corridor.';
      setRouteError(msg);
      pushToast({
        variant: 'error',
        title: 'Route analysis failed',
        description: msg,
      });
    } finally {
      setAnalyzingRoute(false);
    }
  };

  const handleAnalyzeRoute = async (e: React.FormEvent) => {
    e.preventDefault();
    await runRouteAnalysis(departureOffset);
  };

  const filteredMarkers = markers.filter((m) => {
    if (filter === 'high-critical') {
      return m.riskLevel === 'HIGH' || m.riskLevel === 'CRITICAL';
    }
    if (filter === 'community') return m.type === 'community-report';
    if (filter === 'weather') return m.type === 'weather-assessment';
    return true;
  });

  const selectedTokens = selectedMarker ? getRiskTokens(selectedMarker.riskLevel) : null;

  return (
    <div className="space-y-5">
      <section className="frost-card rounded-xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-white">
              Interactive Fog Risk Map
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Plot live Open-Meteo weather assessments and geolocated community fog reports. No
              fabricated road closures or unverified accident markers are shown.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleScanCorridor}
              disabled={scanningCorridor}
              className="frost-inset inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg text-slate-200 hover:border-sky-300/60 hover:text-white transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
            >
              {scanningCorridor ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-300" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5 text-sky-300" />
              )}
              Scan North India Corridor (Live)
            </button>
          </div>
        </div>

        <LocationSearchInput
          placeholder="Search any city to assess and plot on the map..."
          onSelectLocation={handleSearchAndPlot}
          compact
        />

        <form
          onSubmit={handleAnalyzeRoute}
          className="p-3.5 rounded-lg bg-[#08111E] border border-sky-200/14 flex flex-col xl:flex-row xl:items-center gap-2.5"
        >
          <div className="flex items-center gap-2 text-xs font-medium text-sky-300 shrink-0">
            <RouteIcon className="w-4 h-4" />
            <span>Highway ETA Route:</span>
          </div>
          <input
            type="text"
            value={originCity}
            onChange={(e) => setOriginCity(e.target.value)}
            placeholder="Origin city (e.g. Deoghar)"
            aria-label="Route origin city"
            className="flex-1 bg-[#0D1A2D] border border-sky-200/18 rounded-lg px-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-300"
          />
          <input
            type="text"
            value={destCity}
            onChange={(e) => setDestCity(e.target.value)}
            placeholder="Destination city (e.g. Bhagalpur)"
            aria-label="Route destination city"
            className="flex-1 bg-[#0D1A2D] border border-sky-200/18 rounded-lg px-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-300"
          />
          <select
            value={departureOffset}
            onChange={(e) => {
              const nextOffset = Number(e.target.value);
              setDepartureOffset(nextOffset);
              if (routeAnalysis && !analyzingRoute) {
                void runRouteAnalysis(nextOffset);
              }
            }}
            aria-label="Planned departure offset"
            className="bg-[#0D1A2D] border border-sky-200/18 rounded-lg px-3 py-1.5 text-xs text-white focus:outline-none focus:border-sky-300 cursor-pointer shrink-0"
          >
            <option value={0}>Depart Now</option>
            <option value={2}>Depart in +2 hrs</option>
            <option value={4}>Depart in +4 hrs</option>
            <option value={6}>Depart in +6 hrs</option>
            <option value={8}>Depart in +8 hrs</option>
            <option value={10}>Depart in +10 hrs</option>
          </select>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="submit"
              disabled={analyzingRoute}
              className="ice-btn inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-60 whitespace-nowrap"
            >
              {analyzingRoute ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
              <span>{analyzingRoute ? 'Scanning Route...' : 'Analyze Highway'}</span>
            </button>
            {routeAnalysis && (
              <button
                type="button"
                onClick={() => {
                  setRouteAnalysis(null);
                  setRouteError(null);
                }}
                title="Clear route overlay"
                className="p-1.5 rounded-lg border border-sky-200/20 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </form>

        {routeError && (
          <div className="px-3.5 py-2.5 rounded-lg bg-red-500/10 border border-red-500/35 text-xs text-red-200 flex items-center justify-between gap-2">
            <span>{routeError}</span>
            <button
              type="button"
              onClick={() => setRouteError(null)}
              className="text-red-300 hover:text-white cursor-pointer shrink-0"
              aria-label="Dismiss route error"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
          <div
            className="frost-inset flex flex-wrap items-center gap-1 p-1 rounded-lg"
            role="tablist"
          >
            {(
              [
                ['all', `All Markers (${markers.length})`],
                [
                  'high-critical',
                  `High / Critical (${markers.filter((m) => m.riskLevel === 'HIGH' || m.riskLevel === 'CRITICAL').length})`,
                ],
                [
                  'weather',
                  `Weather Points (${markers.filter((m) => m.type === 'weather-assessment').length})`,
                ],
                [
                  'community',
                  `Community Reports (${markers.filter((m) => m.type === 'community-report').length})`,
                ],
              ] as Array<[MapFilter, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={filter === key}
                onClick={() => setFilter(key)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  filter === key
                    ? 'bg-sky-300/18 text-sky-200'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-300">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
              Low
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
              Moderate
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-orange-500" />
              High
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-red-500" />
              Critical
            </span>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-8 frost-card rounded-xl p-3">
          <FogMapWidget
            markers={filteredMarkers}
            routeCheckpoints={routeAnalysis?.checkpoints ?? []}
            routePolyline={routeAnalysis?.route_polyline ?? []}
            isHighwayGeometry={routeAnalysis?.geometry_source === 'osrm-highway'}
            center={center}
            zoom={zoom}
            selectedMarkerId={selectedMarker?.id ?? null}
            onSelectMarker={(m) => {
              setSelectedMarker(m);
              setCenter([m.latitude, m.longitude]);
            }}
            heightClass="h-[460px] lg:h-[540px]"
          />
        </div>

        <div className="lg:col-span-4 frost-card rounded-xl p-6 flex flex-col justify-between">
          {loading ? (
            <div className="space-y-3 animate-pulse">
              <div className="h-5 w-40 bg-slate-800 rounded" />
              <div className="h-4 w-full bg-slate-800 rounded" />
              <div className="h-24 w-full bg-slate-800 rounded" />
            </div>
          ) : selectedMarker ? (
            <div className="space-y-5">
              <div className="pb-4 border-b border-sky-200/12">
                <p className="text-xs text-slate-400">
                  {selectedMarker.type === 'community-report'
                    ? selectedMarker.verificationStatus ?? 'Community Report'
                    : 'Open-Meteo Weather Assessment'}
                </p>
                <h3 className="font-display text-lg font-semibold text-white mt-1">
                  {selectedMarker.location}
                </h3>
                <p className="text-xs font-mono text-slate-400 mt-1 tabular-nums">
                  {selectedMarker.latitude.toFixed(4)}, {selectedMarker.longitude.toFixed(4)} ·{' '}
                  {formatTimestamp(selectedMarker.timestamp)}
                </p>
              </div>

              <div>
                <p className="text-xs text-slate-400">Risk Classification</p>
                <p className={`mt-1 text-xl font-semibold font-mono ${selectedTokens?.textClass}`}>
                  {selectedTokens?.label}
                  {selectedMarker.riskScore !== null ? ` · ${selectedMarker.riskScore}/100` : ''}
                </p>
              </div>

              {selectedMarker.type === 'weather-assessment' ? (
                <dl className="divide-y divide-sky-200/10 text-sm">
                  <div className="py-2 flex justify-between">
                    <dt className="text-slate-400">Visibility</dt>
                    <dd className="font-mono text-white tabular-nums">
                      {formatVisibility(selectedMarker.visibilityMeters)}
                    </dd>
                  </div>
                  <div className="py-2 flex justify-between">
                    <dt className="text-slate-400">Temperature</dt>
                    <dd className="font-mono text-white tabular-nums">
                      {formatTemperature(selectedMarker.temperatureC)}
                    </dd>
                  </div>
                  <div className="py-2 flex justify-between">
                    <dt className="text-slate-400">Humidity</dt>
                    <dd className="font-mono text-white tabular-nums">
                      {formatHumidity(selectedMarker.humidityPct)}
                    </dd>
                  </div>
                </dl>
              ) : (
                <dl className="divide-y divide-sky-200/10 text-sm">
                  <div className="py-2 flex justify-between">
                    <dt className="text-slate-400">Fog Intensity</dt>
                    <dd className="text-white font-medium">{selectedMarker.fogIntensity}</dd>
                  </div>
                  <div className="py-2 flex justify-between">
                    <dt className="text-slate-400">Visibility Category</dt>
                    <dd className="text-white font-medium">{selectedMarker.visibilityCategory}</dd>
                  </div>
                  <div className="py-2 flex justify-between">
                    <dt className="text-slate-400">Road Conditions</dt>
                    <dd className="text-white font-medium">{selectedMarker.roadConditions}</dd>
                  </div>
                </dl>
              )}

              <div className="pt-3 border-t border-sky-200/12">
                <p className="text-xs text-slate-400 mb-1">Assessment Details</p>
                <p className="text-xs text-slate-300 leading-relaxed">
                  {selectedMarker.explanation}
                </p>
              </div>

              <div className="pt-2 flex flex-wrap gap-2">
                <Link
                  to={`/risk-assessment?location=${encodeURIComponent(
                    selectedMarker.location.split(',')[0]
                  )}`}
                  className="ice-btn inline-flex items-center px-3.5 py-2 text-xs font-semibold rounded-lg"
                >
                  Open Full Risk Breakdown
                </Link>
              </div>
            </div>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-10">
              <MapPin className="w-6 h-6 text-slate-500 mb-3" />
              <h3 className="text-sm font-semibold text-white">No locations plotted yet</h3>
              <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
                Search any city above or click &ldquo;Scan North India Corridor&rdquo; to load live
                Open-Meteo observations onto the map.
              </p>
            </div>
          )}

          {filteredMarkers.length > 0 && (
            <div className="mt-6 pt-4 border-t border-sky-200/12">
              <p className="text-xs text-slate-400 mb-2">
                Plotted Points ({filteredMarkers.length})
              </p>
              <div className="max-h-36 overflow-y-auto divide-y divide-sky-200/10">
                {filteredMarkers.map((m) => {
                  const t = getRiskTokens(m.riskLevel);
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        setSelectedMarker(m);
                        setCenter([m.latitude, m.longitude]);
                        setZoom(8);
                      }}
                      className={`w-full text-left py-2 px-2 rounded text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                        selectedMarker?.id === m.id
                          ? 'bg-slate-800/80 text-white'
                          : 'text-slate-300 hover:bg-slate-800/40'
                      }`}
                    >
                      <span className="truncate">{m.location}</span>
                      <span className={`font-mono shrink-0 ${t.textClass}`}>{m.riskLevel}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {routeAnalysis && (
        <div className="space-y-4">
          <section className="frost-card rounded-xl p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-sky-200/12">
              <div>
                <h3 className="font-display text-base font-semibold text-white">
                  Highway ETA Corridor: {routeAnalysis.origin.name} → {routeAnalysis.destination.name}
                </h3>
                <p className="text-xs text-slate-400 mt-0.5 tabular-nums">
                  {routeAnalysis.geometry_source === 'osrm-highway'
                    ? 'Real OSRM highway path'
                    : 'Estimated corridor path'}
                  {routeAnalysis.distance_km ? ` · ${routeAnalysis.distance_km} km` : ''}
                  {routeAnalysis.duration_min
                    ? ` · ~${Math.floor(routeAnalysis.duration_min / 60)}h ${routeAnalysis.duration_min % 60}m drive`
                    : ''}
                  {' · '}Peak risk:{' '}
                  <strong className={getRiskTokens(routeAnalysis.overall_risk_category).textClass}>
                    {routeAnalysis.overall_risk_category}
                    {routeAnalysis.overall_risk_score !== null
                      ? ` (${routeAnalysis.overall_risk_score}/100)`
                      : ''}
                  </strong>
                  {' · '}Briefed by {routeAnalysis.briefing_provider}
                </p>
              </div>
              <VoiceBriefingButton text={routeAnalysis.briefing} label="Listen Route Brief" />
            </div>

            <p className="text-sm text-slate-200 leading-relaxed">{routeAnalysis.briefing}</p>

            {/* Compare Departure Times Strip */}
            {routeAnalysis.departure_comparison && routeAnalysis.departure_comparison.length > 0 && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-sky-200">
                    Compare Departure Time (click to re-score route at exact arrival ETA)
                  </span>
                  <span className="text-slate-400 font-mono tabular-nums">
                    Active: +{routeAnalysis.departure_offset_hours ?? departureOffset}h
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                  {routeAnalysis.departure_comparison.map((opt) => {
                    const active = opt.offset_hours === (routeAnalysis.departure_offset_hours ?? departureOffset);
                    const optTokens = getRiskTokens(opt.peak_risk_category);
                    return (
                      <button
                        key={opt.offset_hours}
                        type="button"
                        disabled={analyzingRoute}
                        onClick={() => runRouteAnalysis(opt.offset_hours)}
                        className={`p-3 rounded-lg border text-left transition-colors cursor-pointer disabled:opacity-60 ${
                          active
                            ? 'bg-sky-300/14 border-sky-300/60'
                            : 'bg-[#08111E] border-sky-200/12 hover:border-sky-300/40'
                        }`}
                      >
                        <p className="text-[11px] font-mono text-slate-400 tabular-nums">
                          {opt.offset_hours === 0 ? 'Now' : `+${opt.offset_hours}h`} ·{' '}
                          {formatHourLabel(opt.departure_time)}
                        </p>
                        <p className={`text-sm font-mono font-bold mt-1 tabular-nums ${optTokens.textClass}`}>
                          {opt.peak_risk_score ?? '—'}/100
                        </p>
                        <p className="text-[11px] text-slate-400 truncate">
                          Peak {opt.peak_risk_category}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              {routeAnalysis.checkpoints.map((cp) => {
                const cpTokens = getRiskTokens(cp.risk_category);
                const isSelected =
                  selectedMarker?.location.toLowerCase() === cp.location.toLowerCase();
                return (
                  <button
                    key={cp.index}
                    type="button"
                    onClick={() => {
                      const marker = checkpointToMarker(cp, routeAnalysis.analyzed_at);
                      setSelectedMarker(marker);
                      setCenter([cp.latitude, cp.longitude]);
                    }}
                    className={`p-3.5 rounded-lg border text-left transition-colors cursor-pointer space-y-1.5 ${
                      isSelected
                        ? 'bg-sky-300/12 border-sky-300/60'
                        : 'bg-[#08111E] border-sky-200/12 hover:border-sky-300/40'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[11px] font-mono text-slate-400 tabular-nums">
                      <span className="capitalize">{cp.role}</span>
                      <span>
                        {cp.distance_km !== undefined ? `Km ${Math.round(cp.distance_km)}` : ''}
                      </span>
                    </div>
                    <p className="text-xs font-semibold text-white truncate" title={cp.location}>
                      {cp.location}
                    </p>
                    <p className={`text-sm font-mono font-bold tabular-nums ${cpTokens.textClass}`}>
                      {cp.risk_category} {cp.risk_score !== null ? `(${cp.risk_score})` : ''}
                    </p>
                    <p className="text-[11px] text-sky-200/80 font-mono tabular-nums">
                      {cp.eta_time ? `ETA ${formatHourLabel(cp.eta_time)}` : `+${cp.eta_minutes ?? 0}m`}
                      {' · '}Vis {formatVisibility(cp.visibility_meters)}
                    </p>
                    <p className="text-[11px] text-slate-400 font-mono tabular-nums">
                      {cp.temperature_c !== null ? `${cp.temperature_c.toFixed(1)}°C` : 'N/A'}
                      {' · '}
                      {cp.humidity_pct !== null ? `${Math.round(cp.humidity_pct)}% RH` : 'N/A'}
                    </p>
                  </button>
                );
              })}
            </div>
          </section>

          {routeAnalysis.agent_trace && routeAnalysis.agent_trace.length > 0 && (
            <AgentPipelinePanel
              trace={routeAnalysis.agent_trace}
              title="Multi-Agent Route Planning Pipeline"
              defaultExpanded
            />
          )}
        </div>
      )}
    </div>
  );
}
