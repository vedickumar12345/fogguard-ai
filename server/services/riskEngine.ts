import type { WeatherData } from './weatherService.ts';

export type RiskCategory = 'LOW' | 'MODERATE' | 'HIGH' | 'CRITICAL' | 'INDETERMINATE';
export type ConfidenceLevel = 'LOW' | 'MEDIUM' | 'HIGH';
export type ImpactLevel = 'LOW' | 'MODERATE' | 'HIGH' | 'CRITICAL';

export interface ParameterContribution {
  parameter: string;
  measured_value: string;
  points: number;
  max_points: number;
  weight_pct: number;
  impact: ImpactLevel;
  explanation: string;
}

export interface FogRiskResult {
  risk_score: number | null;
  risk_category: RiskCategory;
  data_sufficient: boolean;
  confidence: ConfidenceLevel;
  contributing_factors: ParameterContribution[];
  missing_parameters: string[];
  explanation: string;
  disclaimer: string;
  thresholds: {
    low_max: number;
    moderate_max: number;
    high_max: number;
    critical_min: number;
  };
  calculated_at: string;
}

const THRESHOLDS = {
  low_max: 24,
  moderate_max: 49,
  high_max: 74,
  critical_min: 75,
};

export const RISK_DISCLAIMER =
  'FogGuard AI provides an estimated fog-risk indicator calculated from available atmospheric parameters — it is not an official meteorological warning.';

export function classifyRiskScore(score: number): RiskCategory {
  if (score <= THRESHOLDS.low_max) return 'LOW';
  if (score <= THRESHOLDS.moderate_max) return 'MODERATE';
  if (score <= THRESHOLDS.high_max) return 'HIGH';
  return 'CRITICAL';
}

export function calculateFogRisk(weather: WeatherData): FogRiskResult {
  const factors: ParameterContribution[] = [];
  const missing: string[] = [];

  let earnedPoints = 0;
  let availableMax = 0;

  // 1. Visibility (max 40 pts)
  if (weather.visibility_meters !== null) {
    availableMax += 40;
    const v = weather.visibility_meters;
    let pts = 0;
    let impact: ImpactLevel = 'LOW';
    let desc = '';

    if (v < 200) {
      pts = 40;
      impact = 'CRITICAL';
      desc = 'Visibility under 200 m indicates dense fog where stopping distance exceeds sight distance.';
    } else if (v < 500) {
      pts = 32;
      impact = 'HIGH';
      desc = 'Visibility between 200 m and 500 m severely limits highway reaction windows.';
    } else if (v < 1000) {
      pts = 22;
      impact = 'MODERATE';
      desc = 'Visibility between 500 m and 1 km indicates moderate fog or thick mist.';
    } else if (v < 2500) {
      pts = 12;
      impact = 'MODERATE';
      desc = 'Visibility between 1 km and 2.5 km indicates light mist or patchy low-lying fog.';
    } else if (v < 5000) {
      pts = 5;
      impact = 'LOW';
      desc = 'Mild atmospheric haze (2.5-5 km visibility).';
    } else {
      pts = 0;
      impact = 'LOW';
      desc = 'Horizontal surface visibility is clear (>= 5 km).';
    }

    earnedPoints += pts;
    const vLabel = v >= 1000 ? `${(v / 1000).toFixed(2)} km` : `${Math.round(v)} m`;
    factors.push({
      parameter: 'Visibility',
      measured_value: vLabel,
      points: pts,
      max_points: 40,
      weight_pct: 40.0,
      impact,
      explanation: desc,
    });
  } else {
    missing.push('Visibility measurement unavailable');
  }

  // 2. Relative Humidity (max 18 pts)
  if (weather.relative_humidity_pct !== null) {
    availableMax += 18;
    const h = weather.relative_humidity_pct;
    let pts = 0;
    let impact: ImpactLevel = 'LOW';
    let desc = '';

    if (h >= 95) {
      pts = 18;
      impact = 'CRITICAL';
      desc = 'Near-saturated air (>= 95% RH) favors fog persistence, though high humidity alone does not confirm fog.';
    } else if (h >= 90) {
      pts = 14;
      impact = 'HIGH';
      desc = 'Very high relative humidity (90-94% RH) supports radiation fog formation when cooling occurs.';
    } else if (h >= 85) {
      pts = 9;
      impact = 'MODERATE';
      desc = 'Elevated moisture (85-89% RH) increases localized mist potential near water bodies.';
    } else if (h >= 75) {
      pts = 4;
      impact = 'LOW';
      desc = 'Moderately humid air (75-84% RH).';
    } else {
      pts = 0;
      impact = 'LOW';
      desc = 'Relative humidity is below fog-sustaining saturation levels.';
    }

    earnedPoints += pts;
    factors.push({
      parameter: 'Relative Humidity',
      measured_value: `${Math.round(h)}%`,
      points: pts,
      max_points: 18,
      weight_pct: 18.0,
      impact,
      explanation: desc,
    });
  } else {
    missing.push('Relative humidity unavailable');
  }

  // 3. Dew Point Spread T - Td (max 18 pts)
  if (weather.dew_point_spread_c !== null) {
    availableMax += 18;
    const spread = weather.dew_point_spread_c;
    let pts = 0;
    let impact: ImpactLevel = 'LOW';
    let desc = '';

    if (spread <= 1.0) {
      pts = 18;
      impact = 'CRITICAL';
      desc = 'Temperature is within 1.0°C of dew point, indicating active near-surface condensation.';
    } else if (spread <= 2.0) {
      pts = 14;
      impact = 'HIGH';
      desc = 'Narrow dew point spread (1.1-2.0°C) strongly favors mist or fog thickening.';
    } else if (spread <= 3.5) {
      pts = 8;
      impact = 'MODERATE';
      desc = 'Moderate dew point spread (2.1-3.5°C) can produce patchy cooling fog overnight.';
    } else if (spread <= 5.0) {
      pts = 3;
      impact = 'LOW';
      desc = 'Mild condensation margin (3.6-5.0°C).';
    } else {
      pts = 0;
      impact = 'LOW';
      desc = 'Wide temperature-to-dew-point spread inhibits surface fog formation.';
    }

    earnedPoints += pts;
    const dpText =
      weather.dew_point_c !== null
        ? `${spread.toFixed(1)}°C (Td ${weather.dew_point_c.toFixed(1)}°C)`
        : `${spread.toFixed(1)}°C`;
    factors.push({
      parameter: 'Dew Point Spread',
      measured_value: dpText,
      points: pts,
      max_points: 18,
      weight_pct: 18.0,
      impact,
      explanation: desc,
    });
  } else {
    missing.push('Dew point unavailable');
  }

  // 4. Temperature Regime (max 10 pts)
  if (weather.temperature_c !== null) {
    availableMax += 10;
    const temp = weather.temperature_c;
    let pts = 0;
    let impact: ImpactLevel = 'LOW';
    let desc = '';

    if (temp <= 2.0) {
      pts = 10;
      impact = 'HIGH';
      desc = 'Near-freezing temperature (<= 2°C) elevates freezing fog and surface frost hazards.';
    } else if (temp <= 10.0) {
      pts = 6;
      impact = 'MODERATE';
      desc = 'Cool winter temperature (2-10°C) promotes nocturnal radiative cooling.';
    } else if (temp <= 16.0) {
      pts = 2;
      impact = 'LOW';
      desc = 'Cool conditions (10-16°C) with minor early-morning mist potential.';
    } else {
      pts = 0;
      impact = 'LOW';
      desc = 'Ambient temperature is above primary winter radiation-fog thresholds.';
    }

    earnedPoints += pts;
    factors.push({
      parameter: 'Temperature',
      measured_value: `${temp.toFixed(1)}°C`,
      points: pts,
      max_points: 10,
      weight_pct: 10.0,
      impact,
      explanation: desc,
    });
  } else {
    missing.push('Temperature unavailable');
  }

  // 5. Wind Speed (max 8 pts)
  if (weather.wind_speed_kmh !== null) {
    availableMax += 8;
    const wind = weather.wind_speed_kmh;
    const moistRegime =
      (weather.relative_humidity_pct !== null && weather.relative_humidity_pct >= 80) ||
      weather.weather_code === 45 ||
      weather.weather_code === 48 ||
      (weather.visibility_meters !== null && weather.visibility_meters < 2500);

    let pts = 0;
    let impact: ImpactLevel = 'LOW';
    let desc = '';

    if (wind <= 5.0 && moistRegime) {
      pts = 8;
      impact = 'HIGH';
      desc = 'Calm winds (<= 5 km/h) in moist air prevent vertical mixing and trap fog.';
    } else if (wind <= 10.0 && moistRegime) {
      pts = 5;
      impact = 'MODERATE';
      desc = 'Light breeze (5-10 km/h) allows ground fog layers to persist.';
    } else if (wind <= 10.0) {
      pts = 1;
      impact = 'LOW';
      desc = 'Light winds, though current moisture levels limit fog accumulation.';
    } else {
      pts = 0;
      impact = 'LOW';
      desc = 'Wind speed (> 10 km/h) promotes atmospheric mixing and fog dispersal.';
    }

    earnedPoints += pts;
    factors.push({
      parameter: 'Wind Speed',
      measured_value: `${wind.toFixed(1)} km/h`,
      points: pts,
      max_points: 8,
      weight_pct: 8.0,
      impact,
      explanation: desc,
    });
  } else {
    missing.push('Wind speed unavailable');
  }

  // 6. Recent Precipitation (max 6 pts)
  if (weather.precipitation_mm !== null) {
    availableMax += 6;
    const precip = weather.precipitation_mm;
    let pts = 0;
    let impact: ImpactLevel = 'LOW';
    let desc = '';

    if (precip > 0 && precip <= 2.0) {
      pts = 6;
      impact = 'MODERATE';
      desc = 'Light precipitation/drizzle adds surface moisture and increases windshield glare.';
    } else if (precip > 2.0) {
      pts = 3;
      impact = 'LOW';
      desc = 'Heavier rain often washes out suspended radiation fog droplets while reducing traction.';
    } else {
      pts = 0;
      impact = 'LOW';
      desc = 'No current precipitation.';
    }

    earnedPoints += pts;
    factors.push({
      parameter: 'Precipitation',
      measured_value: `${precip.toFixed(1)} mm`,
      points: pts,
      max_points: 6,
      weight_pct: 6.0,
      impact,
      explanation: desc,
    });
  } else {
    missing.push('Precipitation unavailable');
  }

  const essentialMissing =
    (weather.visibility_meters === null &&
      weather.relative_humidity_pct === null &&
      weather.dew_point_spread_c === null) ||
    availableMax < 35;

  if (essentialMissing) {
    return {
      risk_score: null,
      risk_category: 'INDETERMINATE',
      data_sufficient: false,
      confidence: 'LOW',
      contributing_factors: factors,
      missing_parameters: missing,
      explanation:
        'Essential atmospheric parameters (visibility, relative humidity, and dew point) are unavailable. Missing values are never treated as zero, so FogGuard AI marks this assessment as INDETERMINATE rather than LOW risk.',
      disclaimer: RISK_DISCLAIMER,
      thresholds: THRESHOLDS,
      calculated_at: new Date().toISOString(),
    };
  }

  let score = Math.round((earnedPoints / availableMax) * 100);

  let humidityOnlyCaution = false;
  if (
    weather.visibility_meters !== null &&
    weather.visibility_meters >= 5000 &&
    weather.weather_code !== 45 &&
    weather.weather_code !== 48
  ) {
    if (score >= 50) score = 44;
    humidityOnlyCaution =
      weather.relative_humidity_pct !== null && weather.relative_humidity_pct >= 85;
  }

  if (weather.visibility_meters !== null && weather.visibility_meters < 200) {
    score = Math.max(score, 78);
  } else if (weather.visibility_meters !== null && weather.visibility_meters < 500) {
    score = Math.max(score, 56);
  } else if (weather.weather_code === 45 || weather.weather_code === 48) {
    score = Math.max(score, 52);
  }

  score = Math.max(0, Math.min(100, Math.round(score)));
  const category = classifyRiskScore(score);

  let confidence: ConfidenceLevel = 'HIGH';
  if (weather.is_stale || missing.length >= 2 || weather.visibility_meters === null) {
    confidence = 'MEDIUM';
  }
  if (weather.is_stale && missing.length >= 2) {
    confidence = 'LOW';
  }

  const topDrivers = factors
    .filter((f) => f.points > 0)
    .sort((a, b) => b.points - a.points)
    .slice(0, 3);

  const driverSummary =
    topDrivers.length > 0
      ? `Primary contributors: ${topDrivers.map((f) => `${f.parameter} (${f.measured_value})`).join(', ')}.`
      : 'All measured parameters are currently within clear-visibility ranges.';

  const humidityNote = humidityOnlyCaution
    ? ' Note: Relative humidity is elevated, but surface visibility remains clear (>= 5 km) — high humidity alone does not confirm active fog.'
    : '';
  const missingNote =
    missing.length > 0
      ? ` Missing parameter(s) excluded from weighting (not treated as zero): ${missing.join(', ')}.`
      : '';
  const staleNote = weather.is_stale
    ? ' Note: Calculated from cached weather data because the live refresh failed.'
    : '';

  return {
    risk_score: score,
    risk_category: category,
    data_sufficient: true,
    confidence,
    contributing_factors: factors,
    missing_parameters: missing,
    explanation: `Estimated fog risk score is ${score}/100 (${category}) for ${weather.location.display_name}. ${driverSummary}${humidityNote}${missingNote}${staleNote}`,
    disclaimer: RISK_DISCLAIMER,
    thresholds: THRESHOLDS,
    calculated_at: new Date().toISOString(),
  };
}
