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
  source: 'Open-Meteo' | 'wttr.in';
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

const KNOWN_INDIAN_CITIES: GeoLocation[] = [
  { name: 'Deoghar', admin1: 'Jharkhand', country: 'India', latitude: 24.4829, longitude: 86.6976, timezone: 'Asia/Kolkata', display_name: 'Deoghar, Jharkhand, India' },
  { name: 'Bhagalpur', admin1: 'Bihar', country: 'India', latitude: 25.2425, longitude: 86.9842, timezone: 'Asia/Kolkata', display_name: 'Bhagalpur, Bihar, India' },
  { name: 'Patna', admin1: 'Bihar', country: 'India', latitude: 25.5941, longitude: 85.1376, timezone: 'Asia/Kolkata', display_name: 'Patna, Bihar, India' },
  { name: 'New Delhi', admin1: 'Delhi', country: 'India', latitude: 28.6139, longitude: 77.209, timezone: 'Asia/Kolkata', display_name: 'New Delhi, Delhi, India' },
  { name: 'Delhi', admin1: 'Delhi', country: 'India', latitude: 28.6519, longitude: 77.2315, timezone: 'Asia/Kolkata', display_name: 'Delhi, India' },
  { name: 'Lucknow', admin1: 'Uttar Pradesh', country: 'India', latitude: 26.8467, longitude: 80.9462, timezone: 'Asia/Kolkata', display_name: 'Lucknow, Uttar Pradesh, India' },
  { name: 'Agra', admin1: 'Uttar Pradesh', country: 'India', latitude: 27.1767, longitude: 78.0081, timezone: 'Asia/Kolkata', display_name: 'Agra, Uttar Pradesh, India' },
  { name: 'Varanasi', admin1: 'Uttar Pradesh', country: 'India', latitude: 25.3176, longitude: 82.9739, timezone: 'Asia/Kolkata', display_name: 'Varanasi, Uttar Pradesh, India' },
  { name: 'Kanpur', admin1: 'Uttar Pradesh', country: 'India', latitude: 26.4499, longitude: 80.3319, timezone: 'Asia/Kolkata', display_name: 'Kanpur, Uttar Pradesh, India' },
  { name: 'Prayagraj', admin1: 'Uttar Pradesh', country: 'India', latitude: 25.4358, longitude: 81.8463, timezone: 'Asia/Kolkata', display_name: 'Prayagraj, Uttar Pradesh, India' },
  { name: 'Gorakhpur', admin1: 'Uttar Pradesh', country: 'India', latitude: 26.7606, longitude: 83.3732, timezone: 'Asia/Kolkata', display_name: 'Gorakhpur, Uttar Pradesh, India' },
  { name: 'Noida', admin1: 'Uttar Pradesh', country: 'India', latitude: 28.5355, longitude: 77.391, timezone: 'Asia/Kolkata', display_name: 'Noida, Uttar Pradesh, India' },
  { name: 'Gurugram', admin1: 'Haryana', country: 'India', latitude: 28.4595, longitude: 77.0266, timezone: 'Asia/Kolkata', display_name: 'Gurugram, Haryana, India' },
  { name: 'Ghaziabad', admin1: 'Uttar Pradesh', country: 'India', latitude: 28.6692, longitude: 77.4538, timezone: 'Asia/Kolkata', display_name: 'Ghaziabad, Uttar Pradesh, India' },
  { name: 'Faridabad', admin1: 'Haryana', country: 'India', latitude: 28.4089, longitude: 77.3178, timezone: 'Asia/Kolkata', display_name: 'Faridabad, Haryana, India' },
  { name: 'Meerut', admin1: 'Uttar Pradesh', country: 'India', latitude: 28.9845, longitude: 77.7064, timezone: 'Asia/Kolkata', display_name: 'Meerut, Uttar Pradesh, India' },
  { name: 'Mathura', admin1: 'Uttar Pradesh', country: 'India', latitude: 27.4924, longitude: 77.6737, timezone: 'Asia/Kolkata', display_name: 'Mathura, Uttar Pradesh, India' },
  { name: 'Aligarh', admin1: 'Uttar Pradesh', country: 'India', latitude: 27.8974, longitude: 78.088, timezone: 'Asia/Kolkata', display_name: 'Aligarh, Uttar Pradesh, India' },
  { name: 'Ranchi', admin1: 'Jharkhand', country: 'India', latitude: 23.3441, longitude: 85.3096, timezone: 'Asia/Kolkata', display_name: 'Ranchi, Jharkhand, India' },
  { name: 'Dhanbad', admin1: 'Jharkhand', country: 'India', latitude: 23.7957, longitude: 86.4304, timezone: 'Asia/Kolkata', display_name: 'Dhanbad, Jharkhand, India' },
  { name: 'Jamshedpur', admin1: 'Jharkhand', country: 'India', latitude: 22.8046, longitude: 86.2029, timezone: 'Asia/Kolkata', display_name: 'Jamshedpur, Jharkhand, India' },
  { name: 'Bokaro', admin1: 'Jharkhand', country: 'India', latitude: 23.6693, longitude: 86.1511, timezone: 'Asia/Kolkata', display_name: 'Bokaro, Jharkhand, India' },
  { name: 'Gaya', admin1: 'Bihar', country: 'India', latitude: 24.7914, longitude: 85.0002, timezone: 'Asia/Kolkata', display_name: 'Gaya, Bihar, India' },
  { name: 'Muzaffarpur', admin1: 'Bihar', country: 'India', latitude: 26.1209, longitude: 85.3647, timezone: 'Asia/Kolkata', display_name: 'Muzaffarpur, Bihar, India' },
  { name: 'Darbhanga', admin1: 'Bihar', country: 'India', latitude: 26.1542, longitude: 85.8918, timezone: 'Asia/Kolkata', display_name: 'Darbhanga, Bihar, India' },
  { name: 'Purnia', admin1: 'Bihar', country: 'India', latitude: 25.7771, longitude: 87.4753, timezone: 'Asia/Kolkata', display_name: 'Purnia, Bihar, India' },
  { name: 'Katihar', admin1: 'Bihar', country: 'India', latitude: 25.5546, longitude: 87.568, timezone: 'Asia/Kolkata', display_name: 'Katihar, Bihar, India' },
  { name: 'Begusarai', admin1: 'Bihar', country: 'India', latitude: 25.4182, longitude: 86.1272, timezone: 'Asia/Kolkata', display_name: 'Begusarai, Bihar, India' },
  { name: 'Munger', admin1: 'Bihar', country: 'India', latitude: 25.3748, longitude: 86.4735, timezone: 'Asia/Kolkata', display_name: 'Munger, Bihar, India' },
  { name: 'Jaipur', admin1: 'Rajasthan', country: 'India', latitude: 26.9124, longitude: 75.7873, timezone: 'Asia/Kolkata', display_name: 'Jaipur, Rajasthan, India' },
  { name: 'Chandigarh', admin1: 'Chandigarh', country: 'India', latitude: 30.7333, longitude: 76.7794, timezone: 'Asia/Kolkata', display_name: 'Chandigarh, India' },
  { name: 'Amritsar', admin1: 'Punjab', country: 'India', latitude: 31.634, longitude: 74.8723, timezone: 'Asia/Kolkata', display_name: 'Amritsar, Punjab, India' },
  { name: 'Ludhiana', admin1: 'Punjab', country: 'India', latitude: 30.901, longitude: 75.8573, timezone: 'Asia/Kolkata', display_name: 'Ludhiana, Punjab, India' },
  { name: 'Dehradun', admin1: 'Uttarakhand', country: 'India', latitude: 30.3165, longitude: 78.0322, timezone: 'Asia/Kolkata', display_name: 'Dehradun, Uttarakhand, India' },
  { name: 'Haridwar', admin1: 'Uttarakhand', country: 'India', latitude: 29.9457, longitude: 78.1642, timezone: 'Asia/Kolkata', display_name: 'Haridwar, Uttarakhand, India' },
  { name: 'Shimla', admin1: 'Himachal Pradesh', country: 'India', latitude: 31.1048, longitude: 77.1734, timezone: 'Asia/Kolkata', display_name: 'Shimla, Himachal Pradesh, India' },
  { name: 'Kolkata', admin1: 'West Bengal', country: 'India', latitude: 22.5726, longitude: 88.3639, timezone: 'Asia/Kolkata', display_name: 'Kolkata, West Bengal, India' },
  { name: 'Asansol', admin1: 'West Bengal', country: 'India', latitude: 23.6739, longitude: 86.9524, timezone: 'Asia/Kolkata', display_name: 'Asansol, West Bengal, India' },
  { name: 'Durgapur', admin1: 'West Bengal', country: 'India', latitude: 23.5204, longitude: 87.3119, timezone: 'Asia/Kolkata', display_name: 'Durgapur, West Bengal, India' },
  { name: 'Siliguri', admin1: 'West Bengal', country: 'India', latitude: 26.7271, longitude: 88.3953, timezone: 'Asia/Kolkata', display_name: 'Siliguri, West Bengal, India' },
  { name: 'Guwahati', admin1: 'Assam', country: 'India', latitude: 26.1445, longitude: 91.7362, timezone: 'Asia/Kolkata', display_name: 'Guwahati, Assam, India' },
  { name: 'Bhopal', admin1: 'Madhya Pradesh', country: 'India', latitude: 23.2599, longitude: 77.4126, timezone: 'Asia/Kolkata', display_name: 'Bhopal, Madhya Pradesh, India' },
  { name: 'Indore', admin1: 'Madhya Pradesh', country: 'India', latitude: 22.7196, longitude: 75.8577, timezone: 'Asia/Kolkata', display_name: 'Indore, Madhya Pradesh, India' },
  { name: 'Gwalior', admin1: 'Madhya Pradesh', country: 'India', latitude: 26.2183, longitude: 78.1828, timezone: 'Asia/Kolkata', display_name: 'Gwalior, Madhya Pradesh, India' },
  { name: 'Jhansi', admin1: 'Uttar Pradesh', country: 'India', latitude: 25.4484, longitude: 78.5685, timezone: 'Asia/Kolkata', display_name: 'Jhansi, Uttar Pradesh, India' },
  { name: 'Mumbai', admin1: 'Maharashtra', country: 'India', latitude: 19.076, longitude: 72.8777, timezone: 'Asia/Kolkata', display_name: 'Mumbai, Maharashtra, India' },
  { name: 'Bengaluru', admin1: 'Karnataka', country: 'India', latitude: 12.9716, longitude: 77.5946, timezone: 'Asia/Kolkata', display_name: 'Bengaluru, Karnataka, India' },
  { name: 'Hyderabad', admin1: 'Telangana', country: 'India', latitude: 17.385, longitude: 78.4867, timezone: 'Asia/Kolkata', display_name: 'Hyderabad, Telangana, India' },
  { name: 'Pune', admin1: 'Maharashtra', country: 'India', latitude: 18.5204, longitude: 73.8567, timezone: 'Asia/Kolkata', display_name: 'Pune, Maharashtra, India' },
];

function computeDewPointC(tempC: number | null, rhPct: number | null): number | null {
  if (tempC === null || rhPct === null || rhPct <= 0) return null;
  const a = 17.625;
  const b = 243.04;
  const alpha = Math.log(Math.min(100, Math.max(1, rhPct)) / 100) + (a * tempC) / (b + tempC);
  return Number(((b * alpha) / (a - alpha)).toFixed(1));
}

function mapWttrCodeToWmo(code: number | null): number | null {
  if (code === null) return null;
  if (code === 113) return 0;
  if (code === 116) return 2;
  if (code === 119 || code === 122) return 3;
  if (code === 143 || code === 248) return 45;
  if (code === 260) return 48;
  if (code === 263 || code === 266 || code === 293) return 51;
  if (code === 296 || code === 299 || code === 302) return 61;
  if (code === 305 || code === 308) return 65;
  if (code === 179 || code === 323 || code === 326) return 71;
  if (code === 329 || code === 332 || code === 335 || code === 338) return 73;
  if (code >= 386) return 95;
  return 2;
}

class OpenMeteoWeatherService {
  private weatherCache = new Map<string, { ts: number; data: WeatherData }>();
  private geocodeCache = new Map<string, { ts: number; results: GeoLocation[] }>();
  private openMeteoCooldownUntil = 0;

  private matchKnownCities(query: string, limit: number): GeoLocation[] {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const exact = KNOWN_INDIAN_CITIES.filter((c) => c.name.toLowerCase() === q);
    if (exact.length > 0) return exact.slice(0, limit);
    return KNOWN_INDIAN_CITIES.filter(
      (c) => c.name.toLowerCase().startsWith(q) || c.display_name.toLowerCase().includes(q)
    ).slice(0, limit);
  }

  private async fetchJsonWithRetry(url: string, params: Record<string, string>): Promise<Record<string, any>> {
    if (Date.now() < this.openMeteoCooldownUntil) {
      throw new WeatherServiceError('Open-Meteo rate limit cooldown active (HTTP 429).', 429);
    }

    const qs = new URLSearchParams(params);
    const fullUrl = `${url}?${qs.toString()}`;
    const attempts = MAX_RETRIES + 1;
    let lastErr: unknown = null;

    for (let i = 0; i < attempts; i++) {
      try {
        const res = await fetch(fullUrl, {
          headers: { Accept: 'application/json', 'User-Agent': 'FogGuardAI/2.1' },
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        if (res.status === 429) {
          this.openMeteoCooldownUntil = Date.now() + 90_000;
          throw new WeatherServiceError('Open-Meteo rate limited (HTTP 429).', 429);
        }
        if (res.status >= 500) {
          throw new WeatherServiceError(`Open-Meteo upstream error (HTTP ${res.status})`, 502);
        }
        if (res.status >= 400) {
          throw new WeatherServiceError(`Open-Meteo rejected request (HTTP ${res.status})`, res.status);
        }
        return (await res.json()) as Record<string, any>;
      } catch (err) {
        lastErr = err;
        if (err instanceof WeatherServiceError && (err.statusCode === 429 || err.statusCode < 500)) {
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

  private async fetchGeocodingNominatim(query: string, limit: number): Promise<GeoLocation[]> {
    const qs = new URLSearchParams({
      q: query,
      format: 'json',
      addressdetails: '1',
      limit: String(Math.min(Math.max(limit, 1), 10)),
    });
    const res = await fetch(`https://nominatim.openstreetmap.org/search?${qs.toString()}`, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'FogGuardAI/2.1 (winter-road-safety)',
      },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) return [];
    const items = (await res.json()) as Array<Record<string, any>>;
    const results: GeoLocation[] = [];
    for (const item of items || []) {
      const lat = asFloat(item?.lat);
      const lon = asFloat(item?.lon);
      if (lat === null || lon === null) continue;
      const addr = (item?.address || {}) as Record<string, any>;
      const name = String(
        addr.city || addr.town || addr.village || addr.county || item?.name || query
      );
      const admin1 = addr.state ? String(addr.state) : null;
      const country = addr.country ? String(addr.country) : null;
      const displayName = [name, admin1, country].filter(Boolean).join(', ');
      results.push({
        name,
        admin1,
        country,
        latitude: lat,
        longitude: lon,
        timezone: null,
        display_name: displayName || String(item?.display_name || name),
      });
    }
    return results;
  }

  private async fetchWeatherFromWttr(location: GeoLocation): Promise<WeatherData> {
    const url = `https://wttr.in/${location.latitude.toFixed(3)},${location.longitude.toFixed(3)}?format=j1`;
    const res = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': 'FogGuardAI/2.1' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) {
      throw new WeatherServiceError(`Secondary weather provider unavailable (HTTP ${res.status}).`, 502);
    }

    const raw = (await res.json()) as Record<string, any>;
    const current = Array.isArray(raw.current_condition) ? raw.current_condition[0] : {};
    const tempC = asFloat(current?.temp_C);
    const humidityPct = asFloat(current?.humidity);
    const dewPointC = computeDewPointC(tempC, humidityPct);
    const dewSpreadC =
      tempC !== null && dewPointC !== null ? Number((tempC - dewPointC).toFixed(1)) : null;
    const visKm = asFloat(current?.visibility);
    const visibilityMeters = visKm !== null ? Math.round(visKm * 1000) : null;
    const windSpeedKmh = asFloat(current?.windspeedKmph);
    const windDirDeg = asFloat(current?.winddirDegree);
    const precipMm = asFloat(current?.precipMM);
    const cloudCoverPct = asFloat(current?.cloudcover);
    const pressureHpa = asFloat(current?.pressure);
    const wmoCode = mapWttrCodeToWmo(asInt(current?.weatherCode));
    const desc =
      Array.isArray(current?.weatherDesc) && current.weatherDesc[0]?.value
        ? String(current.weatherDesc[0].value).trim()
        : decodeWmoCode(wmoCode);

    const nowUtc = new Date();
    const days = Array.isArray(raw.weather) ? raw.weather : [];
    const anchorPoints: Array<{ epochMs: number; pt: HourlyWeatherPoint }> = [];

    for (const day of days) {
      const dateStr = String(day?.date || '');
      const hourlyArr = Array.isArray(day?.hourly) ? day.hourly : [];
      if (!dateStr) continue;
      for (const h of hourlyArr) {
        const hh = Math.floor((asInt(h?.time) ?? 0) / 100);
        const iso = `${dateStr}T${String(hh).padStart(2, '0')}:00`;
        const hTemp = asFloat(h?.tempC);
        const hRh = asFloat(h?.humidity);
        const hDew = asFloat(h?.DewPointC) ?? computeDewPointC(hTemp, hRh);
        const hVisKm = asFloat(h?.visibility);
        const hCode = mapWttrCodeToWmo(asInt(h?.weatherCode));
        const hDesc =
          Array.isArray(h?.weatherDesc) && h.weatherDesc[0]?.value
            ? String(h.weatherDesc[0].value).trim()
            : decodeWmoCode(hCode);

        anchorPoints.push({
          epochMs: Date.parse(`${iso}:00Z`),
          pt: {
            time: iso,
            temperature_c: hTemp,
            relative_humidity_pct: hRh,
            dew_point_c: hDew,
            visibility_meters: hVisKm !== null ? Math.round(hVisKm * 1000) : null,
            wind_speed_kmh: asFloat(h?.windspeedKmph),
            wind_direction_deg: asFloat(h?.winddirDegree),
            wind_gusts_kmh: asFloat(h?.WindGustKmph),
            precipitation_mm: asFloat(h?.precipMM),
            cloud_cover_pct: asFloat(h?.cloudcover),
            pressure_hpa: asFloat(h?.pressure),
            weather_code: hCode,
            condition_label: hDesc,
          },
        });
      }
    }

    // Build 24 hourly forecast entries starting from the current hour
    const hourlyTrend: HourlyWeatherPoint[] = [];
    for (let offset = 0; offset < 24; offset++) {
      const slotDate = new Date(nowUtc.getTime() + offset * 3600_000);
      const slotIso = slotDate.toISOString().slice(0, 13) + ':00';
      const slotMs = slotDate.getTime();
      let best = anchorPoints[0]?.pt;
      let bestDiff = Number.POSITIVE_INFINITY;
      for (const a of anchorPoints) {
        if (!Number.isFinite(a.epochMs)) continue;
        const diff = Math.abs(a.epochMs - slotMs);
        if (diff < bestDiff) {
          bestDiff = diff;
          best = a.pt;
        }
      }
      if (best) {
        hourlyTrend.push({ ...best, time: slotIso });
      }
    }

    const missingParameters: string[] = [];
    if (visibilityMeters === null) missingParameters.push('visibility');
    if (humidityPct === null) missingParameters.push('relative_humidity');
    if (tempC === null) missingParameters.push('temperature');
    if (dewPointC === null) missingParameters.push('dew_point');
    if (windSpeedKmh === null) missingParameters.push('wind_speed');
    if (precipMm === null) missingParameters.push('precipitation');
    if (cloudCoverPct === null) missingParameters.push('cloud_cover');
    if (pressureHpa === null) missingParameters.push('pressure');

    const expiresUtc = new Date(nowUtc.getTime() + CACHE_TTL_MS);

    return {
      location,
      observed_at: nowUtc.toISOString().slice(0, 16),
      fetched_at: nowUtc.toISOString(),
      source: 'wttr.in',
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
      wind_gusts_kmh: asFloat(current?.windspeedKmph),
      precipitation_mm: precipMm,
      cloud_cover_pct: cloudCoverPct,
      pressure_hpa: pressureHpa,
      weather_code: wmoCode,
      condition_label: desc,
      is_day: null,
      missing_parameters: missingParameters,
      hourly_trend: hourlyTrend,
    };
  }

  async searchLocations(query: string, limit = 6): Promise<GeoLocation[]> {
    const cleaned = query.trim();
    if (cleaned.length < 2) return [];

    const cacheKey = `${cleaned.toLowerCase()}::${limit}`;
    const now = Date.now();
    const cached = this.geocodeCache.get(cacheKey);
    if (cached && now - cached.ts < CACHE_TTL_MS * 6) {
      return cached.results;
    }

    try {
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
    } catch {
      // Fallback 1: Built-in Indian winter highway cities (zero latency, no rate limit)
      const known = this.matchKnownCities(cleaned, limit);
      if (known.length > 0) {
        this.geocodeCache.set(cacheKey, { ts: now, results: known });
        return known;
      }
      // Fallback 2: OpenStreetMap Nominatim for any city worldwide
      const nom = await this.fetchGeocodingNominatim(cleaned, limit).catch(() => []);
      if (nom.length > 0) {
        this.geocodeCache.set(cacheKey, { ts: now, results: nom });
      }
      return nom;
    }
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
    } catch (openMeteoErr) {
      // Secondary live weather fallback (handles Open-Meteo HTTP 429 on shared cloud IPs)
      try {
        const wttrData = await this.fetchWeatherFromWttr(location);
        this.weatherCache.set(cacheKey, { ts: now, data: wttrData });
        return wttrData;
      } catch {
        if (cached) {
          const msg = openMeteoErr instanceof Error ? openMeteoErr.message : 'Upstream refresh failed';
          return {
            ...cached.data,
            location,
            data_status: 'cached',
            is_stale: true,
            stale_reason: `Live weather refresh failed (${msg}). Serving last cached observation.`,
          };
        }
        throw openMeteoErr;
      }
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
