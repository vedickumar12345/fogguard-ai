import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AlertTriangle, RefreshCw, ShieldAlert } from 'lucide-react';
import { AgentPipelinePanel } from '../components/AgentPipelinePanel';
import { DeparturePlannerCard } from '../components/DeparturePlannerCard';
import { LocationSearchInput } from '../components/LocationSearchInput';
import { RiskGauge } from '../components/RiskGauge';
import { VehicleSafetyCard } from '../components/VehicleSafetyCard';
import { VoiceBriefingButton } from '../components/VoiceBriefingButton';
import { fetchFullAssessment } from '../services/api';
import type { AssessmentResponse } from '../types/fogguard';
import {
  formatCloudCover,
  formatHumidity,
  formatPrecipitation,
  formatPressure,
  formatTemperature,
  formatTimestamp,
  formatVisibility,
  formatWind,
  getRiskTokens,
} from '../utils/formatters';

export function RiskAssessmentPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialLocation = searchParams.get('location') || 'Bhagalpur';

  const [assessment, setAssessment] = useState<AssessmentResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastParams, setLastParams] = useState<{
    location?: string;
    latitude?: number;
    longitude?: number;
    label?: string;
  }>({ location: initialLocation });

  const runAssessment = useCallback(
    async (params: { location?: string; latitude?: number; longitude?: number; label?: string }) => {
      setLastParams(params);
      setLoading(true);
      setError(null);
      try {
        const res = await fetchFullAssessment(params);
        setAssessment(res);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to complete deterministic fog risk assessment.'
        );
      } finally {
        setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    runAssessment({ location: initialLocation });
  }, [initialLocation, runAssessment]);

  const handleSelect = (sel: {
    locationName: string;
    latitude?: number;
    longitude?: number;
    label?: string;
  }) => {
    if (sel.latitude !== undefined && sel.longitude !== undefined) {
      runAssessment({
        latitude: sel.latitude,
        longitude: sel.longitude,
        label: sel.label,
      });
    } else if (sel.locationName.toLowerCase() === initialLocation.toLowerCase()) {
      runAssessment({ location: sel.locationName });
    } else {
      setSearchParams({ location: sel.locationName });
    }
  };

  return (
    <div className="space-y-6">
      <section className="frost-card rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold text-white">
              Deterministic Fog Risk Assessment
            </h2>
            <p className="text-sm text-slate-400 mt-1 max-w-3xl">
              Search any city or use your current location. Scores (0–100) are calculated
              deterministically from live Open-Meteo measurements — never fabricated by an AI
              language model, and missing parameters are never treated as zero.
            </p>
          </div>
          {assessment && (
            <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto shrink-0">
              <VoiceBriefingButton
                text={`${assessment.risk.explanation} ${assessment.recommendations.map((r) => r.title).slice(0, 2).join('. ')}`}
                label="Listen Briefing"
              />
              <button
                type="button"
                onClick={() => runAssessment(lastParams)}
                disabled={loading}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300 hover:text-white cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                Re-run assessment
              </button>
            </div>
          )}
        </div>

        <LocationSearchInput
          initialValue={assessment?.location.display_name ?? initialLocation}
          onSelectLocation={handleSelect}
        />
      </section>

      {error && (
        <div className="frost-card !border-red-500/40 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-white">Assessment could not be completed</p>
              <p className="text-sm text-slate-300 mt-1">{error}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => runAssessment(lastParams)}
            className="px-4 py-2 text-xs font-semibold rounded-lg bg-red-500/20 border border-red-500/40 text-red-200 hover:bg-red-500/30 cursor-pointer shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {loading && !assessment && (
        <div className="h-80 frost-card rounded-xl animate-pulse" />
      )}

      {assessment && (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            <div className="lg:col-span-4 frost-card rounded-xl p-6 flex flex-col justify-between">
              <div>
                <h3 className="font-display text-base font-semibold text-white">
                  {assessment.location.display_name}
                </h3>
                <p className="text-xs font-mono text-slate-400 mt-1 tabular-nums">
                  {assessment.location.latitude.toFixed(4)},{' '}
                  {assessment.location.longitude.toFixed(4)} ·{' '}
                  {assessment.data_status === 'cached' ? 'Cached' : 'Current'} ·{' '}
                  {formatTimestamp(assessment.data_timestamp)}
                </p>
              </div>

              <div className="my-6">
                <RiskGauge risk={assessment.risk} />
              </div>

              <div className="space-y-2 pt-4 border-t border-sky-200/12">
                <p className="text-xs text-slate-300 leading-relaxed">
                  {assessment.risk.explanation}
                </p>
                <p className="text-[11px] text-slate-500">{assessment.disclaimer}</p>
              </div>
            </div>

            {/* Factor-by-Factor Breakdown Table */}
            <div className="lg:col-span-8 frost-card rounded-xl p-6">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-sky-200/12">
                <div>
                  <h3 className="font-display text-base font-semibold text-white">
                    Parameter-Wise Risk Breakdown
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Transparent deterministic scoring across measured Open-Meteo parameters
                  </p>
                </div>
                <span className="text-xs font-mono text-slate-400 tabular-nums">
                  LOW 0–24 · MOD 25–49 · HIGH 50–74 · CRIT 75–100
                </span>
              </div>

              <div className="overflow-x-auto mt-3">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-sky-200/12 text-xs text-slate-400">
                      <th className="py-2.5 pr-4 font-medium">Parameter</th>
                      <th className="py-2.5 px-4 font-medium">Measured Value</th>
                      <th className="py-2.5 px-4 font-medium text-right">Contribution</th>
                      <th className="py-2.5 pl-4 font-medium">Explanation</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-sky-200/10 text-sm">
                    {assessment.risk.contributing_factors.map((factor) => {
                      const fTokens = getRiskTokens(factor.impact);
                      return (
                        <tr key={factor.parameter} className="align-top">
                          <td className="py-3 pr-4 font-medium text-white whitespace-nowrap">
                            {factor.parameter}
                          </td>
                          <td className="py-3 px-4 font-mono text-xs text-slate-200 whitespace-nowrap tabular-nums">
                            {factor.measured_value}
                          </td>
                          <td className="py-3 px-4 font-mono text-xs text-right whitespace-nowrap tabular-nums">
                            <span className={fTokens.textClass}>+{factor.points}</span>
                            <span className="text-slate-500"> / {factor.max_points}</span>
                          </td>
                          <td className="py-3 pl-4 text-xs text-slate-300 leading-relaxed">
                            {factor.explanation}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {assessment.risk.missing_parameters.length > 0 && (
                <div className="mt-4 p-3.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 flex items-start gap-2.5">
                  <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold text-amber-300">Missing Data Limitation</p>
                    <p className="mt-0.5">
                      {assessment.risk.missing_parameters.join('; ')}. Missing parameters are
                      excluded from weighting and never treated as zero.
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 frost-card rounded-xl p-6">
              <h3 className="font-display text-base font-semibold text-white pb-3.5 border-b border-sky-200/12">
                Full Meteorological Snapshot
              </h3>
              <dl className="divide-y divide-sky-200/10 text-sm mt-1">
                {[
                  ['Visibility', formatVisibility(assessment.weather.visibility_meters)],
                  ['Temperature', formatTemperature(assessment.weather.temperature_c)],
                  ['Dew Point', formatTemperature(assessment.weather.dew_point_c)],
                  [
                    'Dew Point Spread (T − Td)',
                    assessment.weather.dew_point_spread_c !== null
                      ? `${assessment.weather.dew_point_spread_c.toFixed(1)}°C`
                      : 'Unavailable',
                  ],
                  ['Relative Humidity', formatHumidity(assessment.weather.relative_humidity_pct)],
                  [
                    'Wind Speed & Direction',
                    formatWind(
                      assessment.weather.wind_speed_kmh,
                      assessment.weather.wind_direction_cardinal
                    ),
                  ],
                  ['Wind Gusts', formatWind(assessment.weather.wind_gusts_kmh)],
                  ['Precipitation', formatPrecipitation(assessment.weather.precipitation_mm)],
                  ['Cloud Cover', formatCloudCover(assessment.weather.cloud_cover_pct)],
                  ['Atmospheric Pressure', formatPressure(assessment.weather.pressure_hpa)],
                  ['Weather Condition', assessment.weather.condition_label],
                ].map(([label, value]) => (
                  <div key={label} className="py-2 flex items-center justify-between gap-4">
                    <dt className="text-slate-400">{label}</dt>
                    <dd className="font-mono text-white tabular-nums">{value}</dd>
                  </div>
                ))}
              </dl>
            </div>

            <div className="lg:col-span-7 frost-card rounded-xl p-6">
              <h3 className="font-display text-base font-semibold text-white pb-3.5 border-b border-sky-200/12">
                Rule-Based Safety Recommendations
              </h3>
              <ul className="divide-y divide-sky-200/10 mt-1">
                {assessment.recommendations.map((rec) => (
                  <li key={rec.id} className="py-3.5">
                    <p className="text-sm font-medium text-white">
                      {rec.title}{' '}
                      <span className="text-xs font-mono text-slate-400 font-normal">
                        · {rec.priority}
                      </span>
                    </p>
                    <p className="text-xs text-slate-400 mt-1 leading-relaxed">{rec.detail}</p>
                  </li>
                ))}
              </ul>
            </div>
          </div>
          {assessment.vehicle_guidance && (
            <VehicleSafetyCard guidance={assessment.vehicle_guidance} />
          )}

          {assessment.departure_planner && (
            <DeparturePlannerCard
              planner={assessment.departure_planner}
              locationName={assessment.location.name}
            />
          )}

          {assessment.agent_trace && assessment.agent_trace.length > 0 && (
            <AgentPipelinePanel
              trace={assessment.agent_trace}
              title="Multi-Agent Scoring Pipeline"
              defaultExpanded
            />
          )}
        </>
      )}
    </div>
  );
}
