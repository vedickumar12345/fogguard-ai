import { calculateFogRisk, type FogRiskResult, type RiskCategory } from './riskEngine.ts';
import type { GeoLocation, HourlyWeatherPoint, WeatherData } from './weatherService.ts';

export interface RouteGeometryResult {
  source: 'osrm-highway' | 'straight-line-fallback';
  distance_km: number;
  duration_min: number;
  polyline: Array<[number, number]>; // [lat, lon]
  checkpoints: GeoLocation[];
  checkpoint_distances_km: number[];
  checkpoint_eta_minutes: number[];
  note: string;
}

export interface AgentTraceStep {
  id: string;
  agent: string;
  role: string;
  status: 'completed' | 'fallback' | 'skipped';
  duration_ms: number;
  summary: string;
}

export interface DepartureOffsetOption {
  offset_hours: number;
  departure_time: string;
  peak_risk_score: number | null;
  peak_risk_category: RiskCategory;
  avg_risk_score: number | null;
  worst_checkpoint_index: number;
}

const OSRM_BASE = 'https://router.project-osrm.org/route/v1/driving';
const ROUTE_CACHE_TTL_MS = 5 * 60 * 1000;
const routeGeometryCache = new Map<string, { expiresAt: number; value: RouteGeometryResult }>();

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function downsamplePolyline(
  points: Array<[number, number]>,
  maxPoints = 180
): Array<[number, number]> {
  if (points.length <= maxPoints) return points;
  const step = (points.length - 1) / (maxPoints - 1);
  const sampled: Array<[number, number]> = [];
  for (let i = 0; i < maxPoints; i++) {
    sampled.push(points[Math.round(i * step)]);
  }
  return sampled;
}

function samplePointAlongPolyline(
  points: Array<[number, number]>,
  cumulativeKm: number[],
  targetKm: number
): [number, number] {
  if (targetKm <= 0) return points[0];
  const total = cumulativeKm[cumulativeKm.length - 1];
  if (targetKm >= total) return points[points.length - 1];

  for (let i = 1; i < cumulativeKm.length; i++) {
    if (cumulativeKm[i] >= targetKm) {
      const segLen = cumulativeKm[i] - cumulativeKm[i - 1];
      const frac = segLen > 0 ? (targetKm - cumulativeKm[i - 1]) / segLen : 0;
      const lat = points[i - 1][0] + (points[i][0] - points[i - 1][0]) * frac;
      const lon = points[i - 1][1] + (points[i][1] - points[i - 1][1]) * frac;
      return [Number(lat.toFixed(4)), Number(lon.toFixed(4))];
    }
  }
  return points[points.length - 1];
}

export async function fetchHighwayRouteGeometry(
  start: GeoLocation,
  end: GeoLocation
): Promise<RouteGeometryResult> {
  const cacheKey = `${start.latitude.toFixed(3)},${start.longitude.toFixed(3)}->${end.latitude.toFixed(3)},${end.longitude.toFixed(3)}`;
  const cached = routeGeometryCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  const fractions = [0, 0.25, 0.5, 0.75, 1];
  const url = `${OSRM_BASE}/${start.longitude.toFixed(5)},${start.latitude.toFixed(5)};${end.longitude.toFixed(5)},${end.latitude.toFixed(5)}?overview=full&geometries=geojson`;

  try {
    const res = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': 'FogGuardAI/2.2' },
      signal: AbortSignal.timeout(6500),
    });
    if (!res.ok) {
      throw new Error(`OSRM HTTP ${res.status}`);
    }
    const json = (await res.json()) as {
      code?: string;
      routes?: Array<{
        distance?: number;
        duration?: number;
        geometry?: { coordinates?: Array<[number, number]> };
      }>;
    };

    const route = json.routes?.[0];
    const coords = route?.geometry?.coordinates;
    if (json.code !== 'Ok' || !route || !Array.isArray(coords) || coords.length < 2) {
      throw new Error('OSRM returned empty geometry');
    }

    const latLonPoints: Array<[number, number]> = coords.map(([lon, lat]) => [lat, lon]);
    const cumulativeKm: number[] = [0];
    for (let i = 1; i < latLonPoints.length; i++) {
      cumulativeKm.push(
        cumulativeKm[i - 1] +
          haversineKm(
            latLonPoints[i - 1][0],
            latLonPoints[i - 1][1],
            latLonPoints[i][0],
            latLonPoints[i][1]
          )
      );
    }

    const geomTotalKm = cumulativeKm[cumulativeKm.length - 1] || 1;
    const distanceKm = Number(((route.distance ?? geomTotalKm * 1000) / 1000).toFixed(1));
    const durationMin = Math.max(5, Math.round((route.duration ?? (distanceKm / 55) * 3600) / 60));

    const checkpoints: GeoLocation[] = [];
    const checkpointDistancesKm: number[] = [];
    const checkpointEtaMin: number[] = [];

    fractions.forEach((f, idx) => {
      checkpointDistancesKm.push(Number((distanceKm * f).toFixed(1)));
      checkpointEtaMin.push(Math.round(durationMin * f));

      if (idx === 0) {
        checkpoints.push(start);
      } else if (idx === fractions.length - 1) {
        checkpoints.push(end);
      } else {
        const [lat, lon] = samplePointAlongPolyline(latLonPoints, cumulativeKm, geomTotalKm * f);
        const pct = Math.round(f * 100);
        checkpoints.push({
          name: `Highway ${pct}%`,
          latitude: lat,
          longitude: lon,
          display_name: `Highway Km ${Math.round(distanceKm * f)} (${lat.toFixed(2)}, ${lon.toFixed(2)})`,
        });
      }
    });

    const result: RouteGeometryResult = {
      source: 'osrm-highway',
      distance_km: distanceKm,
      duration_min: durationMin,
      polyline: downsamplePolyline(latLonPoints, 180),
      checkpoints,
      checkpoint_distances_km: checkpointDistancesKm,
      checkpoint_eta_minutes: checkpointEtaMin,
      note: 'Real driving geometry & travel time from OSRM public highway routing.',
    };
    if (routeGeometryCache.size > 50) {
      const oldestKey = routeGeometryCache.keys().next().value;
      if (oldestKey) routeGeometryCache.delete(oldestKey);
    }
    routeGeometryCache.set(cacheKey, { expiresAt: Date.now() + ROUTE_CACHE_TTL_MS, value: result });
    return result;
  } catch {
    // Transparent straight-line corridor fallback if OSRM is unreachable
    const directKm = haversineKm(start.latitude, start.longitude, end.latitude, end.longitude);
    const estRoadKm = Number((directKm * 1.24).toFixed(1));
    const estDurationMin = Math.max(10, Math.round((estRoadKm / 52) * 60));

    const polyline: Array<[number, number]> = [];
    const checkpoints: GeoLocation[] = [];
    const checkpointDistancesKm: number[] = [];
    const checkpointEtaMin: number[] = [];

    fractions.forEach((f, idx) => {
      const lat = Number((start.latitude + (end.latitude - start.latitude) * f).toFixed(4));
      const lon = Number((start.longitude + (end.longitude - start.longitude) * f).toFixed(4));
      polyline.push([lat, lon]);
      checkpointDistancesKm.push(Number((estRoadKm * f).toFixed(1)));
      checkpointEtaMin.push(Math.round(estDurationMin * f));

      if (idx === 0) {
        checkpoints.push(start);
      } else if (idx === fractions.length - 1) {
        checkpoints.push(end);
      } else {
        const pct = Math.round(f * 100);
        checkpoints.push({
          name: `Checkpoint ${pct}%`,
          latitude: lat,
          longitude: lon,
          display_name: `Corridor ${pct}% (${lat.toFixed(2)}, ${lon.toFixed(2)})`,
        });
      }
    });

    return {
      source: 'straight-line-fallback',
      distance_km: estRoadKm,
      duration_min: estDurationMin,
      polyline,
      checkpoints,
      checkpoint_distances_km: checkpointDistancesKm,
      checkpoint_eta_minutes: checkpointEtaMin,
      note: 'OSRM routing unavailable; using interpolated corridor checkpoints with estimated driving time.',
    };
  }
}

export function evaluateRiskAtHourOffset(
  weather: WeatherData,
  hourOffset: number
): {
  risk: FogRiskResult;
  pointTime: string;
  visibilityMeters: number | null;
  temperatureC: number | null;
  humidityPct: number | null;
  conditionLabel: string;
} {
  const clampedOffset = Math.max(0, Math.round(hourOffset));
  const trend: HourlyWeatherPoint[] = weather.hourly_trend;

  if (clampedOffset === 0 || trend.length === 0) {
    const risk = calculateFogRisk(weather);
    return {
      risk,
      pointTime: weather.observed_at,
      visibilityMeters: weather.visibility_meters,
      temperatureC: weather.temperature_c,
      humidityPct: weather.relative_humidity_pct,
      conditionLabel: weather.condition_label,
    };
  }

  const idx = Math.min(clampedOffset, trend.length - 1);
  const pt = trend[idx];
  const dewSpread =
    pt.temperature_c !== null && pt.dew_point_c !== null
      ? Number((pt.temperature_c - pt.dew_point_c).toFixed(1))
      : null;

  const synthetic: WeatherData = {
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

  const risk = calculateFogRisk(synthetic);
  return {
    risk,
    pointTime: pt.time,
    visibilityMeters: pt.visibility_meters,
    temperatureC: pt.temperature_c,
    humidityPct: pt.relative_humidity_pct,
    conditionLabel: pt.condition_label,
  };
}

export function buildDepartureComparison(
  weatherList: WeatherData[],
  etaMinutesList: number[],
  offsets: number[] = [0, 2, 4, 6, 8, 10]
): DepartureOffsetOption[] {
  const baseTime = weatherList[0]?.observed_at || new Date().toISOString();
  const baseMs = Date.parse(baseTime);

  return offsets.map((offsetHrs) => {
    const scores: Array<{ idx: number; score: number }> = [];
    for (let i = 0; i < weatherList.length; i++) {
      const arrivalOffsetHrs = offsetHrs + (etaMinutesList[i] ?? 0) / 60;
      const evalRes = evaluateRiskAtHourOffset(weatherList[i], arrivalOffsetHrs);
      if (evalRes.risk.risk_score !== null) {
        scores.push({ idx: i, score: evalRes.risk.risk_score });
      }
    }

    let peakScore: number | null = null;
    let avgScore: number | null = null;
    let worstIdx = 0;
    if (scores.length > 0) {
      const sorted = [...scores].sort((a, b) => b.score - a.score);
      peakScore = sorted[0].score;
      worstIdx = sorted[0].idx;
      avgScore = Math.round(scores.reduce((sum, s) => sum + s.score, 0) / scores.length);
    }

    const peakCategory: RiskCategory =
      peakScore === null
        ? 'INDETERMINATE'
        : peakScore >= 75
          ? 'CRITICAL'
          : peakScore >= 50
            ? 'HIGH'
            : peakScore >= 25
              ? 'MODERATE'
              : 'LOW';

    const depIso = Number.isFinite(baseMs)
      ? new Date(baseMs + offsetHrs * 3600_000).toISOString()
      : weatherList[0]?.hourly_trend[offsetHrs]?.time || baseTime;

    return {
      offset_hours: offsetHrs,
      departure_time: depIso,
      peak_risk_score: peakScore,
      peak_risk_category: peakCategory,
      avg_risk_score: avgScore,
      worst_checkpoint_index: worstIdx,
    };
  });
}
