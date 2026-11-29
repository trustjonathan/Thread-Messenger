import { describe, expect, it } from 'vitest';
import {
  buildCorsHeaders,
  getAllowedOrigins,
  normalizeExactOrigin,
} from '../../supabase/functions/_shared/cors';

const ENV = {
  ALLOWED_ORIGINS:
    'https://thread-messenger.onrender.com, https://staging.thread-messenger.onrender.com/',
};

describe('image-guard exact-origin CORS helper', () => {
  it('allows the production origin', () => {
    const headers = buildCorsHeaders(
      'https://thread-messenger.onrender.com',
      getAllowedOrigins(ENV)
    );
    expect(headers['Access-Control-Allow-Origin']).toBe(
      'https://thread-messenger.onrender.com'
    );
  });

  it('allows a configured staging origin with a trailing slash', () => {
    const headers = buildCorsHeaders(
      'https://staging.thread-messenger.onrender.com',
      getAllowedOrigins(ENV)
    );
    expect(headers['Access-Control-Allow-Origin']).toBe(
      'https://staging.thread-messenger.onrender.com'
    );
  });

  it('does not emit an allow-origin header for a disallowed origin', () => {
    const headers = buildCorsHeaders(
      'https://evil.example.com',
      getAllowedOrigins(ENV)
    );
    expect(headers['Access-Control-Allow-Origin']).toBeUndefined();
    expect(Object.values(headers)).not.toContain('*');
  });

  it('rejects wildcard and path-bearing origins', () => {
    expect(normalizeExactOrigin('*')).toBeNull();
    expect(normalizeExactOrigin('https://thread-messenger.onrender.com/*')).toBeNull();
    expect(normalizeExactOrigin('https://thread-messenger.onrender.com/path')).toBeNull();
  });

  it('falls back to production only when ALLOWED_ORIGINS is empty', () => {
    expect([...getAllowedOrigins({ ALLOWED_ORIGINS: '' })]).toEqual([
      'https://thread-messenger.onrender.com',
    ]);
  });
});
