export interface GeoLocation {
  name: string;
  admin1?: string | null;
  country?: string | null;
  latitude: number;
  longitude: number;
  timezone?: string | null;
  display_name: string;
}

export interface HourlyWeatherPoint {
  time: string;
  temperature_c: number | null;
  relative_humidity_pct: number | null;
  dew_point_c: number | null;
  visibility_meters: number | null;
  wind_speed_kmh: number | null;
  wind_direction_deg: number | null;
  wind_gusts_kmh: number | null;
  precipitation_mm: number | null;
  cloud_cover_pct: number | null;
  pressure_hpa: number | null;
  weather_code: number | null;
  condition_label: string;
}

export interface WeatherData {
  location: GeoLocation;
  observed_at: string;
  fetched_at: string;
  source: 'Open-Meteo';
  data_status: 'current' | 'cached';
  is_stale: boolean;
  stale_reason?: string | null;
  cache_expires_at?: string | null;

  temperature_c: number | null;
  relative_humidity_pct: number | null;
  dew_point_c: number | null;
  dew_point_spread_c: number | null;
  visibility_meters: number | null;
  wind_speed_kmh: number | null;
  wind_direction_deg: number | null;
  wind_direction_cardinal: string | null;
  wind_gusts_kmh: number | null;
  precipitation_mm: number | null;
  cloud_cover_pct: number | null;
  pressure_hpa: number | null;
  weather_code: number | null;
  condition_label: string;
  is_day: boolean | null;

  missing_parameters: string[];
  hourly_trend: HourlyWeatherPoint[];
}

export class WeatherServiceError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 502) {
    super(message);
    this.statusCode = statusCode;
  }
}

const GEOCODING_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';

const WMO_WEATHER_LABELS: Record<number, string> = {
  0: 'Clear sky',
  1: 'Mainly clear',
  2: 'Partly cloudy',
  3: 'Overcast',
  45: 'Fog',
  48: 'Depositing rime fog',
  51: 'Light drizzle',
  53: 'Moderate drizzle',
  55: 'Dense drizzle',
  56: 'Light freezing drizzle',
  57: 'Dense freezing drizzle',
  61: 'Slight rain',
  63: 'Moderate rain',
  65: 'Heavy rain',
  66: 'Light freezing rain',
  67: 'Heavy freezing rain',
  71: 'Slight snowfall',
  73: 'Moderate snowfall',
  75: 'Heavy snowfall',
  77: 'Snow grains',
  80: 'Slight rain showers',
  81: 'Moderate rain showers',
  82: 'Violent rain showers',
  85: 'Slight snow showers',
  86: 'Heavy snow showers',
  95: 'Thunderstorm',
  96: 'Thunderstorm with slight hail',
  99: 'Thunderstorm with heavy hail',
};

const CARDINAL_DIRECTIONS = [
  'N', 'NNE', 'NE', 'ENE',
  'E', 'ESE', 'SE', 'SSE',
  'S', 'SSW', 'SW', 'WSW',
  'W', 'WNW', 'NW', 'NNW',
];

const TIMEOUT_MS = Math.max(2000, Number(process.env.OPEN_METEO_TIMEOUT || 8) * 1000);
const MAX_RETRIES = Math.max(0, Number(process.env.OPEN_METEO_MAX_RETRIES || 2));
const CACHE_TTL_MS = Math.max(60, Number(process.env.WEATHER_CACHE_TTL || 600)) * 1000;

function decodeWmoCode(code: number | null): string {
  if (code === null) return 'Unavailable';
  return WMO_WEATHER_LABELS[code] ?? `Weather code ${code}`;
}

function degreesToCardinal(deg: number | null): string | null {
  if (deg === null) return null;
  const idx = Math.round((((deg % 360) + 360) % 360) / 22.5) % 16;
  return CARDINAL_DIRECTIONS[idx];
}

function asFloat(val: unknown): number | null {
  if (val === null || val === undefined || typeof val === 'boolean') return null;
  const num = Number(val);
  return Number.isFinite(num) ? num : null;
}

function asInt(val: unknown): number | null {
  if (val === null || val === undefined || typeof val === 'boolean') return null;
  const num = Number(val);
  return Number.isFinite(num) ? Math.trunc(num) : null;
}

class OpenMeteoWeatherService {
  private weatherCache = new Map<string, { ts: number; data: WeatherData }>();
  private geocodeCache = new Map<string, { ts: number; results: GeoLocation[] }>();

  private async fetchJsonWithRetry(url: string, params: Record<string, string>): Promise<Record<string, any>> {
    const qs = new URLSearchParams(params);
    const fullUrl = `${url}?${qs.toString()}`;
    const attempts = MAX_RETRIES + 1;
    let lastErr: unknown = null;

    for (let i = 0; i < attempts; i++) {
      try {
        const res = await fetch(fullUrl, {
          headers: { Accept: 'application/json', 'User-Agent': 'FogGuardAI/2.0' },
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        if (res.status >= 500) {
          throw new WeatherServiceError(`Open-Meteo upstream error (HTTP ${res.status})`, 502);
        }
        if (res.status >= 400) {
          throw new WeatherServiceError(`Open-Meteo rejected request (HTTP ${res.status})`, 400);
        }
        return (await res.json()) as Record<string, any>;
      } catch (err) {
        lastErr = err;
        if (err instanceof WeatherServiceError && err.statusCode < 500) {
          throw err;
        }
        if (i < attempts - 1) {
          await new Promise((r) => setTimeout(r, 250 * 2 ** i));
        }
      }
    }

    const msg = lastErr instanceof Error ? lastErr.message : String(lastErr);
    throw new WeatherServiceError(`Weather data temporarily unavailable from Open-Meteo (${msg}).`, 502);
  }

  async searchLocations(query: string, limit = 6): Promise<GeoLocation[]> {
    const cleaned = query.trim();
    if (cleaned.length < 2) return [];

    const cacheKey = `${cleaned.toLowerCase()}::${limit}`;
    const now = Date.now();
    const cached = this.geocodeCache.get(cacheKey);
    if (cached && now - cached.ts < CACHE_TTL_MS * 3) {
      return cached.results;
    }

    const payload = await this.fetchJsonWithRetry(GEOCODING_URL, {
      name: cleaned,
      count: String(Math.min(Math.max(limit, 1), 10)),
      language: 'en',
      format: 'json',
    });

    const results: GeoLocation[] = [];
    for (const item of payload.results || []) {
      const name = item?.name;
      const lat = asFloat(item?.latitude);
      const lon = asFloat(item?.longitude);
      if (!name || lat === null || lon === null) continue;
      const parts = [name, item?.admin1, item?.country].filter(Boolean);
      results.push({
        name: String(name),
        admin1: item?.admin1 ?? null,
        country: item?.country ?? null,
        latitude: lat,
        longitude: lon,
        timezone: item?.timezone ?? null,
        display_name: parts.join(', '),
      });
    }

    this.geocodeCache.set(cacheKey, { ts: now, results });
    return results;
  }

  async fetchWeatherByCoordinates(location: GeoLocation): Promise<WeatherData> {
    const cacheKey = `${location.latitude.toFixed(3)},${location.longitude.toFixed(3)}`;
    const now = Date.now();
    const cached = this.weatherCache.get(cacheKey);

    if (cached && now - cached.ts < CACHE_TTL_MS) {
      return {
        ...cached.data,
        location,
        data_status: 'cached',
        is_stale: false,
        stale_reason: null,
      };
    }

    const params = {
      latitude: location.latitude.toFixed(4),
      longitude: location.longitude.toFixed(4),
      current:
        'temperature_2m,relative_humidity_2m,dew_point_2m,precipitation,cloud_cover,surface_pressure,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m,weather_code,is_day',
      hourly:
        'temperature_2m,relative_humidity_2m,dew_point_2m,visibility,precipitation,cloud_cover,surface_pressure,wind_speed_10m,wind_direction_10m,wind_gusts_10m,weather_code',
      forecast_days: '2',
      timezone: 'auto',
    };

    try {
      const raw = await this.fetchJsonWithRetry(FORECAST_URL, params);
      const normalized = this.normalizeForecastResponse(raw, location);
      this.weatherCache.set(cacheKey, { ts: now, data: normalized });
      return normalized;
    } catch (err) {
      if (cached) {
        const msg = err instanceof Error ? err.message : 'Upstream refresh failed';
        return {
          ...cached.data,
          location,
          data_status: 'cached',
          is_stale: true,
          stale_reason: `Live Open-Meteo refresh failed (${msg}). Serving last cached observation.`,
        };
      }
      throw err;
    }
  }

  async fetchWeatherByLocationName(locationName: string): Promise<WeatherData> {
    const matches = await this.searchLocations(locationName, 1);
    if (!matches.length) {
      throw new WeatherServiceError(
        `Location '${locationName.trim()}' could not be resolved via Open-Meteo Geocoding.`,
        404
      );
    }
    return this.fetchWeatherByCoordinates(matches[0]);
  }

  private normalizeForecastResponse(raw: Record<string, any>, location: GeoLocation): WeatherData {
    const current = raw.current || {};
    const hourly = raw.hourly || {};
    const times: string[] = Array.isArray(hourly.time) ? hourly.time : [];

    const currentTime = current.time;
    let hourIdx = -1;
    if (typeof currentTime === 'string' && times.length > 0) {
      const prefix = currentTime.slice(0, 13);
      const found = times.findIndex((t) => String(t).startsWith(prefix));
      hourIdx = found >= 0 ? found : 0;
    } else if (times.length > 0) {
      hourIdx = 0;
    }

    const hourlyAt = (field: string, idx: number): number | null => {
      const arr = hourly[field];
      if (!Array.isArray(arr) || idx < 0 || idx >= arr.length) return null;
      return asFloat(arr[idx]);
    };

    const tempC = asFloat(current.temperature_2m);
    const humidityPct = asFloat(current.relative_humidity_2m);
    const dewPointC = asFloat(current.dew_point_2m);
    const windSpeedKmh = asFloat(current.wind_speed_10m);
    const windDirDeg = asFloat(current.wind_direction_10m);
    const windGustsKmh = asFloat(current.wind_gusts_10m);
    const precipMm = asFloat(current.precipitation);
    const cloudCoverPct = asFloat(current.cloud_cover);
    const pressureHpa = asFloat(current.surface_pressure) ?? asFloat(current.pressure_msl);
    const weatherCode = asInt(current.weather_code);
    const isDayRaw = asInt(current.is_day);
    const isDay = isDayRaw !== null ? isDayRaw === 1 : null;
    const visibilityMeters = hourlyAt('visibility', hourIdx);

    const dewSpreadC =
      tempC !== null && dewPointC !== null ? Number((tempC - dewPointC).toFixed(1)) : null;

    const missingParameters: string[] = [];
    if (visibilityMeters === null) missingParameters.push('visibility');
    if (humidityPct === null) missingParameters.push('relative_humidity');
    if (tempC === null) missingParameters.push('temperature');
    if (dewPointC === null) missingParameters.push('dew_point');
    if (windSpeedKmh === null) missingParameters.push('wind_speed');
    if (precipMm === null) missingParameters.push('precipitation');
    if (cloudCoverPct === null) missingParameters.push('cloud_cover');
    if (pressureHpa === null) missingParameters.push('pressure');

    const startIdx = Math.max(0, hourIdx);
    const hourlyTrend: HourlyWeatherPoint[] = [];
    for (let idx = startIdx; idx < Math.min(startIdx + 24, times.length); idx++) {
      const codeArr = hourly.weather_code;
      const hCode = Array.isArray(codeArr) && idx < codeArr.length ? asInt(codeArr[idx]) : null;
      hourlyTrend.push({
        time: String(times[idx]),
        temperature_c: hourlyAt('temperature_2m', idx),
        relative_humidity_pct: hourlyAt('relative_humidity_2m', idx),
        dew_point_c: hourlyAt('dew_point_2m', idx),
        visibility_meters: hourlyAt('visibility', idx),
        wind_speed_kmh: hourlyAt('wind_speed_10m', idx),
        wind_direction_deg: hourlyAt('wind_direction_10m', idx),
        wind_gusts_kmh: hourlyAt('wind_gusts_10m', idx),
        precipitation_mm: hourlyAt('precipitation', idx),
        cloud_cover_pct: hourlyAt('cloud_cover', idx),
        pressure_hpa: hourlyAt('surface_pressure', idx),
        weather_code: hCode,
        condition_label: decodeWmoCode(hCode),
      });
    }

    const nowUtc = new Date();
    const expiresUtc = new Date(nowUtc.getTime() + CACHE_TTL_MS);

    return {
      location: {
        ...location,
        timezone: raw.timezone || location.timezone || null,
      },
      observed_at: String(currentTime || nowUtc.toISOString()),
      fetched_at: nowUtc.toISOString(),
      source: 'Open-Meteo',
      data_status: 'current',
      is_stale: false,
      stale_reason: null,
      cache_expires_at: expiresUtc.toISOString(),
      temperature_c: tempC,
      relative_humidity_pct: humidityPct,
      dew_point_c: dewPointC,
      dew_point_spread_c: dewSpreadC,
      visibility_meters: visibilityMeters,
      wind_speed_kmh: windSpeedKmh,
      wind_direction_deg: windDirDeg,
      wind_direction_cardinal: degreesToCardinal(windDirDeg),
      wind_gusts_kmh: windGustsKmh,
      precipitation_mm: precipMm,
      cloud_cover_pct: cloudCoverPct,
      pressure_hpa: pressureHpa,
      weather_code: weatherCode,
      condition_label: decodeWmoCode(weatherCode),
      is_day: isDay,
      missing_parameters: missingParameters,
      hourly_trend: hourlyTrend,
    };
  }
}

export const weatherService = new OpenMeteoWeatherService();
