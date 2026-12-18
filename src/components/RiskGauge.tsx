import React from 'react';
import type { FogRiskResult } from '../types/fogguard';
import { getRiskTokens } from '../utils/formatters';

interface RiskGaugeProps {
  risk: FogRiskResult;
  compact?: boolean;
}

export function RiskGauge({ risk, compact = false }: RiskGaugeProps) {
  const tokens = getRiskTokens(risk.risk_category);
  const score = risk.risk_score;
  const pct = score !== null ? Math.max(0, Math.min(100, score)) : 0;

  const radius = compact ? 52 : 66;
  const strokeWidth = compact ? 8 : 10;
  const circumference = Math.PI * radius;
  const dashOffset = circumference - (pct / 100) * circumference;

  return (
    <div className="flex flex-col items-center">
      <div className="relative flex flex-col items-center justify-center">
        <svg
          width={(radius + strokeWidth) * 2}
          height={radius + strokeWidth + 12}
          viewBox={`0 0 ${(radius + strokeWidth) * 2} ${radius + strokeWidth + 12}`}
          aria-label={`Fog risk score ${score !== null ? `${score} out of 100` : 'indeterminate'}, category ${tokens.label}`}
        >
          <path
            d={`M ${strokeWidth} ${radius + strokeWidth} A ${radius} ${radius} 0 0 1 ${radius * 2 + strokeWidth} ${radius + strokeWidth}`}
            fill="none"
            stroke="rgba(148, 195, 232, 0.14)"
            strokeWidth={strokeWidth}
            strokeLinecap="round"
          />
          {score !== null && (
            <path
              d={`M ${strokeWidth} ${radius + strokeWidth} A ${radius} ${radius} 0 0 1 ${radius * 2 + strokeWidth} ${radius + strokeWidth}`}
              fill="none"
              stroke={tokens.hex}
              strokeWidth={strokeWidth}
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
              style={{ transition: 'stroke-dashoffset 350ms cubic-bezier(0.16, 1, 0.3, 1)' }}
            />
          )}
        </svg>

        <div className="absolute bottom-1 flex flex-col items-center">
          <span
            className={`font-mono font-semibold tabular-nums leading-none ${
              compact ? 'text-2xl' : 'text-4xl'
            } text-white`}
          >
            {score !== null ? score : '—'}
          </span>
          <span className="text-[11px] font-mono text-slate-400 mt-1">
            {score !== null ? 'of 100' : 'Data Missing'}
          </span>
        </div>
      </div>

      <div className="mt-3 text-center space-y-1">
        <p className={`text-sm font-semibold tracking-wide ${tokens.textClass}`}>
          {tokens.label}
        </p>
        <p className="text-xs text-slate-400">
          Confidence: <span className="text-slate-200 font-medium">{risk.confidence}</span>
          {' · '}
          Estimated Indicator
        </p>
      </div>
    </div>
  );
}
