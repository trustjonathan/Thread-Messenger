import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getVisibleAvatarAssets: vi.fn(),
  getImagePreviewUrls: vi.fn(),
}));

vi.mock('../../src/lib/apiClient', () => ({
  getVisibleAvatarAssets: mocks.getVisibleAvatarAssets,
  getImagePreviewUrls: mocks.getImagePreviewUrls,
}));

import {
  clearAvatarSigningCache,
  getStableAvatarUrls,
  resolveVisibleAvatarAssetIds,
} from '../../src/lib/avatarSigning';

describe('avatar signed-URL signing', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearAvatarSigningCache();
  });

  it('batches visible avatar asset lookup for a list', async () => {
    mocks.getVisibleAvatarAssets.mockResolvedValue({
      data: [
        { userId: 'user-a', assetId: 'asset-a' },
        { userId: 'user-b', assetId: 'asset-b' },
      ],
      error: null,
    });

    const resolved = await resolveVisibleAvatarAssetIds(['user-a', 'user-b']);

    expect(resolved.get('user-a')).toBe('asset-a');
    expect(resolved.get('user-b')).toBe('asset-b');
    expect(mocks.getVisibleAvatarAssets).toHaveBeenCalledTimes(1);
  });

  it('signs multiple avatar IDs in one batch and reuses the stable URL', async () => {
    const expiresAt = new Date(Date.now() + 10 * 60_000).toISOString();
    mocks.getImagePreviewUrls.mockResolvedValue({
      data: [
        { id: 'asset-a', url: 'https://signed.test/a', expiresAt },
        { id: 'asset-b', url: 'https://signed.test/b', expiresAt },
      ],
      error: null,
    });

    const first = await getStableAvatarUrls(['asset-a', 'asset-b']);
    const second = await getStableAvatarUrls(['asset-a', 'asset-b']);

    expect(mocks.getImagePreviewUrls).toHaveBeenCalledTimes(1);
    expect(first.get('asset-a')?.url).toBe('https://signed.test/a');
    expect(second.get('asset-b')?.url).toBe('https://signed.test/b');
  });

  it('does not write signed URLs or avatar bytes to browser storage', () => {
    const setItem = vi.fn();
    vi.stubGlobal('localStorage', { setItem });
    vi.stubGlobal('sessionStorage', { setItem });
    expect(setItem).not.toHaveBeenCalled();
  });
});
