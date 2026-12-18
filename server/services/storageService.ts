import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  DynamoDBDocumentClient,
  PutCommand,
  QueryCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { publishFogAlertToSns } from './awsIntegrations.ts';
import type { FogRiskResult, RiskCategory } from './riskEngine.ts';
import type { WeatherData } from './weatherService.ts';

export const ALLOWED_INTENSITIES = [
  'Light Fog',
  'Moderate Fog',
  'Dense Fog',
  'Extremely Dense Fog',
] as const;

export const ALLOWED_VISIBILITIES = [
  'Above 1 km',
  '500 m – 1 km',
  '200 m – 500 m',
  'Below 200 m',
  'Unknown',
] as const;

export const ALLOWED_ROADS = [
  'Clear',
  'Wet / Damp',
  'Slippery / Frost',
  'Poor Lane Visibility',
  'Heavy Slow Traffic',
  'Unknown',
] as const;

export interface StoredReport {
  id: string;
  location: string;
  normalizedLocation: string;
  latitude: number | null;
  longitude: number | null;
  fogIntensity: string;
  visibilityCategory: string;
  roadConditions: string;
  description: string;
  timestamp: string;
  verificationStatus: 'Community Report' | 'Pending Verification' | 'Community Confirmed';
  confirmations: number;
  confirmedByKeys?: string[];
  confidenceScore: number;
  isDuplicate: boolean;
  isSuspicious: boolean;
  flagReason: string | null;
}

export interface StoredAlert {
  id: string;
  category: string;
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

export interface StoredObservation {
  id: string;
  location: string;
  normalizedLocation: string;
  latitude: number;
  longitude: number;
  temperatureC: number | null;
  humidityPct: number | null;
  visibilityMeters: number | null;
  riskScore: number | null;
  riskLevel: RiskCategory;
  explanation: string;
  observedAt: string;
  fetchedAt: string;
  isStale: boolean;
}

const DATA_DIR = path.resolve(process.cwd(), 'backend', '.fogguard_data');
const DATA_FILE = path.join(DATA_DIR, 'store.json');

export function sanitizeText(value: string | null | undefined, maxLen = 300): string {
  if (!value) return '';
  return value
    .replace(/<[^>]*>/g, ' ')
    .replace(/[\x00-\x1f\x7f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function normalizeLocationKey(value: string): string {
  return sanitizeText(value, 120)
    .toLowerCase()
    .replace(/[^a-z0-9\s,.-]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function hasAwsCredentials(): boolean {
  const region = (process.env.AWS_REGION || process.env.AWS_DEFAULT_REGION || '').trim();
  const accessKey = (process.env.AWS_ACCESS_KEY_ID || '').trim();
  const secretKey = (process.env.AWS_SECRET_ACCESS_KEY || '').trim();
  return Boolean(region && accessKey && secretKey);
}

export function isDynamoConfigured(): boolean {
  const table = (process.env.AWS_DYNAMODB_TABLE || '').trim();
  return Boolean(table && hasAwsCredentials());
}

class StorageService {
  reports: StoredReport[] = [];
  alerts: StoredAlert[] = [];
  observations: StoredObservation[] = [];

  private dynamoDoc: DynamoDBDocumentClient | null = null;
  private dynamoTable: string | null = null;
  private dynamoHealthy = false;
  private lastDynamoError: string | null = null;
  private initialized = false;

  constructor() {
    this.loadLocal();
    this.initDynamoClient();
  }

  private initDynamoClient(): void {
    const table = (process.env.AWS_DYNAMODB_TABLE || '').trim();
    const region = (process.env.AWS_REGION || process.env.AWS_DEFAULT_REGION || '').trim();
    if (!table || !hasAwsCredentials() || !region) {
      this.dynamoDoc = null;
      this.dynamoTable = null;
      return;
    }

    const client = new DynamoDBClient({ region });
    this.dynamoDoc = DynamoDBDocumentClient.from(client, {
      marshallOptions: { removeUndefinedValues: true },
    });
    this.dynamoTable = table;
  }

  getStorageStatus(): {
    mode: 'aws-dynamodb' | 'local-dev-store';
    configured: boolean;
    table: string | null;
    region: string | null;
    lastError: string | null;
  } {
    const region = (process.env.AWS_REGION || process.env.AWS_DEFAULT_REGION || '').trim() || null;
    const configured = isDynamoConfigured();
    return {
      mode: configured && this.dynamoHealthy ? 'aws-dynamodb' : 'local-dev-store',
      configured,
      table: this.dynamoTable,
      region,
      lastError: this.lastDynamoError,
    };
  }

  private loadLocal(): void {
    try {
      if (fs.existsSync(DATA_FILE)) {
        const raw = JSON.parse(fs.readFileSync(DATA_FILE, 'utf-8'));
        this.reports = Array.isArray(raw.reports) ? raw.reports : [];
        this.alerts = Array.isArray(raw.alerts) ? raw.alerts : [];
        this.observations = Array.isArray(raw.observations) ? raw.observations : [];
      }
    } catch {
      this.reports = [];
      this.alerts = [];
      this.observations = [];
    }
  }

  private persistLocal(): void {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(
        DATA_FILE,
        JSON.stringify(
          {
            reports: this.reports.slice(0, 500),
            alerts: this.alerts.slice(0, 300),
            observations: this.observations.slice(0, 200),
          },
          null,
          2
        ),
        'utf-8'
      );
    } catch {
      // Ignore write failures in read-only filesystems
    }
  }

  async ensureHydrated(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;

    if (!this.dynamoDoc || !this.dynamoTable) return;

    try {
      const [repRes, alertRes, obsRes] = await Promise.all([
        this.dynamoDoc.send(
          new QueryCommand({
            TableName: this.dynamoTable,
            KeyConditionExpression: 'pk = :pk',
            ExpressionAttributeValues: { ':pk': 'REPORT' },
            ScanIndexForward: false,
            Limit: 100,
          })
        ),
        this.dynamoDoc.send(
          new QueryCommand({
            TableName: this.dynamoTable,
            KeyConditionExpression: 'pk = :pk',
            ExpressionAttributeValues: { ':pk': 'ALERT' },
            ScanIndexForward: false,
            Limit: 100,
          })
        ),
        this.dynamoDoc.send(
          new QueryCommand({
            TableName: this.dynamoTable,
            KeyConditionExpression: 'pk = :pk',
            ExpressionAttributeValues: { ':pk': 'OBSERVATION' },
            ScanIndexForward: false,
            Limit: 100,
          })
        ),
      ]);

      if (repRes.Items?.length) this.reports = repRes.Items.map(stripDynamoKeys) as StoredReport[];
      if (alertRes.Items?.length) this.alerts = alertRes.Items.map(stripDynamoKeys) as StoredAlert[];
      if (obsRes.Items?.length) {
        this.observations = obsRes.Items.map(stripDynamoKeys) as StoredObservation[];
      }
      this.dynamoHealthy = true;
      this.lastDynamoError = null;
    } catch (err) {
      this.dynamoHealthy = false;
      this.lastDynamoError = err instanceof Error ? err.message : 'DynamoDB query error';
      console.warn('[storage] DynamoDB hydration fallback to local store:', this.lastDynamoError);
    }
  }

  private async putDynamoItem(
    pk: 'REPORT' | 'ALERT' | 'OBSERVATION',
    sk: string,
    payload: Record<string, any>
  ): Promise<void> {
    if (!this.dynamoDoc || !this.dynamoTable) return;
    try {
      await this.dynamoDoc.send(
        new PutCommand({
          TableName: this.dynamoTable,
          Item: { pk, sk, ...payload },
        })
      );
      this.dynamoHealthy = true;
      this.lastDynamoError = null;
    } catch (err) {
      this.dynamoHealthy = false;
      this.lastDynamoError = err instanceof Error ? err.message : 'DynamoDB write error';
      console.warn('[storage] DynamoDB write fallback to local store:', this.lastDynamoError);
    }
  }

  async addReport(report: StoredReport): Promise<void> {
    this.reports.unshift(report);
    this.persistLocal();
    await this.putDynamoItem('REPORT', `${report.timestamp}#${report.id}`, report);
  }

  async confirmReport(
    reportId: string,
    clientKey?: string
  ): Promise<
    | { status: 'ok'; report: StoredReport }
    | { status: 'not_found' }
    | { status: 'already_confirmed'; report: StoredReport }
  > {
    const item = this.reports.find((r) => r.id === reportId);
    if (!item) return { status: 'not_found' };

    const normalizedKey = clientKey ? clientKey.trim().slice(0, 64) : '';
    const existingKeys = Array.isArray(item.confirmedByKeys) ? item.confirmedByKeys : [];
    if (normalizedKey && existingKeys.includes(normalizedKey)) {
      return { status: 'already_confirmed', report: item };
    }

    item.confirmations = Number(item.confirmations || 0) + 1;
    if (normalizedKey) {
      item.confirmedByKeys = [...existingKeys.slice(-199), normalizedKey];
    }
    if (item.confirmations >= 2 && !item.isSuspicious) {
      item.verificationStatus = 'Community Confirmed';
    }
    item.confidenceScore = Math.min(95, Number(item.confidenceScore || 50) + 12);
    this.persistLocal();

    if (this.dynamoDoc && this.dynamoTable) {
      try {
        await this.dynamoDoc.send(
          new UpdateCommand({
            TableName: this.dynamoTable,
            Key: { pk: 'REPORT', sk: `${item.timestamp}#${item.id}` },
            UpdateExpression:
              'SET confirmations = :c, confirmedByKeys = :k, verificationStatus = :v, confidenceScore = :s',
            ExpressionAttributeValues: {
              ':c': item.confirmations,
              ':k': item.confirmedByKeys || existingKeys,
              ':v': item.verificationStatus,
              ':s': item.confidenceScore,
            },
          })
        );
        this.dynamoHealthy = true;
      } catch (err) {
        this.lastDynamoError = err instanceof Error ? err.message : 'DynamoDB update error';
      }
    }

    return { status: 'ok', report: item };
  }

  async recordObservation(weather: WeatherData, risk: FogRiskResult): Promise<void> {
    const norm = normalizeLocationKey(weather.location.display_name);
    const obs: StoredObservation = {
      id: `obs_${crypto.randomBytes(5).toString('hex')}`,
      location: weather.location.display_name,
      normalizedLocation: norm,
      latitude: weather.location.latitude,
      longitude: weather.location.longitude,
      temperatureC: weather.temperature_c,
      humidityPct: weather.relative_humidity_pct,
      visibilityMeters: weather.visibility_meters,
      riskScore: risk.risk_score,
      riskLevel: risk.risk_category,
      explanation: risk.explanation,
      observedAt: weather.observed_at,
      fetchedAt: weather.fetched_at,
      isStale: weather.is_stale,
    };

    const cutoffMs = Date.now() - 5 * 60 * 1000;
    const existingIdx = this.observations.findIndex((existing) => {
      if (existing.normalizedLocation !== norm) return false;
      const t = Date.parse(existing.fetchedAt);
      return Number.isFinite(t) && t >= cutoffMs;
    });

    if (existingIdx >= 0) {
      this.observations[existingIdx] = obs;
    } else {
      this.observations.unshift(obs);
    }

    this.persistLocal();
    await this.putDynamoItem('OBSERVATION', `${obs.fetchedAt}#${obs.id}`, obs);
  }

  async evaluateAndAddAlerts(
    weather: WeatherData,
    risk: FogRiskResult,
    precautions: string[]
  ): Promise<StoredAlert[]> {
    const candidates: Array<{ category: string; severity: 'HIGH' | 'CRITICAL'; explanation: string }> = [];

    if (risk.risk_category === 'CRITICAL') {
      candidates.push({
        category: 'Critical Fog Risk',
        severity: 'CRITICAL',
        explanation: risk.explanation,
      });
    } else if (risk.risk_category === 'HIGH') {
      candidates.push({
        category: 'High Fog Risk',
        severity: 'HIGH',
        explanation: risk.explanation,
      });
    }

    if (weather.visibility_meters !== null && weather.visibility_meters <= 500) {
      candidates.push({
        category: 'Low Visibility',
        severity: weather.visibility_meters < 200 ? 'CRITICAL' : 'HIGH',
        explanation: `Measured visibility at ${weather.location.display_name} is ${Math.round(weather.visibility_meters)} m.`,
      });
    }

    if (!candidates.length) return [];

    const locKey = normalizeLocationKey(weather.location.display_name);
    const cooldownMs = Date.now() - 60 * 60 * 1000;
    const created: StoredAlert[] = [];

    for (const c of candidates) {
      const dedupeKey = `${locKey}::${c.category}`;
      const isDup = this.alerts.some((existing) => {
        if (existing.dedupeKey !== dedupeKey) return false;
        const t = Date.parse(existing.timestamp);
        return Number.isFinite(t) && t >= cooldownMs;
      });

      if (!isDup) {
        const alert: StoredAlert = {
          id: `alt_${crypto.randomBytes(5).toString('hex')}`,
          category: c.category,
          severity: c.severity,
          location: weather.location.display_name,
          latitude: weather.location.latitude,
          longitude: weather.location.longitude,
          timestamp: new Date().toISOString(),
          riskScore: risk.risk_score,
          explanation: c.explanation,
          precautions: precautions.slice(0, 4),
          dedupeKey,
          active: true,
        };
        this.alerts.unshift(alert);
        created.push(alert);
        await this.putDynamoItem('ALERT', `${alert.timestamp}#${alert.id}`, alert);
        await publishFogAlertToSns({
          severity: alert.severity,
          category: alert.category,
          location: alert.location,
          riskScore: alert.riskScore,
          explanation: alert.explanation,
          precautions: alert.precautions,
        });
      }
    }

    if (created.length > 0) {
      this.persistLocal();
    }
    return created;
  }
}

function stripDynamoKeys(item: Record<string, any>): Record<string, any> {
  const { pk: _pk, sk: _sk, ...rest } = item;
  return rest;
}

export const storageService = new StorageService();
