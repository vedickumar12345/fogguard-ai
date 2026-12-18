import React from 'react';
import { Clock, ShieldCheck, AlertTriangle } from 'lucide-react';
import type { DeparturePlannerResult } from '../types/fogguard';
import { formatHourLabel, formatVisibility, getRiskTokens } from '../utils/formatters';

interface DeparturePlannerCardProps {
  planner: DeparturePlannerResult;
  locationName: string;
}

export function DeparturePlannerCard({ planner, locationName }: DeparturePlannerCardProps) {
  const bestTokens = planner.best_window
    ? getRiskTokens(planner.best_window.risk_category)
    : null;
  const peakTokens = planner.peak_risk_window
    ? getRiskTokens(planner.peak_risk_window.risk_category)
    : null;

  return (
    <section className="frost-card rounded-xl p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-sky-200/12">
        <div>
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-sky-300" />
            <h2 className="font-display text-base font-semibold text-white">
              12-Hour Departure Window Planner
            </h2>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Deterministic hourly fog-risk forecast for {locationName}
          </p>
        </div>
        <span className="text-xs font-mono text-slate-400">
          Scored across 12 upcoming hours
        </span>
      </div>

      <p className="text-sm text-slate-200 leading-relaxed">{planner.summary}</p>

      {(planner.best_window || planner.peak_risk_window) && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {planner.best_window && (
            <div className="p-4 rounded-lg bg-[#07101D]/80 border border-emerald-500/30 space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-medium text-emerald-400">
                <ShieldCheck className="w-4 h-4" />
                <span>Safest Departure Window</span>
              </div>
              <p className="text-lg font-display font-bold text-white tabular-nums">
                {formatHourLabel(planner.best_window.time)}{' '}
                <span className={`text-sm font-mono ${bestTokens?.textClass}`}>
                  ({planner.best_window.risk_score}/100 · {planner.best_window.risk_category})
                </span>
              </p>
              <p className="text-xs text-slate-400">
                Forecast visibility: {formatVisibility(planner.best_window.visibility_meters)}
              </p>
            </div>
          )}

          {planner.peak_risk_window && (
            <div className="p-4 rounded-lg bg-[#07101D]/80 border border-amber-500/30 space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-medium text-amber-400">
                <AlertTriangle className="w-4 h-4" />
                <span>Peak Risk Window</span>
              </div>
              <p className="text-lg font-display font-bold text-white tabular-nums">
                {formatHourLabel(planner.peak_risk_window.time)}{' '}
                <span className={`text-sm font-mono ${peakTokens?.textClass}`}>
                  ({planner.peak_risk_window.risk_score}/100 · {planner.peak_risk_window.risk_category})
                </span>
              </p>
              <p className="text-xs text-slate-400">
                Forecast visibility: {formatVisibility(planner.peak_risk_window.visibility_meters)}
              </p>
            </div>
          )}
        </div>
      )}

      {planner.hourly_risks.length > 0 && (
        <div className="grid grid-cols-3 sm:grid-cols-6 lg:grid-cols-12 gap-2 pt-1">
          {planner.hourly_risks.map((slot) => {
            const tokens = getRiskTokens(slot.risk_category);
            return (
              <div
                key={slot.time}
                className="p-2.5 rounded-lg frost-inset text-center space-y-1"
              >
                <p className="text-[11px] font-mono text-slate-400 tabular-nums">
                  {formatHourLabel(slot.time)}
                </p>
                <p className={`text-sm font-mono font-bold tabular-nums ${tokens.textClass}`}>
                  {slot.risk_score ?? '—'}
                </p>
                <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${slot.risk_score ?? 0}%`,
                      backgroundColor: tokens.hex,
                    }}
                  />
                </div>
                <p className="text-[10px] text-slate-400 tabular-nums">
                  {slot.visibility_meters !== null
                    ? slot.visibility_meters >= 1000
                      ? `${(slot.visibility_meters / 1000).toFixed(1)}k`
                      : `${Math.round(slot.visibility_meters)}m`
                    : 'N/A'}
                </p>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
