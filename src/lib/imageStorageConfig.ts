import rawConfig from '../config/imageStorage.json';

export type ImageKind = 'avatar' | 'forumImage' | 'chatMedia';
export type ImageMimeType = 'image/jpeg' | 'image/png' | 'image/webp';

export interface ImageStorageConfig {
  version: number;
  imagesEnabled: boolean;
  budget: {
    limitBytes: number;
    refuseNewUploadsAboveRatio: number;
  };
  allowedMimeTypes: ImageMimeType[];
  allowedBytes: Record<ImageKind, number>;
  targetBytes: {
    forumImage: number;
    chatMedia: number;
  };
  avatarTargetPx: number;
  signedUrlTtlSeconds: number;
  signedUrlRefreshMarginSeconds: number;
  rateLimits: Record<ImageKind | 'report', { max: number; windowSeconds: number }>;
  chatRetention: {
    openedDeleteAfterSeconds: number;
    unopenedDeleteAfterSeconds: number;
    groupDeleteWhenAllOpened: boolean;
    groupHardExpirySeconds: number;
  };
  orphanCleanupAfterHours: number;
  reportQuarantineDays: number;
}

/**
 * Shared image-storage policy. This mirrors `private.image_storage_config`
 * in `supabase/migrations/20261130010000_storage_foundation.sql`; the parity
 * test fails if the two drift apart.
 */
export const IMAGE_STORAGE_CONFIG = rawConfig as ImageStorageConfig;

export function isAllowedImageMimeType(value: string): value is ImageMimeType {
  return IMAGE_STORAGE_CONFIG.allowedMimeTypes.includes(value as ImageMimeType);
}

export function imageExtensionForMimeType(mimeType: ImageMimeType): string {
  if (mimeType === 'image/jpeg') return 'jpg';
  if (mimeType === 'image/png') return 'png';
  return 'webp';
}

export function isAllowedImageSize(kind: ImageKind, bytes: number): boolean {
  return Number.isSafeInteger(bytes) && bytes > 0 && bytes <= IMAGE_STORAGE_CONFIG.allowedBytes[kind];
}

function startsWith(bytes: Uint8Array, signature: readonly number[]): boolean {
  if (bytes.length < signature.length) return false;
  return signature.every((byte, index) => bytes[index] === byte);
}

/** Magic-byte checks. File extensions and declared MIME types are not trusted. */
export function matchesDeclaredImageType(bytes: Uint8Array, declaredMimeType: string): boolean {
  if (!isAllowedImageMimeType(declaredMimeType)) return false;

  if (declaredMimeType === 'image/png') {
    return startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  }

  if (declaredMimeType === 'image/jpeg') {
    return startsWith(bytes, [0xff, 0xd8, 0xff]);
  }

  return (
    bytes.length >= 12 &&
    String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' &&
    String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP'
  );
}

/** Cache signed URLs until shortly before expiry, never past it. */
export function signedUrlRefreshDelay(expiresAt: number, now = Date.now()): number {
  const refreshAt = expiresAt - IMAGE_STORAGE_CONFIG.signedUrlRefreshMarginSeconds * 1000;
  return Math.max(0, refreshAt - now);
}
