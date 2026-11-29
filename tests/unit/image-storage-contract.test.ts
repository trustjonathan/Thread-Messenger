import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const sql = readFileSync('supabase/migrations/20261130010000_storage_foundation.sql', 'utf8');

describe('storage foundation SQL contract', () => {
  it('creates exactly three private buckets with the agreed caps', () => {
    for (const bucket of ['avatars', 'forum-images', 'chat-media']) {
      expect(sql).toContain(`('${bucket}', '${bucket}', false`);
    }
    expect(sql).not.toMatch(/storage\.buckets[^;]*\btrue\b/);
    expect(sql).toContain("('avatars', 'avatars', false, 102400");
    expect(sql).toContain("('forum-images', 'forum-images', false, 1048576");
    expect(sql).toContain("('chat-media', 'chat-media', false, 1048576");
  });

  it('enables RLS and grants no direct table writes or reads to client roles', () => {
    for (const table of ['public.image_assets', 'public.chat_media_opens', 'public.image_reports']) {
      expect(sql).toContain(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY;`);
      expect(sql).toContain(`REVOKE ALL ON TABLE ${table} FROM PUBLIC, anon, authenticated;`);
    }
    expect(sql).not.toMatch(/CREATE POLICY[\s\S]*?ON public\.image_assets[\s\S]*?FOR SELECT/);
    expect(sql).not.toMatch(/CREATE POLICY[\s\S]*?ON storage\.objects[\s\S]*?FOR SELECT/);
    expect(sql).not.toMatch(/CREATE POLICY[\s\S]*?ON storage\.objects[\s\S]*?FOR UPDATE/);
    expect(sql).not.toMatch(/CREATE POLICY[\s\S]*?ON storage\.objects[\s\S]*?FOR DELETE/);
  });

  it('allows storage inserts only through the own-path helper', () => {
    expect(sql).toContain('CREATE POLICY image_objects_insert_own_path ON storage.objects');
    expect(sql).toContain('WITH CHECK (private.allow_image_object_insert(bucket_id, name, metadata))');
    expect(sql).toContain("p_path !~ '^[0-9a-f]{8}-[0-9a-f]{4}");
    expect(sql).toContain('v_owner <> v_auth');
  });

  it('pins search_path on every security definer function', () => {
    const definerCount = sql.match(/^\s*SECURITY DEFINER\s*$/gm)?.length ?? 0;
    const pinnedCount = sql.match(/SET search_path = public, private, pg_temp/g)?.length ?? 0;
    expect(definerCount).toBeGreaterThan(10);
    expect(pinnedCount).toBe(definerCount);
  });

  it('uses generic failures for authorization and budget denials', () => {
    expect(sql).toContain("RAISE EXCEPTION 'OPERATION_FAILED' USING ERRCODE = 'P0001'");
    expect(sql).not.toContain('banned user');
    expect(sql).not.toContain('blocked user');
    expect(sql).not.toContain('RAISE EXCEPTION NOTIFY');
  });

  it('implements the kill switch and 80% global budget refusal', () => {
    expect(sql).toContain('private.images_enabled()');
    expect(sql).toContain('"refuseNewUploadsAboveRatio": 0.8');
    expect(sql).toContain("storage.objects.metadata->>'size'");
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.get_storage_usage()');
    expect(sql).toContain('GRANT EXECUTE ON FUNCTION public.get_storage_usage() TO authenticated;');
    expect(sql).toContain('NOT private.is_platform_admin()');
  });

  it('implements avatar visibility, replacement, signed reads, and quarantine', () => {
    expect(sql).toContain('CREATE OR REPLACE FUNCTION private.can_view_avatar(p_owner_id uuid)');
    expect(sql).toContain('private.is_blocked_between(auth.uid(), p_owner_id)');
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.replace_avatar(p_asset_id uuid)');
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.authorize_image_read(p_asset_ids uuid[])');
    expect(sql).toContain('"reportQuarantineDays": 30');
    expect(sql).toContain('quarantine/[0-9a-f-]+/[0-9a-f-]+\\.(jpg|png|webp)$');
  });

  it('keeps cleanup idempotent, count-only, and free of pg_cron coupling', () => {
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.confirm_image_cleanup(');
    expect(sql).toContain("INSERT INTO private.image_cleanup_log (kind, deleted_count)");
    expect(sql).not.toContain('deleted_path');
    expect(sql).not.toContain('pg_cron');
    expect(sql).not.toContain('cron.schedule');
  });

  it('does not publish image tables to Realtime', () => {
    expect(sql).toContain("pubname = 'supabase_realtime'");
    expect(sql).toContain("tablename IN ('image_assets', 'chat_media_opens', 'image_reports')");
  });

  it('matches every new typed RPC with a REVOKE and an explicit GRANT', () => {
    const names = [
      'get_image_config()',
      'prepare_image_upload(text, text, bigint, uuid)',
      'finalize_image_upload(uuid)',
      'replace_avatar(uuid)',
      'authorize_image_read(uuid[])',
      'mark_image_opened(uuid)',
      'report_image(uuid, text)',
      'authorize_report_snapshot(uuid)',
      'get_storage_usage()',
      'get_image_cleanup_targets()',
      'attach_image_report_snapshot(uuid, text)',
      'confirm_image_cleanup(uuid[], uuid[])',
    ];
    for (const name of names) {
      expect(sql, `missing REVOKE for ${name}`).toContain(
        `REVOKE ALL ON FUNCTION public.${name} FROM PUBLIC, anon, authenticated;`
      );
      expect(sql, `missing GRANT for ${name}`).toMatch(
        new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} TO`)
      );
    }
  });
});
