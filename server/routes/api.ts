import crypto from 'crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import {
  analyzeRoadPhoto,
  generateGroundedAssistantReply,
  generateRouteCorridorBriefing,
  getBedrockModelId,
  getGeminiModelId,
  isBedrockConfigured,
  isGeminiConfigured,
  runBedrockAgenticReply,
  type AiProviderChoice,
  type GroundedAssessmentItem,
} from '../services/aiService.ts';
import {
  getS3BucketName,
  getSnsTopicArn,
  isS3Configured,
  isSnsConfigured,
  uploadRoadPhotoToS3,
} from '../services/awsIntegrations.ts';
import { buildDeparturePlanner } from '../services/departurePlanner.ts';
import {
  generateSafetyRecommendations,
  type SafetyRecommendation,
} from '../services/recommendationService.ts';
import { calculateFogRisk, RISK_DISCLAIMER } from '../services/riskEngine.ts';
import {
  buildDepartureComparison,
  evaluateRiskAtHourOffset,
  fetchHighwayRouteGeometry,
  type AgentTraceStep,
} from '../services/routeService.ts';
import {
  ALLOWED_INTENSITIES,
  ALLOWED_ROADS,
  ALLOWED_VISIBILITIES,
  normalizeLocationKey,
  sanitizeText,
  storageService,
  type StoredReport,
} from '../services/storageService.ts';
import { calculateVehicleGuidance } from '../services/vehicleSafety.ts';
import {
  weatherService,
  WeatherServiceError,
  type GeoLocation,
} from '../services/weatherService.ts';

const RATE_WINDOW_MS = Math.max(10, Number(process.env.RATE_LIMIT_WINDOW || 60)) * 1000;
const RATE_MAX_REQ = Math.max(10, Number(process.env.RATE_LIMIT_MAX_REQUESTS || 300));
const ipHits = new Map<string, number[]>();

const ASSISTANT_CACHE_TTL_MS = 2 * 60 * 1000;
const assistantCache = new Map<string, { expiresAt: number; payload: Record<string, unknown> }>();

function rateLimiterMiddleware(req: Request, res: Response, next: NextFunction): void {
  if (req.path === '/health') {
    next();
    return;
  }

  const forwarded = req.headers['x-forwarded-for'];
  const ip =
    (typeof forwarded === 'string' ? forwarded.split(',')[0].trim() : null) ||
    req.ip ||
    'unknown';
  const now = Date.now();
  const cutoff = now - RATE_WINDOW_MS;
  const recent = (ipHits.get(ip) || []).filter((ts) => ts >= cutoff);

  if (recent.length >= RATE_MAX_REQ) {
    const oldest = recent[0];
    const retryAfter = Math.max(1, Math.ceil((oldest + RATE_WINDOW_MS - now) / 1000));
    res.setHeader('Retry-After', String(retryAfter));
    res.status(429).json({
      error: 'RATE_LIMIT_EXCEEDED',
      message: `Too many requests. Please retry after ${retryAfter} seconds.`,
    });
    return;
  }

  recent.push(now);
  ipHits.set(ip, recent);
  if (ipHits.size > 500) {
    for (const [key, timestamps] of ipHits.entries()) {
      const alive = timestamps.filter((ts) => ts >= cutoff);
      if (alive.length === 0) ipHits.delete(key);
      else ipHits.set(key, alive);
    }
  }
  next();
}

function toPublicReport(report: StoredReport): Omit<StoredReport, 'confirmedByKeys'> {
  const { confirmedByKeys: _ignored, ...publicReport } = report;
  return publicReport;
}

function parseFiniteNumber(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const num = Number(val);
  return Number.isFinite(num) ? num : null;
}

export function createApiRouter(): express.Router {
  const router = express.Router();
  router.use(rateLimiterMiddleware);

  // Hydrate DynamoDB cache lazily on API access
  router.use(async (_req, _res, next) => {
    await storageService.ensureHydrated();
    next();
  });

  router.get('/health', (_req, res) => {
    const storageStatus = storageService.getStorageStatus();
    const geminiReady = isGeminiConfigured();
    const bedrockReady = isBedrockConfigured();

    res.json({
      status: 'ok',
      service: 'FogGuard AI Weather, Risk & Cloud API',
      version: '2.1.0',
      environment: process.env.NODE_ENV || 'development',
      timestamp: new Date().toISOString(),
      integrations: {
        weather: {
          provider: 'Open-Meteo',
          status: 'active',
          note: 'Live geocoding and meteorological data via Open-Meteo API.',
        },
        risk_engine: {
          provider: 'Deterministic Scoring Engine',
          status: 'active',
          note: 'Weighted meteorological risk calculation (0-100), independent of LLMs.',
        },
        notifications: {
          provider: isSnsConfigured() ? 'amazon-sns' : 'in-app-only',
          status: isSnsConfigured() ? 'active' : 'in_app_only',
          note: isSnsConfigured()
            ? `Publishing HIGH/CRITICAL fog alerts to Amazon SNS topic (${getSnsTopicArn()}).`
            : 'Alerts are displayed in-app. Set AWS_SNS_TOPIC_ARN and AWS credentials to enable SMS/email delivery via Amazon SNS.',
        },
        gemini: {
          provider: `Google Gemini (${getGeminiModelId()})`,
          status: geminiReady ? 'configured' : 'requires_secret',
          note: geminiReady
            ? 'Server-side @google/genai fallback ready via GEMINI_API_KEY.'
            : 'Set GEMINI_API_KEY in Settings > Secrets to enable Gemini fallback.',
        },
        aws_bedrock: {
          provider: `AWS Bedrock Tool-Calling Agent (${getBedrockModelId()})`,
          status: bedrockReady ? 'configured' : 'requires_credentials',
          note: bedrockReady
            ? `AWS Bedrock Converse API + toolConfig configured in ${storageStatus.region}.`
            : 'Set AWS_REGION, AWS_ACCESS_KEY_ID, and AWS_SECRET_ACCESS_KEY to enable Bedrock.',
        },
        aws_dynamodb: {
          provider:
            storageStatus.mode === 'aws-dynamodb'
              ? `Amazon DynamoDB (${storageStatus.table})`
              : 'Local JSON Store (DynamoDB Ready)',
          status: storageStatus.mode === 'aws-dynamodb' ? 'active' : 'local_fallback',
          note:
            storageStatus.mode === 'aws-dynamodb'
              ? `Persisting reports, alerts, and observations to DynamoDB table ${storageStatus.table}.`
              : storageStatus.configured && storageStatus.lastError
                ? `DynamoDB fallback active (${storageStatus.lastError}).`
                : 'Set AWS_DYNAMODB_TABLE and AWS credentials for DynamoDB persistence.',
        },
        aws_s3: {
          provider: isS3Configured()
            ? `Amazon S3 (${getS3BucketName()})`
            : 'Amazon S3 (Optional)',
          status: isS3Configured() ? 'active' : 'requires_config',
          note: isS3Configured()
            ? `Archiving analyzed road photos privately to S3 bucket ${getS3BucketName()}.`
            : 'Set AWS_S3_BUCKET and AWS credentials to archive uploaded road photos in S3.',
        },
        aws_sns: {
          provider: isSnsConfigured() ? 'Amazon SNS Alerts' : 'Amazon SNS (Optional)',
          status: isSnsConfigured() ? 'active' : 'requires_config',
          note: isSnsConfigured()
            ? `Publishing fog alerts to ${getSnsTopicArn()}.`
            : 'Set AWS_SNS_TOPIC_ARN and AWS credentials to deliver SMS/email alerts via SNS.',
        },
      },
    });
  });

  router.get('/geocode', async (req, res) => {
    const q = sanitizeText(String(req.query.q || ''), 80);
    const limit = Math.min(10, Math.max(1, Number(req.query.limit || 6) || 6));
    if (q.length < 2) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Search query must be at least 2 characters.' });
      return;
    }
    try {
      const results = await weatherService.searchLocations(q, limit);
      res.json({ query: q, results });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  router.get('/weather', async (req, res) => {
    const location = sanitizeText(String(req.query.location || ''), 120);
    if (location.length < 2) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Provide a valid location name.' });
      return;
    }
    try {
      const weather = await weatherService.fetchWeatherByLocationName(location);
      res.json(weather);
    } catch (err) {
      handleApiError(res, err);
    }
  });

  router.get('/weather/coordinates', async (req, res) => {
    const lat = parseFiniteNumber(req.query.latitude);
    const lon = parseFiniteNumber(req.query.longitude);
    const label = sanitizeText(String(req.query.label || ''), 120);

    if (lat === null || lon === null || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Provide valid latitude and longitude.' });
      return;
    }

    const geo: GeoLocation = {
      name: label || `${lat.toFixed(2)}, ${lon.toFixed(2)}`,
      latitude: lat,
      longitude: lon,
      display_name: label || `Coordinates (${lat.toFixed(3)}, ${lon.toFixed(3)})`,
    };
    try {
      const weather = await weatherService.fetchWeatherByCoordinates(geo);
      res.json(weather);
    } catch (err) {
      handleApiError(res, err);
    }
  });

  router.get('/risk', async (req, res) => {
    const location = sanitizeText(String(req.query.location || ''), 120);
    const label = sanitizeText(String(req.query.label || ''), 120);
    const lat = parseFiniteNumber(req.query.latitude);
    const lon = parseFiniteNumber(req.query.longitude);

    if (!location && (lat === null || lon === null)) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: "Provide either 'location' or both 'latitude' and 'longitude'.",
      });
      return;
    }

    try {
      let weather;
      if (lat !== null && lon !== null) {
        if (lat < -90 || lat > 90 || lon < -180 || lon > 180) {
          res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Coordinates out of range.' });
          return;
        }
        weather = await weatherService.fetchWeatherByCoordinates({
          name: label || location || `${lat.toFixed(2)}, ${lon.toFixed(2)}`,
          latitude: lat,
          longitude: lon,
          display_name: label || location || `Coordinates (${lat.toFixed(3)}, ${lon.toFixed(3)})`,
        });
      } else {
        weather = await weatherService.fetchWeatherByLocationName(location);
      }

      const risk = calculateFogRisk(weather);
      res.json({ weather, risk });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  router.post('/assessment', async (req, res) => {
    const body = req.body || {};
    const location = sanitizeText(typeof body.location === 'string' ? body.location : '', 120);
    const label = sanitizeText(typeof body.label === 'string' ? body.label : '', 120);
    const lat = parseFiniteNumber(body.latitude);
    const lon = parseFiniteNumber(body.longitude);

    if (!location && (lat === null || lon === null)) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: "Provide either a city 'location' or both 'latitude' and 'longitude'.",
      });
      return;
    }

    try {
      const trace: AgentTraceStep[] = [];
      let weather;
      const tGeoStart = Date.now();
      if (lat !== null && lon !== null) {
        if (lat < -90 || lat > 90 || lon < -180 || lon > 180) {
          res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Coordinates out of range.' });
          return;
        }
        trace.push({
          id: 'geo',
          agent: 'Geocoding Agent',
          role: 'Coordinate lock',
          status: 'completed',
          duration_ms: Date.now() - tGeoStart,
          summary: `Locked GPS coordinates (${lat.toFixed(3)}, ${lon.toFixed(3)}).`,
        });
        const tWxStart = Date.now();
        weather = await weatherService.fetchWeatherByCoordinates({
          name: label || location || `${lat.toFixed(2)}, ${lon.toFixed(2)}`,
          latitude: lat,
          longitude: lon,
          display_name: label || location || `Current Location (${lat.toFixed(3)}, ${lon.toFixed(3)})`,
        });
        trace.push({
          id: 'weather',
          agent: 'Weather Agent',
          role: 'Open-Meteo telemetry',
          status: weather.is_stale ? 'fallback' : 'completed',
          duration_ms: Date.now() - tWxStart,
          summary: `Fetched ${weather.data_status} reading (${weather.hourly_trend.length}h forecast) for ${weather.location.name}.`,
        });
      } else {
        const matches = await weatherService.searchLocations(location, 1);
        if (!matches.length) {
          throw new WeatherServiceError(
            `Location '${location.trim()}' could not be resolved via Open-Meteo Geocoding.`,
            404
          );
        }
        trace.push({
          id: 'geo',
          agent: 'Geocoding Agent',
          role: 'City resolution',
          status: 'completed',
          duration_ms: Date.now() - tGeoStart,
          summary: `Resolved "${location}" → ${matches[0].display_name}.`,
        });
        const tWxStart = Date.now();
        weather = await weatherService.fetchWeatherByCoordinates(matches[0]);
        trace.push({
          id: 'weather',
          agent: 'Weather Agent',
          role: 'Open-Meteo telemetry',
          status: weather.is_stale ? 'fallback' : 'completed',
          duration_ms: Date.now() - tWxStart,
          summary: `Fetched ${weather.data_status} reading (${weather.hourly_trend.length}h forecast) for ${weather.location.name}.`,
        });
      }

      const tRiskStart = Date.now();
      const risk = calculateFogRisk(weather);
      trace.push({
        id: 'risk',
        agent: 'Risk Engine Agent',
        role: 'Deterministic scoring',
        status: 'completed',
        duration_ms: Date.now() - tRiskStart,
        summary: `Scored ${risk.risk_score ?? 'INDETERMINATE'}/100 (${risk.risk_category}) across ${risk.contributing_factors.length} weighted parameters.`,
      });

      const tPlanStart = Date.now();
      const departurePlanner = buildDeparturePlanner(weather);
      trace.push({
        id: 'departure',
        agent: 'Departure Planner Agent',
        role: '12h window ranking',
        status: 'completed',
        duration_ms: Date.now() - tPlanStart,
        summary: departurePlanner.best_window
          ? `Best departure slot scored ${departurePlanner.best_window.risk_score}/100 (${departurePlanner.best_window.risk_category}).`
          : 'Insufficient hourly data to rank departure windows.',
      });

      const tVehStart = Date.now();
      const vehicleGuidance = calculateVehicleGuidance(weather);
      trace.push({
        id: 'vehicle',
        agent: 'Vehicle Safety Agent',
        role: 'Stopping distance physics',
        status: 'completed',
        duration_ms: Date.now() - tVehStart,
        summary: `Computed safe speed caps for ${vehicleGuidance.vehicles.length} vehicle classes (${vehicleGuidance.surface_condition} surface).`,
      });

      const tRecStart = Date.now();
      const recommendations = generateSafetyRecommendations(weather, risk);
      await storageService.recordObservation(weather, risk);
      await storageService.evaluateAndAddAlerts(
        weather,
        risk,
        recommendations.map((r) => r.title)
      );
      const storageMode = storageService.getStorageStatus().mode;
      trace.push({
        id: 'advisory',
        agent: 'Advisory & Alert Agent',
        role: storageMode === 'aws-dynamodb' ? 'Rule synthesis & DynamoDB' : 'Rule synthesis & storage',
        status: 'completed',
        duration_ms: Date.now() - tRecStart,
        summary: `Generated ${recommendations.length} precautions & updated threshold alert log (${storageMode === 'aws-dynamodb' ? 'Amazon DynamoDB' : 'local store'}).`,
      });

      res.json({
        location: weather.location,
        weather,
        risk,
        recommendations,
        departure_planner: departurePlanner,
        vehicle_guidance: vehicleGuidance,
        agent_trace: trace,
        data_timestamp: weather.observed_at,
        data_status: weather.data_status,
        disclaimer: RISK_DISCLAIMER,
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  router.get('/reports', (req, res) => {
    const locFilter = normalizeLocationKey(String(req.query.location || ''));
    const intensity = sanitizeText(String(req.query.intensity || 'All'), 40);

    const filtered = storageService.reports.filter((r) => {
      if (locFilter && !r.normalizedLocation.includes(locFilter)) return false;
      if (intensity && intensity !== 'All' && r.fogIntensity !== intensity) return false;
      return true;
    });

    res.json({
      reports: filtered.map(toPublicReport),
      total: filtered.length,
      storageMode: storageService.getStorageStatus().mode,
    });
  });

  router.post('/reports', async (req, res) => {
    const body = req.body || {};
    const cleanLoc = sanitizeText(typeof body.location === 'string' ? body.location : '', 120);
    const fogIntensity = String(body.fogIntensity || '');
    const visibilityCategory = String(body.visibilityCategory || '');
    const roadConditions = String(body.roadConditions || 'Unknown');
    const description = sanitizeText(typeof body.description === 'string' ? body.description : '', 400);

    if (cleanLoc.length < 2) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Location must be at least 2 characters.' });
      return;
    }
    if (!ALLOWED_INTENSITIES.includes(fogIntensity as any)) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid fog intensity value.' });
      return;
    }
    if (!ALLOWED_VISIBILITIES.includes(visibilityCategory as any)) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid visibility category.' });
      return;
    }
    if (!ALLOWED_ROADS.includes(roadConditions as any)) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid road condition value.' });
      return;
    }

    let lat = parseFiniteNumber(body.latitude);
    let lon = parseFiniteNumber(body.longitude);
    if (lat !== null && (lat < -90 || lat > 90)) lat = null;
    if (lon !== null && (lon < -180 || lon > 180)) lon = null;

    let refWeather = null;
    try {
      if (lat === null || lon === null) {
        const matches = await weatherService.searchLocations(cleanLoc, 1);
        if (matches.length > 0) {
          lat = matches[0].latitude;
          lon = matches[0].longitude;
          refWeather = await weatherService.fetchWeatherByCoordinates(matches[0]);
        }
      } else {
        refWeather = await weatherService.fetchWeatherByCoordinates({
          name: cleanLoc,
          latitude: lat,
          longitude: lon,
          display_name: cleanLoc,
        });
      }
    } catch {
      refWeather = null;
    }

    const normLoc = normalizeLocationKey(cleanLoc);
    const nowUtc = new Date();
    const cutoff30m = nowUtc.getTime() - 30 * 60 * 1000;

    const recentSame = storageService.reports.filter((item) => {
      if (item.normalizedLocation !== normLoc) return false;
      const t = Date.parse(item.timestamp);
      return Number.isFinite(t) && t >= cutoff30m;
    });

    const isDuplicate = recentSame.some(
      (r) => r.fogIntensity === fogIntensity && r.visibilityCategory === visibilityCategory
    );

    let isSuspicious = false;
    let flagReason: string | null = null;

    if (fogIntensity === 'Extremely Dense Fog' && visibilityCategory === 'Above 1 km') {
      isSuspicious = true;
      flagReason = 'Flagged for review: "Extremely Dense Fog" conflicts with visibility above 1 km.';
    } else if (
      refWeather &&
      refWeather.visibility_meters !== null &&
      refWeather.relative_humidity_pct !== null &&
      (fogIntensity === 'Dense Fog' || fogIntensity === 'Extremely Dense Fog') &&
      refWeather.visibility_meters >= 10000 &&
      refWeather.relative_humidity_pct < 55
    ) {
      isSuspicious = true;
      flagReason =
        'Flagged for review: Reported dense fog conflicts with clear low-humidity Open-Meteo readings.';
    }

    let status: StoredReport['verificationStatus'] = 'Community Report';
    if (isSuspicious || isDuplicate) {
      status = 'Pending Verification';
    } else if (recentSame.length >= 2) {
      status = 'Community Confirmed';
    }

    let confidence = 52 + (lat !== null && lon !== null ? 8 : 0);
    if (recentSame.length > 0 && !isDuplicate) confidence += 14;
    if (isDuplicate) confidence -= 18;
    if (isSuspicious) confidence = Math.min(confidence, 24);

    const report: StoredReport = {
      id: `rep_${crypto.randomBytes(5).toString('hex')}`,
      location: cleanLoc,
      normalizedLocation: normLoc,
      latitude: lat,
      longitude: lon,
      fogIntensity,
      visibilityCategory,
      roadConditions,
      description,
      timestamp: nowUtc.toISOString(),
      verificationStatus: status,
      confirmations: 0,
      confidenceScore: Math.max(10, Math.min(85, confidence)),
      isDuplicate,
      isSuspicious,
      flagReason,
    };

    await storageService.addReport(report);

    const warning = isDuplicate
      ? 'A matching report for this location and intensity was submitted within the last 30 minutes.'
      : flagReason;

    res.status(201).json({
      report: toPublicReport(report),
      duplicateDetected: isDuplicate,
      warning,
    });
  });

  router.post('/reports/:reportId/confirm', async (req, res) => {
    const forwarded = req.headers['x-forwarded-for'];
    const clientIp =
      (typeof forwarded === 'string' ? forwarded.split(',')[0].trim() : null) ||
      req.ip ||
      'unknown';
    const userAgent = String(req.headers['user-agent'] || '').slice(0, 120);
    const clientKey = crypto
      .createHash('sha256')
      .update(`${clientIp}|${userAgent}`)
      .digest('hex')
      .slice(0, 32);

    const outcome = await storageService.confirmReport(req.params.reportId, clientKey);
    if (outcome.status === 'not_found') {
      res.status(404).json({ error: 'NOT_FOUND', message: 'Community report not found.' });
      return;
    }
    if (outcome.status === 'already_confirmed') {
      res.status(409).json({
        error: 'ALREADY_CONFIRMED',
        message: 'You have already confirmed this report from this device.',
        report: toPublicReport(outcome.report),
      });
      return;
    }
    res.json({ report: toPublicReport(outcome.report) });
  });

  router.get('/alerts', (req, res) => {
    const sev = sanitizeText(String(req.query.severity || 'ALL'), 20).toUpperCase();
    const alerts = storageService.alerts.filter((a) => sev === 'ALL' || a.severity === sev);
    res.json({ alerts, total: alerts.length });
  });

  router.get('/analytics', (_req, res) => {
    const intensityCounts: Record<string, number> = Object.fromEntries(
      ALLOWED_INTENSITIES.map((k) => [k, 0])
    );
    for (const r of storageService.reports) {
      if (r.fogIntensity in intensityCounts) {
        intensityCounts[r.fogIntensity] += 1;
      }
    }

    const riskCounts: Record<string, number> = {
      LOW: 0,
      MODERATE: 0,
      HIGH: 0,
      CRITICAL: 0,
      INDETERMINATE: 0,
    };
    for (const o of storageService.observations) {
      if (o.riskLevel in riskCounts) {
        riskCounts[o.riskLevel] += 1;
      }
    }

    const latestByLoc = new Map<string, (typeof storageService.observations)[number]>();
    for (const o of storageService.observations) {
      if (o.normalizedLocation && !latestByLoc.has(o.normalizedLocation)) {
        latestByLoc.set(o.normalizedLocation, o);
      }
    }

    const highRiskLocations = Array.from(latestByLoc.values())
      .filter((o) => (o.riskLevel === 'HIGH' || o.riskLevel === 'CRITICAL') && o.riskScore !== null)
      .map((o) => ({
        location: o.location,
        riskScore: o.riskScore as number,
        riskLevel: o.riskLevel,
        visibilityMeters: o.visibilityMeters,
        observedAt: o.observedAt,
      }))
      .sort((a, b) => b.riskScore - a.riskScore)
      .slice(0, 10);

    const trends = new Map<string, { reports: number; alerts: number }>();
    for (const r of storageService.reports) {
      const day = String(r.timestamp || '').slice(0, 10);
      if (day) {
        const entry = trends.get(day) || { reports: 0, alerts: 0 };
        entry.reports += 1;
        trends.set(day, entry);
      }
    }
    for (const a of storageService.alerts) {
      const day = String(a.timestamp || '').slice(0, 10);
      if (day) {
        const entry = trends.get(day) || { reports: 0, alerts: 0 };
        entry.alerts += 1;
        trends.set(day, entry);
      }
    }

    const reportingTrends = Array.from(trends.keys())
      .sort()
      .slice(-14)
      .map((date) => ({ date, ...(trends.get(date) || { reports: 0, alerts: 0 }) }));

    res.json({
      totalObservations: storageService.observations.length,
      totalCommunityReports: storageService.reports.length,
      totalAlerts: storageService.alerts.length,
      activeAlertsCount: storageService.alerts.filter((a) => a.active).length,
      reportsByIntensity: Object.entries(intensityCounts).map(([intensity, count]) => ({
        intensity,
        count,
      })),
      riskDistribution: Object.entries(riskCounts).map(([level, count]) => ({ level, count })),
      highRiskLocations,
      reportingTrends,
      recentObservations: storageService.observations.slice(0, 15),
      recentAlerts: storageService.alerts.slice(0, 10),
      storageMode: storageService.getStorageStatus().mode,
    });
  });

  router.get('/map/reports', (_req, res) => {
    const markers: Array<Record<string, any>> = [];
    const seen = new Set<string>();

    for (const o of storageService.observations) {
      if (seen.has(o.normalizedLocation)) continue;
      seen.add(o.normalizedLocation);
      markers.push({
        id: o.id,
        type: 'weather-assessment',
        location: o.location,
        latitude: o.latitude,
        longitude: o.longitude,
        riskLevel: o.riskLevel,
        riskScore: o.riskScore,
        visibilityMeters: o.visibilityMeters,
        temperatureC: o.temperatureC,
        humidityPct: o.humidityPct,
        explanation: o.explanation,
        timestamp: o.observedAt,
        isStale: o.isStale,
      });
    }

    const intensityToRisk: Record<string, string> = {
      'Extremely Dense Fog': 'CRITICAL',
      'Dense Fog': 'HIGH',
      'Moderate Fog': 'MODERATE',
      'Light Fog': 'LOW',
    };

    for (const r of storageService.reports) {
      if (r.latitude === null || r.longitude === null) continue;
      markers.push({
        id: r.id,
        type: 'community-report',
        location: r.location,
        latitude: r.latitude,
        longitude: r.longitude,
        riskLevel: intensityToRisk[r.fogIntensity] || 'MODERATE',
        riskScore: null,
        visibilityMeters: null,
        temperatureC: null,
        humidityPct: null,
        fogIntensity: r.fogIntensity,
        visibilityCategory: r.visibilityCategory,
        roadConditions: r.roadConditions,
        verificationStatus: r.verificationStatus,
        explanation:
          r.description || `${r.fogIntensity} reported by community (${r.visibilityCategory}).`,
        timestamp: r.timestamp,
      });
    }

    res.json({ markers, total: markers.length });
  });

  router.post('/assistant/chat', async (req, res) => {
    const body = req.body || {};
    const message = sanitizeText(typeof body.message === 'string' ? body.message : '', 600);
    const defaultLocation = sanitizeText(
      typeof body.location === 'string' ? body.location : '',
      120
    );
    const rawProvider = String(body.provider || 'auto').toLowerCase();
    const provider: AiProviderChoice = (
      ['auto', 'gemini', 'bedrock', 'deterministic'].includes(rawProvider) ? rawProvider : 'auto'
    ) as AiProviderChoice;

    if (message.length < 2) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Please enter a question.' });
      return;
    }

    const hindiRegex =
      /[\u0900-\u097F]|\b(?:kya|kaise|kaisa|kaisi|kitna|kitni|kab|kahan|kaha|kyu|kyun|hai|hain|hoon|hun|tha|thi|hoga|hogi|skte|sakte|sakta|sakti|ja|jaa|jana|jaana|jaye|jaaye|jaun|aana|chalna|chlna|kal|aaj|abhi|raat|subah|shaam|kohra|kohre|dhund|dhundh|mausam|safar|yatra|surakshit|rasta|raasta|sadak|sarak|gaadi|gadi|thik|theek|accha|achha|kharab|jyada|zyada|kam|nahi|nhi|batao|bataiye|btao|milega|dikhao|chalaye|chala|mujhe|hum|main|mein|tak|se)\b/i;
    const isHindi = hindiRegex.test(message);

    // Primary Agentic Path: AWS Bedrock Converse tool-calling loop
    if ((provider === 'auto' || provider === 'bedrock') && isBedrockConfigured()) {
      try {
        const agentRun = await runBedrockAgenticReply({
          language: isHindi ? 'hi' : 'en',
          userMessage: message,
          defaultLocation: defaultLocation || undefined,
        });
        res.json({
          reply: agentRun.reply,
          language: isHindi ? 'hi' : 'en',
          provider: 'aws-bedrock-agent',
          providerLabel: `AWS Bedrock Agent (${agentRun.modelId})`,
          isFallbackProvider: false,
          locationsAnalyzed: agentRun.assessments.map((a) => a.location),
          assessments: agentRun.assessments,
          routeSummary: agentRun.routeSummary,
          unavailableDataNotices: agentRun.notices,
          recommendations: agentRun.recommendations,
          agent_trace: agentRun.agentTrace,
          timestamp: new Date().toISOString(),
        });
        return;
      } catch (bedrockAgentErr) {
        if (provider === 'bedrock') {
          const msg =
            bedrockAgentErr instanceof Error
              ? bedrockAgentErr.message
              : 'AWS Bedrock tool-calling agent failed.';
          res.status(502).json({ error: 'AI_PROVIDER_ERROR', message: msg });
          return;
        }
        // In 'auto' mode, gracefully fall through to grounded fallback pipeline below.
      }
    }

    const STOP_WORDS = new Set([
      'kya', 'mujhe', 'hume', 'humko', 'hum', 'main', 'mai', 'ko', 'aaj', 'kal', 'abhi', 'subah',
      'raat', 'shaam', 'bhai', 'yaar', 'sir', 'please', 'pls', 'kripaya', 'is', 'it', 'are',
      'safe', 'to', 'travel', 'drive', 'driving', 'go', 'going', 'should', 'would', 'could',
      'from', 'in', 'at', 'for', 'around', 'the', 'a', 'an', 'can', 'i', 'we', 'me', 'us', 'my',
      'our', 'today', 'tonight', 'now', 'right', 'tomorrow', 'weather', 'fog', 'risk', 'score',
      'visibility', 'road', 'highway', 'route', 'status', 'check', 'live', 'current', 'condition',
      'conditions', 'how', 'what', 'tell', 'tak', 'ja', 'jaa', 'jana', 'jaana', 'skte', 'sakte',
      'sakta', 'sakti', 'jaye', 'jaaye', 'jaun', 'chale', 'chal', 'safar', 'yatra', 'rasta',
      'raasta', 'sadak', 'sarak', 'par', 'me', 'mein', 'ke', 'ka', 'ki', 'hai', 'hain', 'ho',
      'hoga', 'hogi', 'kaisa', 'kaisi', 'kaise', 'kitna', 'kitni', 'surakshit', 'batao', 'bataiye',
      'btao', 'kohra', 'kohre', 'dhund', 'dhundh', 'mausam', 'thik', 'theek', 'accha', 'achha',
      'nhi', 'nahi', 'se',
      'क्या', 'आज', 'कल', 'अभी', 'सुबह', 'रात', 'शाम', 'से', 'तक', 'जा', 'जाना', 'सकते', 'सकता',
      'है', 'हैं', 'में', 'का', 'की', 'के', 'कोहरे', 'कोहरा', 'मौसम', 'यात्रा', 'सफर', 'सुरक्षित',
      'कितना', 'कैसा', 'बताओ', 'बताइए', 'रास्ता', 'सड़क', 'को', 'और',
    ]);

    const KNOWN_CITIES = [
      'new delhi', 'delhi', 'deoghar', 'patna', 'bhagalpur', 'lucknow', 'agra', 'varanasi',
      'ranchi', 'dhanbad', 'jamshedpur', 'bokaro', 'gaya', 'muzaffarpur', 'darbhanga', 'purnia',
      'katihar', 'begusarai', 'munger', 'chapra', 'kanpur', 'prayagraj', 'allahabad', 'gorakhpur',
      'noida', 'gurugram', 'gurgaon', 'ghaziabad', 'faridabad', 'meerut', 'jaipur', 'chandigarh',
      'amritsar', 'ludhiana', 'dehradun', 'haridwar', 'shimla', 'kolkata', 'asansol', 'durgapur',
      'siliguri', 'guwahati', 'bhopal', 'indore', 'gwalior', 'jhansi', 'mathura', 'aligarh',
    ];

    const cleanPlaceTokens = (raw: string, takeFromEnd: boolean): string => {
      const cleaned = raw.replace(/[?!.,;:()]/g, ' ').trim();
      const tokens = cleaned.split(/\s+/).filter(Boolean);
      if (takeFromEnd) {
        const picked: string[] = [];
        for (let i = tokens.length - 1; i >= 0; i--) {
          const low = tokens[i].toLowerCase();
          if (STOP_WORDS.has(low)) {
            if (picked.length > 0) break;
            continue;
          }
          picked.unshift(tokens[i]);
          if (picked.length >= 2) break;
        }
        return picked.join(' ').trim();
      } else {
        const picked: string[] = [];
        for (let i = 0; i < tokens.length; i++) {
          const low = tokens[i].toLowerCase();
          if (STOP_WORDS.has(low)) {
            if (picked.length > 0) break;
            continue;
          }
          picked.push(tokens[i]);
          if (picked.length >= 2) break;
        }
        return picked.join(' ').trim();
      }
    };

    const routeMatch = message.match(
      /\bfrom\s+([A-Za-z][A-Za-z\s.-]{1,35}?)\s+to\s+([A-Za-z][A-Za-z\s.-]{1,35}?)(?:\s+(?:today|tonight|now|tomorrow|abhi|aaj|kal|ja|safe)\b|[?!.,]|$)/i
    );
    const naturalRouteMatch = message.match(
      /(.+?)\s+(?:to|se|से|->|→)\s+(.+)/i
    );
    const singleMatch = message.match(
      /\b(?:in|at|for|around)\s+([A-Za-z][A-Za-z\s.-]{1,35}?)(?:\s+(?:today|tonight|now|tomorrow|weather|fog|risk|abhi|aaj)\b|[?!.,]|$)/i
    );
    const hinglishSingleMatch = message.match(
      /([^\s?!.,]+(?:\s+[^\s?!.,]+)?)\s+(?:me|mein|ka|ki|ke|में|का|की|के)\s+(?:kohra|kohre|dhund|mausam|fog|risk|weather|temperature|visibility|कोहरा|कोहरे|धुंध|मौसम)/i
    );

    let locations: string[] = [];
    let isRoute = false;
    if (routeMatch) {
      locations = [cleanPlaceTokens(routeMatch[1], true), cleanPlaceTokens(routeMatch[2], false)].filter(Boolean);
      isRoute = locations.length === 2;
    } else if (naturalRouteMatch) {
      const origin = cleanPlaceTokens(naturalRouteMatch[1], true);
      const dest = cleanPlaceTokens(naturalRouteMatch[2], false);
      if (
        origin.length >= 2 &&
        dest.length >= 2 &&
        origin.toLowerCase() !== dest.toLowerCase() &&
        !['travel', 'drive', 'go', 'safe', 'ok'].includes(dest.toLowerCase())
      ) {
        locations = [origin, dest];
        isRoute = true;
      }
    }

    if (locations.length === 0) {
      if (
        singleMatch &&
        !['dense fog', 'fog', 'extremely low visibility', 'low visibility'].includes(
          singleMatch[1].trim().toLowerCase()
        )
      ) {
        locations = [singleMatch[1].trim()];
      } else if (hinglishSingleMatch) {
        const city = cleanPlaceTokens(hinglishSingleMatch[1], true);
        if (city.length >= 2) {
          locations = [city];
        }
      } else {
        const lowerMsg = message.toLowerCase();
        const foundCities: string[] = [];
        for (const city of KNOWN_CITIES) {
          const re = new RegExp(`\\b${city.replace(/\s+/g, '\\s+')}\\b`, 'i');
          if (re.test(lowerMsg) && !foundCities.some((c) => c.includes(city) || city.includes(c))) {
            foundCities.push(city);
            if (foundCities.length >= 2) break;
          }
        }
        if (foundCities.length === 2) {
          locations = foundCities;
          isRoute = true;
        } else if (foundCities.length === 1) {
          locations = foundCities;
        } else if (defaultLocation) {
          locations = [defaultLocation];
        }
      }
    }

    const assessments: GroundedAssessmentItem[] = [];
    const notices: string[] = [];
    let recs: SafetyRecommendation[] = [];
    const resolvedGeos: GeoLocation[] = [];

    for (const loc of locations.slice(0, 2)) {
      try {
        const weather = await weatherService.fetchWeatherByLocationName(loc);
        const risk = calculateFogRisk(weather);
        const locRecs = generateSafetyRecommendations(weather, risk);
        await storageService.recordObservation(weather, risk);
        if (!recs.length) recs = locRecs;
        resolvedGeos.push(weather.location);
        assessments.push({
          location: weather.location.display_name,
          weather,
          risk,
        });
      } catch (err) {
        const msg = err instanceof WeatherServiceError ? err.message : 'Weather fetch failed';
        notices.push(`Could not fetch live weather for '${loc}': ${msg}`);
        assessments.push({ location: loc, weather: null, risk: null });
      }
    }

    let routeSummary: {
      origin: string;
      destination: string;
      distanceKm: number;
      durationMin: number;
      geometrySource: 'osrm-highway' | 'straight-line-fallback';
    } | null = null;
    const llmNotices: string[] = [];

    if (isRoute && resolvedGeos.length === 2) {
      try {
        const geom = await fetchHighwayRouteGeometry(resolvedGeos[0], resolvedGeos[1]);
        const hrs = Math.floor(geom.duration_min / 60);
        const mins = geom.duration_min % 60;
        const etaLabel = hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`;
        routeSummary = {
          origin: resolvedGeos[0].name,
          destination: resolvedGeos[1].name,
          distanceKm: Math.round(geom.distance_km),
          durationMin: geom.duration_min,
          geometrySource: geom.source,
        };
        llmNotices.push(
          isHindi
            ? `अनुमानित हाईवे दूरी: ~${routeSummary.distanceKm} km (${etaLabel})।`
            : `Estimated highway distance: ~${routeSummary.distanceKm} km (${etaLabel} ETA).`
        );
      } catch {
        // Fall through to mid-route notice below.
      }
      notices.push(
        isHindi
          ? 'हाईवे के बीच के रास्ते की लाइव दृश्यता इस चैट में शामिल नहीं है। 5 arrival-hour चेकपॉइंट्स के लिए Live Map खोलें।'
          : 'Mid-route highway visibility is not included in this chat reply. Open Live Map for 5-point arrival-hour fog checkpoints.'
      );
    } else if (isRoute) {
      notices.push(
        isHindi
          ? 'हाईवे के बीच के रास्ते की लाइव दृश्यता उपलब्ध नहीं है। यह जानकारी केवल शुरुआती और अंतिम शहर के लाइव Open-Meteo डेटा पर आधारित है।'
          : 'Live mid-route highway visibility is unavailable. Guidance is based strictly on endpoint Open-Meteo conditions.'
      );
    }

    const cacheKey = `${provider}|${isHindi ? 'hi' : 'en'}|${defaultLocation.toLowerCase()}|${message.toLowerCase()}`;
    const cachedHit = assistantCache.get(cacheKey);
    if (cachedHit && cachedHit.expiresAt > Date.now()) {
      res.json({
        ...cachedHit.payload,
        timestamp: new Date().toISOString(),
      });
      return;
    }

    try {
      const result = await generateGroundedAssistantReply({
        provider,
        language: isHindi ? 'hi' : 'en',
        userMessage: message,
        assessments,
        notices: [...llmNotices, ...notices],
        recommendations: recs,
      });

      const finalNotices = result.fallbackNotice
        ? [...notices, result.fallbackNotice]
        : notices;

      const payload = {
        reply: result.reply,
        language: result.language,
        provider: result.provider,
        providerLabel: result.providerLabel,
        isFallbackProvider: result.isFallbackProvider,
        locationsAnalyzed: assessments.map((a) => a.location),
        assessments,
        routeSummary,
        unavailableDataNotices: finalNotices,
        recommendations: recs,
        timestamp: new Date().toISOString(),
      };

      if (assistantCache.size > 100) {
        const oldestKey = assistantCache.keys().next().value;
        if (oldestKey) assistantCache.delete(oldestKey);
      }
      assistantCache.set(cacheKey, {
        expiresAt: Date.now() + ASSISTANT_CACHE_TTL_MS,
        payload,
      });

      res.json(payload);
    } catch (err) {
      const messageText =
        err instanceof Error ? err.message : 'AI provider could not process the request.';
      res.status(502).json({
        error: 'AI_PROVIDER_ERROR',
        message: messageText,
      });
    }
  });

  router.post('/route/analyze', async (req, res) => {
    const body = req.body || {};
    const originQuery = sanitizeText(typeof body.origin === 'string' ? body.origin : '', 120);
    const destQuery = sanitizeText(typeof body.destination === 'string' ? body.destination : '', 120);
    const rawOffset = parseFiniteNumber(body.departureOffsetHours);
    const departureOffsetHours = Math.max(0, Math.min(10, Math.round(rawOffset ?? 0)));

    if (originQuery.length < 2 || destQuery.length < 2) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: 'Provide both origin and destination cities (at least 2 characters each).',
      });
      return;
    }

    try {
      const trace: AgentTraceStep[] = [];
      const tGeoStart = Date.now();
      const [originMatches, destMatches] = await Promise.all([
        weatherService.searchLocations(originQuery, 1),
        weatherService.searchLocations(destQuery, 1),
      ]);

      if (!originMatches.length) {
        res.status(404).json({
          error: 'LOCATION_NOT_FOUND',
          message: `Origin '${originQuery}' could not be resolved via Open-Meteo Geocoding.`,
        });
        return;
      }
      if (!destMatches.length) {
        res.status(404).json({
          error: 'LOCATION_NOT_FOUND',
          message: `Destination '${destQuery}' could not be resolved via Open-Meteo Geocoding.`,
        });
        return;
      }

      const start = originMatches[0];
      const end = destMatches[0];
      trace.push({
        id: 'route-geo',
        agent: 'Geocoding Agent',
        role: 'Endpoint resolution',
        status: 'completed',
        duration_ms: Date.now() - tGeoStart,
        summary: `Resolved ${start.name} → ${end.name}.`,
      });

      const tRouteStart = Date.now();
      const geometry = await fetchHighwayRouteGeometry(start, end);
      trace.push({
        id: 'route-geom',
        agent: 'Highway Routing Agent',
        role: geometry.source === 'osrm-highway' ? 'OSRM road polyline' : 'Corridor fallback',
        status: geometry.source === 'osrm-highway' ? 'completed' : 'fallback',
        duration_ms: Date.now() - tRouteStart,
        summary:
          geometry.source === 'osrm-highway'
            ? `Mapped ${geometry.distance_km} km highway (${geometry.duration_min} min ETA, ${geometry.polyline.length} road nodes).`
            : `Fallback corridor estimated at ${geometry.distance_km} km (~${geometry.duration_min} min).`,
      });

      const tWxStart = Date.now();
      const weatherList = await Promise.all(
        geometry.checkpoints.map((geo) => weatherService.fetchWeatherByCoordinates(geo))
      );
      trace.push({
        id: 'route-wx',
        agent: 'ETA Weather Agent',
        role: '5-point hourly matrix',
        status: 'completed',
        duration_ms: Date.now() - tWxStart,
        summary: `Pulled 24h Open-Meteo forecasts for 5 highway checkpoints.`,
      });

      const tRiskStart = Date.now();
      const baseTimeMs = Date.parse(weatherList[0]?.observed_at || new Date().toISOString());
      const departureTimeIso = Number.isFinite(baseTimeMs)
        ? new Date(baseTimeMs + departureOffsetHours * 3600_000).toISOString()
        : new Date().toISOString();

      const checkpoints = weatherList.map((w, idx) => {
        const etaMin = geometry.checkpoint_eta_minutes[idx] ?? 0;
        const arrivalOffsetHrs = departureOffsetHours + etaMin / 60;
        const evaluated = evaluateRiskAtHourOffset(w, arrivalOffsetHrs);
        const etaIso = Number.isFinite(baseTimeMs)
          ? new Date(baseTimeMs + (departureOffsetHours * 60 + etaMin) * 60_000).toISOString()
          : evaluated.pointTime;

        return {
          index: idx,
          role:
            idx === 0
              ? 'origin'
              : idx === weatherList.length - 1
                ? 'destination'
                : 'checkpoint',
          location: w.location.display_name,
          latitude: w.location.latitude,
          longitude: w.location.longitude,
          distance_km: geometry.checkpoint_distances_km[idx] ?? 0,
          eta_minutes: etaMin,
          eta_time: etaIso,
          risk_score: evaluated.risk.risk_score,
          risk_category: evaluated.risk.risk_category,
          visibility_meters: evaluated.visibilityMeters,
          temperature_c: evaluated.temperatureC,
          humidity_pct: evaluated.humidityPct,
          condition_label: evaluated.conditionLabel,
          explanation: evaluated.risk.explanation,
        };
      });

      const departureComparison = buildDepartureComparison(
        weatherList,
        geometry.checkpoint_eta_minutes,
        [0, 2, 4, 6, 8, 10]
      );

      const scored = checkpoints.filter((c) => c.risk_score !== null);
      const worst = scored.length
        ? [...scored].sort((a, b) => (b.risk_score ?? 0) - (a.risk_score ?? 0))[0]
        : null;

      trace.push({
        id: 'route-risk',
        agent: 'Corridor Risk Agent',
        role: 'ETA-shifted scoring',
        status: 'completed',
        duration_ms: Date.now() - tRiskStart,
        summary: `Scored departure +${departureOffsetHours}h (peak ${worst?.risk_score ?? 'N/A'}/100 at ${worst?.location ?? 'route'}) & ranked 6 departure times.`,
      });

      const tBriefStart = Date.now();
      const briefingRes = await generateRouteCorridorBriefing({
        origin: start.display_name,
        destination: end.display_name,
        checkpoints: checkpoints.map((c) => ({
          label: `${c.location} (Km ${Math.round(c.distance_km)}, +${c.eta_minutes}m)`,
          riskScore: c.risk_score,
          riskCategory: c.risk_category,
          visibilityMeters: c.visibility_meters,
          temperatureC: c.temperature_c,
          humidityPct: c.humidity_pct,
        })),
      });
      trace.push({
        id: 'route-brief',
        agent: 'AI Briefing Agent',
        role: briefingRes.providerLabel,
        status:
          briefingRes.providerLabel.includes('AWS Bedrock') ||
          briefingRes.providerLabel.includes('Gemini')
            ? 'completed'
            : 'fallback',
        duration_ms: Date.now() - tBriefStart,
        summary: `Synthesized ETA-aware highway briefing via ${briefingRes.providerLabel}.`,
      });

      res.json({
        origin: start,
        destination: end,
        geometry_source: geometry.source,
        geometry_note: geometry.note,
        distance_km: geometry.distance_km,
        duration_min: geometry.duration_min,
        route_polyline: geometry.polyline,
        departure_offset_hours: departureOffsetHours,
        departure_time: departureTimeIso,
        departure_comparison: departureComparison,
        checkpoints,
        overall_risk_score: worst ? worst.risk_score : null,
        overall_risk_category: worst ? worst.risk_category : 'INDETERMINATE',
        worst_checkpoint: worst ? worst.location : null,
        briefing: briefingRes.briefing,
        briefing_provider: briefingRes.providerLabel,
        agent_trace: trace,
        analyzed_at: new Date().toISOString(),
        disclaimer: RISK_DISCLAIMER,
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  router.post('/vision/analyze', async (req, res) => {
    const body = req.body || {};
    const mimeType = String(body.mimeType || '').toLowerCase();
    const rawData = typeof body.imageBase64 === 'string' ? body.imageBase64.trim() : '';

    if (!['image/jpeg', 'image/png', 'image/webp'].includes(mimeType)) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: 'Upload a JPEG, PNG, or WebP road photo.',
      });
      return;
    }

    const base64Clean = rawData.replace(/^data:image\/[a-z+]+;base64,/i, '');
    if (!base64Clean || base64Clean.length < 100 || base64Clean.length > 6_000_000) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: 'Image payload is missing or exceeds the 4 MB upload limit.',
      });
      return;
    }

    try {
      const result = await analyzeRoadPhoto({
        mimeType: mimeType as 'image/jpeg' | 'image/png' | 'image/webp',
        base64Data: base64Clean,
      });
      const s3Upload = await uploadRoadPhotoToS3({
        mimeType: mimeType as 'image/jpeg' | 'image/png' | 'image/webp',
        base64Data: base64Clean,
        fogIntensity: result.fogIntensity,
        visibilityCategory: result.visibilityCategory,
      });
      res.json({
        ...result,
        photoStoredInS3: s3Upload.stored,
        photoKey: s3Upload.key,
        analyzedAt: new Date().toISOString(),
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to analyze road photo with AWS Bedrock or Gemini Vision.';
      res.status(502).json({ error: 'VISION_ANALYSIS_ERROR', message: msg });
    }
  });

  return router;
}

function handleApiError(res: Response, err: unknown): void {
  if (err instanceof WeatherServiceError) {
    res.status(err.statusCode).json({ error: 'WEATHER_SERVICE_ERROR', message: err.message });
    return;
  }
  const msg = err instanceof Error ? err.message : 'An unexpected internal error occurred.';
  res.status(500).json({ error: 'INTERNAL_SERVER_ERROR', message: msg });
}
