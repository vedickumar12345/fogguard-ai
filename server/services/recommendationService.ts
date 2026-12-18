import type { FogRiskResult } from './riskEngine.ts';
import type { WeatherData } from './weatherService.ts';

export interface SafetyRecommendation {
  id: string;
  priority: 'ESSENTIAL' | 'ADVISORY' | 'PRECAUTION';
  title: string;
  detail: string;
}

export function generateSafetyRecommendations(
  weather: WeatherData,
  risk: FogRiskResult
): SafetyRecommendation[] {
  const recs: SafetyRecommendation[] = [];
  const category = risk.risk_category;

  if (category === 'CRITICAL') {
    recs.push(
      {
        id: 'critical-delay-travel',
        priority: 'ESSENTIAL',
        title: 'Strongly advise delaying non-essential travel until visibility improves',
        detail:
          'Critical fog-risk conditions significantly shorten stopping margins on highways and undivided roads. Postpone trips where possible.',
      },
      {
        id: 'critical-official-advisories',
        priority: 'ESSENTIAL',
        title: 'Follow official local authorities and traffic advisories',
        detail:
          'Check verified highway police or district advisories before departure. FogGuard AI estimates fog risk from meteorological data and does not issue road-closure notices.',
      },
      {
        id: 'critical-lighting-distance',
        priority: 'ESSENTIAL',
        title: 'If travel is unavoidable, reduce speed sharply and use low-beam headlights',
        detail:
          'Keep a wide following distance and use low-beam headlights or fog lamps. Never rely on hazard lights while driving.',
      }
    );
  } else if (category === 'HIGH') {
    recs.push(
      {
        id: 'high-avoid-unnecessary',
        priority: 'ESSENTIAL',
        title: 'Avoid unnecessary travel during peak fog hours',
        detail:
          'High fog-risk conditions increase collision risk on open corridors, bridges, and dawn commutes.',
      },
      {
        id: 'high-following-distance',
        priority: 'ESSENTIAL',
        title: 'Increase following distance and reduce speed',
        detail:
          'Maintain a speed that lets you stop cleanly within your clear sight range, and use low-beam headlights rather than high beams or moving hazard lights.',
      },
      {
        id: 'high-traffic-advisories',
        priority: 'ADVISORY',
        title: 'Follow local traffic advisories',
        detail: 'Monitor local traffic and meteorological updates for sudden visibility changes.',
      }
    );
  } else if (category === 'MODERATE') {
    recs.push(
      {
        id: 'moderate-reduce-speed',
        priority: 'ADVISORY',
        title: 'Reduce driving speed when visibility decreases',
        detail: 'Expect patchy mist near rivers, low-lying fields, and highway junctions.',
      },
      {
        id: 'moderate-following-distance',
        priority: 'ADVISORY',
        title: 'Maintain safe following distance',
        detail: 'Leave extra braking room for two-wheelers and slow heavy vehicles.',
      },
      {
        id: 'moderate-vehicle-lights',
        priority: 'PRECAUTION',
        title: 'Use appropriate vehicle lights',
        detail:
          'Switch on low-beam headlights and fog lamps when mist develops; avoid high beams and do not drive with hazard flashers on.',
      }
    );
  } else if (category === 'LOW') {
    recs.push(
      {
        id: 'low-normal-precautions',
        priority: 'PRECAUTION',
        title: 'Normal travel precautions',
        detail:
          'Current meteorological indicators suggest low fog risk. Follow standard road speed limits and safe driving practices.',
      },
      {
        id: 'low-continue-monitoring',
        priority: 'PRECAUTION',
        title: 'Continue monitoring weather conditions',
        detail:
          'Localized winter mist can still develop overnight or near water bodies; re-check conditions before early-morning departures.',
      }
    );
  } else {
    recs.push({
      id: 'indeterminate-verify-locally',
      priority: 'ESSENTIAL',
      title: 'Verify local road visibility directly before travelling',
      detail:
        'Essential atmospheric measurements are unavailable, so fog risk cannot be scored reliably. Exercise caution and check official weather advisories.',
    });
  }

  if (weather.temperature_c !== null && weather.temperature_c <= 3.0) {
    recs.push({
      id: 'cold-frost-traction',
      priority: 'ADVISORY',
      title: 'Watch for frost and reduced road traction',
      detail: `Ambient temperature is ${weather.temperature_c.toFixed(1)}°C; bridges and shaded stretches may become slick.`,
    });
  }

  if (weather.wind_gusts_kmh !== null && weather.wind_gusts_kmh >= 35.0) {
    recs.push({
      id: 'wind-gust-caution',
      priority: 'PRECAUTION',
      title: 'Account for crosswind gusts on exposed highways',
      detail: `Wind gusts around ${weather.wind_gusts_kmh.toFixed(1)} km/h can affect high-profile vehicles and two-wheelers.`,
    });
  }

  return recs;
}
