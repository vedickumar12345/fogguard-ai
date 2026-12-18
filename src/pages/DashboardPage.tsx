import React, { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { AlertTriangle, RefreshCw, ArrowRight, Info, ShieldCheck, Navigation, Route } from 'lucide-react';
import { AgentPipelinePanel } from '../components/AgentPipelinePanel';
import { DeparturePlannerCard } from '../components/DeparturePlannerCard';
import { FogMapWidget } from '../components/FogMapWidget';
import { LocationSearchInput } from '../components/LocationSearchInput';
import { RiskGauge } from '../components/RiskGauge';
import { useToast } from '../components/ToastProvider';
import { VehicleSafetyCard } from '../components/VehicleSafetyCard';
import { VoiceBriefingButton } from '../components/VoiceBriefingButton';
import {
  fetchCommunityReports,
  fetchFullAssessment,
  fetchMapMarkers,
  fetchSafetyAlerts,
} from '../services/api';
import type {
  AssessmentResponse,
  CommunityReport,
  MapMarkerItem,
  SafetyAlert,
} from '../types/fogguard';
import {
  formatCloudCover,
  formatHourLabel,
  formatHumidity,
  formatPrecipitation,
  formatPressure,
  formatTemperature,
  formatTimestamp,
  formatVisibility,
  formatWind,
  getRiskTokens,
  QUICK_WINTER_LOCATIONS,
} from '../utils/formatters';

export function DashboardPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialCity = searchParams.get('location') || 'Deoghar';
  const { pushToast } = useToast();

  const [assessment, setAssessment] = useState<AssessmentResponse | null>(null);
  const [alerts, setAlerts] = useState<SafetyAlert[]>([]);
  const [reports, setReports] = useState<CommunityReport[]>([]);
  const [markers, setMarkers] = useState<MapMarkerItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastRequest, setLastRequest] = useState<{
    location?: string;
    latitude?: number;
    longitude?: number;
    label?: string;
  }>({ location: initialCity });

  const loadDashboard = useCallback(
    async (params: { location?: string; latitude?: number; longitude?: number; label?: string }) => {
      setLastRequest(params);
      setLoading(true);
      setError(null);
      try {
        const [assessRes, alertsRes, reportsRes, markersRes] = await Promise.all([
          fetchFullAssessment(params),
          fetchSafetyAlerts(),
          fetchCommunityReports(),
          fetchMapMarkers(),
        ]);
        setAssessment(assessRes);
        setAlerts(alertsRes.alerts);
        setReports(reportsRes.reports);
        setMarkers(markersRes.markers);
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Unable to load dashboard weather data.';
        setError(msg);
        pushToast({
          variant: 'error',
          title: 'Weather lookup failed',
          description: msg,
        });
      } finally {
        setLoading(false);
      }
    },
    [pushToast]
  );

  useEffect(() => {
    loadDashboard({ location: initialCity });
  }, [initialCity, loadDashboard]);

  const handleSelectLocation = (sel: {
    locationName: string;
    latitude?: number;
    longitude?: number;
    label?: string;
  }) => {
    if (sel.latitude !== undefined && sel.longitude !== undefined) {
      loadDashboard({
        latitude: sel.latitude,
        longitude: sel.longitude,
        label: sel.label,
      });
    } else if (sel.locationName.toLowerCase() === initialCity.toLowerCase()) {
      loadDashboard({ location: sel.locationName });
    } else {
      setSearchParams({ location: sel.locationName });
    }
  };

  const trendData =
    assessment?.weather.hourly_trend.map((pt) => ({
      hour: formatHourLabel(pt.time),
      visibilityKm:
        pt.visibility_meters !== null ? Number((pt.visibility_meters / 1000).toFixed(2)) : null,
      humidity: pt.relative_humidity_pct,
    })) ?? [];

  const riskTokens = assessment ? getRiskTokens(assessment.risk.risk_category) : null;

  return (
    <div className="space-y-6">
      {/* Location Selector Bar */}
      <section className="frost-card rounded-xl p-5 space-y-3.5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold text-white">
              Current Monitoring Location
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Search any city or use your current GPS coordinates to retrieve live Open-Meteo
              observations and calculate deterministic fog risk.
            </p>
          </div>
          {assessment && (
            <div className="flex flex-wrap items-center gap-2.5 self-start md:self-auto">
              <VoiceBriefingButton
                text={`${assessment.risk.explanation} ${assessment.departure_planner?.summary ?? ''} ${assessment.recommendations[0]?.title ?? ''}`}
                label="Listen Briefing"
              />
              <button
                type="button"
                onClick={() => loadDashboard(lastRequest)}
                disabled={loading}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300 hover:text-white transition-colors cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                Refresh observation
              </button>
            </div>
          )}
        </div>

        <LocationSearchInput
          initialValue={assessment?.location.display_name ?? initialCity}
          onSelectLocation={handleSelectLocation}
        />

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-slate-400 mr-1">Quick locations:</span>
            {QUICK_WINTER_LOCATIONS.map((city) => (
              <button
                key={city.name}
                type="button"
                onClick={() => handleSelectLocation({ locationName: city.name })}
                className="px-2.5 py-1 text-xs font-medium rounded-md frost-inset text-slate-200 hover:border-sky-300/50 hover:text-white transition-colors cursor-pointer whitespace-nowrap"
              >
                {city.name}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Link
              to="/drive-mode"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-sky-200/18 bg-sky-300/10 text-sky-100 hover:border-sky-300/50 hover:bg-sky-300/18 transition-colors whitespace-nowrap"
            >
              <Navigation className="w-3.5 h-3.5 text-sky-300" />
              Co-Pilot Cockpit
            </Link>
            <Link
              to="/map"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-sky-200/18 text-slate-200 hover:border-sky-300/50 hover:text-white transition-colors whitespace-nowrap"
            >
              <Route className="w-3.5 h-3.5 text-sky-300" />
              Highway ETA Map
            </Link>
          </div>
        </div>
      </section>

      {/* Error & Retry State */}
      {error && (
        <div className="frost-card !border-red-500/40 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
            <div>
              <h3 className="text-sm font-semibold text-white">
                Weather observation unavailable
              </h3>
              <p className="text-sm text-slate-300 mt-1">{error}</p>
              <p className="text-xs text-slate-400 mt-1">
                FogGuard AI never fabricates weather measurements or classifies a location as LOW
                risk without real data.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => loadDashboard(lastRequest)}
            className="px-4 py-2 text-xs font-semibold rounded-lg bg-red-500/20 border border-red-500/40 text-red-200 hover:bg-red-500/30 transition-colors cursor-pointer shrink-0"
          >
            Retry Request
          </button>
        </div>
      )}

      {/* Loading Skeleton */}
      {loading && !assessment && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 animate-pulse">
          <div className="lg:col-span-4 h-72 frost-card rounded-xl" />
          <div className="lg:col-span-8 h-72 frost-card rounded-xl" />
        </div>
      )}

      {/* Main Intelligence Content */}
      {assessment && (
        <>
          {assessment.weather.is_stale && (
            <div className="bg-amber-500/10 border border-amber-500/35 rounded-xl px-4 py-3 text-xs text-amber-200 flex items-center gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
              <span>
                <strong>Stale Cached Observation:</strong> {assessment.weather.stale_reason}{' '}
                Retrieved {formatTimestamp(assessment.weather.fetched_at)}.
              </span>
            </div>
          )}

          {/* Row 1: Fog Risk Gauge + Comprehensive Weather Intelligence */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            <div className="lg:col-span-4 frost-card rounded-xl p-6 flex flex-col justify-between">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="font-display text-base font-semibold text-white">
                    Fog Risk Score
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5 truncate max-w-[220px]">
                    {assessment.location.display_name}
                  </p>
                </div>
                <Link
                  to={`/risk-assessment?location=${encodeURIComponent(assessment.location.name)}`}
                  className="text-xs font-medium text-sky-300 hover:text-sky-200 whitespace-nowrap"
                >
                  Full breakdown →
                </Link>
              </div>

              <div className="my-5">
                <RiskGauge risk={assessment.risk} />
              </div>

              <div className="space-y-2 pt-4 border-t border-sky-200/12">
                <p className="text-xs text-slate-300 leading-relaxed">
                  {assessment.risk.explanation}
                </p>
                <p className="text-[11px] text-slate-500 flex items-start gap-1.5">
                  <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-slate-400" />
                  <span>{assessment.disclaimer}</span>
                </p>
              </div>
            </div>

            {/* All Open-Meteo Weather Parameters */}
            <div className="lg:col-span-8 frost-card rounded-xl p-6 flex flex-col justify-between">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-sky-200/12">
                <div>
                  <h2 className="font-display text-base font-semibold text-white">
                    Weather Intelligence &amp; Visibility Monitoring
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Source: {assessment.weather.source} · Data:{' '}
                    <span className="text-slate-200 font-medium">
                      {assessment.data_status === 'cached' ? 'Cached' : 'Current (Live)'}
                    </span>
                    {' · '}Observed{' '}
                    <span className="font-mono tabular-nums text-slate-300">
                      {formatTimestamp(assessment.weather.observed_at)}
                    </span>
                    {' · '}Fetched{' '}
                    <span className="font-mono tabular-nums text-slate-300">
                      {formatTimestamp(assessment.weather.fetched_at)}
                    </span>
                  </p>
                </div>
                <span className={`text-xs font-semibold font-mono ${riskTokens?.textClass}`}>
                  {assessment.weather.condition_label}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-5 gap-y-5 py-5">
                <div>
                  <p className="text-xs text-slate-400">Visibility</p>
                  <p className="mt-1 text-xl font-semibold font-mono tabular-nums text-white">
                    {formatVisibility(assessment.weather.visibility_meters)}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">Horizontal surface sight</p>
                </div>

                <div>
                  <p className="text-xs text-slate-400">Temperature</p>
                  <p className="mt-1 text-xl font-semibold font-mono tabular-nums text-white">
                    {formatTemperature(assessment.weather.temperature_c)}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Dew point: {formatTemperature(assessment.weather.dew_point_c)}
                  </p>
                </div>

                <div>
                  <p className="text-xs text-slate-400">Relative Humidity</p>
                  <p className="mt-1 text-xl font-semibold font-mono tabular-nums text-white">
                    {formatHumidity(assessment.weather.relative_humidity_pct)}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Spread:{' '}
                    {assessment.weather.dew_point_spread_c !== null
                      ? `${assessment.weather.dew_point_spread_c.toFixed(1)}°C`
                      : 'Unavailable'}
                  </p>
                </div>

                <div>
                  <p className="text-xs text-slate-400">Wind &amp; Direction</p>
                  <p className="mt-1 text-xl font-semibold font-mono tabular-nums text-white">
                    {formatWind(
                      assessment.weather.wind_speed_kmh,
                      assessment.weather.wind_direction_cardinal
                    )}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Gusts: {formatWind(assessment.weather.wind_gusts_kmh)}
                  </p>
                </div>

                <div>
                  <p className="text-xs text-slate-400">Precipitation</p>
                  <p className="mt-1 text-lg font-semibold font-mono tabular-nums text-white">
                    {formatPrecipitation(assessment.weather.precipitation_mm)}
                  </p>
                </div>

                <div>
                  <p className="text-xs text-slate-400">Cloud Cover</p>
                  <p className="mt-1 text-lg font-semibold font-mono tabular-nums text-white">
                    {formatCloudCover(assessment.weather.cloud_cover_pct)}
                  </p>
                </div>

                <div>
                  <p className="text-xs text-slate-400">Atmospheric Pressure</p>
                  <p className="mt-1 text-lg font-semibold font-mono tabular-nums text-white">
                    {formatPressure(assessment.weather.pressure_hpa)}
                  </p>
                </div>

                <div>
                  <p className="text-xs text-slate-400">Coordinates</p>
                  <p className="mt-1 text-sm font-medium font-mono tabular-nums text-slate-200">
                    {assessment.location.latitude.toFixed(3)},{' '}
                    {assessment.location.longitude.toFixed(3)}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {assessment.location.timezone ?? 'Local time'}
                  </p>
                </div>
              </div>

              {assessment.risk.missing_parameters.length > 0 && (
                <div className="pt-3 border-t border-sky-200/12 text-xs text-amber-300">
                  Unavailable measurements (not treated as zero):{' '}
                  {assessment.risk.missing_parameters.join(' · ')}
                </div>
              )}
            </div>
          </div>

          {/* Row 2: 12-Hour Weather Trends + Interactive Map Preview */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 frost-card rounded-xl p-6">
              <div className="flex items-center justify-between gap-4 mb-4">
                <div>
                  <h2 className="font-display text-base font-semibold text-white">
                    12-Hour Visibility &amp; Humidity Trend
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Open-Meteo hourly forecast for {assessment.location.name}
                  </p>
                </div>
                <span className="text-xs font-mono text-slate-400">
                  Visibility (km) · Humidity (%)
                </span>
              </div>

              {trendData.length > 0 ? (
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={trendData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                      <defs>
                        <linearGradient id="visGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#7DD3FC" stopOpacity={0.34} />
                          <stop offset="95%" stopColor="#7DD3FC" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(186, 230, 253, 0.1)" />
                      <XAxis dataKey="hour" stroke="#93B4D3" fontSize={11} />
                      <YAxis yAxisId="left" stroke="#7DD3FC" fontSize={11} unit="km" />
                      <YAxis
                        yAxisId="right"
                        orientation="right"
                        stroke="#FCD34D"
                        fontSize={11}
                        domain={[0, 100]}
                        unit="%"
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#091526',
                          borderColor: 'rgba(186, 230, 253, 0.22)',
                          borderRadius: '10px',
                          fontSize: '12px',
                        }}
                      />
                      <Area
                        yAxisId="left"
                        type="monotone"
                        dataKey="visibilityKm"
                        name="Visibility (km)"
                        stroke="#7DD3FC"
                        strokeWidth={2.2}
                        fill="url(#visGrad)"
                      />
                      <Area
                        yAxisId="right"
                        type="monotone"
                        dataKey="humidity"
                        name="Humidity (%)"
                        stroke="#FCD34D"
                        strokeWidth={1.75}
                        fill="none"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <p className="text-sm text-slate-400 py-12 text-center">
                  Hourly forecast data is unavailable for this observation.
                </p>
              )}
            </div>

            <div className="lg:col-span-5 frost-card rounded-xl p-6 flex flex-col">
              <div className="flex items-center justify-between gap-2 mb-4">
                <div>
                  <h2 className="font-display text-base font-semibold text-white">
                    Live Map Preview
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Assessed cities &amp; geolocated community reports
                  </p>
                </div>
                <Link
                  to="/map"
                  className="text-xs font-medium text-sky-300 hover:text-sky-200 whitespace-nowrap"
                >
                  Expand map →
                </Link>
              </div>
              <div className="flex-1 min-h-[256px]">
                <FogMapWidget
                  markers={markers}
                  center={[assessment.location.latitude, assessment.location.longitude]}
                  zoom={7}
                  heightClass="h-64"
                />
              </div>
            </div>
          </div>

          {/* Row 2B: 12-Hour Departure Planner + Vehicle Safe Speed Guide */}
          {assessment.departure_planner && (
            <DeparturePlannerCard
              planner={assessment.departure_planner}
              locationName={assessment.location.name}
            />
          )}

          {assessment.vehicle_guidance && (
            <VehicleSafetyCard guidance={assessment.vehicle_guidance} />
          )}

          {assessment.agent_trace && assessment.agent_trace.length > 0 && (
            <AgentPipelinePanel
              trace={assessment.agent_trace}
              title="Multi-Agent Assessment Pipeline"
            />
          )}

          {/* Row 3: Safety Recommendations + Active Community Reports + Recent Alerts */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 frost-card rounded-xl p-6">
              <div className="flex items-center justify-between gap-2 pb-3.5 border-b border-sky-200/12">
                <h2 className="font-display text-base font-semibold text-white">
                  Safety Recommendations
                </h2>
                <ShieldCheck className="w-4 h-4 text-sky-300" />
              </div>

              <ul className="divide-y divide-sky-200/10 mt-1">
                {assessment.recommendations.map((rec) => (
                  <li key={rec.id} className="py-3.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="text-sm font-medium text-white">{rec.title}</p>
                      <span className="text-[11px] font-mono text-slate-400 shrink-0">
                        {rec.priority}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 mt-1 leading-relaxed">{rec.detail}</p>
                  </li>
                ))}
              </ul>
            </div>

            <div className="lg:col-span-4 frost-card rounded-xl p-6 flex flex-col">
              <div className="flex items-center justify-between gap-2 pb-3.5 border-b border-sky-200/12">
                <h2 className="font-display text-base font-semibold text-white">
                  Active Community Reports
                </h2>
                <Link
                  to="/community"
                  className="text-xs font-medium text-sky-300 hover:text-sky-200"
                >
                  Submit report →
                </Link>
              </div>

              {reports.length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center text-center py-8 px-3">
                  <p className="text-sm font-medium text-slate-200">
                    No community reports recorded yet
                  </p>
                  <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
                    Help commuters by reporting real local fog intensity and visibility.
                  </p>
                  <Link
                    to="/community"
                    className="ice-btn mt-4 inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg"
                  >
                    Log First Report
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              ) : (
                <ul className="divide-y divide-sky-200/10 mt-1">
                  {reports.slice(0, 4).map((rep) => (
                    <li key={rep.id} className="py-3">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-white truncate">
                          {rep.location} · {rep.fogIntensity}
                        </span>
                        <span className="font-mono text-slate-400 tabular-nums shrink-0">
                          {formatTimestamp(rep.timestamp)}
                        </span>
                      </div>
                      <p className="text-xs text-slate-400 mt-1">
                        {rep.visibilityCategory} · {rep.roadConditions} · {rep.verificationStatus}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="lg:col-span-3 frost-card rounded-xl p-6 flex flex-col">
              <div className="flex items-center justify-between gap-2 pb-3.5 border-b border-sky-200/12">
                <h2 className="font-display text-base font-semibold text-white">
                  Recent Alerts
                </h2>
                <Link
                  to="/alerts"
                  className="text-xs font-medium text-sky-300 hover:text-sky-200"
                >
                  View all →
                </Link>
              </div>

              {alerts.length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center text-center py-8">
                  <p className="text-sm font-medium text-slate-200">No threshold alerts yet</p>
                  <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
                    Alerts trigger automatically when assessed risk reaches HIGH or CRITICAL or
                    visibility falls below 500 m.
                  </p>
                </div>
              ) : (
                <ul className="divide-y divide-sky-200/10 mt-1">
                  {alerts.slice(0, 4).map((alert) => {
                    const color =
                      alert.severity === 'CRITICAL'
                        ? 'text-red-400'
                        : alert.severity === 'HIGH'
                          ? 'text-orange-400'
                          : 'text-amber-400';
                    return (
                      <li key={alert.id} className="py-3">
                        <p className={`text-xs font-semibold ${color}`}>
                          {alert.category} · {alert.severity}
                        </p>
                        <p className="text-xs font-medium text-white mt-0.5">{alert.location}</p>
                        <p className="text-[11px] font-mono text-slate-400 mt-0.5 tabular-nums">
                          {formatTimestamp(alert.timestamp)}
                        </p>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
