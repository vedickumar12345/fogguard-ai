import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, Info, RefreshCw } from 'lucide-react';
import { fetchSafetyAlerts, fetchSystemHealth } from '../services/api';
import type { SafetyAlert } from '../types/fogguard';
import { formatTimestamp } from '../utils/formatters';

export function AlertsPage() {
  const [alerts, setAlerts] = useState<SafetyAlert[]>([]);
  const [severity, setSeverity] = useState<string>('ALL');
  const [loading, setLoading] = useState(true);
  const [snsActive, setSnsActive] = useState(false);

  const loadAlerts = useCallback(async () => {
    setLoading(true);
    try {
      const [res, health] = await Promise.all([
        fetchSafetyAlerts(severity),
        fetchSystemHealth().catch(() => null),
      ]);
      setAlerts(res.alerts);
      setSnsActive(health?.integrations.aws_sns?.status === 'active');
    } finally {
      setLoading(false);
    }
  }, [severity]);

  useEffect(() => {
    loadAlerts();
  }, [loadAlerts]);

  return (
    <div className="space-y-6">
      <section className="frost-card rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-white">
              Smart Safety Alerts
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              Automatically triggered and deduplicated when assessed fog risk reaches HIGH or
              CRITICAL or visibility falls to 500 m or less.
            </p>
          </div>
          <button
            type="button"
            onClick={loadAlerts}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-sky-200/20 text-slate-200 hover:border-sky-300/60 hover:text-white transition-colors cursor-pointer self-start sm:self-auto whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh Alerts
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
          <div className="frost-inset flex items-center gap-1 p-1 rounded-lg">
            {['ALL', 'CRITICAL', 'HIGH', 'MODERATE'].map((sev) => (
              <button
                key={sev}
                type="button"
                onClick={() => setSeverity(sev)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  severity === sev
                    ? 'bg-sky-300/18 text-sky-200'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {sev === 'ALL' ? 'All Severities' : sev}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Info className="w-3.5 h-3.5 text-sky-300 shrink-0" />
            <span>
              {snsActive
                ? 'In-app feed & Amazon SNS alert publishing active'
                : 'In-app alert feed active · Connect Amazon SNS for SMS/email alerts'}
            </span>
          </div>
        </div>
      </section>

      {loading ? (
        <div className="space-y-3 animate-pulse">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="h-32 frost-card rounded-xl" />
          ))}
        </div>
      ) : alerts.length === 0 ? (
        <div className="frost-card rounded-xl p-12 text-center space-y-3">
          <Bell className="w-7 h-7 text-slate-500 mx-auto" />
          <h3 className="font-display text-base font-semibold text-white">
            No safety alerts triggered yet
          </h3>
          <p className="text-sm text-slate-400 max-w-md mx-auto leading-relaxed">
            FogGuard AI only generates alerts from actual deterministic risk assessments — never
            simulated alerts. Assess high-fog winter cities to see threshold alerts evaluated in
            real time.
          </p>
          <div className="pt-2">
            <Link
              to="/risk-assessment"
              className="ice-btn inline-flex items-center px-4 py-2 text-xs font-semibold rounded-lg"
            >
              Assess a Location
            </Link>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {alerts.map((alert) => {
            const sevColor =
              alert.severity === 'CRITICAL'
                ? 'text-red-400'
                : alert.severity === 'HIGH'
                  ? 'text-orange-400'
                  : 'text-amber-400';

            return (
              <article
                key={alert.id}
                className="frost-card rounded-xl p-6 space-y-3.5"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-3 pb-3 border-b border-sky-200/12">
                  <div className="flex flex-wrap items-baseline gap-2.5">
                    <span className={`text-xs font-mono font-semibold ${sevColor}`}>
                      {alert.severity}
                    </span>
                    <span className="text-slate-600">·</span>
                    <h3 className="font-display text-base font-semibold text-white">
                      {alert.category} — {alert.location}
                    </h3>
                  </div>
                  <span className="text-xs font-mono text-slate-400 tabular-nums">
                    {formatTimestamp(alert.timestamp)}
                  </span>
                </div>

                <p className="text-sm text-slate-300 leading-relaxed">{alert.explanation}</p>

                {alert.precautions.length > 0 && (
                  <div className="pt-1">
                    <p className="text-xs font-medium text-slate-400 mb-1.5">
                      Recommended Precautions
                    </p>
                    <ul className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-1.5 text-xs text-slate-200">
                      {alert.precautions.map((item, idx) => (
                        <li key={idx}>• {item}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
