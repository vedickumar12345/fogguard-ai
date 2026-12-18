import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildDeterministicReply } from '../server/services/aiService.ts';
import { calculateFogRisk, classifyRiskScore } from '../server/services/riskEngine.ts';
import { normalizeLocationKey, sanitizeText } from '../server/services/storageService.ts';
import type { WeatherData } from '../server/services/weatherService.ts';

function makeWeather(overrides: Partial<WeatherData> = {}): WeatherData {
  return {
    location: {
      name: 'Deoghar',
      admin1: 'Jharkhand',
      country: 'India',
      latitude: 24.48,
      longitude: 86.7,
      timezone: 'Asia/Kolkata',
      display_name: 'Deoghar, Jharkhand, India',
    },
    observed_at: '2026-12-19T06:00',
    fetched_at: '2026-12-19T00:30:00Z',
    source: 'Open-Meteo',
    data_status: 'current',
    is_stale: false,
    temperature_c: 20,
    relative_humidity_pct: 55,
    dew_point_c: 10,
    dew_point_spread_c: 10,
    visibility_meters: 10000,
    wind_speed_kmh: 14,
    wind_direction_deg: 270,
    wind_direction_cardinal: 'W',
    wind_gusts_kmh: 18,
    precipitation_mm: 0,
    cloud_cover_pct: 10,
    pressure_hpa: 1015,
    weather_code: 0,
    condition_label: 'Clear sky',
    is_day: true,
    missing_parameters: [],
    hourly_trend: [],
    ...overrides,
  };
}

describe('Deterministic Fog Risk Engine', () => {
  it('classifies score thresholds accurately', () => {
    assert.equal(classifyRiskScore(0), 'LOW');
    assert.equal(classifyRiskScore(24), 'LOW');
    assert.equal(classifyRiskScore(25), 'MODERATE');
    assert.equal(classifyRiskScore(49), 'MODERATE');
    assert.equal(classifyRiskScore(50), 'HIGH');
    assert.equal(classifyRiskScore(74), 'HIGH');
    assert.equal(classifyRiskScore(75), 'CRITICAL');
    assert.equal(classifyRiskScore(100), 'CRITICAL');
  });

  it('scores clear warm conditions as LOW risk', () => {
    const result = calculateFogRisk(makeWeather());
    assert.equal(result.risk_category, 'LOW');
    assert.equal(result.risk_score, 0);
    assert.equal(result.data_sufficient, true);
    assert.equal(result.confidence, 'HIGH');
  });

  it('scores dense fog below 200 m visibility as CRITICAL (>= 78)', () => {
    const result = calculateFogRisk(
      makeWeather({
        visibility_meters: 140,
        relative_humidity_pct: 97,
        temperature_c: 6,
        dew_point_c: 5.5,
        dew_point_spread_c: 0.5,
        wind_speed_kmh: 3,
        weather_code: 45,
        condition_label: 'Fog',
      })
    );
    assert.equal(result.risk_category, 'CRITICAL');
    assert.ok((result.risk_score ?? 0) >= 78);
  });

  it('enforces visibility floor >= 56 when visibility is 200-499 m', () => {
    const result = calculateFogRisk(
      makeWeather({
        visibility_meters: 350,
        relative_humidity_pct: 60,
        dew_point_spread_c: 6,
        temperature_c: 18,
        wind_speed_kmh: 18,
      })
    );
    assert.ok((result.risk_score ?? 0) >= 56);
    assert.equal(result.risk_category, 'HIGH');
  });

  it('enforces fog weather code floor >= 52 for WMO 45/48', () => {
    const result = calculateFogRisk(
      makeWeather({
        visibility_meters: 1800,
        weather_code: 45,
        condition_label: 'Fog',
      })
    );
    assert.ok((result.risk_score ?? 0) >= 52);
  });

  it('caps humidity-only risk at 44 when surface visibility is >= 5 km', () => {
    const result = calculateFogRisk(
      makeWeather({
        visibility_meters: 8000,
        relative_humidity_pct: 99,
        dew_point_spread_c: 0.4,
        temperature_c: 2,
        wind_speed_kmh: 2,
        precipitation_mm: 0.5,
        weather_code: 3,
      })
    );
    assert.ok((result.risk_score ?? 0) <= 44);
    assert.match(result.explanation, /high humidity alone does not confirm active fog/i);
  });

  it('returns INDETERMINATE when essential meteorological parameters are missing', () => {
    const result = calculateFogRisk(
      makeWeather({
        visibility_meters: null,
        relative_humidity_pct: null,
        dew_point_c: null,
        dew_point_spread_c: null,
      })
    );
    assert.equal(result.risk_score, null);
    assert.equal(result.risk_category, 'INDETERMINATE');
    assert.equal(result.data_sufficient, false);
    assert.equal(result.confidence, 'LOW');
  });

  it('downgrades confidence when data is stale and parameters are missing', () => {
    const result = calculateFogRisk(
      makeWeather({
        is_stale: true,
        wind_speed_kmh: null,
        precipitation_mm: null,
      })
    );
    assert.equal(result.confidence, 'LOW');
  });
});

describe('Input Sanitization & Normalization', () => {
  it('strips HTML tags and control characters', () => {
    assert.equal(sanitizeText('<b>Deoghar</b>\n\x00 NH-114A'), 'Deoghar NH-114A');
  });

  it('normalizes location keys consistently', () => {
    assert.equal(normalizeLocationKey('  Deoghar, Jharkhand!!  '), 'deoghar, jharkhand');
  });
});

describe('Bilingual Deterministic Fallback Reply', () => {
  it('produces English and Hindi replies containing real risk metrics', () => {
    const weather = makeWeather({ visibility_meters: 400, relative_humidity_pct: 92 });
    const risk = calculateFogRisk(weather);

    const en = buildDeterministicReply({
      language: 'en',
      assessments: [{ location: weather.location.display_name, weather, risk }],
      notices: [],
    });
    assert.match(en, /Deoghar/);
    assert.match(en, /low-beam/i);

    const hi = buildDeterministicReply({
      language: 'hi',
      assessments: [{ location: weather.location.display_name, weather, risk }],
      notices: [],
    });
    assert.match(hi, /Deoghar/);
    assert.match(hi, /लो-बीम/);
  });
});
