import { calculateFogRisk, type RiskCategory } from './riskEngine.ts';
import type { WeatherData } from './weatherService.ts';

export interface HourlyRiskSlot {
  time: string;
  risk_score: number | null;
  risk_category: RiskCategory;
  visibility_meters: number | null;
  temperature_c: number | null;
  relative_humidity_pct: number | null;
  condition_label: string;
}

export interface DeparturePlannerResult {
  hourly_risks: HourlyRiskSlot[];
  best_window: {
    time: string;
    risk_score: number;
    risk_category: RiskCategory;
    visibility_meters: number | null;
  } | null;
  peak_risk_window: {
    time: string;
    risk_score: number;
    risk_category: RiskCategory;
    visibility_meters: number | null;
  } | null;
  summary: string;
}

export function buildDeparturePlanner(weather: WeatherData): DeparturePlannerResult {
  const hourlyRisks: HourlyRiskSlot[] = weather.hourly_trend.slice(0, 12).map((pt) => {
    const dewSpread =
      pt.temperature_c !== null && pt.dew_point_c !== null
        ? Number((pt.temperature_c - pt.dew_point_c).toFixed(1))
        : null;

    const syntheticWeather: WeatherData = {
      ...weather,
      observed_at: pt.time,
      temperature_c: pt.temperature_c,
      relative_humidity_pct: pt.relative_humidity_pct,
      dew_point_c: pt.dew_point_c,
      dew_point_spread_c: dewSpread,
      visibility_meters: pt.visibility_meters,
      wind_speed_kmh: pt.wind_speed_kmh,
      wind_direction_deg: pt.wind_direction_deg,
      wind_gusts_kmh: pt.wind_gusts_kmh,
      precipitation_mm: pt.precipitation_mm,
      cloud_cover_pct: pt.cloud_cover_pct,
      pressure_hpa: pt.pressure_hpa,
      weather_code: pt.weather_code,
      condition_label: pt.condition_label,
      hourly_trend: [],
    };

    const risk = calculateFogRisk(syntheticWeather);
    return {
      time: pt.time,
      risk_score: risk.risk_score,
      risk_category: risk.risk_category,
      visibility_meters: pt.visibility_meters,
      temperature_c: pt.temperature_c,
      relative_humidity_pct: pt.relative_humidity_pct,
      condition_label: pt.condition_label,
    };
  });

  const scored = hourlyRisks.filter(
    (h): h is HourlyRiskSlot & { risk_score: number } => h.risk_score !== null
  );

  if (!scored.length) {
    return {
      hourly_risks: hourlyRisks,
      best_window: null,
      peak_risk_window: null,
      summary:
        'Hourly atmospheric forecast parameters are insufficient to rank upcoming departure windows.',
    };
  }

  let best = scored[0];
  let peak = scored[0];
  for (const slot of scored) {
    if (slot.risk_score < best.risk_score) best = slot;
    if (slot.risk_score > peak.risk_score) peak = slot;
  }

  const formatHr = (iso: string) => {
    const idx = iso.indexOf('T');
    return idx !== -1 ? iso.slice(idx + 1, idx + 6) : iso;
  };

  let summary = `Lowest fog risk over the next 12 hours is around ${formatHr(best.time)} (${best.risk_score}/100 ${best.risk_category}).`;
  if (peak.risk_score >= 50 && peak.time !== best.time) {
    summary += ` Avoid non-essential travel near ${formatHr(peak.time)} when fog risk peaks at ${peak.risk_score}/100 (${peak.risk_category}).`;
  } else if (peak.risk_score < 25) {
    summary += ' Fog risk remains low across the upcoming 12-hour window.';
  }

  return {
    hourly_risks: hourlyRisks,
    best_window: {
      time: best.time,
      risk_score: best.risk_score,
      risk_category: best.risk_category,
      visibility_meters: best.visibility_meters,
    },
    peak_risk_window: {
      time: peak.time,
      risk_score: peak.risk_score,
      risk_category: peak.risk_category,
      visibility_meters: peak.visibility_meters,
    },
    summary,
  };
}
