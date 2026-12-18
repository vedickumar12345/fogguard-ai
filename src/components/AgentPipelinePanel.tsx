import React, { useState } from 'react';
import { ChevronDown, ChevronUp, GitBranch, CheckCircle2, AlertCircle } from 'lucide-react';
import type { AgentTraceStep } from '../types/fogguard';

interface AgentPipelinePanelProps {
  trace: AgentTraceStep[];
  title?: string;
  defaultExpanded?: boolean;
}

export function AgentPipelinePanel({
  trace,
  title = 'Multi-Agent Decision Pipeline',
  defaultExpanded = false,
}: AgentPipelinePanelProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);

  if (!trace.length) return null;

  const totalMs = trace.reduce((sum, step) => sum + step.duration_ms, 0);
  const fallbackCount = trace.filter((s) => s.status === 'fallback').length;

  return (
    <section className="frost-card rounded-xl overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
        className="w-full px-5 py-4 flex flex-wrap items-center justify-between gap-3 text-left hover:bg-sky-200/[0.04] transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <GitBranch className="w-4 h-4 text-sky-300 shrink-0" />
          <div className="min-w-0">
            <h3 className="font-display text-sm font-semibold text-white">
              {title}
            </h3>
            <p className="text-xs text-slate-400 mt-0.5 tabular-nums">
              {trace.length} agents executed · {totalMs} ms total
              {fallbackCount > 0 ? ` · ${fallbackCount} fallback` : ' · all primary'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs font-medium text-sky-200 shrink-0">
          <span>{expanded ? 'Hide trace' : 'Inspect trace'}</span>
          {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </div>
      </button>

      {expanded && (
        <div className="px-5 pb-5 pt-2 border-t border-sky-200/10">
          <ol className="divide-y divide-sky-200/10">
            {trace.map((step, idx) => {
              const isFallback = step.status === 'fallback';
              return (
                <li
                  key={step.id}
                  className="py-3 flex flex-col sm:flex-row sm:items-start justify-between gap-2"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <span className="font-mono text-xs text-sky-200/50 mt-0.5 tabular-nums w-5 shrink-0">
                      0{idx + 1}
                    </span>
                    {isFallback ? (
                      <AlertCircle className="w-4 h-4 text-amber-400 mt-0.5 shrink-0" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 mt-0.5 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-white">
                        {step.agent}{' '}
                        <span className="text-xs font-normal text-slate-400">
                          · {step.role}
                        </span>
                      </p>
                      <p className="text-xs text-slate-300 mt-0.5 leading-relaxed">
                        {step.summary}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 pl-8 sm:pl-0 shrink-0 text-xs font-mono tabular-nums">
                    <span className={isFallback ? 'text-amber-300' : 'text-emerald-300'}>
                      {isFallback ? 'Fallback' : 'Completed'}
                    </span>
                    <span className="text-slate-400">
                      {step.duration_ms === 0 ? '<1 ms' : `${step.duration_ms} ms`}
                    </span>
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </section>
  );
}
