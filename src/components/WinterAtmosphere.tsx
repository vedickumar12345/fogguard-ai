import React from 'react';

interface FlakeSpec {
  left: string;
  size: number;
  duration: number;
  delay: number;
  opacity: number;
  drift: number;
}

const FLAKES: FlakeSpec[] = [
  { left: '4%', size: 2.5, duration: 19, delay: -3, opacity: 0.36, drift: 24 },
  { left: '11%', size: 3.5, duration: 24, delay: -11, opacity: 0.28, drift: -18 },
  { left: '18%', size: 2, duration: 16, delay: -6, opacity: 0.34, drift: 14 },
  { left: '26%', size: 3, duration: 22, delay: -15, opacity: 0.26, drift: 22 },
  { left: '34%', size: 2, duration: 18, delay: -9, opacity: 0.32, drift: -14 },
  { left: '42%', size: 4, duration: 27, delay: -4, opacity: 0.2, drift: 26 },
  { left: '51%', size: 2.5, duration: 20, delay: -12, opacity: 0.34, drift: -20 },
  { left: '59%', size: 3, duration: 23, delay: -7, opacity: 0.28, drift: 16 },
  { left: '67%', size: 2, duration: 17, delay: -14, opacity: 0.35, drift: -12 },
  { left: '74%', size: 3.5, duration: 25, delay: -2, opacity: 0.24, drift: 20 },
  { left: '82%', size: 2.5, duration: 19, delay: -10, opacity: 0.32, drift: -16 },
  { left: '89%', size: 3, duration: 21, delay: -5, opacity: 0.28, drift: 18 },
  { left: '95%', size: 2, duration: 15, delay: -8, opacity: 0.3, drift: -14 },
  { left: '14%', size: 2, duration: 28, delay: -17, opacity: 0.18, drift: 12 },
  { left: '47%', size: 2.5, duration: 26, delay: -19, opacity: 0.22, drift: 15 },
  { left: '78%', size: 2, duration: 29, delay: -21, opacity: 0.2, drift: -18 },
];

export function WinterAtmosphere({ intensity = 'subtle' }: { intensity?: 'subtle' | 'hero' }) {
  const scale = intensity === 'hero' ? 1.25 : 0.72;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden select-none"
    >
      {/* Faint top frost sheen */}
      <div className="absolute inset-x-0 top-0 h-64 bg-gradient-to-b from-sky-200/[0.045] via-sky-300/[0.015] to-transparent" />

      {FLAKES.map((flake, idx) => (
        <span
          key={idx}
          className="winter-flake absolute top-0 rounded-full bg-sky-100"
          style={
            {
              left: flake.left,
              width: `${flake.size}px`,
              height: `${flake.size}px`,
              animationDuration: `${flake.duration}s`,
              animationDelay: `${flake.delay}s`,
              '--flake-opacity': String(Math.min(0.55, flake.opacity * scale)),
              '--flake-drift': `${flake.drift}px`,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
}
