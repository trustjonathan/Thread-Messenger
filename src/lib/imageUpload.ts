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
  IMAGE_STORAGE_CONFIG,
} from './imageStorageConfig';
import type { ImageKind, ImageMimeType } from './imageStorageConfig';

const SIZE_MESSAGE: Record<ImageKind, string> = {
  avatar: 'Choose a JPG, PNG, or WebP image under 100 KB.',
  forumImage: 'Choose a JPG, PNG, or WebP image under 1 MB.',
  chatMedia: 'Choose a JPG, PNG, or WebP image under 1 MB.',
};

export async function processAvatarFile(file: File): Promise<ApiResult<File>> {
  if (!isAllowedImageMimeType(file.type)) {
    return {
      data: null,
      error: { code: 'VALIDATION_ERROR', message: 'Choose a JPG, PNG, or WebP image.' },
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

    let sourceWidth = 0;
    let sourceHeight = 0;
    let decodedBitmap: ImageBitmap | null = null;
    let draw: (context: CanvasRenderingContext2D, sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number) => void =
      () => {};
    if (typeof createImageBitmap === 'function') {
      try {
        const bitmap = await createImageBitmap(file);
        decodedBitmap = bitmap;
        sourceWidth = bitmap.width;
        sourceHeight = bitmap.height;
        draw = (context, sx, sy, sw, sh, dx, dy, dw, dh) =>
          context.drawImage(bitmap, sx, sy, sw, sh, dx, dy, dw, dh);
      } catch {
        // Fall through to HTMLImageElement decoding.
      }
    }
    if (!sourceWidth || !sourceHeight) {
      const url = URL.createObjectURL(file);
      const image = await new Promise<HTMLImageElement>((resolve, reject) => {
        const next = new Image();
        next.onload = () => resolve(next);
        next.onerror = () => reject(new Error('Image decode failed'));
        next.src = url;
      });
      sourceWidth = image.naturalWidth;
      sourceHeight = image.naturalHeight;
      draw = (context, sx, sy, sw, sh, dx, dy, dw, dh) =>
        context.drawImage(image, sx, sy, sw, sh, dx, dy, dw, dh);
      URL.revokeObjectURL(url);
    }
    if (!sourceWidth || !sourceHeight) {
      return {
        data: null,
        error: { code: 'OPERATION_FAILED', message: 'Could not process the image.' },
      };
    }

    const size = IMAGE_STORAGE_CONFIG.avatarTargetPx;
    const scale = Math.max(size / sourceWidth, size / sourceHeight);
    const cropWidth = size / scale;
    const cropHeight = size / scale;
    const sx = (sourceWidth - cropWidth) / 2;
    const sy = (sourceHeight - cropHeight) / 2;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext('2d');
    if (!context) {
      return {
        data: null,
        error: { code: 'OPERATION_FAILED', message: 'Could not process the image.' },
      };
    }
    draw(context, sx, sy, cropWidth, cropHeight, 0, 0, size, size);
    decodedBitmap?.close();

    let quality = 0.9;
    let blob: Blob | null = null;
    for (let attempt = 0; attempt < 6; attempt += 1) {
      blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
      if (blob && blob.size <= IMAGE_STORAGE_CONFIG.allowedBytes.avatar) break;
      quality -= 0.12;
    }
    if (!blob) {
      return {
        data: null,
        error: { code: 'OPERATION_FAILED', message: 'Could not process the image.' },
      };
    }
    if (blob.size > IMAGE_STORAGE_CONFIG.allowedBytes.avatar) {
      return {
        data: null,
        error: { code: 'VALIDATION_ERROR', message: 'The photo is too large after compression. Choose a smaller image.' },
      };
    }
    return {
      data: new File([blob], 'avatar.jpg', { type: 'image/jpeg' }),
      error: null,
    };
  } catch {
    return {
      data: null,
      error: { code: 'OPERATION_FAILED', message: 'Could not process the image.' },
    };
  }
}

/** Client-side checks followed by the canonical prepare/upload/finalize flow. */
export async function uploadValidatedImage(params: {
  file: File;
  kind: ImageKind;
  bucket: PreparedImageUpload['bucket'];
  scopeId?: string;
  signal?: AbortSignal;
}): Promise<ApiResult<string>> {
  const { file, kind, bucket, scopeId, signal } = params;
  if (!isAllowedImageMimeType(file.type) || !isAllowedImageSize(kind, file.size)) {
    return {
      data: null,
      error: { code: 'VALIDATION_ERROR', message: SIZE_MESSAGE[kind] },
    };
  }

  try {
    if (signal?.aborted) {
      return { data: null, error: { code: 'VALIDATION_ERROR', message: 'Upload cancelled.' } };
    }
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
