import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Send, Loader2, AlertTriangle, RotateCcw, Route } from 'lucide-react';
import { AgentPipelinePanel } from '../components/AgentPipelinePanel';
import { MarkdownMessage } from '../components/MarkdownMessage';
import { VoiceBriefingButton } from '../components/VoiceBriefingButton';
import { sendAssistantMessage } from '../services/api';
import type { AssistantChatResponse, AssistantProviderChoice } from '../types/fogguard';
import { formatTimestamp, formatVisibility, getRiskTokens } from '../utils/formatters';

interface ChatEntry {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
  meta?: AssistantChatResponse;
}

const EXAMPLE_PROMPTS = [
  'Is it safe to travel from Deoghar to Bhagalpur today?',
  'What is the current fog risk in Deoghar?',
  'What precautions should I take while driving in dense fog?',
  'Should I avoid travelling during extremely low visibility?',
  'घने कोहरे में देवघर से भागलपुर यात्रा करना कितना सुरक्षित है?',
];

export function AssistantPage() {
  const [messages, setMessages] = useState<ChatEntry[]>([]);
  const [input, setInput] = useState('');
  const [contextLocation, setContextLocation] = useState('');
  const [provider, setProvider] = useState<AssistantProviderChoice>('auto');
  const [loading, setLoading] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!loading) {
      setElapsedSec(0);
      return;
    }
    const timer = setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [loading]);

  const submitQuery = async (queryText: string) => {
    const trimmed = queryText.trim();
    if (!trimmed || loading) return;

    setError(null);
    const userEntry: ChatEntry = {
      id: `u_${Date.now()}`,
      role: 'user',
      text: trimmed,
      timestamp: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, userEntry]);
    setInput('');
    setLoading(true);

    try {
      const response = await sendAssistantMessage({
        message: trimmed,
        location: contextLocation.trim() || undefined,
        provider,
      });
      const assistantEntry: ChatEntry = {
        id: `a_${Date.now()}`,
        role: 'assistant',
        text: response.reply,
        timestamp: response.timestamp,
        meta: response,
      };
      setMessages((prev) => [...prev, assistantEntry]);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'FogGuard Safety Assistant could not process your question.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    submitQuery(input);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <section className="lg:col-span-8 frost-card rounded-xl flex flex-col min-h-[620px]">
        <div className="p-5 border-b border-sky-200/12 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold text-white">
              FogGuard Safety Assistant
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              English &amp; Hindi · Grounded in live Open-Meteo &amp; deterministic risk scoring
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={provider}
              onChange={(e) => setProvider(e.target.value as AssistantProviderChoice)}
              aria-label="Select AI engine"
              className="bg-[#07101D] border border-sky-200/18 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-sky-300 cursor-pointer"
            >
              <option value="auto">Auto (Bedrock Agent → Fallback)</option>
              <option value="bedrock">AWS Bedrock Agent (Nova)</option>
              <option value="deterministic">Deterministic Rules</option>
            </select>
            <input
              type="text"
              value={contextLocation}
              onChange={(e) => setContextLocation(e.target.value)}
              placeholder="Optional city (e.g. Deoghar)"
              aria-label="Optional default location context"
              className="sm:w-44 bg-[#07101D] border border-sky-200/18 rounded-lg px-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-300"
            />
            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setMessages([]);
                  setError(null);
                }}
                title="Clear conversation"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-slate-300 hover:text-white border border-sky-200/18 hover:border-sky-300/50 rounded-lg cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Clear</span>
              </button>
            )}
          </div>
        </div>

        <div className="flex-1 p-5 space-y-5 overflow-y-auto max-h-[540px]">
          {messages.length === 0 ? (
            <div className="py-10 space-y-6">
              <div className="max-w-lg">
                <h3 className="font-display text-base font-semibold text-white">
                  Ask about fog conditions, winter routes, or safe driving practices
                </h3>
                <p className="text-sm text-slate-400 mt-1.5 leading-relaxed">
                  For route queries like &ldquo;Deoghar to Bhagalpur&rdquo;, FogGuard retrieves live
                  Open-Meteo weather for both cities, calculates deterministic fog risk indicators,
                  and explicitly discloses unavailable mid-route highway visibility.
                </p>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-medium text-slate-400">Try an example query:</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {EXAMPLE_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => submitQuery(prompt)}
                      className="frost-inset text-left p-3 rounded-lg hover:border-sky-300/50 text-xs text-slate-200 hover:text-white transition-colors cursor-pointer leading-relaxed"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${
                  msg.role === 'user' ? 'items-end' : 'items-start'
                } space-y-2`}
              >
                <div
                  className={`max-w-[92%] rounded-xl px-4 py-3.5 text-sm leading-relaxed ${
                    msg.role === 'user'
                      ? 'bg-sky-300/14 border border-sky-300/32 text-white whitespace-pre-line'
                      : 'frost-inset text-slate-100 w-full'
                  }`}
                >
                  {msg.role === 'assistant' ? (
                    <MarkdownMessage content={msg.text} />
                  ) : (
                    msg.text
                  )}

                  {msg.meta && msg.meta.assessments.length > 0 && (
                    <div className="mt-4 pt-3.5 border-t border-sky-200/12 grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {msg.meta.assessments.map((item) => {
                        const tokens = item.risk ? getRiskTokens(item.risk.risk_category) : null;
                        return (
                          <div
                            key={item.location}
                            className="p-3 rounded-lg bg-[#0D1C31]/80 border border-sky-200/14 text-xs space-y-1"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-white truncate">
                                {item.location}
                              </span>
                              {item.risk && (
                                <span className={`font-mono font-semibold ${tokens?.textClass}`}>
                                  {item.risk.risk_category}
                                  {item.risk.risk_score !== null ? ` (${item.risk.risk_score})` : ''}
                                </span>
                              )}
                            </div>
                            {item.weather ? (
                              <p className="text-slate-400 font-mono tabular-nums">
                                Vis {formatVisibility(item.weather.visibility_meters)} ·{' '}
                                {item.weather.temperature_c !== null
                                  ? `${item.weather.temperature_c.toFixed(1)}°C`
                                  : 'N/A'}{' '}
                                ·{' '}
                                {item.weather.relative_humidity_pct !== null
                                  ? `${Math.round(item.weather.relative_humidity_pct)}% RH`
                                  : 'N/A'}
                              </p>
                            ) : (
                              <p className="text-amber-300">Live weather unavailable</p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {msg.meta?.routeSummary && (
                    <div className="mt-3 px-3.5 py-2.5 rounded-lg bg-sky-400/10 border border-sky-300/25 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 text-sky-100">
                        <Route className="w-3.5 h-3.5 text-sky-300 shrink-0" />
                        <span>
                          <strong className="font-semibold">
                            {msg.meta.routeSummary.origin} → {msg.meta.routeSummary.destination}
                          </strong>{' '}
                          <span className="font-mono text-sky-200/90">
                            ~{msg.meta.routeSummary.distanceKm} km (
                            {Math.floor(msg.meta.routeSummary.durationMin / 60) > 0
                              ? `${Math.floor(msg.meta.routeSummary.durationMin / 60)}h ${
                                  msg.meta.routeSummary.durationMin % 60
                                }m`
                              : `${msg.meta.routeSummary.durationMin}m`}{' '}
                            ETA)
                          </span>
                        </span>
                      </div>
                      <Link
                        to="/map"
                        className="text-sky-300 hover:text-sky-100 font-medium underline underline-offset-2 whitespace-nowrap"
                      >
                        Open 5-Point Map
                      </Link>
                    </div>
                  )}

                  {msg.meta && msg.meta.unavailableDataNotices.length > 0 && (
                    <div className="mt-3 pt-3 border-t border-sky-200/12 text-xs text-amber-300 space-y-1">
                      <p className="font-semibold">Data Limit Notice:</p>
                      {msg.meta.unavailableDataNotices.map((notice, idx) => (
                        <p key={idx} className="text-amber-200/90">
                          • {notice}
                        </p>
                      ))}
                    </div>
                  )}

                  {msg.meta?.agent_trace && msg.meta.agent_trace.length > 0 && (
                    <div className="mt-3">
                      <AgentPipelinePanel
                        trace={msg.meta.agent_trace}
                        title="Agent Tool-Calling Trace"
                      />
                    </div>
                  )}

                  {msg.meta && (
                    <div className="mt-3 pt-3 border-t border-sky-200/12 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                      <span>{formatTimestamp(msg.timestamp)}</span>
                      <VoiceBriefingButton
                        text={msg.text}
                        language={msg.meta.language}
                        compact
                      />
                    </div>
                  )}
                </div>
              </div>
            ))
          )}

          {loading && (
            <div className="flex items-center gap-2.5 text-xs text-sky-300 py-2">
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              <span>
                {elapsedSec < 3
                  ? 'Fetching live Open-Meteo conditions...'
                  : `Generating grounded safety briefing (${elapsedSec}s)...`}
              </span>
            </div>
          )}

          {error && (
            <div className="p-3.5 rounded-lg bg-red-500/10 border border-red-500/35 text-xs text-red-200 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
              <span>{error}</span>
            </div>
          )}
        </div>

        <form
          onSubmit={handleSubmit}
          className="p-4 border-t border-sky-200/12 flex items-center gap-2.5"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            maxLength={600}
            placeholder="Ask in English or Hindi (e.g. Is it safe to travel from Deoghar to Bhagalpur today?)"
            aria-label="Ask FogGuard Safety Assistant"
            className="flex-1 bg-[#07101D] border border-sky-200/18 rounded-lg px-4 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-300"
          />
          <button
            type="submit"
            disabled={loading || input.trim().length < 2}
            className="ice-btn inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-lg cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Send className="w-4 h-4" />
            <span>Send</span>
          </button>
        </form>
      </section>

      <aside className="lg:col-span-4 space-y-5">
        <div className="frost-card rounded-xl p-5 space-y-3">
          <h3 className="font-display text-sm font-semibold text-white">
            Safety &amp; Transparency Guarantees
          </h3>
          <ul className="space-y-2.5 text-xs text-slate-300 leading-relaxed">
            <li>
              <strong className="text-white">Deterministic Scoring:</strong> Risk numbers come
              strictly from the meteorological risk engine, never fabricated by a language model.
            </li>
            <li>
              <strong className="text-white">Honest Route Limits:</strong> For inter-city queries,
              the assistant evaluates endpoint Open-Meteo conditions and explicitly notes when
              mid-route highway visibility is unavailable.
            </li>
            <li>
              <strong className="text-white">No Safety Guarantees:</strong> Guidance supports safer
              travel decisions but never guarantees safe road conditions.
            </li>
            <li>
              <strong className="text-white">Safe Lighting Standard:</strong> Always advises
              low-beam headlights and fog lamps — never driving with hazard flashers turned on.
            </li>
          </ul>
        </div>

        <div className="frost-card rounded-xl p-5 space-y-3">
          <h3 className="font-display text-sm font-semibold text-white">Quick Questions</h3>
          <div className="space-y-2">
            {EXAMPLE_PROMPTS.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => submitQuery(q)}
                disabled={loading}
                className="frost-inset w-full text-left px-3 py-2 rounded-lg hover:border-sky-300/50 text-xs text-slate-300 hover:text-white transition-colors cursor-pointer"
              >
                {q}
              </button>
            ))}
          </div>
        </div>
      </aside>
    </div>
  );
}
