import { BedrockRuntimeClient, ConverseCommand } from '@aws-sdk/client-bedrock-runtime';
import { GoogleGenAI } from '@google/genai';
import type { SafetyRecommendation } from './recommendationService.ts';
import type { FogRiskResult } from './riskEngine.ts';
import { hasAwsCredentials } from './storageService.ts';
import type { WeatherData } from './weatherService.ts';

export type AiProviderChoice = 'auto' | 'gemini' | 'bedrock' | 'deterministic';

export interface GroundedAssessmentItem {
  location: string;
  weather: WeatherData | null;
  risk: FogRiskResult | null;
}

export interface AssistantGenerationResult {
  reply: string;
  language: 'en' | 'hi';
  provider: string;
  providerLabel: string;
  isFallbackProvider: boolean;
  fallbackNotice?: string;
}

const DEFAULT_BEDROCK_MODEL = 'amazon.nova-lite-v1:0';
const GEMINI_MODEL = 'gemini-3.5-flash-lite';

export function getGeminiModelId(): string {
  return GEMINI_MODEL;
}

export function isGeminiConfigured(): boolean {
  return Boolean((process.env.GEMINI_API_KEY || '').trim());
}

export function isBedrockConfigured(): boolean {
  return hasAwsCredentials();
}

export function getBedrockModelId(): string {
  return (process.env.AWS_BEDROCK_MODEL_ID || DEFAULT_BEDROCK_MODEL).trim();
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please add GEMINI_API_KEY in Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function getBedrockClient(): BedrockRuntimeClient {
  if (!hasAwsCredentials()) {
    throw new Error(
      'AWS credentials are not configured. Please set AWS_REGION, AWS_ACCESS_KEY_ID, and AWS_SECRET_ACCESS_KEY in Settings > Secrets.'
    );
  }
  const region = (process.env.AWS_REGION || process.env.AWS_DEFAULT_REGION || '').trim();
  return new BedrockRuntimeClient({ region });
}

function buildSystemInstruction(language: 'en' | 'hi'): string {
  const langInstruction =
    language === 'hi'
      ? 'CRITICAL LANGUAGE RULE: The user asked in Hindi / Hinglish. You MUST respond completely in clear, natural Hindi (Devanagari script) — NOT in English. Keep numbers, units (km, m, °C, %, km/h), and risk score labels (LOW/MODERATE/HIGH/CRITICAL) accurate and easy to read.'
      : 'CRITICAL LANGUAGE RULE: The user asked in English. You MUST respond completely in clear, concise, practical English.';

  return [
    'You are the FogGuard AI Winter Road Safety Assistant.',
    langInstruction,
    'STRICT GROUNDING RULES:',
    '1. Never invent, alter, or recalculate fog risk scores, visibility distances, temperatures, or humidity values. Quote ONLY the exact Open-Meteo measurements and deterministic FogGuard Risk Engine scores supplied in the context.',
    '2. If a measurement or mid-route highway visibility is listed as unavailable in Data Limitations, explicitly state that limitation — never guess conditions between cities.',
    '3. Always advise low-beam headlights and fog lamps in fog; explicitly warn against high beams and driving with hazard flashers turned on while moving.',
    '4. Never promise or guarantee safe travel. Include a brief note that FogGuard AI provides estimated fog-risk indicators rather than official meteorological warnings.',
    '5. Keep the response crisp, actionable, and concise (3–5 short lines or bullets, under 120 words).',
  ].join('\n');
}

function buildGroundedContextPrompt(params: {
  userMessage: string;
  assessments: GroundedAssessmentItem[];
  notices: string[];
  recommendations: SafetyRecommendation[];
}): string {
  const assessmentSummary = params.assessments.length
    ? params.assessments
        .map((a) => {
          if (!a.weather || !a.risk) {
            return `- ${a.location}: Live Open-Meteo weather unavailable.`;
          }
          const vis =
            a.weather.visibility_meters !== null
              ? a.weather.visibility_meters >= 1000
                ? `${(a.weather.visibility_meters / 1000).toFixed(2)} km`
                : `${Math.round(a.weather.visibility_meters)} m`
              : 'Unavailable';
          return [
            `- ${a.location}:`,
            `  * Deterministic Fog Risk: ${a.risk.risk_score ?? 'INDETERMINATE'}/100 (${a.risk.risk_category}, confidence: ${a.risk.confidence})`,
            `  * Visibility: ${vis}`,
            `  * Temperature: ${a.weather.temperature_c !== null ? `${a.weather.temperature_c}°C` : 'Unavailable'}`,
            `  * Dew Point: ${a.weather.dew_point_c !== null ? `${a.weather.dew_point_c}°C` : 'Unavailable'}`,
            `  * Relative Humidity: ${a.weather.relative_humidity_pct !== null ? `${a.weather.relative_humidity_pct}%` : 'Unavailable'}`,
            `  * Wind: ${a.weather.wind_speed_kmh !== null ? `${a.weather.wind_speed_kmh} km/h` : 'Unavailable'}`,
            `  * Condition: ${a.weather.condition_label}`,
            `  * Engine Summary: ${a.risk.explanation}`,
          ].join('\n');
        })
        .join('\n')
    : 'No specific city/route was queried. Provide general winter fog driving guidance.';

  const noticesBlock = params.notices.length
    ? `Data Limitations:\n${params.notices.map((n) => `- ${n}`).join('\n')}`
    : 'Data Limitations: None reported for queried endpoint(s).';

  const recsBlock = params.recommendations.length
    ? `Deterministic Safety Recommendations:\n${params.recommendations
        .slice(0, 4)
        .map((r) => `- [${r.priority}] ${r.title}: ${r.detail}`)
        .join('\n')}`
    : '';

  return [
    `User Question: "${params.userMessage}"`,
    '',
    'Live Open-Meteo & Deterministic Risk Context:',
    assessmentSummary,
    '',
    noticesBlock,
    recsBlock ? `\n${recsBlock}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildDeterministicReply(params: {
  language: 'en' | 'hi';
  assessments: GroundedAssessmentItem[];
  notices: string[];
}): string {
  const lines: string[] = [];

  if (params.language === 'hi') {
    lines.push('मौजूदा मौसम और कोहरे के जोखिम का आकलन:');
    if (params.assessments.length > 0) {
      for (const a of params.assessments) {
        if (a.weather && a.risk) {
          const vis = a.weather.visibility_meters;
          const visStr =
            vis !== null
              ? vis >= 1000
                ? `${(vis / 1000).toFixed(1)} km`
                : `${Math.round(vis)} m`
              : 'उपलब्ध नहीं';
          lines.push(
            `• ${a.location}: जोखिम ${a.risk.risk_score ?? 'INDETERMINATE'}/100 (${a.risk.risk_category}), दृश्यता ${visStr}, तापमान ${a.weather.temperature_c ?? 'N/A'}°C, नमी ${a.weather.relative_humidity_pct ?? 'N/A'}%।`
          );
        } else {
          lines.push(`• ${a.location}: लाइव मौसम डेटा उपलब्ध नहीं है।`);
        }
      }
    } else {
      lines.push(
        'किसी शहर या रूट का नाम लिखें (जैसे "Deoghar" या "from Deoghar to Bhagalpur") ताकि लाइव आकलन मिल सके।'
      );
    }
    if (params.notices.length > 0) {
      lines.push('\nडेटा सीमाएं:\n' + params.notices.map((n) => `• ${n}`).join('\n'));
    }
    lines.push(
      '\nसुरक्षा सुझाव: गति कम रखें, लो-बीम हेडलाइट का उपयोग करें, और चलते समय हैज़र्ड लाइट का उपयोग न करें।'
    );
  } else {
    if (params.assessments.length > 0) {
      lines.push('Live Open-Meteo Weather & Fog Risk Assessment:');
      for (const a of params.assessments) {
        if (a.weather && a.risk) {
          const vis = a.weather.visibility_meters;
          const visStr =
            vis !== null
              ? vis >= 1000
                ? `${(vis / 1000).toFixed(1)} km`
                : `${Math.round(vis)} m`
              : 'Unavailable';
          lines.push(
            `• ${a.location}: Risk ${a.risk.risk_score ?? 'INDETERMINATE'}/100 (${a.risk.risk_category}) — Visibility ${visStr}, Temp ${a.weather.temperature_c ?? 'N/A'}°C, Humidity ${a.weather.relative_humidity_pct ?? 'N/A'}%.`
          );
        } else {
          lines.push(`• ${a.location}: Live weather unavailable.`);
        }
      }
    } else {
      lines.push(
        'Mention a city or route (for example, "Deoghar" or "from Deoghar to Bhagalpur") for live Open-Meteo assessment.'
      );
    }
    if (params.notices.length > 0) {
      lines.push('\nData Limitations:\n' + params.notices.map((n) => `• ${n}`).join('\n'));
    }
    lines.push(
      '\nSafety Guidance: Slow down, use low-beam headlights or fog lamps, maintain generous braking distance, and do not drive with hazard flashers turned on.'
    );
    lines.push(
      '\nNote: FogGuard AI provides estimated fog-risk indicators, not official meteorological warnings or travel safety guarantees.'
    );
  }

  return lines.join('\n');
}

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function generateWithGemini(
  systemInstruction: string,
  prompt: string,
  timeoutMs = 30000
): Promise<string> {
  const ai = getGeminiClient();
  const interaction = await withTimeout(
    ai.interactions.create({
      model: GEMINI_MODEL,
      input: prompt,
      system_instruction: systemInstruction,
      generation_config: { thinking_level: 'minimal', max_output_tokens: 320 },
      store: false,
    }),
    timeoutMs,
    'Google Gemini'
  );

  const text = interaction.output_text?.trim();
  if (!text) {
    throw new Error('Gemini returned an empty response.');
  }
  return text;
}

async function generateWithBedrock(
  systemInstruction: string,
  prompt: string
): Promise<{ text: string; modelId: string }> {
  const client = getBedrockClient();
  const modelId = getBedrockModelId();

  const command = new ConverseCommand({
    modelId,
    system: [{ text: systemInstruction }],
    messages: [
      {
        role: 'user',
        content: [{ text: prompt }],
      },
    ],
    inferenceConfig: {
      maxTokens: 500,
      temperature: 0.3,
    },
  });

  const response = await withTimeout(client.send(command), 20000, 'AWS Bedrock');
  const textParts = (response.output?.message?.content || [])
    .map((block) => ('text' in block && typeof block.text === 'string' ? block.text : ''))
    .filter(Boolean);
  const text = textParts.join('\n').trim();

  if (!text) {
    throw new Error(`AWS Bedrock (${modelId}) returned an empty response.`);
  }
  return { text, modelId };
}

export async function generateGroundedAssistantReply(params: {
  provider: AiProviderChoice;
  language: 'en' | 'hi';
  userMessage: string;
  assessments: GroundedAssessmentItem[];
  notices: string[];
  recommendations: SafetyRecommendation[];
}): Promise<AssistantGenerationResult> {
  const systemInstruction = buildSystemInstruction(params.language);
  const prompt = buildGroundedContextPrompt({
    userMessage: params.userMessage,
    assessments: params.assessments,
    notices: params.notices,
    recommendations: params.recommendations,
  });

  if (params.provider === 'gemini') {
    const reply = await generateWithGemini(systemInstruction, prompt);
    return {
      reply,
      language: params.language,
      provider: 'google-gemini',
      providerLabel: `Google Gemini (${GEMINI_MODEL})`,
      isFallbackProvider: false,
    };
  }

  if (params.provider === 'bedrock') {
    const { text, modelId } = await generateWithBedrock(systemInstruction, prompt);
    return {
      reply: text,
      language: params.language,
      provider: 'aws-bedrock',
      providerLabel: `AWS Bedrock (${modelId})`,
      isFallbackProvider: false,
    };
  }

  if (params.provider === 'deterministic') {
    return {
      reply: buildDeterministicReply({
        language: params.language,
        assessments: params.assessments,
        notices: params.notices,
      }),
      language: params.language,
      provider: 'deterministic-rules-engine',
      providerLabel: 'Deterministic Risk & Safety Engine',
      isFallbackProvider: false,
    };
  }

  // 'auto': Try AWS Bedrock (Amazon Nova) first -> Google Gemini -> Deterministic Engine
  if (isBedrockConfigured()) {
    try {
      const { text, modelId } = await generateWithBedrock(systemInstruction, prompt);
      return {
        reply: text,
        language: params.language,
        provider: 'aws-bedrock',
        providerLabel: `AWS Bedrock (${modelId})`,
        isFallbackProvider: false,
      };
    } catch (bedrockErr) {
      const bedrockReason =
        bedrockErr instanceof Error ? bedrockErr.message : 'AWS Bedrock request failed';
      if (isGeminiConfigured()) {
        try {
          const reply = await generateWithGemini(systemInstruction, prompt, 14000);
          return {
            reply,
            language: params.language,
            provider: 'google-gemini',
            providerLabel: `Google Gemini (${GEMINI_MODEL})`,
            isFallbackProvider: true,
            fallbackNotice:
              params.language === 'hi'
                ? 'AWS Bedrock अभी अनुपलब्ध था — लाइव उत्तर Google Gemini से दिया गया।'
                : `${bedrockReason} — switched automatically to Google Gemini (${GEMINI_MODEL}).`,
          };
        } catch {
          // Continue to deterministic rules engine below
        }
      }
      return {
        reply: buildDeterministicReply({
          language: params.language,
          assessments: params.assessments,
          notices: params.notices,
        }),
        language: params.language,
        provider: 'deterministic-rules-engine',
        providerLabel: 'Deterministic Risk & Safety Engine (Auto fallback)',
        isFallbackProvider: true,
        fallbackNotice:
          params.language === 'hi'
            ? 'AI सेवा से समय पर उत्तर नहीं मिला — लाइव Open-Meteo डेटा और नियम-आधारित सुरक्षा इंजन से उत्तर दिया गया।'
            : `${bedrockReason} — answered using live Open-Meteo data and the Deterministic Risk & Safety Engine.`,
      };
    }
  }

  if (isGeminiConfigured()) {
    try {
      const reply = await generateWithGemini(systemInstruction, prompt, 14000);
      return {
        reply,
        language: params.language,
        provider: 'google-gemini',
        providerLabel: `Google Gemini (${GEMINI_MODEL})`,
        isFallbackProvider: false,
      };
    } catch (geminiErr) {
      const geminiReason =
        geminiErr instanceof Error ? geminiErr.message : 'Google Gemini request failed';
      return {
        reply: buildDeterministicReply({
          language: params.language,
          assessments: params.assessments,
          notices: params.notices,
        }),
        language: params.language,
        provider: 'deterministic-rules-engine',
        providerLabel: 'Deterministic Risk & Safety Engine (Auto fallback)',
        isFallbackProvider: true,
        fallbackNotice:
          params.language === 'hi'
            ? 'Google Gemini से समय पर उत्तर नहीं मिला — लाइव Open-Meteo डेटा और नियम-आधारित सुरक्षा इंजन से उत्तर दिया गया।'
            : `${geminiReason} — answered using live Open-Meteo data and the Deterministic Risk & Safety Engine.`,
      };
    }
  }

  return {
    reply: buildDeterministicReply({
      language: params.language,
      assessments: params.assessments,
      notices: params.notices,
    }),
    language: params.language,
    provider: 'deterministic-rules-engine',
    providerLabel: 'Deterministic Risk & Safety Engine',
    isFallbackProvider: true,
  };
}

export interface RoadPhotoAnalysisResult {
  fogIntensity: 'Light Fog' | 'Moderate Fog' | 'Dense Fog' | 'Extremely Dense Fog';
  visibilityCategory:
    | 'Above 1 km'
    | '500 m – 1 km'
    | '200 m – 500 m'
    | 'Below 200 m'
    | 'Unknown';
  roadConditions:
    | 'Clear'
    | 'Wet / Damp'
    | 'Slippery / Frost'
    | 'Poor Lane Visibility'
    | 'Heavy Slow Traffic'
    | 'Unknown';
  hazards: string[];
  summary: string;
  confidence: 'LOW' | 'MEDIUM' | 'HIGH';
}

const VALID_INTENSITIES = new Set([
  'Light Fog',
  'Moderate Fog',
  'Dense Fog',
  'Extremely Dense Fog',
]);
const VALID_VISIBILITIES = new Set([
  'Above 1 km',
  '500 m – 1 km',
  '200 m – 500 m',
  'Below 200 m',
  'Unknown',
]);
const VALID_ROADS = new Set([
  'Clear',
  'Wet / Damp',
  'Slippery / Frost',
  'Poor Lane Visibility',
  'Heavy Slow Traffic',
  'Unknown',
]);

function parseRoadPhotoJson(
  rawText: string
): RoadPhotoAnalysisResult {
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  const jsonStart = cleaned.indexOf('{');
  const jsonEnd = cleaned.lastIndexOf('}');
  const slice = jsonStart >= 0 && jsonEnd > jsonStart ? cleaned.slice(jsonStart, jsonEnd + 1) : cleaned;
  const parsed = JSON.parse(slice) as Partial<RoadPhotoAnalysisResult>;

  return {
    fogIntensity: VALID_INTENSITIES.has(String(parsed.fogIntensity))
      ? (parsed.fogIntensity as RoadPhotoAnalysisResult['fogIntensity'])
      : 'Moderate Fog',
    visibilityCategory: VALID_VISIBILITIES.has(String(parsed.visibilityCategory))
      ? (parsed.visibilityCategory as RoadPhotoAnalysisResult['visibilityCategory'])
      : 'Unknown',
    roadConditions: VALID_ROADS.has(String(parsed.roadConditions))
      ? (parsed.roadConditions as RoadPhotoAnalysisResult['roadConditions'])
      : 'Unknown',
    hazards: Array.isArray(parsed.hazards)
      ? parsed.hazards.map((h) => String(h).slice(0, 80)).slice(0, 3)
      : [],
    summary: String(parsed.summary || 'Road visibility assessed from uploaded photo.').slice(0, 380),
    confidence:
      parsed.confidence === 'HIGH' || parsed.confidence === 'LOW' ? parsed.confidence : 'MEDIUM',
  };
}

async function analyzeRoadPhotoWithBedrock(params: {
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  base64Data: string;
}): Promise<RoadPhotoAnalysisResult & { provider: string }> {
  const client = getBedrockClient();
  const modelId = getBedrockModelId();
  const format = params.mimeType === 'image/png' ? 'png' : params.mimeType === 'image/webp' ? 'webp' : 'jpeg';
  const bytes = Uint8Array.from(Buffer.from(params.base64Data, 'base64'));

  const command = new ConverseCommand({
    modelId,
    system: [
      {
        text:
          'You are a winter road visibility safety inspector. Respond ONLY with a valid JSON object matching the requested keys, with no markdown fences or extra text.',
      },
    ],
    messages: [
      {
        role: 'user',
        content: [
          {
            image: {
              format,
              source: { bytes },
            },
          },
          {
            text:
              'Analyze this road/weather image for winter fog road safety. Return strict JSON with keys: ' +
              'fogIntensity ("Light Fog" | "Moderate Fog" | "Dense Fog" | "Extremely Dense Fog"), ' +
              'visibilityCategory ("Above 1 km" | "500 m – 1 km" | "200 m – 500 m" | "Below 200 m" | "Unknown"), ' +
              'roadConditions ("Clear" | "Wet / Damp" | "Slippery / Frost" | "Poor Lane Visibility" | "Heavy Slow Traffic" | "Unknown"), ' +
              'hazards (array of up to 3 short strings), ' +
              'summary (1-2 concise safety sentences under 240 chars; if not a clear outdoor road photo, set visibilityCategory and roadConditions to Unknown and explain honestly), ' +
              'confidence ("LOW" | "MEDIUM" | "HIGH").',
          },
        ],
      },
    ],
    inferenceConfig: {
      maxTokens: 420,
      temperature: 0.2,
    },
  });

  const response = await withTimeout(client.send(command), 25000, 'AWS Bedrock Vision');
  const rawText = (response.output?.message?.content || [])
    .map((block) => ('text' in block && typeof block.text === 'string' ? block.text : ''))
    .filter(Boolean)
    .join('\n')
    .trim();

  if (!rawText) {
    throw new Error(`AWS Bedrock (${modelId}) returned an empty image analysis.`);
  }

  return {
    ...parseRoadPhotoJson(rawText),
    provider: `aws-bedrock-vision (${modelId})`,
  };
}

export async function analyzeRoadPhoto(params: {
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  base64Data: string;
}): Promise<RoadPhotoAnalysisResult & { provider: string }> {
  // Try AWS Bedrock (Amazon Nova multimodal) first when configured
  if (isBedrockConfigured()) {
    try {
      return await analyzeRoadPhotoWithBedrock(params);
    } catch (bedrockErr) {
      if (!isGeminiConfigured()) {
        throw bedrockErr;
      }
      // Fall through to Google Gemini Vision
    }
  }

  const ai = getGeminiClient();

  const interaction = await withTimeout(
    ai.interactions.create({
      model: GEMINI_MODEL,
      input: [
        {
          type: 'image',
          mime_type: params.mimeType,
          data: params.base64Data,
        },
        {
          type: 'text',
          text:
            'Analyze this road/weather image for winter fog road safety. ' +
            'Classify fogIntensity, visibilityCategory, roadConditions, list up to 3 visible road hazards, ' +
            'and provide a concise 1-2 sentence safety observation summary (under 240 characters). ' +
            'If the image does not clearly show a road or outdoor weather scene, set visibilityCategory and roadConditions to Unknown and explain honestly in summary.',
        },
      ],
      system_instruction:
        'You are a winter road visibility safety inspector. Return strict JSON matching the schema without inventing unseen details.',
      generation_config: { thinking_level: 'minimal' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            fogIntensity: {
              type: 'string',
              enum: ['Light Fog', 'Moderate Fog', 'Dense Fog', 'Extremely Dense Fog'],
            },
            visibilityCategory: {
              type: 'string',
              enum: ['Above 1 km', '500 m – 1 km', '200 m – 500 m', 'Below 200 m', 'Unknown'],
            },
            roadConditions: {
              type: 'string',
              enum: [
                'Clear',
                'Wet / Damp',
                'Slippery / Frost',
                'Poor Lane Visibility',
                'Heavy Slow Traffic',
                'Unknown',
              ],
            },
            hazards: {
              type: 'array',
              items: { type: 'string' },
            },
            summary: { type: 'string' },
            confidence: { type: 'string', enum: ['LOW', 'MEDIUM', 'HIGH'] },
          },
          required: [
            'fogIntensity',
            'visibilityCategory',
            'roadConditions',
            'hazards',
            'summary',
            'confidence',
          ],
        },
      },
      store: false,
    }),
    30000,
    'Google Gemini Vision'
  );

  const rawText = interaction.output_text?.trim();
  if (!rawText) {
    throw new Error('Gemini Vision returned an empty analysis.');
  }

  return {
    ...parseRoadPhotoJson(rawText),
    provider: `google-gemini-vision (${GEMINI_MODEL})`,
  };
}

export async function generateRouteCorridorBriefing(params: {
  origin: string;
  destination: string;
  checkpoints: Array<{
    label: string;
    riskScore: number | null;
    riskCategory: string;
    visibilityMeters: number | null;
    temperatureC: number | null;
    humidityPct: number | null;
  }>;
}): Promise<{ briefing: string; providerLabel: string }> {
  const summaryLines = params.checkpoints
    .map((cp) => {
      const vis =
        cp.visibilityMeters !== null
          ? cp.visibilityMeters >= 1000
            ? `${(cp.visibilityMeters / 1000).toFixed(1)} km`
            : `${Math.round(cp.visibilityMeters)} m`
          : 'Unavailable';
      return `- ${cp.label}: Risk ${cp.riskScore ?? 'INDETERMINATE'}/100 (${cp.riskCategory}), Visibility ${vis}, Temp ${cp.temperatureC ?? 'N/A'}°C, RH ${cp.humidityPct ?? 'N/A'}%`;
    })
    .join('\n');

  const sysText =
    'You are FogGuard AI Route Advisor. Quote only the provided deterministic risk scores and Open-Meteo metrics.';
  const promptText =
    `Route: ${params.origin} to ${params.destination}\nCheckpoint Conditions:\n${summaryLines}\n\n` +
    `Give a 3-sentence practical corridor briefing identifying the highest-risk stretch, speed/lighting precaution (low-beam headlights, no moving hazard lights), and note that highway conditions between checkpoints can vary locally.`;

  // Try AWS Bedrock first when configured
  if (isBedrockConfigured()) {
    try {
      const { text, modelId } = await generateWithBedrock(sysText, promptText);
      if (text) {
        return {
          briefing: text,
          providerLabel: `AWS Bedrock (${modelId})`,
        };
      }
    } catch {
      // Fall through to Google Gemini or deterministic summary
    }
  }

  if (isGeminiConfigured()) {
    try {
      const ai = getGeminiClient();
      const interaction = await withTimeout(
        ai.interactions.create({
          model: GEMINI_MODEL,
          input: promptText,
          system_instruction: sysText,
          generation_config: { thinking_level: 'minimal' },
          store: false,
        }),
        9000,
        'Gemini route briefing'
      );
      if (interaction.output_text?.trim()) {
        return {
          briefing: interaction.output_text.trim(),
          providerLabel: `Google Gemini (${GEMINI_MODEL})`,
        };
      }
    } catch {
      // Fall through to deterministic summary
    }
  }

  const scored = params.checkpoints.filter((c) => c.riskScore !== null);
  const worst = scored.sort((a, b) => (b.riskScore ?? 0) - (a.riskScore ?? 0))[0];
  const fallback = worst
    ? `Across ${params.origin} → ${params.destination}, peak fog risk is around ${worst.label} (${worst.riskScore}/100 ${worst.riskCategory}). Keep speed matched to visible road range, use low-beam headlights, and monitor local patches between sampled checkpoints.`
    : `Corridor checkpoints between ${params.origin} and ${params.destination} have been evaluated. Monitor local visibility closely and use low-beam headlights in mist.`;

  return {
    briefing: fallback,
    providerLabel: 'Deterministic Route Engine',
  };
}
