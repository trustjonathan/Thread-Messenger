import type { ApiResult, PreparedImageUpload } from '../types/api';
import {
  finalizeImageUpload,
  prepareImageUpload,
  uploadImageObject,
} from '@/lib/apiClient';
import {
  isAllowedImageMimeType,
  isAllowedImageSize,
  matchesDeclaredImageType,
} from './imageStorageConfig';
import type { ImageKind, ImageMimeType } from './imageStorageConfig';

const SIZE_MESSAGE: Record<ImageKind, string> = {
  avatar: 'Choose a JPG, PNG, or WebP image under 100 KB.',
  forumImage: 'Choose a JPG, PNG, or WebP image under 1 MB.',
  chatMedia: 'Choose a JPG, PNG, or WebP image under 1 MB.',
};

/** Client-side checks followed by the canonical prepare/upload/finalize flow. */
export async function uploadValidatedImage(params: {
  file: File;
  kind: ImageKind;
  bucket: PreparedImageUpload['bucket'];
  scopeId?: string;
}): Promise<ApiResult<string>> {
  const { file, kind, bucket, scopeId } = params;
  if (!isAllowedImageMimeType(file.type) || !isAllowedImageSize(kind, file.size)) {
    return {
      data: null,
      error: { code: 'VALIDATION_ERROR', message: SIZE_MESSAGE[kind] },
    };
  }

  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!matchesDeclaredImageType(bytes, file.type as ImageMimeType)) {
      return {
        data: null,
        error: { code: 'VALIDATION_ERROR', message: 'That file is not a valid image.' },
      };
    }

    const prepared = await prepareImageUpload({
      bucket,
      mimeType: file.type,
      sizeBytes: file.size,
      scopeId,
    });
    if (prepared.error || !prepared.data) {
      return {
        data: null,
        error: prepared.error ?? {
          code: 'OPERATION_FAILED',
          message: 'Could not prepare the upload.',
        },
      };
    }

    const uploaded = await uploadImageObject({ prepared: prepared.data, file });
    if (uploaded.error) return { data: null, error: uploaded.error };

    const finalized = await finalizeImageUpload(prepared.data.assetId);
    if (finalized.error) return { data: null, error: finalized.error };

    return { data: prepared.data.assetId, error: null };
  } catch {
    return {
      data: null,
      error: { code: 'OPERATION_FAILED', message: 'Could not upload the image.' },
    };
  }
}
