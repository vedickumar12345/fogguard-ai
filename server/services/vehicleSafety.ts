import type { WeatherData } from './weatherService.ts';

export type VehicleType = 'two-wheeler' | 'car' | 'heavy-truck';

export interface VehicleGuidanceItem {
  vehicle_type: VehicleType;
  label: string;
  recommended_max_speed_kmh: number | null;
  stopping_distance_at_rec_m: number | null;
  safe_following_gap_sec: number;
  visibility_margin_note: string;
  lighting_advice: string;
}

export interface VehicleGuidanceSummary {
  surface_condition: 'Dry' | 'Damp / Wet' | 'Near-Freezing / Slick';
  friction_coeff: number;
  measured_visibility_m: number | null;
  vehicles: VehicleGuidanceItem[];
}

const VEHICLE_PROFILES: Array<{
  type: VehicleType;
  label: string;
  reactionSec: number;
  brakeFactor: number;
  capKmh: number;
  baseGapSec: number;
  lighting: string;
}> = [
  {
    type: 'two-wheeler',
    label: 'Two-Wheeler',
    reactionSec: 1.4,
    brakeFactor: 0.85,
    capKmh: 55,
    baseGapSec: 4,
    lighting: 'Keep low-beam headlamp on, wear reflective gear, and keep visor defogged.',
  },
  {
    type: 'car',
    label: 'Passenger Car',
    reactionSec: 1.5,
    brakeFactor: 1.0,
    capKmh: 80,
    baseGapSec: 4,
    lighting: 'Use low-beam headlights and front/rear fog lamps; never drive with hazard flashers.',
  },
  {
    type: 'heavy-truck',
    label: 'Heavy Truck / Bus',
    reactionSec: 1.75,
    brakeFactor: 0.68,
    capKmh: 65,
    baseGapSec: 6,
    lighting: 'Use low beams, marker lights, and slow-lane discipline; pull off safely if visibility < 100 m.',
  },
];

function computeStoppingDistanceMeters(speedKmh: number, reactionSec: number, mu: number): number {
  const v = speedKmh / 3.6;
  const reactionDist = v * reactionSec;
  const brakingDist = (v * v) / (2 * mu * 9.81);
  return reactionDist + brakingDist;
}

export function calculateVehicleGuidance(weather: WeatherData): VehicleGuidanceSummary {
  let surfaceCondition: VehicleGuidanceSummary['surface_condition'] = 'Dry';
  let mu = 0.7;

  if (weather.temperature_c !== null && weather.temperature_c <= 3.0) {
    surfaceCondition = 'Near-Freezing / Slick';
    mu = 0.42;
  } else if (
    (weather.precipitation_mm !== null && weather.precipitation_mm > 0) ||
    (weather.relative_humidity_pct !== null && weather.relative_humidity_pct >= 92)
  ) {
    surfaceCondition = 'Damp / Wet';
    mu = 0.55;
  }

  const vis = weather.visibility_meters;
  const targetSightBudget = vis !== null ? Math.max(15, vis * 0.65) : null;

  const vehicles: VehicleGuidanceItem[] = VEHICLE_PROFILES.map((p) => {
    const effectiveMu = mu * p.brakeFactor;

    if (targetSightBudget === null || vis === null) {
      return {
        vehicle_type: p.type,
        label: p.label,
        recommended_max_speed_kmh: null,
        stopping_distance_at_rec_m: null,
        safe_following_gap_sec: p.baseGapSec + 1,
        visibility_margin_note:
          'Visibility reading is unavailable; match speed strictly to direct road sight distance.',
        lighting_advice: p.lighting,
      };
    }

    let bestSpeed = 15;
    for (let spd = p.capKmh; spd >= 15; spd -= 5) {
      const stopDist = computeStoppingDistanceMeters(spd, p.reactionSec, effectiveMu);
      if (stopDist <= targetSightBudget) {
        bestSpeed = spd;
        break;
      }
    }

    const stopAtRec = Math.round(
      computeStoppingDistanceMeters(bestSpeed, p.reactionSec, effectiveMu)
    );
    const extraGap = vis < 300 ? 3 : vis < 1000 ? 2 : 0;

    return {
      vehicle_type: p.type,
      label: p.label,
      recommended_max_speed_kmh: bestSpeed,
      stopping_distance_at_rec_m: stopAtRec,
      safe_following_gap_sec: p.baseGapSec + extraGap,
      visibility_margin_note:
        vis < 200
          ? `Critical sight margin (${Math.round(vis)} m): stop safely or crawl at <= ${bestSpeed} km/h.`
          : `Stopping distance (${stopAtRec} m) stays within 65% of ${vis >= 1000 ? `${(vis / 1000).toFixed(1)} km` : `${Math.round(vis)} m`} visibility.`,
      lighting_advice: p.lighting,
    };
  });

  return {
    surface_condition: surfaceCondition,
    friction_coeff: mu,
    measured_visibility_m: vis,
    vehicles,
  };
}
