import React, { useState } from 'react';
import { Bike, Car, Truck, Gauge } from 'lucide-react';
import type { VehicleGuidanceSummary, VehicleType } from '../types/fogguard';
import { formatVisibility } from '../utils/formatters';

interface VehicleSafetyCardProps {
  guidance: VehicleGuidanceSummary;
}

export function VehicleSafetyCard({ guidance }: VehicleSafetyCardProps) {
  const [selected, setSelected] = useState<VehicleType>('car');
  const active =
    guidance.vehicles.find((v) => v.vehicle_type === selected) ?? guidance.vehicles[0];

  const icons: Record<VehicleType, React.ReactNode> = {
    'two-wheeler': <Bike className="w-4 h-4" />,
    car: <Car className="w-4 h-4" />,
    'heavy-truck': <Truck className="w-4 h-4" />,
  };

  return (
    <section className="frost-card rounded-xl p-6 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3.5 border-b border-sky-200/12">
        <div>
          <div className="flex items-center gap-2">
            <Gauge className="w-4 h-4 text-sky-300" />
            <h3 className="font-display text-base font-semibold text-white">
              Vehicle Speed &amp; Safe Stopping Distance
            </h3>
          </div>
          <p className="text-xs text-slate-400 mt-0.5">
            Surface estimate: <strong className="text-slate-200">{guidance.surface_condition}</strong>{' '}
            · Sight range: {formatVisibility(guidance.measured_visibility_m)}
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          {guidance.vehicles.map((v) => {
            const isSel = v.vehicle_type === selected;
            return (
              <button
                key={v.vehicle_type}
                type="button"
                onClick={() => setSelected(v.vehicle_type)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                  isSel
                    ? 'bg-sky-300/16 border-sky-300/60 text-sky-100'
                    : 'frost-inset text-slate-400 hover:text-white'
                }`}
              >
                {icons[v.vehicle_type]}
                <span>{v.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {active && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="p-4 rounded-lg frost-inset space-y-1">
            <p className="text-xs text-slate-400">Recommended Max Speed</p>
            <p className="text-2xl font-display font-bold text-white font-mono tabular-nums">
              {active.recommended_max_speed_kmh !== null
                ? `${active.recommended_max_speed_kmh} km/h`
                : 'Match Sight'}
            </p>
            <p className="text-[11px] text-slate-400">Keep stopping distance under 65% of sight</p>
          </div>

          <div className="p-4 rounded-lg frost-inset space-y-1">
            <p className="text-xs text-slate-400">Est. Stopping Distance</p>
            <p className="text-2xl font-display font-bold text-sky-300 font-mono tabular-nums">
              {active.stopping_distance_at_rec_m !== null
                ? `${active.stopping_distance_at_rec_m} m`
                : 'N/A'}
            </p>
            <p className="text-[11px] text-slate-400">{active.visibility_margin_note}</p>
          </div>

          <div className="p-4 rounded-lg frost-inset space-y-1">
            <p className="text-xs text-slate-400">Safe Following Gap</p>
            <p className="text-2xl font-display font-bold text-amber-300 font-mono tabular-nums">
              {active.safe_following_gap_sec} sec
            </p>
            <p className="text-[11px] text-slate-400 leading-relaxed">{active.lighting_advice}</p>
          </div>
        </div>
      )}
    </section>
  );
}
