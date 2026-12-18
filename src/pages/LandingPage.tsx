import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  MapPin,
  ShieldCheck,
  CloudFog,
  Users,
  MessageSquare,
  AlertTriangle,
  Navigation,
  Route,
  Snowflake,
  Camera,
  Menu,
  X,
  LayoutDashboard,
  Bell,
  BarChart3,
  Info,
} from 'lucide-react';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { WinterAtmosphere } from '../components/WinterAtmosphere';
import { fetchFullAssessment } from '../services/api';
import type { AssessmentResponse } from '../types/fogguard';
import {
  formatHumidity,
  formatTemperature,
  formatTimestamp,
  formatVisibility,
  getRiskTokens,
  QUICK_WINTER_LOCATIONS,
} from '../utils/formatters';

import HERO_IMAGE_PATH from '../assets/images/winter_frost_highway_1797610261903.jpg';
import AERIAL_IMAGE_PATH from '../assets/images/fog_corridor_aerial_1797564866133.jpg';

export function LandingPage() {
  const navigate = useNavigate();
  const [selectedCity, setSelectedCity] = useState('Deoghar');
  const [liveData, setLiveData] = useState<AssessmentResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [heroImgError, setHeroImgError] = useState(false);
  const [aerialImgError, setAerialImgError] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const loadSnapshot = (city: string) => {
    setLoading(true);
    setError(null);
    fetchFullAssessment({ location: city })
      .then((res) => setLiveData(res))
      .catch((err) => {
        setError(
          err instanceof Error
            ? err.message
            : 'Live weather observation could not be loaded.'
        );
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadSnapshot(selectedCity);
  }, [selectedCity]);

  const riskTokens = liveData ? getRiskTokens(liveData.risk.risk_category) : null;

  return (
    <div className="min-h-screen w-full overflow-x-clip bg-[#060E1A] text-slate-100 flex flex-col relative">
      <WinterAtmosphere intensity="hero" />

      {/* 3-Zone Top Navigation Bar */}
      <header className="sticky top-0 z-30 bg-[#060E1A]/88 backdrop-blur-xl border-b border-sky-200/12">
        <div className="max-w-[1260px] mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-3 sm:gap-8">
          <Link
            to="/"
            onClick={() => setMobileMenuOpen(false)}
            className="inline-flex items-center gap-2 font-display text-base sm:text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            <Snowflake className="w-4 h-4 text-sky-300 shrink-0" />
            <span>FogGuard AI</span>
          </Link>

          <nav
            aria-label="Main navigation"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-sky-100/75"
          >
            <Link to="/risk-assessment" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
              Fog Risk
            </Link>
            <Link to="/map" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
              Highway Map
            </Link>
            <Link to="/drive-mode" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
              Co-Pilot HUD
            </Link>
            <Link to="/community" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
              Community
            </Link>
            <Link to="/assistant" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
              Assistant
            </Link>
            <Link to="/about" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
              About
            </Link>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            {/* Desktop: navigates straight to dashboard (links already visible in top bar) */}
            <Link
              to="/dashboard"
              className="ice-btn hidden md:inline-flex items-center px-4 py-2 text-sm font-semibold rounded-lg whitespace-nowrap shrink-0"
            >
              Open Dashboard
            </Link>

            {/* Mobile: single clear button opens the full menu with every section */}
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label={mobileMenuOpen ? 'Close menu' : 'Open dashboard menu'}
              aria-expanded={mobileMenuOpen}
              className="ice-btn md:hidden inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
              <span>{mobileMenuOpen ? 'Close Menu' : 'Open Dashboard'}</span>
            </button>
          </div>
        </div>

        {/* Mobile Dropdown Menu */}
        {mobileMenuOpen && (
          <nav
            aria-label="Mobile navigation"
            className="md:hidden border-t border-sky-200/12 bg-[#071324]/98 backdrop-blur-xl px-4 py-4 space-y-1 shadow-2xl"
          >
            {[
              { to: '/dashboard', label: 'Intelligence Dashboard', icon: LayoutDashboard },
              { to: '/risk-assessment', label: 'Fog Risk Assessment', icon: CloudFog },
              { to: '/map', label: 'Highway ETA Map', icon: Route },
              { to: '/drive-mode', label: 'Co-Pilot Driving Mode', icon: Navigation },
              { to: '/community', label: 'Community Reports & Vision', icon: Users },
              { to: '/assistant', label: 'Safety Assistant (EN/HI)', icon: MessageSquare },
              { to: '/alerts', label: 'Safety Alerts', icon: Bell },
              { to: '/analytics', label: 'Analytics & Telemetry', icon: BarChart3 },
              { to: '/about', label: 'About FogGuard AI', icon: Info },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium text-sky-100/90 hover:text-white hover:bg-sky-300/12 transition-colors"
                >
                  <Icon className="w-4 h-4 text-sky-300 shrink-0" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>
        )}
      </header>

      {/* Full-Bleed Cinematic Winter Highway Hero */}
      <section className="relative overflow-hidden border-b border-sky-200/12">
        <div className="absolute inset-0">
          {!heroImgError ? (
            <img
              src={HERO_IMAGE_PATH}
              alt="Frosted winter mountain highway covered in blue-hour morning fog with headlights cutting through snowfall"
              referrerPolicy="no-referrer"
              onError={() => setHeroImgError(true)}
              className="w-full h-full object-cover object-center opacity-72 scale-[1.01]"
            />
          ) : (
            <div className="w-full h-full bg-gradient-to-br from-[#0F2746] via-[#0A182D] to-[#060E1A]" />
          )}
          <div className="absolute inset-0 bg-gradient-to-r from-[#060E1A]/94 via-[#060E1A]/72 to-[#060E1A]/28" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#060E1A] via-[#060E1A]/15 to-[#060E1A]/35" />
        </div>

        <div className="relative max-w-[1260px] mx-auto px-4 sm:px-6 lg:px-8 pt-10 pb-12 md:pt-14 md:pb-14 lg:pt-18 lg:pb-16 page-enter">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-8 lg:gap-12 items-center">
            <div className="md:col-span-7">
              <p className="inline-flex items-center gap-2 text-xs font-medium text-sky-300/95 tracking-wide">
                <span className="w-1.5 h-1.5 rounded-full bg-sky-300" />
                <span>Team Aether · Public Winter Road Safety</span>
              </p>
              <h1
                className="mt-4 font-display text-4xl sm:text-[2.95rem] lg:text-[3.75rem] font-bold tracking-tight leading-[1.03]"
                style={{ textWrap: 'balance' }}
              >
                <span className="block text-white">See Through the Fog.</span>
                <span className="block bg-gradient-to-r from-white via-sky-100 to-sky-300 bg-clip-text text-transparent">
                  Drive Highways Safely.
                </span>
              </h1>
              <p className="mt-4 text-sm sm:text-base text-sky-100/75 leading-relaxed max-w-md">
                Live visibility, safe speed alerts, and highway fog forecasts — clear guidance
                before every winter drive.
              </p>

              <div className="mt-7 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => navigate('/dashboard')}
                  className="ice-btn inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-lg cursor-pointer whitespace-nowrap"
                >
                  <span>Open Live Dashboard</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/drive-mode')}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg bg-[#0A1729]/72 backdrop-blur-md border border-sky-200/18 text-white hover:border-sky-300/55 hover:bg-[#0E2038]/85 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Navigation className="w-4 h-4 text-sky-300" />
                  <span>Co-Pilot Cockpit</span>
                </button>
              </div>

              <p className="mt-6 text-[11px] sm:text-xs text-slate-400 tracking-wide">
                Open-Meteo Live · OSRM Highway ETA · Hindi &amp; English Voice HUD
              </p>
            </div>

            {/* Right Hero Highlight — Sleek Live Telemetry Panel */}
            <div className="md:col-span-5">
              <div className="frost-card rounded-2xl p-5 space-y-5">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0 animate-pulse" />
                    <p className="text-sm font-semibold text-white truncate">
                      {liveData?.location.display_name ?? selectedCity}
                    </p>
                  </div>
                  <MapPin className="w-4 h-4 text-sky-300/80 shrink-0" />
                </div>

                {loading ? (
                  <div className="space-y-4 py-2">
                    <div className="h-10 w-28 ice-shimmer rounded-lg" />
                    <div className="h-2 w-full ice-shimmer rounded-full" />
                    <div className="grid grid-cols-3 gap-3 pt-2">
                      <div className="h-10 ice-shimmer rounded-md" />
                      <div className="h-10 ice-shimmer rounded-md" />
                      <div className="h-10 ice-shimmer rounded-md" />
                    </div>
                  </div>
                ) : error || !liveData ? (
                  <div className="py-4 text-xs text-amber-200 flex items-center justify-between gap-3">
                    <span className="inline-flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      {error ?? 'Live observation unavailable.'}
                    </span>
                    <button
                      type="button"
                      onClick={() => loadSnapshot(selectedCity)}
                      className="text-sky-300 hover:underline shrink-0 cursor-pointer"
                    >
                      Retry
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="space-y-2.5">
                      <div className="flex items-baseline justify-between gap-2">
                        <div className="flex items-baseline gap-1.5">
                          <span className={`font-mono text-4xl font-bold tabular-nums leading-none ${riskTokens?.textClass}`}>
                            {liveData.risk.risk_score ?? '—'}
                          </span>
                          <span className="text-xs font-mono text-slate-400">/100</span>
                        </div>
                        <span className={`text-xs font-mono font-semibold tracking-wider ${riskTokens?.textClass}`}>
                          {liveData.risk.risk_category}
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-white/8 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-emerald-400 via-amber-300 to-red-400 transition-all duration-500"
                          style={{ width: `${Math.min(100, Math.max(4, liveData.risk.risk_score ?? 0))}%` }}
                        />
                      </div>
                      <p className="text-[11px] text-slate-400">
                        {liveData.weather.condition_label} · Updated{' '}
                        {formatTimestamp(liveData.weather.observed_at).split(',')[1]?.trim() ??
                          formatTimestamp(liveData.weather.observed_at)}
                      </p>
                    </div>

                    <div className="grid grid-cols-3 divide-x divide-sky-200/10 py-3 border-y border-sky-200/10 text-center">
                      <div className="px-2">
                        <p className="text-[10px] text-slate-400 uppercase tracking-wider">Vis</p>
                        <p className="mt-1 font-mono text-sm font-semibold tabular-nums text-white">
                          {formatVisibility(liveData.weather.visibility_meters)}
                        </p>
                      </div>
                      <div className="px-2">
                        <p className="text-[10px] text-slate-400 uppercase tracking-wider">Temp</p>
                        <p className="mt-1 font-mono text-sm font-semibold tabular-nums text-white">
                          {formatTemperature(liveData.weather.temperature_c)}
                        </p>
                      </div>
                      <div className="px-2">
                        <p className="text-[10px] text-slate-400 uppercase tracking-wider">Humidity</p>
                        <p className="mt-1 font-mono text-sm font-semibold tabular-nums text-sky-100">
                          {formatHumidity(liveData.weather.relative_humidity_pct)}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1">
                      {QUICK_WINTER_LOCATIONS.slice(0, 5).map((item) => (
                        <button
                          key={item.name}
                          type="button"
                          onClick={() => setSelectedCity(item.name)}
                          className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                            selectedCity === item.name
                              ? 'bg-sky-300/20 text-sky-100'
                              : 'text-slate-400 hover:text-white hover:bg-sky-200/8'
                          }`}
                        >
                          {item.name}
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Asymmetric Editorial Bento Showcase */}
      <section className="relative z-10 max-w-[1260px] mx-auto px-4 sm:px-6 lg:px-8 py-14 lg:py-16 w-full space-y-10">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="max-w-xl">
            <p className="text-xs font-medium text-sky-300">Core Features</p>
            <h2 className="mt-1.5 font-display text-2xl sm:text-3xl font-bold text-white tracking-tight">
              Built for foggy winter drives
            </h2>
          </div>
          <Link
            to="/risk-assessment"
            className="text-sm font-medium text-sky-300 hover:text-sky-200 whitespace-nowrap"
          >
            See live score →
          </Link>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          {/* Featured Wide Photo Card — Highway ETA Route */}
          <Link
            to="/map"
            className="lg:col-span-7 group relative rounded-2xl overflow-hidden frost-card frost-card-hover min-h-[260px] flex flex-col justify-end"
          >
            {!aerialImgError ? (
              <img
                src={AERIAL_IMAGE_PATH}
                alt="Aerial winter highway corridor passing through morning fog banks"
                referrerPolicy="no-referrer"
                onError={() => setAerialImgError(true)}
                className="absolute inset-0 w-full h-full object-cover opacity-52 group-hover:scale-[1.03] transition-transform duration-500"
              />
            ) : (
              <div className="absolute inset-0 bg-gradient-to-br from-[#0F2746] to-[#081526]" />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-[#060E1A] via-[#060E1A]/65 to-transparent" />
            <div className="relative p-6 sm:p-8 space-y-2 max-w-lg">
              <div className="inline-flex items-center gap-2 text-xs font-medium text-sky-300">
                <Route className="w-4 h-4" />
                <span>Route Forecast</span>
              </div>
              <h3 className="font-display text-xl sm:text-2xl font-bold text-white">
                01. Highway Fog Routing
              </h3>
              <p className="text-sm text-sky-100/80 leading-relaxed">
                Pick the safest departure hour with live fog scores along your route.
              </p>
              <span className="inline-flex items-center gap-1.5 pt-1 text-xs font-semibold text-sky-200 group-hover:text-white">
                Open route map <ArrowRight className="w-3.5 h-3.5" />
              </span>
            </div>
          </Link>

          {/* Featured Cockpit Card — Co-Pilot HUD */}
          <Link
            to="/drive-mode"
            className="lg:col-span-5 group frost-card frost-card-hover rounded-2xl p-6 sm:p-8 flex flex-col justify-between gap-6"
          >
            <div className="space-y-2">
              <div className="inline-flex items-center gap-2 text-xs font-medium text-sky-300">
                <Navigation className="w-4 h-4" />
                <span>Hands-Free Cockpit</span>
              </div>
              <h3 className="font-display text-xl sm:text-2xl font-bold text-white">
                02. Co-Pilot Driving Mode
              </h3>
              <p className="text-sm text-slate-300 leading-relaxed">
                Live speed alerts, Hindi &amp; English voice warnings, and one-tap SOS.
              </p>
            </div>

            {/* Clean inline visual motif */}
            <div className="frost-inset rounded-xl px-4 py-3.5 flex items-center justify-between gap-4">
              <div>
                <p className="text-[11px] text-slate-400">Active Mode</p>
                <p className="font-mono text-sm font-semibold text-emerald-300 tabular-nums mt-0.5">
                  Low-Beam · Safe Speed
                </p>
              </div>
              <span className="text-xs font-semibold text-sky-200 group-hover:text-white whitespace-nowrap">
                Launch HUD →
              </span>
            </div>
          </Link>

          {/* Bottom 3 Balanced Cards */}
          <Link
            to="/risk-assessment"
            className="lg:col-span-4 group frost-card frost-card-hover rounded-2xl p-6 flex flex-col justify-between gap-5"
          >
            <div>
              <CloudFog className="w-5 h-5 text-sky-300" />
              <h3 className="mt-4 font-display text-lg font-semibold text-white">
                03. Clear Risk Score
              </h3>
              <p className="mt-1.5 text-sm text-slate-300/90 leading-relaxed">
                A simple 0–100 fog score built straight from live weather data.
              </p>
            </div>
            <span className="text-xs font-semibold text-sky-300 group-hover:text-white">
              View breakdown →
            </span>
          </Link>

          <Link
            to="/community"
            className="lg:col-span-4 group frost-card frost-card-hover rounded-2xl p-6 flex flex-col justify-between gap-5"
          >
            <div>
              <Camera className="w-5 h-5 text-sky-300" />
              <h3 className="mt-4 font-display text-lg font-semibold text-white">
                04. Photo &amp; Road Reports
              </h3>
              <p className="mt-1.5 text-sm text-slate-300/90 leading-relaxed">
                Upload road photos for instant fog checks and live driver updates.
              </p>
            </div>
            <span className="text-xs font-semibold text-sky-300 group-hover:text-white">
              Open feed →
            </span>
          </Link>

          <Link
            to="/assistant"
            className="lg:col-span-4 group frost-card frost-card-hover rounded-2xl p-6 flex flex-col justify-between gap-5"
          >
            <div>
              <MessageSquare className="w-5 h-5 text-sky-300" />
              <h3 className="mt-4 font-display text-lg font-semibold text-white">
                05. Hindi &amp; English Advisor
              </h3>
              <p className="mt-1.5 text-sm text-slate-300/90 leading-relaxed">
                Ask about any city or highway route in your own language.
              </p>
            </div>
            <span className="text-xs font-semibold text-sky-300 group-hover:text-white">
              Ask now →
            </span>
          </Link>
        </div>

        {/* Dedicated About Team Aether Section */}
        <section
          id="team-aether"
          aria-labelledby="team-aether-heading"
          className="frost-card rounded-2xl p-6 sm:p-8 space-y-6"
        >
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-5">
            <div className="max-w-3xl space-y-2.5">
              <p className="text-xs font-medium text-sky-300">About Team Aether</p>
              <h2
                id="team-aether-heading"
                className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight"
              >
                Built with Heart, Purpose &amp; Late Nights
              </h2>
              <p className="text-sm text-slate-300 leading-relaxed">
                Every winter across India, dense highway fog turns ordinary morning commutes into
                dangerous guesswork. As <strong className="text-white">Team Aether</strong>, we came
                together for the AWS Winter Hackathon with one honest goal: build something
                genuinely useful that helps riders, drivers, and families reach home safely.
              </p>
              <p className="text-sm text-slate-400 leading-relaxed">
                From real-time weather pipelines and zero-hallucination risk math to AWS Bedrock AI,
                Hindi/English voice alerts, and one-tap SOS — every screen of FogGuard AI reflects
                hours of teamwork, testing, and care for the people on the road.
              </p>
            </div>
            <Link
              to="/about"
              className="frost-inset inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-sky-200 hover:text-white hover:border-sky-300/60 rounded-lg transition-colors whitespace-nowrap shrink-0 self-start sm:self-end"
            >
              <span>Read our story</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-3 border-t border-sky-200/12">
            {[
              { num: '01', name: 'Vedic Kumar', initials: 'VK' },
              { num: '02', name: 'Sumit Kumar Jha', initials: 'SJ' },
              { num: '03', name: 'Aman Kumar', initials: 'AK' },
            ].map((member) => (
              <div
                key={member.name}
                className="frost-inset rounded-xl p-5 flex items-center gap-4"
              >
                <div className="w-11 h-11 rounded-full bg-sky-300/15 border border-sky-300/35 flex items-center justify-center font-display text-sm font-bold text-sky-200 shrink-0">
                  {member.initials}
                </div>
                <div className="min-w-0">
                  <p className="font-display text-base font-semibold text-white truncate">
                    {member.name}
                  </p>
                  <p className="text-xs text-slate-400">
                    Co-Creator · Team Aether ({member.num})
                  </p>
                </div>
              </div>
            ))}
          </div>

          <div className="pt-2 border-t border-sky-200/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
            <p className="text-sky-200/85">
              One mission — clearer roads, smarter decisions, and safer winters for everyone.
            </p>
            <p className="text-slate-400">
              What&apos;s next: Dedicated Android &amp; iOS mobile app coming soon.
            </p>
          </div>
        </section>
      </section>

      {/* Quiet Footer */}
      <footer className="relative z-10 mt-auto border-t border-sky-200/12 bg-[#040A14]">
        <div className="max-w-[1260px] mx-auto px-4 sm:px-6 lg:px-8 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-400">
          <div className="flex items-center gap-2 text-sky-100/90">
            <ShieldCheck className="w-4 h-4 text-sky-300" />
            <span>FogGuard AI · AWS Bedrock &amp; DynamoDB · Team Aether</span>
          </div>
          <div className="flex flex-wrap items-center gap-5">
            <PWAInstallButton compact />
            <Link to="/dashboard" className="hover:text-white transition-colors">Dashboard</Link>
            <Link to="/map" className="hover:text-white transition-colors">Map</Link>
            <Link to="/drive-mode" className="hover:text-white transition-colors">Co-Pilot</Link>
            <Link to="/alerts" className="hover:text-white transition-colors">Alerts</Link>
            <Link to="/analytics" className="hover:text-white transition-colors">Analytics</Link>
            <Link to="/about" className="hover:text-white transition-colors">About</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
