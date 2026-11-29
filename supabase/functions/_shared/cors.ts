// Shared exact-origin CORS helper for Thread Edge Functions.
// No wildcard origins are ever emitted.

export const BASE_ALLOWED_HEADERS =
  'authorization, content-type, apikey, x-client-info, x-supabase-api-version';
export const ALLOWED_METHODS = 'POST, OPTIONS';

const DEFAULT_ALLOWED_ORIGINS = ['https://thread-messenger.onrender.com'];

export function normalizeExactOrigin(raw: string): string | null {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed || trimmed.includes('*')) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    if (parsed.pathname !== '/' || parsed.search || parsed.hash) {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

export function getAllowedOrigins(env: {
  ALLOWED_ORIGINS?: string;
}): Set<string> {
  const configured = (env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map(normalizeExactOrigin)
    .filter((origin): origin is string => Boolean(origin));

  return configured.length > 0 ? new Set(configured) : new Set(DEFAULT_ALLOWED_ORIGINS);
}

export function buildCorsHeaders(
  origin: string | null,
  allowedOrigins: Set<string>,
  allowedHeaders: string = BASE_ALLOWED_HEADERS
): Record<string, string> {
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': allowedHeaders,
    'Access-Control-Allow-Methods': ALLOWED_METHODS,
    Vary: 'Origin',
  };

  const normalized = origin ? normalizeExactOrigin(origin) : null;
  if (normalized && allowedOrigins.has(normalized)) {
    headers['Access-Control-Allow-Origin'] = normalized;
  }

  return headers;
}
