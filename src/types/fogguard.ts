export type RiskLevel = 'LOW' | 'MODERATE' | 'HIGH' | 'CRITICAL' | 'INDETERMINATE';
export type ConfidenceLevel = 'LOW' | 'MEDIUM' | 'HIGH';

export type FogIntensity =
  | 'Light Fog'
  | 'Moderate Fog'
  | 'Dense Fog'
  | 'Extremely Dense Fog';

export type VisibilityCategory =
  | 'Above 1 km'
  | '500 m – 1 km'
  | '200 m – 500 m'
  | 'Below 200 m'
  | 'Unknown';

export type RoadCondition =
  | 'Clear'
  | 'Wet / Damp'
  | 'Slippery / Frost'
  | 'Poor Lane Visibility'
  | 'Heavy Slow Traffic'
  | 'Unknown';

export type VerificationStatus =
  | 'Community Report'
  | 'Pending Verification'
  | 'Community Confirmed';

export type AlertCategory =
  | 'High Fog Risk'
  | 'Critical Fog Risk'
  | 'Low Visibility'
  | 'Severe Weather'
  | 'Community Safety Warning';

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

export interface ParameterContribution {
  parameter: string;
  measured_value: string;
  points: number;
  max_points: number;
  weight_pct: number;
  impact: 'LOW' | 'MODERATE' | 'HIGH' | 'CRITICAL';
  explanation: string;
}

export interface FogRiskResult {
  risk_score: number | null;
  risk_category: RiskLevel;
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

export interface SafetyRecommendation {
  id: string;
  priority: 'ESSENTIAL' | 'ADVISORY' | 'PRECAUTION';
  title: string;
  detail: string;
}

export interface HourlyRiskSlot {
  time: string;
  risk_score: number | null;
  risk_category: RiskLevel;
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
    risk_category: RiskLevel;
    visibility_meters: number | null;
  } | null;
  peak_risk_window: {
    time: string;
    risk_score: number;
    risk_category: RiskLevel;
    visibility_meters: number | null;
  } | null;
  summary: string;
}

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
  peak_risk_category: RiskLevel;
  avg_risk_score: number | null;
  worst_checkpoint_index: number;
}

export interface AssessmentResponse {
  location: GeoLocation;
  weather: WeatherData;
  risk: FogRiskResult;
  recommendations: SafetyRecommendation[];
  departure_planner?: DeparturePlannerResult;
  vehicle_guidance?: VehicleGuidanceSummary;
  agent_trace?: AgentTraceStep[];
  data_timestamp: string;
  data_status: 'current' | 'cached';
  disclaimer: string;
}

export interface RouteCheckpoint {
  index: number;
  role: 'origin' | 'checkpoint' | 'destination';
  location: string;
  latitude: number;
  longitude: number;
  distance_km?: number;
  eta_minutes?: number;
  eta_time?: string;
  risk_score: number | null;
  risk_category: RiskLevel;
  visibility_meters: number | null;
  temperature_c: number | null;
  humidity_pct: number | null;
  condition_label: string;
  explanation: string;
}

export interface RouteAnalysisResponse {
  origin: GeoLocation;
  destination: GeoLocation;
  geometry_source?: 'osrm-highway' | 'straight-line-fallback';
  geometry_note?: string;
  distance_km?: number;
  duration_min?: number;
  route_polyline?: Array<[number, number]>;
  departure_offset_hours?: number;
  departure_time?: string;
  departure_comparison?: DepartureOffsetOption[];
  checkpoints: RouteCheckpoint[];
  overall_risk_score: number | null;
  overall_risk_category: RiskLevel;
  worst_checkpoint: string | null;
  briefing: string;
  briefing_provider: string;
  agent_trace?: AgentTraceStep[];
  analyzed_at: string;
  disclaimer: string;
}

export interface RoadPhotoAnalysisResponse {
  fogIntensity: FogIntensity;
  visibilityCategory: VisibilityCategory;
  roadConditions: RoadCondition;
  hazards: string[];
  summary: string;
  confidence: ConfidenceLevel;
  provider: string;
  photoStoredInS3?: boolean;
  photoKey?: string | null;
  analyzedAt: string;
}

export interface SafetyAlert {
  id: string;
  category: AlertCategory;
  severity: 'MODERATE' | 'HIGH' | 'CRITICAL';
  location: string;
  latitude: number | null;
  longitude: number | null;
  timestamp: string;
  riskScore: number | null;
  explanation: string;
  precautions: string[];
  dedupeKey: string;
  active: boolean;
}

export interface CommunityReport {
  id: string;
  location: string;
  normalizedLocation: string;
  latitude: number | null;
  longitude: number | null;
  fogIntensity: FogIntensity;
  visibilityCategory: VisibilityCategory;
  roadConditions: RoadCondition;
  description: string;
  timestamp: string;
  verificationStatus: VerificationStatus;
  confirmations: number;
  confidenceScore: number;
  isDuplicate: boolean;
  isSuspicious: boolean;
  flagReason?: string | null;
}

export interface MapMarkerItem {
  id: string;
  type: 'weather-assessment' | 'community-report';
  location: string;
  latitude: number;
  longitude: number;
  riskLevel: RiskLevel;
  riskScore: number | null;
  visibilityMeters: number | null;
  temperatureC: number | null;
  humidityPct: number | null;
  fogIntensity?: FogIntensity;
  visibilityCategory?: VisibilityCategory;
  roadConditions?: RoadCondition;
  verificationStatus?: VerificationStatus;
  explanation: string;
  timestamp: string;
  isStale?: boolean;
}

export interface AnalyticsSummary {
  totalObservations: number;
  totalCommunityReports: number;
  totalAlerts: number;
  activeAlertsCount: number;
  reportsByIntensity: Array<{ intensity: FogIntensity; count: number }>;
  riskDistribution: Array<{ level: RiskLevel; count: number }>;
  highRiskLocations: Array<{
    location: string;
    riskScore: number;
    riskLevel: RiskLevel;
    visibilityMeters: number | null;
    observedAt: string;
  }>;
  reportingTrends: Array<{ date: string; reports: number; alerts: number }>;
  recentObservations: Array<{
    id: string;
    location: string;
    temperatureC: number | null;
    humidityPct: number | null;
    visibilityMeters: number | null;
    riskScore: number | null;
    riskLevel: RiskLevel;
    observedAt: string;
  }>;
  recentAlerts: SafetyAlert[];
  storageMode: string;
}

export interface AssistantChatResponse {
  reply: string;
  language: 'en' | 'hi';
  provider: string;
  providerLabel: string;
  isFallbackProvider: boolean;
  locationsAnalyzed: string[];
  assessments: Array<{
    location: string;
    weather: WeatherData | null;
    risk: FogRiskResult | null;
  }>;
  routeSummary?: {
    origin: string;
    destination: string;
    distanceKm: number;
    durationMin: number;
    geometrySource: 'osrm-highway' | 'straight-line-fallback';
  } | null;
  unavailableDataNotices: string[];
  recommendations: SafetyRecommendation[];
  agent_trace?: AgentTraceStep[];
  timestamp: string;
}

export type AssistantProviderChoice = 'auto' | 'gemini' | 'bedrock' | 'deterministic';

export interface SystemHealthResponse {
  status: string;
  service: string;
  version: string;
  environment: string;
  timestamp: string;
  integrations: {
    weather: { provider: string; status: string; note: string };
    risk_engine: { provider: string; status: string; note: string };
    notifications: { provider: string; status?: string; note: string };
    gemini?: { provider: string; status: string; note: string };
    aws_bedrock?: { provider: string; status: string; note: string };
    aws_dynamodb?: { provider: string; status: string; note: string };
    aws_s3?: { provider: string; status: string; note: string };
    aws_sns?: { provider: string; status: string; note: string };
  };
}
