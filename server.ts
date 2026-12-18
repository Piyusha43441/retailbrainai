import 'dotenv/config';
import express from 'express';
import { createHash } from 'crypto';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;

const PRIMARY_MODEL = 'gemini-3.5-flash-lite';
const FALLBACK_MODEL = 'gemini-4-hydrogen';
const PRIMARY_TIMEOUT_MS = 8000;
const FALLBACK_TIMEOUT_MS = 10000;
const CACHE_TTL_MS = 120000;
const CACHE_MAX_ENTRIES = 60;

interface CachedAssistantPayload {
  expiresAt: number;
  body: Record<string, unknown>;
}
const assistantCache = new Map<string, CachedAssistantPayload>();

function getCacheKey(question: string, contextJson: string): string {
  return createHash('sha256')
    .update(question.trim().toLowerCase())
    .update('\n')
    .update(contextJson)
    .digest('hex');
}

app.use(express.json({ limit: '2mb' }));

function isGeminiConfigured(): boolean {
  const key = process.env.GEMINI_API_KEY;
  return Boolean(key && key.trim() && key !== 'MY_GEMINI_API_KEY');
}

let cachedClient: GoogleGenAI | null = null;
let cachedApiKey = '';

function getAiClient(): GoogleGenAI {
  const apiKey = (process.env.GEMINI_API_KEY ?? '').trim();
  if (!cachedClient || cachedApiKey !== apiKey) {
    cachedApiKey = apiKey;
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedClient;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      const err = new Error(`${label} timed out after ${Math.round(ms / 1000)} seconds.`);
      err.name = 'TimeoutError';
      reject(err);
    }, ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

interface ParsedUpstreamError {
  status: number;
  code: string;
  message: string;
  transient: boolean;
}

function parseUpstreamError(err: unknown): ParsedUpstreamError {
  const rawMessage = err instanceof Error ? err.message : String(err ?? 'Gemini request failed.');
  const errObj = err as { status?: number; statusCode?: number; code?: string | number } | null;
  const isTimeout = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');

  if (isTimeout) {
    return {
      status: 504,
      code: 'GEMINI_TIMEOUT',
      message: rawMessage || 'Gemini API request timed out.',
      transient: true,
    };
  }

  let status = typeof errObj?.status === 'number'
    ? errObj.status
    : typeof errObj?.statusCode === 'number'
      ? errObj.statusCode
      : 502;
  let apiStatusText = '';
  let cleanMessage = rawMessage;

  // Extract nested JSON message if the SDK serialized an HTTP error body
  const jsonStart = rawMessage.indexOf('{');
  if (jsonStart !== -1) {
    try {
      const parsed = JSON.parse(rawMessage.slice(jsonStart)) as {
        error?: { code?: number; message?: string; status?: string };
      };
      if (parsed?.error) {
        if (typeof parsed.error.code === 'number') status = parsed.error.code;
        if (typeof parsed.error.status === 'string') apiStatusText = parsed.error.status;
        if (typeof parsed.error.message === 'string' && parsed.error.message.trim()) {
          cleanMessage = parsed.error.message.trim();
        }
      }
    } catch {
      // Keep raw message
    }
  }

  const upper = `${apiStatusText} ${cleanMessage}`.toUpperCase();

  if (status === 403 || upper.includes('PERMISSION_DENIED') || upper.includes('API_KEY_INVALID')) {
    return {
      status: status === 403 ? 403 : 400,
      code: 'GEMINI_AUTH_ERROR',
      message:
        'Gemini API key was rejected or lacks permission. Check GEMINI_API_KEY in Settings > Secrets.',
      transient: false,
    };
  }
  if (status === 429 || upper.includes('RESOURCE_EXHAUSTED') || upper.includes('QUOTA')) {
    return {
      status: 429,
      code: 'GEMINI_RATE_LIMITED',
      message:
        'Gemini API rate limit or quota reached. Wait a moment or check your billing/quota in Settings > Secrets.',
      transient: true,
    };
  }
  if (status === 404 || upper.includes('NOT_FOUND')) {
    return {
      status: 404,
      code: 'GEMINI_MODEL_NOT_FOUND',
      message: `Requested Gemini model was not found (${cleanMessage}).`,
      transient: false,
    };
  }
  if (status === 400 || upper.includes('INVALID_ARGUMENT')) {
    return {
      status: 400,
      code: 'GEMINI_INVALID_ARGUMENT',
      message: `Gemini rejected the request: ${cleanMessage}`,
      transient: false,
    };
  }
  if (
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    upper.includes('UNAVAILABLE') ||
    upper.includes('OVERLOADED') ||
    upper.includes('HIGH DEMAND') ||
    upper.includes('ECONNRESET') ||
    upper.includes('ETIMEDOUT') ||
    upper.includes('FETCH FAILED')
  ) {
    return {
      status: status >= 500 && status <= 504 ? status : 503,
      code: 'GEMINI_UNAVAILABLE',
      message: cleanMessage.includes('high demand')
        ? 'Gemini is temporarily experiencing high demand. Please retry shortly.'
        : `Gemini service is temporarily unavailable (${cleanMessage}).`,
      transient: true,
    };
  }

  return {
    status: 502,
    code: 'GEMINI_UPSTREAM_ERROR',
    message: cleanMessage || 'Gemini request failed.',
    transient: false,
  };
}

const ASSISTANT_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    directAnswer: {
      type: 'string',
      description: 'Concise, direct answer grounded strictly in the provided evidence.',
    },
    evidenceUsed: {
      type: 'array',
      items: { type: 'string' },
      description:
        'List of exact transaction IDs, report IDs, store/product IDs, date ranges, or filenames cited.',
    },
    calculationMethod: {
      type: 'string',
      description:
        'How the deterministic figures were computed (formulas, filters, exclusions, event segmentation).',
    },
    caveatsUnknowns: {
      type: 'string',
      description:
        'Missing reports, unresolved records, assumptions, or data gaps affecting certainty.',
    },
    suggestedNextStep: {
      type: 'string',
      description: 'Practical, evidence-backed next step for the business owner or analyst.',
    },
  },
  required: [
    'directAnswer',
    'evidenceUsed',
    'calculationMethod',
    'caveatsUnknowns',
    'suggestedNextStep',
  ],
};

async function invokeGeminiWithModel(
  ai: GoogleGenAI,
  model: string,
  systemInstruction: string,
  prompt: string
): Promise<string> {
  const interaction = await withTimeout(
    ai.interactions.create({
      model,
      input: prompt,
      system_instruction: systemInstruction,
      ...(model === 'gemini-4-hydrogen'
        ? { generation_config: { thinking_level: 'low' as const } }
        : {}),
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: ASSISTANT_RESPONSE_SCHEMA,
      },
    }),
    model === PRIMARY_MODEL ? PRIMARY_TIMEOUT_MS : FALLBACK_TIMEOUT_MS,
    `Gemini (${model})`
  );

  return (interaction.output_text ?? '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
}

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    geminiConfigured: isGeminiConfigured(),
    primaryModel: PRIMARY_MODEL,
    fallbackModel: FALLBACK_MODEL,
    firebaseConfigured: Boolean(
      process.env.VITE_FIREBASE_PROJECT_ID || process.env.FIREBASE_PROJECT_ID
    ),
    timestamp: new Date().toISOString(),
  });
});

app.post('/api/assistant/ask', async (req, res) => {
  if (!isGeminiConfigured()) {
    res.status(503).json({
      error: 'GEMINI_NOT_CONFIGURED',
      message:
        'Gemini API key is not configured on the server. Set GEMINI_API_KEY in Settings > Secrets, or use the deterministic evidence engine.',
    });
    return;
  }

  const { question, structuredContext } = req.body ?? {};
  if (typeof question !== 'string' || !question.trim()) {
    res.status(400).json({ error: 'INVALID_REQUEST', message: 'Question is required.' });
    return;
  }
  if (question.trim().length > 4000) {
    res.status(400).json({
      error: 'INVALID_REQUEST',
      message: 'Question exceeds maximum length of 4,000 characters.',
    });
    return;
  }
  if (!structuredContext || typeof structuredContext !== 'object' || Array.isArray(structuredContext)) {
    res.status(400).json({
      error: 'INVALID_REQUEST',
      message: 'Structured validated context object is required.',
    });
    return;
  }

  const systemInstruction = [
    'You are "Ask RetailBrain", an evidence-based retail data-quality and analytics assistant.',
    'Keep each field concise, factual, and clear (2-4 sentences max for prose fields).',
    'STRICT RULES:',
    '1. Use ONLY the deterministic calculations, records, and metadata provided in structuredContext. NEVER invent numbers, totals, forecasts, or citations.',
    '2. Clearly distinguish verified facts, deterministic calculations, business assumptions, and recommendations.',
    '3. Always cite specific evidence IDs (transaction_id, report_id, store_id, product_id, date ranges, or source_file) present in structuredContext.',
    '4. If any daily report in scope is Missing (sales_status: Unknown), explicitly state that sales for that store/date are UNKNOWN (never zero) and that period totals are observed-only, not verified complete.',
    '5. Never treat two identical baskets with different transaction_id and customer_id as duplicates.',
    '6. Never treat COLLEGE_EVENT orders as routine daily retail demand; mention their separate contribution when relevant.',
    '7. If the user asks something unsupported by the provided dataset (for example cost/margin, footfall, or weather), explicitly state what data is missing and needed.',
    '8. Do not infer causation from correlation. Adapt strictly to the business name, stores, products, and dates in structuredContext.',
  ].join('\n');

  const contextJson = JSON.stringify(structuredContext);
  const cacheKey = getCacheKey(question, contextJson);
  const cached = assistantCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    res.json({ ...cached.body, cached: true });
    return;
  }

  const prompt = [
    `User Question: ${question.trim()}`,
    '',
    'Deterministic Structured Context (JSON):',
    contextJson,
  ].join('\n');

  const ai = getAiClient();
  const modelsToTry = [PRIMARY_MODEL, FALLBACK_MODEL];
  let lastError: ParsedUpstreamError = {
    status: 502,
    code: 'GEMINI_UPSTREAM_ERROR',
    message: 'Gemini request failed.',
    transient: false,
  };

  for (const model of modelsToTry) {
    const maxAttempts = 2;
    let shouldTryNextModel = false;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const rawText = await invokeGeminiWithModel(ai, model, systemInstruction, prompt);
        if (!rawText) {
          lastError = {
            status: 502,
            code: 'GEMINI_EMPTY_RESPONSE',
            message: `Gemini (${model}) returned an empty response.`,
            transient: true,
          };
          if (attempt < maxAttempts) {
            await sleep(700 * attempt);
            continue;
          }
          shouldTryNextModel = true;
          break;
        }

        let parsed: Record<string, unknown>;
        try {
          const candidate = JSON.parse(rawText);
          if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
            throw new Error('Response is not a JSON object');
          }
          parsed = candidate as Record<string, unknown>;
        } catch {
          lastError = {
            status: 502,
            code: 'GEMINI_INVALID_JSON',
            message: `Gemini (${model}) returned malformed JSON that could not be safely parsed.`,
            transient: true,
          };
          if (attempt < maxAttempts) {
            await sleep(700 * attempt);
            continue;
          }
          shouldTryNextModel = true;
          break;
        }

        const normalizedAnswer = {
          directAnswer:
            typeof parsed.directAnswer === 'string' && parsed.directAnswer.trim()
              ? parsed.directAnswer.trim()
              : 'No direct answer returned by Gemini.',
          evidenceUsed: Array.isArray(parsed.evidenceUsed)
            ? parsed.evidenceUsed.map((e) => String(e ?? '').trim()).filter(Boolean)
            : [],
          calculationMethod:
            typeof parsed.calculationMethod === 'string' && parsed.calculationMethod.trim()
              ? parsed.calculationMethod.trim()
              : 'Grounded on deterministic structured context.',
          caveatsUnknowns:
            typeof parsed.caveatsUnknowns === 'string' && parsed.caveatsUnknowns.trim()
              ? parsed.caveatsUnknowns.trim()
              : 'Check report completeness and unresolved review items.',
          suggestedNextStep:
            typeof parsed.suggestedNextStep === 'string' && parsed.suggestedNextStep.trim()
              ? parsed.suggestedNextStep.trim()
              : 'Verify figures in Task 05 before making operational decisions.',
        };

        const responseBody = {
          source: 'gemini',
          model,
          ...(model !== PRIMARY_MODEL ? { fallbackFromModel: PRIMARY_MODEL } : {}),
          answer: normalizedAnswer,
        };
        if (assistantCache.size >= CACHE_MAX_ENTRIES) {
          const oldestKey = assistantCache.keys().next().value;
          if (oldestKey) assistantCache.delete(oldestKey);
        }
        assistantCache.set(cacheKey, {
          expiresAt: Date.now() + CACHE_TTL_MS,
          body: responseBody,
        });
        res.json(responseBody);
        return;
      } catch (err: unknown) {
        const parsedErr = parseUpstreamError(err);
        lastError = parsedErr;
        const isTimeout = parsedErr.status === 504 || parsedErr.code === 'GEMINI_TIMEOUT';
        if (parsedErr.transient && !isTimeout && attempt < maxAttempts) {
          await sleep(750 * attempt);
          continue;
        }
        if (parsedErr.transient || parsedErr.code === 'GEMINI_MODEL_NOT_FOUND') {
          shouldTryNextModel = true;
          break;
        }
        // Non-transient error (e.g. invalid key or bad argument): surface immediately
        res.status(parsedErr.status).json({
          error: parsedErr.code,
          message: parsedErr.message,
        });
        return;
      }
    }

    if (!shouldTryNextModel) break;
  }

  res.status(lastError.status).json({
    error: lastError.code,
    message: lastError.message,
  });
});

app.use('/api/*', (_req, res) => {
  res.status(404).json({ error: 'NOT_FOUND', message: 'API endpoint not found.' });
});

app.use(
  (
    err: unknown,
    _req: express.Request,
    res: express.Response,
    next: express.NextFunction
  ) => {
    if (err instanceof SyntaxError && 'body' in err) {
      res.status(400).json({ error: 'INVALID_JSON', message: 'Request body must be valid JSON.' });
      return;
    }
    next(err);
  }
);

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`RetailBrain AI server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
