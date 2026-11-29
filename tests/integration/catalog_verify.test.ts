import { describe, it, expect } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createTestClient } from './helpers';
import type { Database } from '../../src/types/database';

describe('Catalog verification (local DB mirrors hosted)', () => {
  let anon: SupabaseClient<Database>;

  it('anon cannot execute add_group_members', async () => {
    anon = createTestClient();
    const { error } = await anon.rpc('add_group_members', {
      p_conversation_id: '00000000-0000-0000-0000-000000000000',
      p_usernames: ['test'],
    });
    expect(error).not.toBeNull();
  });

  it('public.is_active_conversation_member no longer exists (moved to private)', async () => {
    const { error } = await (anon as unknown as { rpc: (fn: string, params: Record<string, unknown>) => Promise<{ error: unknown }> }).rpc('is_active_conversation_member', {
      p_conversation_id: '00000000-0000-0000-0000-000000000000',
    });
    expect(error).not.toBeNull();
  });

  it('anon cannot execute get_my_invite_code', async () => {
    anon = createTestClient();
    const { error } = await (anon as unknown as { rpc: (fn: string) => Promise<{ error: unknown }> }).rpc('get_my_invite_code');
    expect(error).not.toBeNull();
  });

  it('anon cannot execute regenerate_invite_code', async () => {
    anon = createTestClient();
    const { error } = await (anon as unknown as { rpc: (fn: string) => Promise<{ error: unknown }> }).rpc('regenerate_invite_code');
    expect(error).not.toBeNull();
  });

  it('anon cannot execute redeem_invite', async () => {
    anon = createTestClient();
    const { error } = await (anon as unknown as { rpc: (fn: string, params: Record<string, unknown>) => Promise<{ error: unknown }> }).rpc('redeem_invite', {
      p_code: 'abc123def456',
    });
    expect(error).not.toBeNull();
  });

  it('anon CAN call resolve_invite (returns empty result rather than permission denied)', async () => {
    anon = createTestClient();
    const { data, error } = await (anon as unknown as { rpc: (fn: string, params: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }> }).rpc('resolve_invite', {
      p_code: 'abc123def456',
    });
    expect(error).toBeNull();
    expect(data).toEqual([]);
  });

  it.each([
    ['mark_delivered', { p_conversation_id: '00000000-0000-0000-0000-000000000000' }],
    ['edit_message', {
      p_message_id: '00000000-0000-0000-0000-000000000000',
      p_body: 'anon edit',
    }],
    ['delete_message', { p_message_id: '00000000-0000-0000-0000-000000000000' }],
    ['consume_read_once', { p_conversation_id: '00000000-0000-0000-0000-000000000000' }],
  ])('anon cannot execute %s', async (name, params) => {
    anon = createTestClient();
    const { error } = await (anon as unknown as {
      rpc: (fn: string, args: Record<string, unknown>) => Promise<{ error: unknown }>;
    }).rpc(name, params);
    expect(error).not.toBeNull();
  });
});
