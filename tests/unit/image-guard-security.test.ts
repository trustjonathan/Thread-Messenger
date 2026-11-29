import { describe, expect, it } from 'vitest';
import { timingSafeEqual } from '../../supabase/functions/_shared/security';

describe('image-guard internal secret comparison', () => {
  it('accepts identical secrets', async () => {
    await expect(timingSafeEqual('same-secret', 'same-secret')).resolves.toBe(true);
  });

  it('rejects different secrets of the same length', async () => {
    await expect(timingSafeEqual('secret-aaa', 'secret-bbb')).resolves.toBe(false);
  });

  it('rejects different secrets even when one is a prefix', async () => {
    await expect(timingSafeEqual('secret', 'secret-longer')).resolves.toBe(false);
  });

  it('rejects secrets that differ only in the final byte', async () => {
    await expect(timingSafeEqual('secret-a', 'secret-b')).resolves.toBe(false);
  });
});
