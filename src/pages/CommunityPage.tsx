import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Camera, Check, LocateFixed, Loader2, ShieldAlert, Sparkles } from 'lucide-react';
import { useToast } from '../components/ToastProvider';
import {
  analyzeRoadPhotoApi,
  confirmCommunityReport,
  fetchCommunityReports,
  fetchFullAssessment,
  submitCommunityReport,
} from '../services/api';
import type {
  CommunityReport,
  FogIntensity,
  RoadCondition,
  VisibilityCategory,
} from '../types/fogguard';
import { formatTimestamp } from '../utils/formatters';

const INTENSITIES: FogIntensity[] = [
  'Light Fog',
  'Moderate Fog',
  'Dense Fog',
  'Extremely Dense Fog',
];

const VISIBILITY_OPTIONS: VisibilityCategory[] = [
  'Above 1 km',
  '500 m – 1 km',
  '200 m – 500 m',
  'Below 200 m',
  'Unknown',
];

const ROAD_OPTIONS: RoadCondition[] = [
  'Clear',
  'Wet / Damp',
  'Slippery / Frost',
  'Poor Lane Visibility',
  'Heavy Slow Traffic',
  'Unknown',
];

export function CommunityPage() {
  const { pushToast } = useToast();

  const [reports, setReports] = useState<CommunityReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterLocation, setFilterLocation] = useState('');
  const [filterIntensity, setFilterIntensity] = useState<string>('All');

  const [location, setLocation] = useState('');
  const [latitude, setLatitude] = useState<number | null>(null);
  const [longitude, setLongitude] = useState<number | null>(null);
  const [fogIntensity, setFogIntensity] = useState<FogIntensity>('Moderate Fog');
  const [visibilityCategory, setVisibilityCategory] =
    useState<VisibilityCategory>('500 m – 1 km');
  const [roadConditions, setRoadConditions] = useState<RoadCondition>('Poor Lane Visibility');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [locating, setLocating] = useState(false);
  const [formWarning, setFormWarning] = useState<string | null>(null);
  const [confirmedIds, setConfirmedIds] = useState<Set<string>>(new Set());
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [photoMime, setPhotoMime] = useState<'image/jpeg' | 'image/png' | 'image/webp' | null>(null);
  const [analyzingPhoto, setAnalyzingPhoto] = useState(false);
  const [prefillingCity, setPrefillingCity] = useState<string | null>(null);
  const [detectedHazards, setDetectedHazards] = useState<string[]>([]);

  const loadReports = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchCommunityReports({
        location: filterLocation.trim() || undefined,
        intensity: filterIntensity,
      });
      setReports(res.reports);
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Unable to load reports',
        description: err instanceof Error ? err.message : 'Please try again.',
      });
    } finally {
      setLoading(false);
    }
  }, [filterLocation, filterIntensity, pushToast]);

  useEffect(() => {
    const timer = setTimeout(loadReports, 180);
    return () => clearTimeout(timer);
  }, [loadReports]);

  const handleUseGps = () => {
    if (!('geolocation' in navigator)) {
      pushToast({
        variant: 'warning',
        title: 'Geolocation unavailable',
        description: 'Enter your city or highway landmark manually.',
      });
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const lat = Number(pos.coords.latitude.toFixed(4));
        const lon = Number(pos.coords.longitude.toFixed(4));
        setLatitude(lat);
        setLongitude(lon);
        if (!location.trim()) {
          setLocation(`Coordinates ${lat.toFixed(2)}, ${lon.toFixed(2)}`);
        }
        pushToast({
          variant: 'info',
          title: 'Coordinates attached',
          description: `Attached ${lat}, ${lon} to your report.`,
        });
      },
      () => {
        setLocating(false);
        pushToast({
          variant: 'warning',
          title: 'Location permission declined',
          description: 'Please enter the road or city name manually.',
        });
      },
      { timeout: 8000 }
    );
  };

  const handlePhotoSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      pushToast({
        variant: 'warning',
        title: 'Unsupported format',
        description: 'Upload a JPEG, PNG, or WebP road photo.',
      });
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      pushToast({
        variant: 'warning',
        title: 'Image too large',
        description: 'Please upload a photo under 4 MB.',
      });
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setPhotoPreview(reader.result);
        setPhotoMime(file.type as 'image/jpeg' | 'image/png' | 'image/webp');
        setDetectedHazards([]);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleAnalyzePhoto = async () => {
    if (!photoPreview || !photoMime) return;
    setAnalyzingPhoto(true);
    try {
      const result = await analyzeRoadPhotoApi({
        mimeType: photoMime,
        imageBase64: photoPreview,
      });
      setFogIntensity(result.fogIntensity);
      setVisibilityCategory(result.visibilityCategory);
      setRoadConditions(result.roadConditions);
      setDescription(result.summary);
      setDetectedHazards(result.hazards);
      const engineLabel = result.provider.includes('bedrock')
        ? 'AWS Bedrock Nova Vision'
        : 'Gemini Vision';
      pushToast({
        variant: 'success',
        title: `${engineLabel}: ${result.fogIntensity}`,
        description: `Detected ${result.visibilityCategory} visibility · Form auto-filled.`,
      });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Photo analysis failed',
        description: err instanceof Error ? err.message : 'Unable to analyze road image.',
      });
    } finally {
      setAnalyzingPhoto(false);
    }
  };

  const handlePrefillLiveCity = async (city: string) => {
    setPrefillingCity(city);
    setFormWarning(null);
    try {
      const res = await fetchFullAssessment({ location: city });
      const vis = res.weather.visibility_meters;
      const mappedVis: VisibilityCategory =
        vis === null
          ? 'Unknown'
          : vis < 200
            ? 'Below 200 m'
            : vis < 500
              ? '200 m – 500 m'
              : vis < 1000
                ? '500 m – 1 km'
                : 'Above 1 km';
      const mappedIntensity: FogIntensity =
        vis !== null && vis < 200
          ? 'Extremely Dense Fog'
          : vis !== null && vis < 500
            ? 'Dense Fog'
            : vis !== null && vis < 1500
              ? 'Moderate Fog'
              : 'Light Fog';
      const mappedRoad: RoadCondition =
        res.weather.temperature_c !== null && res.weather.temperature_c <= 3
          ? 'Slippery / Frost'
          : res.weather.precipitation_mm !== null && res.weather.precipitation_mm > 0.1
            ? 'Wet / Damp'
            : vis !== null && vis < 1000
              ? 'Poor Lane Visibility'
              : 'Clear';

      setLocation(res.location.display_name);
      setLatitude(res.location.latitude);
      setLongitude(res.location.longitude);
      setFogIntensity(mappedIntensity);
      setVisibilityCategory(mappedVis);
      setRoadConditions(mappedRoad);
      setDescription(
        `Pre-filled from live Open-Meteo (${res.weather.condition_label}, visibility ${
          vis !== null ? (vis >= 1000 ? `${(vis / 1000).toFixed(1)} km` : `${Math.round(vis)} m`) : 'N/A'
        }, risk ${res.risk.risk_score ?? 'N/A'}/100).`
      );
      pushToast({
        variant: 'info',
        title: `Loaded live weather for ${res.location.name}`,
        description: 'Review details and click Submit Report to publish.',
      });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Live pre-fill failed',
        description: err instanceof Error ? err.message : 'Unable to fetch Open-Meteo data.',
      });
    } finally {
      setPrefillingCity(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormWarning(null);
    if (location.trim().length < 2) {
      pushToast({
        variant: 'warning',
        title: 'Location required',
        description: 'Enter a city, town, or highway stretch name.',
      });
      return;
    }

    setSubmitting(true);
    try {
      const outcome = await submitCommunityReport({
        location: location.trim(),
        latitude,
        longitude,
        fogIntensity,
        visibilityCategory,
        roadConditions,
        description: description.trim(),
      });

      if (outcome.warning) {
        setFormWarning(outcome.warning);
        pushToast({
          variant: 'warning',
          title: outcome.duplicateDetected
            ? 'Duplicate report flagged'
            : 'Report flagged for review',
          description: outcome.warning,
        });
      } else {
        pushToast({
          variant: 'success',
          title: 'Community report submitted',
          description: `Recorded ${outcome.report.fogIntensity} at ${outcome.report.location}.`,
        });
      }

      setDescription('');
      setLatitude(null);
      setLongitude(null);
      setPhotoPreview(null);
      setPhotoMime(null);
      setDetectedHazards([]);
      await loadReports();
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Submission blocked',
        description: err instanceof Error ? err.message : 'Unable to submit report.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirm = async (reportId: string) => {
    if (confirmedIds.has(reportId)) return;
    try {
      const res = await confirmCommunityReport(reportId);
      setConfirmedIds((prev) => new Set(prev).add(reportId));
      setReports((prev) => prev.map((r) => (r.id === reportId ? res.report : r)));
      pushToast({
        variant: 'success',
        title: 'Report corroborated',
        description: `Status is now ${res.report.verificationStatus}.`,
      });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Unable to confirm report',
        description: err instanceof Error ? err.message : 'Please wait before trying again.',
      });
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <section className="lg:col-span-5 frost-card rounded-xl p-6 space-y-5">
        <div>
          <h2 className="font-display text-lg font-semibold text-white">
            Submit Community Fog Report
          </h2>
          <p className="text-xs text-slate-400 mt-1 leading-relaxed">
            Public reporting requires no account. Submissions are checked automatically for
            duplicates and weather contradictions. User reports are never labelled as officially
            verified.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="p-3.5 rounded-lg frost-inset space-y-2">
            <p className="text-[11px] font-medium text-sky-200/90">
              Quick-Fill from Live Open-Meteo Weather
            </p>
            <div className="flex flex-wrap gap-1.5">
              {['Deoghar', 'Bhagalpur', 'Patna', 'Lucknow', 'New Delhi'].map((city) => (
                <button
                  key={city}
                  type="button"
                  disabled={prefillingCity !== null}
                  onClick={() => handlePrefillLiveCity(city)}
                  className="px-2.5 py-1 text-[11px] font-medium rounded-md border border-sky-200/20 bg-[#07101D] text-slate-200 hover:border-sky-300/60 hover:text-white cursor-pointer disabled:opacity-50"
                >
                  {prefillingCity === city ? 'Loading...' : city}
                </button>
              ))}
            </div>
          </div>

          <div className="p-3.5 rounded-lg frost-inset space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-medium text-sky-300 min-w-0">
                <Camera className="w-4 h-4 shrink-0" />
                <span>Road / Dashcam Photo Analyzer (AWS Bedrock · Gemini)</span>
              </div>
              <label className="px-2.5 py-1 text-[11px] font-medium rounded-md border border-sky-200/20 text-slate-200 hover:border-sky-300/60 cursor-pointer whitespace-nowrap shrink-0">
                Choose Photo
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handlePhotoSelect}
                  className="hidden"
                />
              </label>
            </div>
            {photoPreview ? (
              <div className="space-y-2">
                <img
                  src={photoPreview}
                  alt="Uploaded road visibility preview"
                  className="w-full h-32 object-cover rounded-md border border-slate-800"
                />
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-400">
                    Auto-detects fog density, visibility &amp; hazards
                  </span>
                  <button
                    type="button"
                    onClick={handleAnalyzePhoto}
                    disabled={analyzingPhoto}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-sky-300/18 border border-sky-300/45 text-sky-100 hover:bg-sky-300/28 cursor-pointer disabled:opacity-60"
                  >
                    {analyzingPhoto ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                    <span>{analyzingPhoto ? 'Analyzing...' : 'Analyze Road Photo'}</span>
                  </button>
                </div>
                {detectedHazards.length > 0 && (
                  <p className="text-[11px] text-amber-300">
                    Detected hazards: {detectedHazards.join(' · ')}
                  </p>
                )}
              </div>
            ) : (
              <p className="text-[11px] text-slate-400">
                Optional: Upload a road photo for instant AWS Bedrock Nova / Gemini fog analysis to
                pre-fill this report.
              </p>
            )}
          </div>

          <div>
            <label htmlFor="report-location" className="block text-xs font-medium text-slate-300 mb-1.5">
              Location / Highway Stretch
            </label>
            <div className="flex gap-2">
              <input
                id="report-location"
                type="text"
                required
                maxLength={120}
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="e.g. Deoghar NH-114A, Bhagalpur Bypass"
                className="flex-1 bg-[#07101D] border border-sky-200/18 rounded-lg px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-300"
              />
              <button
                type="button"
                onClick={handleUseGps}
                disabled={locating}
                title="Attach GPS coordinates"
                className="px-3 py-2.5 rounded-lg bg-[#07101D] border border-sky-200/18 text-slate-300 hover:text-white hover:border-sky-300/60 transition-colors cursor-pointer shrink-0"
              >
                {locating ? (
                  <Loader2 className="w-4 h-4 animate-spin text-sky-300" />
                ) : (
                  <LocateFixed className="w-4 h-4 text-sky-300" />
                )}
              </button>
            </div>
            {latitude !== null && longitude !== null && (
              <p className="mt-1 text-[11px] font-mono text-sky-300 tabular-nums">
                GPS attached: {latitude}, {longitude}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="report-intensity" className="block text-xs font-medium text-slate-300 mb-1.5">
                Fog Intensity
              </label>
              <select
                id="report-intensity"
                value={fogIntensity}
                onChange={(e) => setFogIntensity(e.target.value as FogIntensity)}
                className="w-full bg-[#07101D] border border-sky-200/18 rounded-lg px-3 py-2.5 text-sm text-white focus:outline-none focus:border-sky-300"
              >
                {INTENSITIES.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="report-visibility" className="block text-xs font-medium text-slate-300 mb-1.5">
                Approximate Visibility
              </label>
              <select
                id="report-visibility"
                value={visibilityCategory}
                onChange={(e) => setVisibilityCategory(e.target.value as VisibilityCategory)}
                className="w-full bg-[#07101D] border border-sky-200/18 rounded-lg px-3 py-2.5 text-sm text-white focus:outline-none focus:border-sky-300"
              >
                {VISIBILITY_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="report-road" className="block text-xs font-medium text-slate-300 mb-1.5">
              Road Conditions
            </label>
            <select
              id="report-road"
              value={roadConditions}
              onChange={(e) => setRoadConditions(e.target.value as RoadCondition)}
              className="w-full bg-[#07101D] border border-sky-200/18 rounded-lg px-3 py-2.5 text-sm text-white focus:outline-none focus:border-sky-300"
            >
              {ROAD_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="report-desc" className="block text-xs font-medium text-slate-300 mb-1.5">
              Optional Observations (Max 400 chars)
            </label>
            <textarea
              id="report-desc"
              rows={3}
              maxLength={400}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe landmarks, bridges, or sudden fog patches observed safely..."
              className="w-full bg-[#07101D] border border-sky-200/18 rounded-lg px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-300 resize-none"
            />
          </div>

          {formWarning && (
            <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/35 text-xs text-amber-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <span>{formWarning}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="ice-btn w-full py-2.5 px-4 text-sm font-semibold rounded-lg cursor-pointer disabled:opacity-60"
          >
            {submitting ? 'Validating & Submitting...' : 'Submit Community Report'}
          </button>
        </form>
      </section>

      <section className="lg:col-span-7 frost-card rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-sky-200/12">
          <div>
            <h2 className="font-display text-lg font-semibold text-white">
              Recent Community Reports
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              {reports.length} matching report(s)
            </p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            value={filterLocation}
            onChange={(e) => setFilterLocation(e.target.value)}
            placeholder="Filter by city or road name..."
            aria-label="Filter community reports by location"
            className="flex-1 bg-[#07101D] border border-sky-200/18 rounded-lg px-3.5 py-2 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-300"
          />
          <select
            value={filterIntensity}
            onChange={(e) => setFilterIntensity(e.target.value)}
            aria-label="Filter community reports by fog intensity"
            className="bg-[#07101D] border border-sky-200/18 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-sky-300"
          >
            <option value="All">All Intensities</option>
            {INTENSITIES.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        </div>

        {loading ? (
          <div className="space-y-3 animate-pulse">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="h-24 frost-inset rounded-lg" />
            ))}
          </div>
        ) : reports.length === 0 ? (
          <div className="py-14 text-center px-4">
            <p className="text-sm font-semibold text-white">
              No community fog reports recorded yet
            </p>
            <p className="text-xs text-slate-400 mt-1.5 max-w-md mx-auto leading-relaxed">
              FogGuard AI never fabricates sample community sightings. Submit your first real
              observation on the left to populate the feed and live map.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-sky-200/10">
            {reports.map((rep) => {
              const intensityColor =
                rep.fogIntensity === 'Extremely Dense Fog'
                  ? 'text-red-400'
                  : rep.fogIntensity === 'Dense Fog'
                    ? 'text-orange-400'
                    : rep.fogIntensity === 'Moderate Fog'
                      ? 'text-amber-400'
                      : 'text-emerald-400';

              const alreadyConfirmed = confirmedIds.has(rep.id);

              return (
                <li key={rep.id} className="py-4 space-y-2">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div className="flex flex-wrap items-baseline gap-2">
                      <span className="text-sm font-semibold text-white">{rep.location}</span>
                      <span className="text-slate-600">·</span>
                      <span className={`text-xs font-semibold ${intensityColor}`}>
                        {rep.fogIntensity}
                      </span>
                    </div>
                    <span className="text-xs font-mono text-slate-400 tabular-nums">
                      {formatTimestamp(rep.timestamp)}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400">
                    <span>Visibility: {rep.visibilityCategory}</span>
                    <span>·</span>
                    <span>Road: {rep.roadConditions}</span>
                    <span>·</span>
                    <span className="text-slate-200 font-medium">{rep.verificationStatus}</span>
                    <span>·</span>
                    <span className="font-mono tabular-nums">
                      Confidence {rep.confidenceScore}%
                    </span>
                  </div>

                  {rep.description && (
                    <p className="text-sm text-slate-300 leading-relaxed">{rep.description}</p>
                  )}

                  {(rep.isDuplicate || rep.isSuspicious) && (
                    <div className="flex items-start gap-2 text-xs text-amber-300 pt-1">
                      <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>
                        {rep.flagReason ??
                          'Marked as potential duplicate submission within 30 minutes.'}
                      </span>
                    </div>
                  )}

                  <div className="pt-1 flex items-center justify-between gap-3">
                    <span className="text-[11px] text-slate-500">
                      User-submitted report (not officially verified)
                    </span>
                    <button
                      type="button"
                      onClick={() => handleConfirm(rep.id)}
                      disabled={alreadyConfirmed || rep.isSuspicious}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-sky-200/20 text-slate-200 hover:border-sky-300/60 hover:text-white transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <Check className="w-3.5 h-3.5 text-sky-300" />
                      {alreadyConfirmed ? 'Confirmed' : 'Confirm'} ({rep.confirmations})
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
