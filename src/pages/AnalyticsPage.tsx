import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  LineChart,
  Line,
} from 'recharts';
import { BarChart3, RefreshCw, Loader2 } from 'lucide-react';
import { useToast } from '../components/ToastProvider';
import { fetchAnalytics, fetchFullAssessment } from '../services/api';
import type { AnalyticsSummary } from '../types/fogguard';
import {
  formatHumidity,
  formatTemperature,
  formatTimestamp,
  formatVisibility,
  getRiskTokens,
} from '../utils/formatters';

export function AnalyticsPage() {
  const { pushToast } = useToast();
  const [data, setData] = useState<AnalyticsSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const res = await fetchAnalytics();
      setData(res);
    } finally {
      setLoading(false);
    }
  };

  const handleScanCorridor = async () => {
    setScanning(true);
    const cities = ['Deoghar', 'Bhagalpur', 'Patna', 'Lucknow', 'New Delhi'];
    try {
      await Promise.allSettled(cities.map((city) => fetchFullAssessment({ location: city })));
      await load();
      pushToast({
        variant: 'success',
        title: 'Live corridor telemetry updated',
        description: `Refreshed real Open-Meteo risk readings for ${cities.join(', ')}.`,
      });
    } finally {
      setScanning(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  if (loading && !data) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-24 frost-card rounded-xl" />
          ))}
        </div>
        <div className="h-80 frost-card rounded-xl" />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="frost-card rounded-xl p-10 text-center">
        <p className="text-sm text-slate-300">Unable to load platform analytics right now.</p>
      </div>
    );
  }

  const hasAnyObservations = data.totalObservations > 0;
  const hasAnyReports = data.totalCommunityReports > 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold text-white">
            Platform Analytics &amp; Observation Telemetry
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Computed strictly from live Open-Meteo assessments, submitted community reports, and
            triggered alerts. Zero hardcoded statistics.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={handleScanCorridor}
            disabled={scanning}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-sky-300/16 border border-sky-300/45 text-sky-100 hover:bg-sky-300/26 transition-colors cursor-pointer disabled:opacity-60"
          >
            {scanning ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-300" />
            ) : (
              <BarChart3 className="w-3.5 h-3.5 text-sky-300" />
            )}
            <span>{scanning ? 'Scanning...' : 'Scan 5 Cities Live'}</span>
          </button>
          <button
            type="button"
            onClick={load}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-sky-200/20 text-slate-200 hover:border-sky-300/60 hover:text-white transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh Data
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          ['Total Community Reports', data.totalCommunityReports, 'Publicly submitted observations'],
          ['Weather Observations', data.totalObservations, 'Recorded Open-Meteo assessments'],
          ['High-Risk Locations', data.highRiskLocations.length, 'Latest HIGH or CRITICAL cities'],
          ['Safety Alerts Recorded', data.totalAlerts, 'Deduplicated threshold alerts'],
        ].map(([label, val, sub]) => (
          <div
            key={String(label)}
            className="frost-card rounded-xl p-5"
          >
            <p className="text-xs text-slate-400">{label}</p>
            <p className="mt-1.5 text-3xl font-semibold font-mono tabular-nums text-white">
              {val}
            </p>
            <p className="text-[11px] text-slate-500 mt-1">{sub}</p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="frost-card rounded-xl p-6">
          <h3 className="font-display text-base font-semibold text-white">
            Community Reports by Fog Intensity
          </h3>
          <p className="text-xs text-slate-400 mt-0.5 mb-5">
            Distribution of collected community fog observations
          </p>

          {!hasAnyReports ? (
            <div className="h-60 flex flex-col items-center justify-center text-center px-4">
              <BarChart3 className="w-6 h-6 text-slate-600 mb-2" />
              <p className="text-sm font-medium text-slate-300">No community reports collected yet</p>
              <p className="text-xs text-slate-500 mt-1 max-w-xs">
                Submit a report on the Community page to populate fog intensity analytics.
              </p>
              <Link
                to="/community"
                className="mt-3 text-xs font-medium text-sky-300 hover:text-sky-200"
              >
                Submit first report →
              </Link>
            </div>
          ) : (
            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.reportsByIntensity} margin={{ top: 6, right: 12, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(186, 230, 253, 0.1)" />
                  <XAxis dataKey="intensity" stroke="#93B4D3" fontSize={11} />
                  <YAxis allowDecimals={false} stroke="#93B4D3" fontSize={11} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#091526',
                      borderColor: 'rgba(186, 230, 253, 0.22)',
                      borderRadius: '10px',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="count" name="Reports" fill="#7DD3FC" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="frost-card rounded-xl p-6">
          <h3 className="font-display text-base font-semibold text-white">
            Assessed Risk Classification Distribution
          </h3>
          <p className="text-xs text-slate-400 mt-0.5 mb-5">
            Breakdown across recorded deterministic risk assessments
          </p>

          {!hasAnyObservations ? (
            <div className="h-60 flex flex-col items-center justify-center text-center px-4">
              <BarChart3 className="w-6 h-6 text-slate-600 mb-2" />
              <p className="text-sm font-medium text-slate-300">No weather assessments recorded yet</p>
              <p className="text-xs text-slate-500 mt-1 max-w-xs">
                Check cities on the Dashboard or Risk Assessment page to generate real risk distribution data.
              </p>
              <Link
                to="/risk-assessment"
                className="mt-3 text-xs font-medium text-sky-300 hover:text-sky-200"
              >
                Run an assessment →
              </Link>
            </div>
          ) : (
            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.riskDistribution} margin={{ top: 6, right: 12, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(186, 230, 253, 0.1)" />
                  <XAxis dataKey="level" stroke="#93B4D3" fontSize={11} />
                  <YAxis allowDecimals={false} stroke="#93B4D3" fontSize={11} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#091526',
                      borderColor: 'rgba(186, 230, 253, 0.22)',
                      borderRadius: '10px',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="count" name="Observations" fill="#FCD34D" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      </div>

      {data.reportingTrends.length > 0 && (
        <section className="frost-card rounded-xl p-6">
          <h3 className="font-display text-base font-semibold text-white">
            Community Reporting &amp; Alert Activity Trend
          </h3>
          <p className="text-xs text-slate-400 mt-0.5 mb-5">
            Daily totals of submitted community reports and threshold alerts
          </p>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data.reportingTrends} margin={{ top: 6, right: 16, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(186, 230, 253, 0.1)" />
                <XAxis dataKey="date" stroke="#93B4D3" fontSize={11} />
                <YAxis allowDecimals={false} stroke="#93B4D3" fontSize={11} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#091526',
                    borderColor: 'rgba(186, 230, 253, 0.22)',
                    borderRadius: '10px',
                    fontSize: '12px',
                  }}
                />
                <Line
                  type="monotone"
                  dataKey="reports"
                  name="Community Reports"
                  stroke="#7DD3FC"
                  strokeWidth={2.2}
                />
                <Line
                  type="monotone"
                  dataKey="alerts"
                  name="Safety Alerts"
                  stroke="#F97316"
                  strokeWidth={2}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}

      <section className="frost-card rounded-xl p-6">
        <h3 className="font-display text-base font-semibold text-white">
          Recent Recorded Weather Observations
        </h3>
        <p className="text-xs text-slate-400 mt-0.5 mb-4">
          Live Open-Meteo snapshots evaluated through the deterministic fog risk engine
        </p>

        {data.recentObservations.length === 0 ? (
          <p className="text-sm text-slate-400 py-8 text-center">
            No recorded observations yet. Search any location on the Dashboard or Map to log live
            weather telemetry.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-sky-200/12 text-xs text-slate-400">
                  <th className="py-2.5 pr-4 font-medium">Location</th>
                  <th className="py-2.5 px-4 font-medium">Risk</th>
                  <th className="py-2.5 px-4 font-medium text-right">Visibility</th>
                  <th className="py-2.5 px-4 font-medium text-right">Temp</th>
                  <th className="py-2.5 px-4 font-medium text-right">Humidity</th>
                  <th className="py-2.5 pl-4 font-medium text-right">Observed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-sky-200/10 text-sm">
                {data.recentObservations.map((obs) => {
                  const t = getRiskTokens(obs.riskLevel);
                  return (
                    <tr key={obs.id}>
                      <td className="py-3 pr-4 font-medium text-white">{obs.location}</td>
                      <td className={`py-3 px-4 font-mono text-xs font-semibold ${t.textClass}`}>
                        {obs.riskLevel}
                        {obs.riskScore !== null ? ` (${obs.riskScore})` : ''}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-right text-slate-200 tabular-nums">
                        {formatVisibility(obs.visibilityMeters)}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-right text-slate-200 tabular-nums">
                        {formatTemperature(obs.temperatureC)}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-right text-slate-200 tabular-nums">
                        {formatHumidity(obs.humidityPct)}
                      </td>
                      <td className="py-3 pl-4 font-mono text-xs text-right text-slate-400 tabular-nums whitespace-nowrap">
                        {formatTimestamp(obs.observedAt)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
