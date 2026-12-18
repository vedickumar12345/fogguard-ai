import type {
  AnalyticsSummary,
  AssessmentResponse,
  AssistantChatResponse,
  CommunityReport,
  FogIntensity,
  FogRiskResult,
  GeoLocation,
  MapMarkerItem,
  RoadCondition,
  RoadPhotoAnalysisResponse,
  RouteAnalysisResponse,
  SafetyAlert,
  SystemHealthResponse,
  VisibilityCategory,
  WeatherData,
} from '../types/fogguard';

function resolveApiBaseUrl(): string {
  const configured = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
  if (!configured || configured === 'MY_BACKEND_URL') {
    return '';
  }

  if (typeof window !== 'undefined') {
    const pageHost = window.location.hostname;
    const isPageLocal = pageHost === 'localhost' || pageHost === '127.0.0.1';
    const pointsToLocal =
      /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(configured);

    // Do not assume localhost is reachable when the frontend is opened from a deployed origin
    if (!isPageLocal && pointsToLocal) {
      return '';
    }
  }

  return configured;
}

const API_BASE = resolveApiBaseUrl();

function apiUrl(path: string): string {
  return `${API_BASE}${path}`;
}

async function fetchWithRetry(input: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(input, init);
  if (res.status === 429) {
    await new Promise((r) => setTimeout(r, 900));
    return fetch(input, init);
  }
  return res;
}

async function handleResponse<T>(res: Response): Promise<T> {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message =
      typeof body?.message === 'string'
        ? body.message
        : typeof body?.detail === 'string'
          ? body.detail
          : res.status === 429
            ? 'Server is temporarily busy (rate limit). Please wait a few seconds and try again.'
            : `Request failed with HTTP ${res.status}`;
    throw new Error(message);
  }
  return body as T;
}

export async function fetchSystemHealth(): Promise<SystemHealthResponse> {
  const res = await fetch(apiUrl('/api/health'));
  return handleResponse<SystemHealthResponse>(res);
}

export async function searchLocationsApi(query: string): Promise<GeoLocation[]> {
  if (query.trim().length < 2) return [];
  const res = await fetch(apiUrl(`/api/geocode?q=${encodeURIComponent(query.trim())}`));
  const data = await handleResponse<{ results: GeoLocation[] }>(res);
  return data.results ?? [];
}

export async function fetchWeatherByCity(location: string): Promise<WeatherData> {
  const res = await fetch(apiUrl(`/api/weather?location=${encodeURIComponent(location)}`));
  return handleResponse<WeatherData>(res);
}

export async function fetchWeatherByCoordinates(
  latitude: number,
  longitude: number,
  label?: string
): Promise<WeatherData> {
  const qs = new URLSearchParams({
    latitude: String(latitude),
    longitude: String(longitude),
  });
  if (label) qs.set('label', label);
  const res = await fetch(apiUrl(`/api/weather/coordinates?${qs.toString()}`));
  return handleResponse<WeatherData>(res);
}

export async function fetchFogRisk(location: string): Promise<{
  weather: WeatherData;
  risk: FogRiskResult;
}> {
  const res = await fetch(apiUrl(`/api/risk?location=${encodeURIComponent(location)}`));
  return handleResponse<{ weather: WeatherData; risk: FogRiskResult }>(res);
}

export async function fetchFullAssessment(params: {
  location?: string;
  latitude?: number;
  longitude?: number;
  label?: string;
}): Promise<AssessmentResponse> {
  const res = await fetch(apiUrl('/api/assessment'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  return handleResponse<AssessmentResponse>(res);
}

export async function fetchCommunityReports(filters?: {
  location?: string;
  intensity?: string;
}): Promise<{ reports: CommunityReport[]; total: number; storageMode: string }> {
  const qs = new URLSearchParams();
  if (filters?.location) qs.set('location', filters.location);
  if (filters?.intensity && filters.intensity !== 'All') {
    qs.set('intensity', filters.intensity);
  }
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const res = await fetch(apiUrl(`/api/reports${suffix}`));
  return handleResponse<{ reports: CommunityReport[]; total: number; storageMode: string }>(res);
}

export async function submitCommunityReport(payload: {
  location: string;
  latitude?: number | null;
  longitude?: number | null;
  fogIntensity: FogIntensity;
  visibilityCategory: VisibilityCategory;
  roadConditions: RoadCondition;
  description?: string;
}): Promise<{ report: CommunityReport; duplicateDetected: boolean; warning?: string | null }> {
  const res = await fetch(apiUrl('/api/reports'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return handleResponse<{
    report: CommunityReport;
    duplicateDetected: boolean;
    warning?: string | null;
  }>(res);
}

export async function confirmCommunityReport(
  reportId: string
): Promise<{ report: CommunityReport }> {
  const res = await fetch(apiUrl(`/api/reports/${encodeURIComponent(reportId)}/confirm`), {
    method: 'POST',
  });
  return handleResponse<{ report: CommunityReport }>(res);
}

export async function fetchSafetyAlerts(
  severity?: string
): Promise<{ alerts: SafetyAlert[]; total: number }> {
  const qs = severity && severity !== 'ALL' ? `?severity=${encodeURIComponent(severity)}` : '';
  const res = await fetch(apiUrl(`/api/alerts${qs}`));
  return handleResponse<{ alerts: SafetyAlert[]; total: number }>(res);
}

export async function fetchAnalytics(): Promise<AnalyticsSummary> {
  const res = await fetch(apiUrl('/api/analytics'));
  return handleResponse<AnalyticsSummary>(res);
}

export async function fetchMapMarkers(): Promise<{ markers: MapMarkerItem[]; total: number }> {
  const res = await fetch(apiUrl('/api/map/reports'));
  return handleResponse<{ markers: MapMarkerItem[]; total: number }>(res);
}

export async function sendAssistantMessage(payload: {
  message: string;
  location?: string;
  provider?: 'auto' | 'gemini' | 'bedrock' | 'deterministic';
}): Promise<AssistantChatResponse> {
  const res = await fetchWithRetry(apiUrl('/api/assistant/chat'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return handleResponse<AssistantChatResponse>(res);
}

export async function analyzeRouteCorridor(payload: {
  origin: string;
  destination: string;
  departureOffsetHours?: number;
}): Promise<RouteAnalysisResponse> {
  const res = await fetchWithRetry(apiUrl('/api/route/analyze'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return handleResponse<RouteAnalysisResponse>(res);
}

export async function analyzeRoadPhotoApi(payload: {
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  imageBase64: string;
}): Promise<RoadPhotoAnalysisResponse> {
  const res = await fetchWithRetry(apiUrl('/api/vision/analyze'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return handleResponse<RoadPhotoAnalysisResponse>(res);
}
