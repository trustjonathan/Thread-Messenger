import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  IMAGE_STORAGE_CONFIG,
  imageExtensionForMimeType,
  isAllowedImageMimeType,
  isAllowedImageSize,
  matchesDeclaredImageType,
  signedUrlRefreshDelay,
} from '../../src/lib/imageStorageConfig';

const MIGRATION = 'supabase/migrations/20261130010000_storage_foundation.sql';

function sqlConfig(): unknown {
  const sql = readFileSync(MIGRATION, 'utf8');
  const match = sql.match(/'v1',\s*'(\{[\s\S]*?\})'::jsonb/);
  if (!match) throw new Error('Storage SQL config block not found');
  return JSON.parse(match[1]);
}

describe('image storage shared configuration', () => {
  it('matches the SQL source of truth exactly', () => {
    expect(IMAGE_STORAGE_CONFIG).toEqual(sqlConfig());
  });

  it('uses the agreed limits, budget, and retention values', () => {
    expect(IMAGE_STORAGE_CONFIG.allowedMimeTypes).toEqual(['image/jpeg', 'image/png', 'image/webp']);
    expect(IMAGE_STORAGE_CONFIG.allowedBytes).toEqual({
      avatar: 102400,
      forumImage: 1048576,
      chatMedia: 1048576,
    });
    expect(IMAGE_STORAGE_CONFIG.budget).toEqual({
      limitBytes: 1073741824,
      refuseNewUploadsAboveRatio: 0.8,
    });
    expect(IMAGE_STORAGE_CONFIG.reportQuarantineDays).toBe(30);
    expect(IMAGE_STORAGE_CONFIG.signedUrlTtlSeconds).toBe(600);
    expect(IMAGE_STORAGE_CONFIG.signedUrlRefreshMarginSeconds).toBe(60);
  });

  it('validates real image bytes, not extensions or declared MIME alone', () => {
    const encoder = new TextEncoder();
    expect(matchesDeclaredImageType(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), 'image/jpeg')).toBe(true);
    expect(matchesDeclaredImageType(encoder.encode('not a png'), 'image/png')).toBe(false);
    expect(matchesDeclaredImageType(encoder.encode('GIF89a'), 'image/gif')).toBe(false);

    const webp = new Uint8Array(12);
    webp.set(encoder.encode('RIFF'));
    webp.set(encoder.encode('WEBP'), 8);
    expect(matchesDeclaredImageType(webp, 'image/webp')).toBe(true);
  });

  it('exposes deterministic helpers for client-side checks', () => {
    expect(isAllowedImageMimeType('image/png')).toBe(true);
    expect(isAllowedImageMimeType('image/gif')).toBe(false);
    expect(imageExtensionForMimeType('image/jpeg')).toBe('jpg');
    expect(isAllowedImageSize('avatar', 102400)).toBe(true);
    expect(isAllowedImageSize('avatar', 102401)).toBe(false);
    expect(isAllowedImageSize('forumImage', 0)).toBe(false);
    expect(signedUrlRefreshDelay(100_000, 10_000)).toBe(30_000);
    expect(signedUrlRefreshDelay(100_000, 99_000)).toBe(0);
  });
});
