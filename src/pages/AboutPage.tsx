import React, { useState } from 'react';
import AERIAL_IMAGE_PATH from '../assets/images/fog_corridor_aerial_1797564866133.jpg';

export function AboutPage() {
  const [imgErr, setImgErr] = useState(false);

  return (
    <div className="space-y-8">
      <section className="relative rounded-xl overflow-hidden frost-card">
        <div className="h-52 sm:h-60 relative">
          {!imgErr ? (
            <img
              src={AERIAL_IMAGE_PATH}
              alt="Aerial view of a winter highway corridor crossing low-lying morning radiation fog"
              referrerPolicy="no-referrer"
              onError={() => setImgErr(true)}
              className="w-full h-full object-cover opacity-58"
            />
          ) : (
            <div className="w-full h-full bg-gradient-to-br from-[#0F2442] to-[#08111E]" />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-[#0D1A2D] via-[#0D1A2D]/55 to-transparent" />
          <div className="absolute bottom-5 left-6 right-6">
            <p className="text-xs font-medium text-sky-300">
              Team Aether · AWS Winter Hackathon
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-white mt-1 tracking-tight">
              FogGuard AI
            </h2>
          </div>
        </div>

        <div className="p-6 text-sm text-slate-300 leading-relaxed max-w-3xl">
          Live winter road safety powered by <strong className="text-white">AWS Bedrock (Amazon Nova)</strong>,{' '}
          <strong className="text-white">Amazon DynamoDB</strong>, and transparent weather risk scoring — free and
          ready without login.
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="frost-card rounded-xl p-6 space-y-4">
          <div className="space-y-1">
            <p className="text-xs font-medium text-sky-300">Cloud &amp; AI Stack</p>
            <h3 className="font-display text-lg font-semibold text-white">
              Powered by AWS Architecture
            </h3>
          </div>
          <dl className="divide-y divide-sky-200/10 text-xs">
            {[
              [
                'Amazon Bedrock (Nova Lite · Tool-Calling)',
                'Converse API with toolConfig autonomously invokes live weather, highway routing, and alert tools plus multimodal fog vision.',
              ],
              [
                'Amazon DynamoDB',
                'Stores community road reports (with server-side dedupe), threshold alerts, and weather observations.',
              ],
              [
                'Amazon S3 & Amazon SNS',
                'Optional private S3 archival for analyzed dashcam photos and SNS alert publishing for HIGH/CRITICAL fog events.',
              ],
              [
                'Infrastructure as Code (AWS SAM)',
                'Deployable infrastructure/template.yaml provisions DynamoDB, S3, SNS, and least-privilege Bedrock IAM policies.',
              ],
              [
                'Deterministic Risk Engine + Open-Meteo & OSRM',
                'Zero-hallucination 0–100 fog scoring built from live visibility, dew point, and real highway route curves.',
              ],
            ].map(([k, v]) => (
              <div key={k} className="py-3 space-y-1">
                <dt className="font-medium text-sky-200">{k}</dt>
                <dd className="text-slate-400 leading-relaxed">{v}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="frost-card rounded-xl p-6 space-y-4">
          <div className="space-y-1">
            <p className="text-xs font-medium text-sky-300">Transparent Scoring</p>
            <h3 className="font-display text-lg font-semibold text-white">
              How the Risk Score Works (0–100)
            </h3>
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            <strong className="text-emerald-400">0–24 Low</strong> ·{' '}
            <strong className="text-amber-400">25–49 Moderate</strong> ·{' '}
            <strong className="text-orange-400">50–74 High</strong> ·{' '}
            <strong className="text-red-400">75–100 Critical</strong>. Missing readings are never guessed.
          </p>
          <dl className="divide-y divide-sky-200/10 text-xs">
            {[
              ['Visibility (40 pts)', '< 200 m gives peak 40 pts'],
              ['Humidity (18 pts)', '95%+ near-saturation air'],
              ['Dew Point Spread (18 pts)', 'T − Td ≤ 1.0°C signals condensation'],
              ['Temperature (10 pts)', 'Cold regimes below 10°C'],
              ['Wind Speed (8 pts)', 'Calm winds ≤ 5 km/h trap fog'],
              ['Precipitation (6 pts)', 'Light drizzle adds glare'],
            ].map(([k, v]) => (
              <div key={k} className="py-2.5 flex items-center justify-between gap-4">
                <dt className="font-medium text-white">{k}</dt>
                <dd className="text-slate-400 text-right tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>

      <section className="frost-card rounded-xl p-6 sm:p-8 space-y-6">
        <div className="space-y-2.5 max-w-3xl">
          <p className="text-xs font-medium text-sky-300">About Team Aether</p>
          <h3 className="font-display text-xl sm:text-2xl font-bold text-white tracking-tight">
            Built with Heart, Purpose &amp; Late Nights
          </h3>
          <p className="text-sm text-slate-300 leading-relaxed">
            Every winter across India, dense highway fog turns ordinary morning commutes into
            dangerous guesswork. As <strong className="text-white">Team Aether</strong>, we came
            together for the AWS Winter Hackathon with one honest goal: build something genuinely
            useful that helps riders, drivers, and families reach home safely.
          </p>
          <p className="text-sm text-slate-400 leading-relaxed">
            From real-time weather pipelines and zero-hallucination risk math to AWS Bedrock AI,
            Hindi/English voice alerts, and one-tap SOS — every screen of FogGuard AI reflects
            hours of teamwork, testing, and care for the people on the road.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-3 border-t border-sky-200/10">
          {[
            { num: '01', name: 'Vedic Kumar', initials: 'VK' },
            { num: '02', name: 'Sumit Kumar Jha', initials: 'SJ' },
            { num: '03', name: 'Aman Kumar', initials: 'AK' },
          ].map((member) => (
            <div
              key={member.name}
              className="frost-inset rounded-xl p-4 sm:p-5 flex items-center gap-3.5"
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
    </div>
  );
}
