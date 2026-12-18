import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  LayoutDashboard,
  ShieldAlert,
  Map as MapIcon,
  Navigation,
  Users,
  MessageSquare,
  Bell,
  BarChart3,
  Info,
  Menu,
  X,
  Home,
  Snowflake,
} from 'lucide-react';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { WinterAtmosphere } from '../components/WinterAtmosphere';

interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/risk-assessment', label: 'Fog Risk', icon: ShieldAlert },
  { to: '/map', label: 'Live Map', icon: MapIcon },
  { to: '/drive-mode', label: 'Co-Pilot Mode', icon: Navigation },
  { to: '/community', label: 'Community', icon: Users },
  { to: '/assistant', label: 'Safety Assistant', icon: MessageSquare },
  { to: '/alerts', label: 'Safety Alerts', icon: Bell },
  { to: '/analytics', label: 'Analytics', icon: BarChart3 },
  { to: '/about', label: 'About', icon: Info },
];

const ROUTE_TITLES: Record<string, string> = {
  '/dashboard': 'Intelligence Dashboard',
  '/risk-assessment': 'Fog Risk Assessment',
  '/map': 'Interactive Fog Risk Map',
  '/drive-mode': 'Co-Pilot Driving Mode',
  '/community': 'Community Fog Reporting',
  '/assistant': 'FogGuard Safety Assistant',
  '/alerts': 'Smart Safety Alerts',
  '/analytics': 'Analytics & Observations',
  '/about': 'About FogGuard AI',
};

export function AppLayout({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);

  const pageTitle = ROUTE_TITLES[location.pathname] ?? 'FogGuard AI';

  const handleBack = () => {
    if (window.history.length > 1 && location.key !== 'default') {
      navigate(-1);
    } else if (location.pathname !== '/dashboard') {
      navigate('/dashboard');
    } else {
      navigate('/');
    }
  };

  return (
    <div className="min-h-screen w-full overflow-x-clip bg-transparent text-slate-100 flex relative">
      <WinterAtmosphere intensity="subtle" />

      {/* Desktop Frosted Winter Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-62 lg:fixed lg:inset-y-0 bg-[#071222]/90 backdrop-blur-xl border-r border-sky-200/12 z-30">
        <div className="h-16 px-6 flex items-center gap-2.5 border-b border-sky-200/12">
          <Snowflake className="w-4 h-4 text-sky-300 shrink-0" />
          <Link
            to="/"
            className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap hover:text-sky-200 transition-colors"
          >
            FogGuard AI
          </Link>
        </div>

        <nav aria-label="Primary navigation" className="flex-1 px-3 py-5 space-y-1 overflow-y-auto">
          <Link
            to="/"
            className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium text-slate-300/80 hover:text-white hover:bg-sky-200/8 transition-colors whitespace-nowrap"
          >
            <Home className="w-4 h-4 shrink-0" />
            <span>Overview Home</span>
          </Link>

          <div className="pt-3 pb-1 px-3">
            <span className="text-[11px] font-medium text-sky-200/45">
              Winter Safety Modules
            </span>
          </div>

          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = location.pathname === item.to;
            return (
              <Link
                key={item.to}
                to={item.to}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-sky-300/14 text-sky-200 border border-sky-300/20'
                    : 'text-slate-300 border border-transparent hover:text-white hover:bg-sky-200/8'
                }`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    active ? 'text-sky-300' : 'text-slate-400'
                  }`}
                />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="p-4 border-t border-sky-200/12 text-xs text-slate-400 space-y-2.5">
          <PWAInstallButton />
          <div className="space-y-0.5">
            <p className="text-sky-100/90 font-medium">Predict. Decide. Act. Protect.</p>
            <p>Winter road safety · Installable PWA</p>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#040A14]/80 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative w-72 max-w-[82vw] bg-[#071222] border-r border-sky-200/15 flex flex-col z-10">
            <div className="h-14 px-5 flex items-center justify-between border-b border-sky-200/12">
              <Link
                to="/"
                onClick={() => setMobileOpen(false)}
                className="flex items-center gap-2 font-display text-base font-bold text-white"
              >
                <Snowflake className="w-4 h-4 text-sky-300" />
                <span>FogGuard AI</span>
              </Link>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="Close navigation menu"
                className="p-2 text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
              <Link
                to="/"
                onClick={() => setMobileOpen(false)}
                className="flex items-center gap-3 px-3 py-3 rounded-lg text-sm font-medium text-slate-300 hover:text-white hover:bg-sky-200/8"
              >
                <Home className="w-4 h-4" />
                <span>Overview Home</span>
              </Link>
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = location.pathname === item.to;
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    onClick={() => setMobileOpen(false)}
                    className={`flex items-center gap-3 px-3 py-3 rounded-lg text-sm font-medium ${
                      active
                        ? 'bg-sky-300/14 text-sky-200'
                        : 'text-slate-300 hover:text-white hover:bg-sky-200/8'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
            <div className="p-4 border-t border-sky-200/12">
              <PWAInstallButton />
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="relative z-10 flex-1 lg:pl-62 min-w-0 flex flex-col min-h-screen">
        <header className="sticky top-0 z-20 h-14 lg:h-16 bg-[#060E1A]/78 backdrop-blur-xl border-b border-sky-200/8 px-3 sm:px-6 lg:px-8 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={handleBack}
              aria-label="Go back to previous page"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-sky-200/12 bg-[#0A1729]/70 text-sky-100 hover:border-sky-300/50 hover:text-white transition-colors cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-4 h-4 text-sky-300" />
              <span className="text-xs font-medium hidden sm:inline">Back</span>
            </button>
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-1.5 text-slate-300 hover:text-white rounded-lg shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <Link
                to="/"
                className="text-sky-200/55 hover:text-sky-100 transition-colors hidden sm:inline whitespace-nowrap"
              >
                FogGuard AI
              </Link>
              <span className="text-sky-200/20 hidden sm:inline">/</span>
              <h1 className="font-display text-sm sm:text-base font-semibold text-white truncate">
                {pageTitle}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <Link
              to="/drive-mode"
              className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-sky-200/14 text-sky-100 hover:border-sky-300/50 hover:bg-sky-300/8 transition-colors whitespace-nowrap shrink-0"
            >
              <Navigation className="w-3.5 h-3.5 text-sky-300" />
              <span>Co-Pilot HUD</span>
            </Link>
            <Link
              to="/map"
              className="ice-btn inline-flex items-center px-3 sm:px-3.5 py-1.5 sm:py-2 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0"
            >
              Live Map
            </Link>
          </div>
        </header>

        <main className="flex-1 px-4 sm:px-6 lg:px-8 pt-6 pb-24 lg:py-8 max-w-[1340px] w-full mx-auto">
          <div key={location.pathname} className="page-enter">
            {children}
          </div>
        </main>

        {/* Thumb-Friendly Mobile Bottom Navigation Bar */}
        <nav
          aria-label="Mobile quick navigation"
          className="lg:hidden fixed bottom-0 inset-x-0 z-30 h-16 bg-[#061120]/90 backdrop-blur-xl border-t border-sky-200/10 grid grid-cols-5 px-1"
        >
          {[
            { to: '/dashboard', label: 'Home', icon: LayoutDashboard },
            { to: '/map', label: 'Map', icon: MapIcon },
            { to: '/drive-mode', label: 'Co-Pilot', icon: Navigation },
            { to: '/assistant', label: 'Assistant', icon: MessageSquare },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = location.pathname === tab.to;
            return (
              <Link
                key={tab.to}
                to={tab.to}
                className={`relative flex flex-col items-center justify-center gap-1 text-[10px] font-medium transition-colors ${
                  active ? 'text-sky-300' : 'text-slate-400 hover:text-white'
                }`}
              >
                {active && (
                  <span className="absolute top-1.5 w-1 h-1 rounded-full bg-sky-300" />
                )}
                <Icon className={`w-4 h-4 ${active ? 'text-sky-300' : 'text-slate-400'}`} />
                <span className="whitespace-nowrap">{tab.label}</span>
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="flex flex-col items-center justify-center gap-1 text-[10px] font-medium text-slate-400 hover:text-white transition-colors cursor-pointer"
          >
            <Menu className="w-4 h-4" />
            <span>Menu</span>
          </button>
        </nav>
      </div>
    </div>
  );
}
