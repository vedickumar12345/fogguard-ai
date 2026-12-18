import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bike,
  Car,
  Copy,
  LocateFixed,
  Navigation,
  Phone,
  Search,
  Share2,
  ShieldAlert,
  Truck,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useToast } from '../components/ToastProvider';
import { fetchFullAssessment } from '../services/api';
import type { AssessmentResponse, VehicleType } from '../types/fogguard';
import { formatTemperature, formatVisibility, getRiskTokens } from '../utils/formatters';

function calcStoppingDistanceM(speedKmh: number, vehicle: VehicleType, friction: number): number {
  if (speedKmh <= 0) return 0;
  const vMs = speedKmh / 3.6;
  const reactionSec = vehicle === 'heavy-truck' ? 1.8 : 1.5;
  const brakeFactor = vehicle === 'heavy-truck' ? 0.78 : vehicle === 'two-wheeler' ? 0.86 : 1;
  const effMu = Math.max(0.25, friction * brakeFactor);
  return Math.round(vMs * reactionSec + (vMs * vMs) / (2 * 9.81 * effMu));
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeArc(cx: number, cy: number, r: number, startDeg: number, endDeg: number): string {
  const start = polarToCartesian(cx, cy, r, endDeg);
  const end = polarToCartesian(cx, cy, r, startDeg);
  const largeArc = endDeg - startDeg <= 180 ? '0' : '1';
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArc} 0 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

interface RadialSpeedometerProps {
  speedKmh: number | null;
  safeCapKmh: number;
  isOverspeed: boolean;
  isDemoMode: boolean;
}

function RadialSpeedometer({
  speedKmh,
  safeCapKmh,
  isOverspeed,
  isDemoMode,
}: RadialSpeedometerProps) {
  const maxDial = 120;
  const startAngle = -132;
  const endAngle = 132;
  const totalSweep = endAngle - startAngle; // 264 deg
  const cx = 140;
  const cy = 128;
  const radius = 98;

  const value = speedKmh ?? 0;
  const clampedValue = Math.max(0, Math.min(maxDial, value));
  const capClamped = Math.max(0, Math.min(maxDial, safeCapKmh));

  const speedAngle = startAngle + (clampedValue / maxDial) * totalSweep;
  const capAngle = startAngle + (capClamped / maxDial) * totalSweep;

  const ticks = [0, 20, 40, 60, 80, 100, 120];
  const minorTicks = Array.from({ length: 25 }, (_, i) => i * 5);

  const needleTip = polarToCartesian(cx, cy, radius - 14, speedAngle);
  const activeColor = isOverspeed ? '#F87171' : '#7DD3FC';

  return (
    <div className="relative flex flex-col items-center justify-center select-none">
      <svg
        viewBox="0 0 280 226"
        className="w-full max-w-[300px] h-auto overflow-visible"
        aria-label={`Speedometer showing ${speedKmh !== null ? `${speedKmh} km/h` : 'standby'}, safe cap ${safeCapKmh} km/h`}
      >
        <defs>
          <radialGradient id="dialGlow" cx="50%" cy="55%" r="55%">
            <stop offset="0%" stopColor={isOverspeed ? '#EF4444' : '#7DD3FC'} stopOpacity="0.16" />
            <stop offset="100%" stopColor="#08111E" stopOpacity="0" />
          </radialGradient>
        </defs>

        <circle cx={cx} cy={cy} r={108} fill="url(#dialGlow)" />

        {/* Full base track */}
        <path
          d={describeArc(cx, cy, radius, startAngle, endAngle)}
          fill="none"
          stroke="rgba(148, 163, 184, 0.16)"
          strokeWidth={12}
          strokeLinecap="round"
        />

        {/* Safe speed zone arc */}
        <path
          d={describeArc(cx, cy, radius, startAngle, capAngle)}
          fill="none"
          stroke="rgba(52, 211, 153, 0.34)"
          strokeWidth={12}
          strokeLinecap="round"
        />

        {/* Danger overspeed zone arc */}
        {capClamped < maxDial && (
          <path
            d={describeArc(cx, cy, radius, capAngle, endAngle)}
            fill="none"
            stroke="rgba(248, 113, 113, 0.32)"
            strokeWidth={12}
            strokeLinecap="round"
          />
        )}

        {/* Active speed fill arc */}
        {speedKmh !== null && clampedValue > 0 && (
          <path
            d={describeArc(cx, cy, radius, startAngle, speedAngle)}
            fill="none"
            stroke={activeColor}
            strokeWidth={6}
            strokeLinecap="round"
            style={{ transition: 'd 180ms ease-out, stroke 180ms ease-out' }}
          />
        )}

        {/* Minor ticks */}
        {minorTicks.map((v) => {
          const ang = startAngle + (v / maxDial) * totalSweep;
          const isMajor = v % 20 === 0;
          const p1 = polarToCartesian(cx, cy, radius - (isMajor ? 18 : 14), ang);
          const p2 = polarToCartesian(cx, cy, radius - 9, ang);
          return (
            <line
              key={v}
              x1={p1.x}
              y1={p1.y}
              x2={p2.x}
              y2={p2.y}
              stroke={isMajor ? 'rgba(226, 232, 240, 0.72)' : 'rgba(148, 163, 184, 0.32)'}
              strokeWidth={isMajor ? 2 : 1}
              strokeLinecap="round"
            />
          );
        })}

        {/* Major tick labels */}
        {ticks.map((v) => {
          const ang = startAngle + (v / maxDial) * totalSweep;
          const lp = polarToCartesian(cx, cy, radius - 31, ang);
          return (
            <text
              key={v}
              x={lp.x}
              y={lp.y + 4}
              textAnchor="middle"
              fill={v > safeCapKmh ? '#FCA5A5' : '#CBD5E1'}
              fontSize="10"
              fontFamily="JetBrains Mono, monospace"
            >
              {v}
            </text>
          );
        })}

        {/* Safe cap marker pin */}
        {(() => {
          const outer = polarToCartesian(cx, cy, radius + 9, capAngle);
          const inner = polarToCartesian(cx, cy, radius - 9, capAngle);
          return (
            <line
              x1={inner.x}
              y1={inner.y}
              x2={outer.x}
              y2={outer.y}
              stroke="#34D399"
              strokeWidth={3}
              strokeLinecap="round"
            />
          );
        })()}

        {/* Needle indicator */}
        {speedKmh !== null && (
          <line
            x1={cx}
            y1={cy}
            x2={needleTip.x}
            y2={needleTip.y}
            stroke={activeColor}
            strokeWidth={2.5}
            strokeLinecap="round"
            opacity={0.45}
          />
        )}

        {/* Center digital readout */}
        <circle cx={cx} cy={cy} r={54} fill="#08111E" stroke="rgba(186,230,253,0.14)" strokeWidth={1} />
        <text
          x={cx}
          y={cy - 10}
          textAnchor="middle"
          fill={isOverspeed ? '#FCA5A5' : '#94A3B8'}
          fontSize="10"
          fontFamily="DM Sans, sans-serif"
          letterSpacing="0.06em"
        >
          {isDemoMode ? 'DEMO SPEED' : 'GPS SPEED'}
        </text>
        <text
          x={cx}
          y={cy + 22}
          textAnchor="middle"
          fill={isOverspeed ? '#F87171' : '#FFFFFF'}
          fontSize="38"
          fontWeight="700"
          fontFamily="JetBrains Mono, monospace"
        >
          {speedKmh !== null ? speedKmh : '--'}
        </text>
        <text
          x={cx}
          y={cy + 39}
          textAnchor="middle"
          fill="#7DD3FC"
          fontSize="11"
          fontFamily="JetBrains Mono, monospace"
        >
          km/h
        </text>

        {/* Bottom safe cap readout pill inside dial gap */}
        <text
          x={cx}
          y={204}
          textAnchor="middle"
          fill="#94A3B8"
          fontSize="11"
          fontFamily="DM Sans, sans-serif"
        >
          Safe max:{' '}
          <tspan fill={isOverspeed ? '#FCA5A5' : '#6EE7B7'} fontWeight="700" fontFamily="JetBrains Mono, monospace">
            {safeCapKmh} km/h
          </tspan>
        </text>
      </svg>
    </div>
  );
}

interface RoadSightlineVisualProps {
  visibilityM: number | null;
  stoppingDistM: number;
  speedKmh: number | null;
  dangerStop: boolean;
}

function RoadSightlineVisual({
  visibilityM,
  stoppingDistM,
  speedKmh,
  dangerStop,
}: RoadSightlineVisualProps) {
  // Compute fog curtain opacity from real visibility meters
  const fogDensity =
    visibilityM === null
      ? 0.28
      : visibilityM < 150
        ? 0.88
        : visibilityM < 300
          ? 0.72
          : visibilityM < 600
            ? 0.56
            : visibilityM < 1200
              ? 0.36
              : visibilityM < 3000
                ? 0.2
                : 0.09;

  // Position stopping marker along road depth (0 = bottom car bumper, 1 = horizon)
  const effectiveVis = visibilityM ?? 500;
  const stopRatio = Math.max(0.08, Math.min(0.92, stoppingDistM / Math.max(effectiveVis, 120)));
  const stopY = 176 - stopRatio * 96; // road spans y=176 down to horizon y=76
  const visLineY = 78 + (1 - Math.min(1, effectiveVis / 2000)) * 46;
  const roadHalfTop = 10;
  const roadHalfBot = 178;
  const lerpHalf = (y: number) => {
    const t = (y - 76) / (176 - 76);
    return roadHalfTop + (roadHalfBot - roadHalfTop) * Math.max(0, Math.min(1, t));
  };
  const stopHalf = lerpHalf(stopY);
  const visHalf = lerpHalf(visLineY);

  return (
    <div className="relative rounded-xl overflow-hidden border border-sky-200/15 bg-[#07111F]">
      <svg
        viewBox="0 0 600 184"
        className="w-full h-[168px] sm:h-[184px] block"
        aria-label="Live road visibility and braking distance perspective simulation"
      >
        <defs>
          <linearGradient id="nightSky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#091526" />
            <stop offset="65%" stopColor="#122742" />
            <stop offset="100%" stopColor="#1E3A5A" />
          </linearGradient>
          <linearGradient id="fogVeil" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#CFE8FA" stopOpacity={Math.min(0.92, fogDensity + 0.14)} />
            <stop offset="55%" stopColor="#B8DDF7" stopOpacity={fogDensity * 0.78} />
            <stop offset="100%" stopColor="#94C5EC" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="headlightL" x1="0.5" y1="1" x2="0.4" y2="0">
            <stop offset="0%" stopColor="#FEF3C7" stopOpacity="0.42" />
            <stop offset="100%" stopColor="#FEF3C7" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="roadSurface" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#17273C" />
            <stop offset="100%" stopColor="#0A1422" />
          </linearGradient>
        </defs>

        {/* Winter twilight sky */}
        <rect x="0" y="0" width="600" height="80" fill="url(#nightSky)" />

        {/* Distant snow mountain silhouettes */}
        <polygon points="0,78 72,44 134,68 210,36 286,66 362,39 448,65 524,42 600,72 600,80 0,80" fill="#13263E" opacity="0.9" />
        <polygon points="180,78 248,50 326,74 410,48 494,76 600,68 600,80 180,80" fill="#0F2035" />

        {/* Ground plane */}
        <rect x="0" y="76" width="600" height="108" fill="#0A1626" />

        {/* Perspective highway asphalt */}
        <polygon points="290,76 310,76 540,184 60,184" fill="url(#roadSurface)" />
        {/* Edge frost lines */}
        <line x1="290" y1="76" x2="64" y2="184" stroke="rgba(186,230,253,0.42)" strokeWidth="2" />
        <line x1="310" y1="76" x2="536" y2="184" stroke="rgba(186,230,253,0.42)" strokeWidth="2" />

        {/* Dashed center lane markings */}
        <line x1="300" y1="84" x2="300" y2="94" stroke="#E0F2FE" strokeWidth="1.5" opacity="0.45" />
        <line x1="300" y1="103" x2="300" y2="117" stroke="#E0F2FE" strokeWidth="2.2" opacity="0.55" />
        <line x1="300" y1="129" x2="300" y2="147" stroke="#E0F2FE" strokeWidth="3" opacity="0.65" />
        <line x1="300" y1="158" x2="300" y2="178" stroke="#E0F2FE" strokeWidth="3.8" opacity="0.72" />

        {/* Low-beam headlight cones */}
        <polygon points="242,184 282,92 318,92 358,184" fill="url(#headlightL)" />

        {/* Visibility limit marker line */}
        <line
          x1={300 - visHalf * 0.72}
          y1={visLineY}
          x2={300 + visHalf * 0.72}
          y2={visLineY}
          stroke="#7DD3FC"
          strokeWidth="1.5"
          strokeDasharray="5 4"
          opacity="0.9"
        />

        {/* Dynamic atmospheric fog layer scaled to visibility */}
        <rect x="0" y="0" width="600" height="148" fill="url(#fogVeil)" />

        {/* Stopping distance line on asphalt */}
        {speedKmh !== null && speedKmh > 0 && (
          <>
            <line
              x1={300 - stopHalf * 0.76}
              y1={stopY}
              x2={300 + stopHalf * 0.76}
              y2={stopY}
              stroke={dangerStop ? '#F87171' : '#34D399'}
              strokeWidth="3.5"
              strokeLinecap="round"
            />
            <rect
              x={312 + stopHalf * 0.1}
              y={stopY - 12}
              width="126"
              height="20"
              rx="4"
              fill="rgba(8,17,30,0.88)"
              stroke={dangerStop ? 'rgba(248,113,113,0.65)' : 'rgba(52,211,153,0.55)'}
              strokeWidth="1"
            />
            <text
              x={312 + stopHalf * 0.1 + 63}
              y={stopY + 2}
              textAnchor="middle"
              fill={dangerStop ? '#FCA5A5' : '#6EE7B7'}
              fontSize="10"
              fontWeight="700"
              fontFamily="JetBrains Mono, monospace"
            >
              STOP: {stoppingDistM} m
            </text>
          </>
        )}

        {/* Top corner overlay labels */}
        <text x="16" y="22" fill="#E0F2FE" fontSize="11" fontWeight="600" fontFamily="DM Sans, sans-serif">
          Low-Beam Sightline Preview
        </text>
        <text x="16" y="37" fill="#BAE6FD" fontSize="10" fontFamily="JetBrains Mono, monospace">
          Sight: {formatVisibility(visibilityM)}
        </text>

        <text
          x="584"
          y="22"
          textAnchor="end"
          fill={dangerStop ? '#FCA5A5' : '#6EE7B7'}
          fontSize="11"
          fontWeight="700"
          fontFamily="JetBrains Mono, monospace"
        >
          {speedKmh === null || speedKmh === 0
            ? 'STANDBY'
            : dangerStop
              ? 'BRAKING RISK'
              : 'SAFE MARGIN'}
        </text>
        <text x="584" y="37" textAnchor="end" fill="#CBD5E1" fontSize="10" fontFamily="DM Sans, sans-serif">
          Fog veil follows live visibility
        </text>
      </svg>
    </div>
  );
}

export function DriveModePage() {
  const { pushToast } = useToast();
  const [tracking, setTracking] = useState(false);
  const [gpsSpeedKmh, setGpsSpeedKmh] = useState<number | null>(null);
  const [coords, setCoords] = useState<{ lat: number; lon: number } | null>(null);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [demoSpeedKmh, setDemoSpeedKmh] = useState<number | null>(null);
  const [vehicle, setVehicle] = useState<VehicleType>('car');
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [language, setLanguage] = useState<'en' | 'hi'>('hi');
  const [cityFallback, setCityFallback] = useState('Deoghar');
  const [assessment, setAssessment] = useState<AssessmentResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const watchIdRef = useRef<number | null>(null);
  const lastSpokenRef = useRef<number>(0);
  const wasOverspeedRef = useRef<boolean>(false);
  const audioCtxRef = useRef<AudioContext | null>(null);

  const loadRiskForLocation = useCallback(
    async (params: { location?: string; latitude?: number; longitude?: number }) => {
      setLoading(true);
      try {
        const res = await fetchFullAssessment(params);
        setAssessment(res);
      } catch (err) {
        pushToast({
          variant: 'error',
          title: 'Weather update failed',
          description: err instanceof Error ? err.message : 'Unable to fetch local fog risk.',
        });
      } finally {
        setLoading(false);
      }
    },
    [pushToast]
  );

  useEffect(() => {
    loadRiskForLocation({ location: cityFallback });
  }, []);

  const stopTracking = useCallback(() => {
    if (watchIdRef.current !== null && 'geolocation' in navigator) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    setTracking(false);
  }, []);

  useEffect(() => {
    return () => {
      stopTracking();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        audioCtxRef.current.close().catch(() => undefined);
      }
    };
  }, [stopTracking]);

  const startTracking = () => {
    if (!('geolocation' in navigator)) {
      setGpsError('Geolocation is unavailable in this browser. Search any city on the right.');
      return;
    }
    setGpsError(null);
    setDemoSpeedKmh(null);
    setTracking(true);

    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(4));
        const lon = Number(pos.coords.longitude.toFixed(4));
        const speedMs = pos.coords.speed;
        const speedKmh =
          speedMs !== null && Number.isFinite(speedMs) && speedMs >= 0
            ? Math.round(speedMs * 3.6)
            : null;
        setCoords({ lat, lon });
        setGpsSpeedKmh(speedKmh);
        setGpsError(null);
      },
      (err) => {
        setGpsError(
          err.code === 1
            ? 'Location permission declined. Showing city-based fog guidance.'
            : 'Live GPS signal unavailable. Use city search or Demo Speed slider.'
        );
        setTracking(false);
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 10000 }
    );
  };

  const handleCitySearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (cityFallback.trim().length < 2) return;
    loadRiskForLocation({ location: cityFallback.trim() });
  };

  const activeVehicleGuidance = useMemo(() => {
    const list = assessment?.vehicle_guidance?.vehicles || [];
    return list.find((v) => v.vehicle_type === vehicle) ?? list[0] ?? null;
  }, [assessment, vehicle]);

  const safeSpeedCap = activeVehicleGuidance?.recommended_max_speed_kmh ?? 50;
  const friction = assessment?.vehicle_guidance?.friction_coeff ?? 0.65;
  const visibilityM = assessment?.weather.visibility_meters ?? null;

  const displayedSpeed = demoSpeedKmh !== null ? demoSpeedKmh : gpsSpeedKmh;
  const isDemoMode = demoSpeedKmh !== null;
  const isOverspeed = displayedSpeed !== null && displayedSpeed > safeSpeedCap;

  const stoppingDistM =
    displayedSpeed !== null ? calcStoppingDistanceM(displayedSpeed, vehicle, friction) : 0;
  const dangerStop = visibilityM !== null && stoppingDistM > visibilityM * 0.85;

  const unlockAndPlayBeep = useCallback(() => {
    if (typeof window === 'undefined') return;
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
        audioCtxRef.current = new AudioCtx();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => undefined);
      }
      const now = ctx.currentTime;
      const playTone = (freq: number, startOffset: number, duration: number) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, now + startOffset);
        gain.gain.setValueAtTime(0.0001, now + startOffset);
        gain.gain.exponentialRampToValueAtTime(0.22, now + startOffset + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + startOffset);
        osc.stop(now + startOffset + duration + 0.02);
      };
      // Urgent dual-tone cockpit chime
      playTone(880, 0, 0.14);
      playTone(660, 0.18, 0.22);
    } catch {
      // Ignore Web Audio restrictions safely
    }
  }, []);

  const pickBestVoice = useCallback((lang: 'hi' | 'en'): SpeechSynthesisVoice | null => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
    const voices = window.speechSynthesis.getVoices();
    if (!voices.length) return null;
    const order = lang === 'hi' ? ['hi-in', 'hi', 'en-in', 'en'] : ['en-in', 'en-us', 'en-gb', 'en'];
    for (const prefix of order) {
      const match = voices.find((v) => v.lang.toLowerCase().startsWith(prefix));
      if (match) return match;
    }
    return voices[0] ?? null;
  }, []);

  const speakAlert = useCallback(
    (text: string, force = false, enabledOverride?: boolean) => {
      const isEnabled = enabledOverride ?? voiceEnabled;
      if (!isEnabled || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
      const now = Date.now();
      if (!force && now - lastSpokenRef.current < 10000) return;
      lastSpokenRef.current = now;
      try {
        window.speechSynthesis.cancel();
        if (window.speechSynthesis.paused) {
          window.speechSynthesis.resume();
        }
        const u = new SpeechSynthesisUtterance(text);
        const preferredVoice = pickBestVoice(language);
        if (preferredVoice) {
          u.voice = preferredVoice;
          u.lang = preferredVoice.lang;
        } else {
          u.lang = language === 'hi' ? 'hi-IN' : 'en-IN';
        }
        u.rate = 0.98;
        u.volume = 1;
        window.speechSynthesis.speak(u);
      } catch {
        // Ignore SpeechSynthesis errors safely
      }
    },
    [voiceEnabled, language, pickBestVoice]
  );

  const buildOverspeedMsg = useCallback(
    (speedVal: number, capVal: number) =>
      language === 'hi'
        ? `चेतावनी। आपकी गति ${speedVal} किलोमीटर प्रति घंटा है। कोहरे में सुरक्षित गति सीमा ${capVal} किलोमीटर प्रति घंटा रखें।`
        : `Caution. Speed ${speedVal} kilometers per hour exceeds the recommended fog cap of ${capVal}. Slow down.`,
    [language]
  );

  const triggerOverspeedAudio = useCallback(
    (speedVal: number | null, enabledOverride?: boolean) => {
      const over = speedVal !== null && speedVal > safeSpeedCap;
      const isEnabled = enabledOverride ?? voiceEnabled;
      if (!over) {
        wasOverspeedRef.current = false;
        return;
      }
      const risingEdge = !wasOverspeedRef.current;
      wasOverspeedRef.current = true;
      if (!isEnabled) return;
      const now = Date.now();
      if (!risingEdge && now - lastSpokenRef.current < 10000) return;
      unlockAndPlayBeep();
      speakAlert(buildOverspeedMsg(speedVal, safeSpeedCap), risingEdge, isEnabled);
    },
    [safeSpeedCap, voiceEnabled, unlockAndPlayBeep, speakAlert, buildOverspeedMsg]
  );

  useEffect(() => {
    triggerOverspeedAudio(displayedSpeed);
  }, [isOverspeed, displayedSpeed, safeSpeedCap, triggerOverspeedAudio]);

  const handleManualVoiceBrief = () => {
    if (!assessment) return;
    const vis = formatVisibility(assessment.weather.visibility_meters);
    const msg =
      language === 'hi'
        ? `${assessment.location.name} में कोहरे का जोखिम ${assessment.risk.risk_score ?? 'उपलब्ध नहीं'} है, दृश्यता ${vis}। अधिकतम सुरक्षित गति ${safeSpeedCap} किलोमीटर प्रति घंटा रखें। लो-बीम हेडलाइट जलाएं।`
        : `Fog risk in ${assessment.location.name} is ${assessment.risk.risk_score ?? 'unavailable'} out of 100. Visibility is ${vis}. Keep speed under ${safeSpeedCap} kilometers per hour using low-beam headlights.`;
    speakAlert(msg, true);
  };

  const sosMessage = useMemo(() => {
    const locStr = coords
      ? `https://maps.google.com/?q=${coords.lat},${coords.lon} (${coords.lat}, ${coords.lon})`
      : assessment?.location.display_name || cityFallback;
    const riskStr = assessment
      ? `${assessment.risk.risk_category} (${assessment.risk.risk_score ?? 'N/A'}/100), Vis ${formatVisibility(assessment.weather.visibility_meters)}`
      : 'Checking weather';
    return `FogGuard AI Safety Share — Location: ${locStr} | Fog Risk: ${riskStr} | Emergency: NHAI 1033, Ambulance 108, Police 112.`;
  }, [coords, assessment, cityFallback]);

  const handleCopySos = async () => {
    try {
      await navigator.clipboard.writeText(sosMessage);
      pushToast({
        variant: 'success',
        title: 'Location & risk summary copied',
        description: 'Ready to paste into SMS or WhatsApp.',
      });
    } catch {
      pushToast({
        variant: 'warning',
        title: 'Copy unavailable',
        description: 'Use the WhatsApp button to share directly.',
      });
    }
  };

  const riskTokens = assessment ? getRiskTokens(assessment.risk.risk_category) : null;

  return (
    <div className="space-y-4">
      {/* Compact 1-Row Cockpit Control Header */}
      <section className="frost-card rounded-xl px-5 py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-base font-semibold text-white truncate">
            Co-Pilot Night &amp; Fog Cockpit
          </h2>
          <p className="text-xs text-slate-400 truncate">
            {assessment
              ? `${assessment.location.display_name} · ${assessment.risk.risk_category} (${assessment.risk.risk_score ?? 'N/A'}/100) · Vis ${formatVisibility(visibilityM)}`
              : 'Loading live Open-Meteo road telemetry...'}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap sm:flex-nowrap">
          <button
            type="button"
            onClick={() => (tracking ? stopTracking() : startTracking())}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              tracking
                ? 'bg-emerald-500/20 border border-emerald-400/55 text-emerald-200'
                : 'bg-sky-300 text-slate-950 hover:bg-sky-200'
            }`}
          >
            <LocateFixed className="w-3.5 h-3.5" />
            <span>{tracking ? 'Stop GPS' : 'Start GPS'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              const next = !voiceEnabled;
              setVoiceEnabled(next);
              if (!next) {
                if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
                  window.speechSynthesis.cancel();
                }
              } else if (displayedSpeed !== null && displayedSpeed > safeSpeedCap) {
                unlockAndPlayBeep();
                speakAlert(buildOverspeedMsg(displayedSpeed, safeSpeedCap), true, true);
              } else if (typeof window !== 'undefined') {
                try {
                  const AudioCtx =
                    window.AudioContext ||
                    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
                  if (AudioCtx) {
                    if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
                      audioCtxRef.current = new AudioCtx();
                    }
                    audioCtxRef.current.resume().catch(() => undefined);
                  }
                } catch {
                  // Ignore Web Audio restrictions safely
                }
              }
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              voiceEnabled
                ? 'bg-sky-300/12 border-sky-300/40 text-sky-100'
                : 'border-sky-200/18 text-slate-400 hover:text-white'
            }`}
          >
            {voiceEnabled ? <Volume2 className="w-3.5 h-3.5 text-sky-300" /> : <VolumeX className="w-3.5 h-3.5" />}
            <span>{voiceEnabled ? 'Voice On' : 'Muted'}</span>
          </button>

          <div className="flex items-center p-0.5 bg-[#08111E] border border-sky-200/16 rounded-lg shrink-0">
            {(['hi', 'en'] as const).map((lang) => (
              <button
                key={lang}
                type="button"
                onClick={() => setLanguage(lang)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                  language === lang ? 'bg-sky-300/22 text-sky-100' : 'text-slate-400 hover:text-white'
                }`}
              >
                {lang === 'hi' ? 'हिंदी' : 'EN'}
              </button>
            ))}
          </div>
        </div>
      </section>

      {gpsError && (
        <div className="px-4 py-2.5 rounded-lg bg-amber-500/10 border border-amber-500/35 text-xs text-amber-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
          <span>{gpsError}</span>
        </div>
      )}

      {isOverspeed && (
        <div
          role="alert"
          className="px-4 py-3 rounded-xl bg-red-500/18 border border-red-400/60 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2.5">
            <ShieldAlert className="w-5 h-5 text-red-300 shrink-0" />
            <p className="text-xs sm:text-sm font-semibold text-white">
              Overspeed Warning: {displayedSpeed} km/h exceeds {safeSpeedCap} km/h fog cap — slow down &amp; keep low-beam lights on.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {!voiceEnabled && (
              <button
                type="button"
                onClick={() => {
                  setVoiceEnabled(true);
                  if (displayedSpeed !== null) {
                    unlockAndPlayBeep();
                    speakAlert(buildOverspeedMsg(displayedSpeed, safeSpeedCap), true, true);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-sky-300 text-slate-950 hover:bg-sky-200 cursor-pointer shrink-0"
              >
                <Volume2 className="w-3.5 h-3.5" />
                <span>Unmute Alert</span>
              </button>
            )}
            {isDemoMode && (
              <button
                type="button"
                onClick={() => {
                  wasOverspeedRef.current = false;
                  setDemoSpeedKmh(safeSpeedCap);
                }}
                className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-white/12 text-white hover:bg-white/20 cursor-pointer shrink-0"
              >
                Drop to {safeSpeedCap} km/h
              </button>
            )}
          </div>
        </div>
      )}

      {/* Main Single-Viewport Cockpit Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* LEFT: Radial Automotive Speedometer */}
        <section
          className={`lg:col-span-5 frost-card rounded-xl p-5 flex flex-col justify-between gap-4 transition-colors ${
            isOverspeed ? 'border-red-400/65' : ''
          }`}
        >
          <RadialSpeedometer
            speedKmh={displayedSpeed}
            safeCapKmh={safeSpeedCap}
            isOverspeed={isOverspeed}
            isDemoMode={isDemoMode}
          />

          <div className="space-y-3">
            {/* Segmented Vehicle Selector */}
            <div className="grid grid-cols-3 gap-1.5 p-1 bg-[#08111E] border border-sky-200/14 rounded-lg">
              {(
                [
                  ['two-wheeler', 'Bike', Bike],
                  ['car', 'Car', Car],
                  ['heavy-truck', 'Truck', Truck],
                ] as const
              ).map(([id, label, Icon]) => {
                const active = vehicle === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setVehicle(id)}
                    className={`h-9 inline-flex items-center justify-center gap-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-sky-300/20 text-sky-100'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>

            {/* Compact Demo Preview Slider */}
            <div className="pt-2 border-t border-sky-200/12 space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="demo-speed-slider" className="text-slate-300 font-medium">
                  Demo Speed Test
                </label>
                <div className="flex items-center gap-2 font-mono tabular-nums">
                  <span className={isOverspeed ? 'text-red-300 font-semibold' : 'text-sky-300'}>
                    {demoSpeedKmh !== null ? `${demoSpeedKmh} km/h` : 'Off'}
                  </span>
                  {isDemoMode && (
                    <button
                      type="button"
                      onClick={() => setDemoSpeedKmh(null)}
                      className="text-[11px] text-slate-400 hover:text-white cursor-pointer"
                    >
                      Reset
                    </button>
                  )}
                </div>
              </div>
              <input
                id="demo-speed-slider"
                type="range"
                min={0}
                max={120}
                step={5}
                value={demoSpeedKmh ?? 0}
                onChange={(e) => {
                  const nextSpeed = Number(e.target.value);
                  setDemoSpeedKmh(nextSpeed);
                  // Trigger synchronously inside the gesture event so browsers permit audio/speech
                  triggerOverspeedAudio(nextSpeed);
                }}
                className="w-full accent-sky-300 cursor-pointer"
              />
            </div>
          </div>
        </section>

        {/* RIGHT: Live Foggy Highway Sightline Simulator + Telemetry */}
        <section className="lg:col-span-7 frost-card rounded-xl p-5 flex flex-col justify-between gap-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="min-w-0">
              <p className="text-[11px] text-sky-200/70">Active Weather Zone</p>
              <h3 className="font-display text-base font-semibold text-white truncate">
                {loading && !assessment
                  ? 'Loading live weather...'
                  : assessment?.location.display_name ?? cityFallback}
              </h3>
            </div>

            <form onSubmit={handleCitySearch} className="flex items-center gap-1.5 shrink-0">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={cityFallback}
                  onChange={(e) => setCityFallback(e.target.value)}
                  aria-label="Zone city name"
                  placeholder="City..."
                  className="w-36 sm:w-44 bg-[#08111E] border border-sky-200/18 rounded-lg pl-8 pr-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-300"
                />
              </div>
              <button
                type="submit"
                className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-sky-300/18 border border-sky-300/40 text-sky-100 hover:bg-sky-300/28 cursor-pointer whitespace-nowrap"
              >
                Load
              </button>
            </form>
          </div>

          {/* Real SVG Highway Perspective Sightline Visualizer */}
          <RoadSightlineVisual
            visibilityM={visibilityM}
            stoppingDistM={stoppingDistM}
            speedKmh={displayedSpeed}
            dangerStop={dangerStop}
          />

          {/* Clean Hairline 4-Metric Telemetry Strip */}
          {assessment && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-2 border-y border-sky-200/10">
              <div>
                <p className="text-[11px] text-slate-400">Fog Risk</p>
                <p className={`mt-0.5 text-lg font-bold font-mono tabular-nums ${riskTokens?.textClass}`}>
                  {assessment.risk.risk_score ?? 'N/A'}
                  <span className="text-[11px] font-normal text-slate-500">/100</span>
                </p>
                <p className="text-[11px] text-slate-400">{assessment.risk.risk_category}</p>
              </div>
              <div>
                <p className="text-[11px] text-slate-400">Visibility</p>
                <p className="mt-0.5 text-lg font-bold font-mono tabular-nums text-white">
                  {formatVisibility(visibilityM)}
                </p>
                <p className="text-[11px] text-slate-400">Horizontal sight</p>
              </div>
              <div>
                <p className="text-[11px] text-slate-400">Temp · Surface</p>
                <p className="mt-0.5 text-lg font-bold font-mono tabular-nums text-white">
                  {formatTemperature(assessment.weather.temperature_c)}
                </p>
                <p className="text-[11px] text-slate-400 truncate">
                  {assessment.vehicle_guidance?.surface_condition ?? 'Dry'}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-400">Stopping Dist.</p>
                <p
                  className={`mt-0.5 text-lg font-bold font-mono tabular-nums ${
                    dangerStop ? 'text-red-400' : 'text-emerald-300'
                  }`}
                >
                  {displayedSpeed !== null ? `${stoppingDistM} m` : '—'}
                </p>
                <p className="text-[11px] text-slate-400">
                  Gap: {activeVehicleGuidance?.safe_following_gap_sec ?? 4}s rule
                </p>
              </div>
            </div>
          )}

          {/* Action Row */}
          <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-3">
            <p className="text-xs text-slate-300 leading-relaxed flex-1 min-w-[200px]">
              {activeVehicleGuidance?.lighting_advice ||
                'Keep low-beam headlights & fog lamps on; avoid hazard flashers while moving.'}
            </p>
            <button
              type="button"
              onClick={handleManualVoiceBrief}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-sky-300 text-slate-950 hover:bg-sky-200 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Navigation className="w-3.5 h-3.5" />
              <span>{language === 'hi' ? 'आवाज़ में सुनें' : 'Read Brief'}</span>
            </button>
          </div>
        </section>
      </div>

      {/* Compact Horizontal Emergency SOS Strip */}
      <section className="frost-card rounded-xl px-5 py-4 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div className="grid grid-cols-3 gap-2.5 flex-1">
          {[
            { num: '1033', label: 'NHAI Highway' },
            { num: '108', label: 'Ambulance' },
            { num: '112', label: 'Emergency' },
          ].map((item) => (
            <a
              key={item.num}
              href={`tel:${item.num}`}
              className="px-3.5 py-2.5 rounded-lg bg-[#08111E] border border-sky-200/14 hover:border-red-400/60 transition-colors flex items-center justify-between gap-2"
            >
              <div className="min-w-0">
                <p className="font-mono text-lg font-bold text-white tabular-nums leading-tight">
                  {item.num}
                </p>
                <p className="text-[11px] text-sky-200/80 truncate">{item.label}</p>
              </div>
              <Phone className="w-4 h-4 text-red-400 shrink-0" />
            </a>
          ))}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleCopySos}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-medium rounded-lg border border-sky-200/20 text-sky-100 hover:border-sky-300/60 cursor-pointer whitespace-nowrap"
          >
            <Copy className="w-3.5 h-3.5" />
            <span>Copy GPS</span>
          </button>
          <a
            href={`https://wa.me/?text=${encodeURIComponent(sosMessage)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold rounded-lg bg-emerald-500 text-slate-950 hover:bg-emerald-400 transition-colors whitespace-nowrap"
          >
            <Share2 className="w-3.5 h-3.5" />
            <span>WhatsApp SOS</span>
          </a>
        </div>
      </section>
    </div>
  );
}
