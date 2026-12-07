export interface ParsedGeminiError {
  status: number;
  isQuotaError: boolean;
  isDailyQuota: boolean;
  isTransientError: boolean;
  retryAfterSeconds: number | null;
  userMessage: string;
}

export function formatHumanRetryDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return 'a short while';
  const rounded = Math.ceil(seconds);
  const hours = Math.floor(rounded / 3600);
  const mins = Math.floor((rounded % 3600) / 60);
  const secs = rounded % 60;

  if (hours > 0) {
    return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  }
  if (mins > 0) {
    return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
  }
  return `${secs}s`;
}

function parseRetryDelaySeconds(raw: string): number | null {
  const secMatch = raw.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/i);
  if (secMatch) {
    const val = Number(secMatch[1]);
    if (Number.isFinite(val)) return Math.ceil(val);
  }

  const hmsMatch = raw.match(/retry in\s+(?:(\d+)h)?(?:(\d+)m)?(\d+(?:\.\d+)?)?s/i);
  if (hmsMatch && (hmsMatch[1] || hmsMatch[2] || hmsMatch[3])) {
    const h = Number(hmsMatch[1] || 0);
    const m = Number(hmsMatch[2] || 0);
    const s = Number(hmsMatch[3] || 0);
    return Math.ceil(h * 3600 + m * 60 + s);
  }

  return null;
}

function extractRawMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === 'string') return err;
  try {
    return JSON.stringify(err);
  } catch {
    return String(err);
  }
}

function extractNestedJsonMessage(raw: string): { code?: number; status?: string; message?: string } | null {
  const trimmed = raw.trim();
  const jsonStart = trimmed.indexOf('{');
  if (jsonStart === -1) return null;
  try {
    const parsed = JSON.parse(trimmed.slice(jsonStart)) as {
      error?: { code?: number; status?: string; message?: string };
      code?: number;
      status?: string;
      message?: string;
    };
    const inner = parsed.error ?? parsed;
    if (inner && (inner.code || inner.status || inner.message)) {
      return {
        code: inner.code,
        status: inner.status,
        message: inner.message,
      };
    }
  } catch {
    // Ignore non-JSON trailing text
  }
  return null;
}

export function parseGeminiError(err: unknown): ParsedGeminiError {
  const raw = extractRawMessage(err);
  const nested = extractNestedJsonMessage(raw);
  const combined = `${raw} ${nested?.message ?? ''}`;
  const lower = combined.toLowerCase();

  const isMissingKey =
    combined.includes('GEMINI_API_KEY') ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid');

  if (isMissingKey) {
    return {
      status: 400,
      isQuotaError: false,
      isDailyQuota: false,
      isTransientError: false,
      retryAfterSeconds: null,
      userMessage:
        'Gemini API key is missing or invalid. Please check your key in the Settings > Secrets panel.',
    };
  }

  const isPermission =
    nested?.code === 403 ||
    combined.includes('PERMISSION_DENIED') ||
    lower.includes('permission denied');

  if (isPermission) {
    return {
      status: 403,
      isQuotaError: false,
      isDailyQuota: false,
      isTransientError: false,
      retryAfterSeconds: null,
      userMessage:
        'Gemini API access was denied for the current key. Please verify your API key in Settings > Secrets.',
    };
  }

  const isQuotaError =
    nested?.code === 429 ||
    nested?.status === 'RESOURCE_EXHAUSTED' ||
    combined.includes('429') ||
    combined.includes('RESOURCE_EXHAUSTED') ||
    lower.includes('exceeded your current quota');

  if (isQuotaError) {
    const retryAfterSeconds = parseRetryDelaySeconds(combined);
    const isDailyQuota =
      lower.includes('perday') ||
      lower.includes('requests per day') ||
      lower.includes('free_tier_requests') ||
      (retryAfterSeconds !== null && retryAfterSeconds > 60);

    const limitMatch = combined.match(/limit:\s*(\d+)/i);
    const limitNote = limitMatch ? ` (${limitMatch[1]} requests/day)` : '';
    const waitNote = retryAfterSeconds
      ? ` Quota resets in about ${formatHumanRetryDuration(retryAfterSeconds)}.`
      : '';

    const userMessage = isDailyQuota
      ? `Daily free-tier AI quota reached${limitNote}.${waitNote} You can review your uploaded job cards side-by-side and enter dates manually now, or configure a billing-enabled Gemini API key in Settings > Secrets.`
      : `AI service rate limit reached.${waitNote} Please wait a few seconds and retry, or continue with manual date entry.`;

    return {
      status: 429,
      isQuotaError: true,
      isDailyQuota,
      isTransientError: false,
      retryAfterSeconds,
      userMessage,
    };
  }

  const isTransientError =
    nested?.code === 503 ||
    nested?.code === 502 ||
    nested?.code === 504 ||
    nested?.status === 'UNAVAILABLE' ||
    combined.includes('UNAVAILABLE') ||
    lower.includes('high demand') ||
    lower.includes('overloaded') ||
    lower.includes('temporarily unavailable') ||
    lower.includes('service unavailable');

  if (isTransientError) {
    return {
      status: 503,
      isQuotaError: false,
      isDailyQuota: false,
      isTransientError: true,
      retryAfterSeconds: 5,
      userMessage:
        'The AI model is experiencing temporary high demand. Please retry in a few seconds or continue with manual date entry.',
    };
  }

  const isNotFound = nested?.code === 404 || combined.includes('NOT_FOUND');
  if (isNotFound) {
    return {
      status: 404,
      isQuotaError: false,
      isDailyQuota: false,
      isTransientError: false,
      retryAfterSeconds: null,
      userMessage: 'The configured AI model is temporarily unavailable. Please retry or enter dates manually.',
    };
  }

  const cleanFallback = (nested?.message || raw).split('\n')[0].trim();
  return {
    status: 500,
    isQuotaError: false,
    isDailyQuota: false,
    isTransientError: false,
    retryAfterSeconds: null,
    userMessage:
      cleanFallback && !cleanFallback.startsWith('{')
        ? cleanFallback
        : 'Unable to complete AI processing right now. Please try again or continue with manual entry.',
  };
}

export function chunkArray<T>(items: T[], chunkSize: number): T[][] {
  if (chunkSize <= 0) return [items];
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += chunkSize) {
    chunks.push(items.slice(i, i + chunkSize));
  }
  return chunks;
}
