import type { RiskLevel } from '../types/fogguard';

export function formatVisibility(meters: number | null): string {
  if (meters === null || Number.isNaN(meters)) return 'Unavailable';
  if (meters >= 1000) return `${(meters / 1000).toFixed(1)} km`;
  return `${Math.round(meters)} m`;
}

export function formatTemperature(tempC: number | null): string {
  if (tempC === null || Number.isNaN(tempC)) return 'Unavailable';
  return `${tempC.toFixed(1)}°C`;
}

export function formatHumidity(humidityPct: number | null): string {
  if (humidityPct === null || Number.isNaN(humidityPct)) return 'Unavailable';
  return `${Math.round(humidityPct)}%`;
}

export function formatWind(speedKmh: number | null, cardinal?: string | null): string {
  if (speedKmh === null || Number.isNaN(speedKmh)) return 'Unavailable';
  return cardinal ? `${speedKmh.toFixed(1)} km/h ${cardinal}` : `${speedKmh.toFixed(1)} km/h`;
}

export function formatPressure(hpa: number | null): string {
  if (hpa === null || Number.isNaN(hpa)) return 'Unavailable';
  return `${Math.round(hpa)} hPa`;
}

export function formatPrecipitation(mm: number | null): string {
  if (mm === null || Number.isNaN(mm)) return 'Unavailable';
  return `${mm.toFixed(1)} mm`;
}

export function formatCloudCover(pct: number | null): string {
  if (pct === null || Number.isNaN(pct)) return 'Unavailable';
  return `${Math.round(pct)}%`;
}

export function formatTimestamp(isoString: string | null | undefined): string {
  if (!isoString) return 'Unavailable';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(date);
}

export function formatHourLabel(isoString: string): string {
  if (!isoString) return '';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString.slice(11, 16);
  return new Intl.DateTimeFormat('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

export interface RiskVisualTokens {
  label: string;
  hex: string;
  textClass: string;
  barClass: string;
  surfaceClass: string;
  borderClass: string;
}

export function getRiskTokens(level: RiskLevel): RiskVisualTokens {
  switch (level) {
    case 'LOW':
      return {
        label: 'LOW RISK',
        hex: '#10B981',
        textClass: 'text-emerald-400',
        barClass: 'bg-emerald-500',
        surfaceClass: 'bg-emerald-500/10',
        borderClass: 'border-emerald-500/30',
      };
    case 'MODERATE':
      return {
        label: 'MODERATE RISK',
        hex: '#F59E0B',
        textClass: 'text-amber-400',
        barClass: 'bg-amber-500',
        surfaceClass: 'bg-amber-500/10',
        borderClass: 'border-amber-500/30',
      };
    case 'HIGH':
      return {
        label: 'HIGH RISK',
        hex: '#F97316',
        textClass: 'text-orange-400',
        barClass: 'bg-orange-500',
        surfaceClass: 'bg-orange-500/10',
        borderClass: 'border-orange-500/30',
      };
    case 'CRITICAL':
      return {
        label: 'CRITICAL RISK',
        hex: '#EF4444',
        textClass: 'text-red-400',
        barClass: 'bg-red-500',
        surfaceClass: 'bg-red-500/10',
        borderClass: 'border-red-500/30',
      };
    default:
      return {
        label: 'INDETERMINATE',
        hex: '#94A3B8',
        textClass: 'text-slate-300',
        barClass: 'bg-slate-500',
        surfaceClass: 'bg-slate-500/10',
        borderClass: 'border-slate-600/50',
      };
  }
}

export const QUICK_WINTER_LOCATIONS = [
  { name: 'Deoghar', label: 'Deoghar, Jharkhand' },
  { name: 'Bhagalpur', label: 'Bhagalpur, Bihar' },
  { name: 'New Delhi', label: 'New Delhi, India' },
  { name: 'Lucknow', label: 'Lucknow, UP' },
  { name: 'Patna', label: 'Patna, Bihar' },
  { name: 'Chandigarh', label: 'Chandigarh, India' },
];
