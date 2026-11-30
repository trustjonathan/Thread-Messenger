import { createClient } from 'npm:@supabase/supabase-js@2';
import {
  BASE_ALLOWED_HEADERS,
  buildCorsHeaders,
  getAllowedOrigins,
} from '../_shared/cors.ts';
import { timingSafeEqual } from '../_shared/security.ts';

/**
 * image-guard: the only backend that can mint signed image URLs, replace an
 * avatar's physical file, quarantine a reported image, and run idempotent
 * cleanup. Client roles have no storage.objects SELECT policy, so every read
 * is authorized by the database RPC before createSignedUrls is called.
 *
 * This function never logs paths, filenames, or user identifiers.
 */

const DEFAULT_TTL_SECONDS = 600;

type Env = Record<string, string | undefined>;

interface AuthorizedPath {
  bucket: string;
  expires_in?: number;
  id: string;
  path: string;
}

interface CleanupTarget {
  asset_id: string | null;
  bucket: string;
  path: string;
  report_id: string | null;
}

interface ReplacedAvatar {
  bucket: string;
  id: string;
  path: string;
}

function corsHeaders(req: Request, config: Env): Record<string, string> {
  return buildCorsHeaders(
    req.headers.get('Origin'),
    getAllowedOrigins(config),
    BASE_ALLOWED_HEADERS
  );
}

function json(status: number, payload: unknown, headers: Record<string, string>): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...headers, 'Content-Type': 'application/json' },
  });
}

function failure(code: string, status: number, headers: Record<string, string>): Response {
  const messages: Record<string, string> = {
    OPERATION_FAILED: 'The requested operation could not be completed.',
    UNAUTHENTICATED: 'You must be signed in to continue.',
    VALIDATION_ERROR: 'Invalid input provided.',
  };
  return json(status, { error: { code, message: messages[code] ?? messages.OPERATION_FAILED } }, headers);
}

function env(): Env {
  return typeof Deno === 'undefined' ? {} : Deno.env.toObject();
}

function userClient(supabaseUrl: string, anonKey: string, authHeader: string) {
  return createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: authHeader } },
  });
}

function serviceClient(supabaseUrl: string, serviceKey: string) {
  return createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Removes retired avatar objects and confirms their cleanup in one place. */
async function removeRetiredAvatars(old: ReplacedAvatar[], config: Env): Promise<boolean> {
  if (old.length === 0) return true;

  const supabaseUrl = config.SUPABASE_URL;
  const serviceKey = config.SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey) return false;

  const svc = serviceClient(supabaseUrl, serviceKey);
  for (const bucket of new Set(old.map((item) => item.bucket))) {
    const paths = old.filter((item) => item.bucket === bucket).map((item) => item.path);
    const { error: removeError } = await svc.storage.from(bucket).remove(paths);
    if (removeError) return false;
  }

  const { error: confirmError } = await svc.rpc('confirm_image_cleanup', {
    p_asset_ids: old.map((item) => item.id),
    p_report_ids: [],
  });
  return !confirmError;
}

async function currentUser(
  client: ReturnType<typeof userClient>
): Promise<{ id: string } | null> {
  const {
    data: { user },
    error,
  } = await client.auth.getUser();
  if (error || !user) return null;
  return { id: user.id };
}

async function authenticatedUser(
  client: ReturnType<typeof userClient>,
  authHeader: string
): Promise<{ id: string } | null> {
  if (!authHeader.startsWith('Bearer ')) return null;
  return currentUser(client);
}

async function signImages(
  body: Record<string, unknown>,
  authHeader: string,
  config: Env,
  headers: Record<string, string>
): Promise<Response> {
  const supabaseUrl = config.SUPABASE_URL;
  const anonKey = config.SUPABASE_ANON_KEY;
  const serviceKey = config.SERVICE_ROLE_KEY;
  if (!supabaseUrl || !anonKey || !serviceKey) return failure('OPERATION_FAILED', 500, headers);

  const caller = userClient(supabaseUrl, anonKey, authHeader);
  if (!(await authenticatedUser(caller, authHeader))) return failure('UNAUTHENTICATED', 401, headers);

  const assetIds = Array.isArray(body.assetIds)
    ? body.assetIds.filter((id): id is string => typeof id === 'string')
    : [];
  if (assetIds.length === 0 || assetIds.length > 100) {
    return failure('VALIDATION_ERROR', 400, headers);
  }

  const configResult = await caller.rpc('get_image_config');
  const rawConfig = configResult.data as { signedUrlTtlSeconds?: number } | null;
  const ttl = Number(rawConfig?.signedUrlTtlSeconds) || DEFAULT_TTL_SECONDS;

  const { data: authorized, error: authorizeError } = await caller.rpc('authorize_image_read', {
    p_asset_ids: assetIds,
  });
  if (authorizeError || !authorized || authorized.length === 0) {
    return json(200, { urls: [] }, headers);
  }

  const paths = authorized as AuthorizedPath[];
  const grouped = new Map<string, AuthorizedPath[]>();
  for (const item of paths) {
    const bucketPaths = grouped.get(item.bucket) ?? [];
    bucketPaths.push(item);
    grouped.set(item.bucket, bucketPaths);
  }

  const storage = serviceClient(supabaseUrl, serviceKey).storage;
  const expiresAt = new Date(Date.now() + ttl * 1000).toISOString();
  const urls: Array<{ id: string; url: string; expiresAt: string }> = [];

  for (const [bucket, bucketPaths] of grouped) {
    const { data: signed, error: signError } = await storage
      .from(bucket)
      .createSignedUrls(
        bucketPaths.map((item) => item.path),
        ttl
      );
    if (signError || !signed) return failure('OPERATION_FAILED', 500, headers);
    for (const item of signed) {
      const match = bucketPaths.find((candidate) => candidate.path === item.path);
      if (match && item.signedUrl) urls.push({ id: match.id, url: item.signedUrl, expiresAt });
    }
  }

  return json(200, { urls }, headers);
}

/** Anonymous, allow-listed path for active public forum banners only. */
async function signPublicBanners(
  body: Record<string, unknown>,
  config: Env,
  headers: Record<string, string>
): Promise<Response> {
  const supabaseUrl = config.SUPABASE_URL;
  const anonKey = config.SUPABASE_ANON_KEY;
  const serviceKey = config.SERVICE_ROLE_KEY;
  if (!supabaseUrl || !anonKey || !serviceKey) return failure('OPERATION_FAILED', 500, headers);

  const assetIds = Array.isArray(body.assetIds)
    ? body.assetIds.filter((id): id is string => typeof id === 'string')
    : [];
  if (assetIds.length === 0 || assetIds.length > 100) {
    return failure('VALIDATION_ERROR', 400, headers);
  }

  const svc = serviceClient(supabaseUrl, serviceKey);
  const configResult = await svc.rpc('get_image_config');
  const rawConfig = configResult.data as { signedUrlTtlSeconds?: number } | null;
  const ttl = Number(rawConfig?.signedUrlTtlSeconds) || DEFAULT_TTL_SECONDS;

  const caller = userClient(supabaseUrl, anonKey, '');
  const { data: authorized, error: authorizeError } = await caller.rpc(
    'authorize_public_forum_banner',
    { p_asset_ids: assetIds }
  );
  if (authorizeError || !authorized || authorized.length === 0) {
    return json(200, { urls: [] }, headers);
  }

  const paths = authorized as AuthorizedPath[];
  const grouped = new Map<string, AuthorizedPath[]>();
  for (const item of paths) {
    const bucketPaths = grouped.get(item.bucket) ?? [];
    bucketPaths.push(item);
    grouped.set(item.bucket, bucketPaths);
  }

  const expiresAt = new Date(Date.now() + ttl * 1000).toISOString();
  const urls: Array<{ id: string; url: string; expiresAt: string }> = [];

  for (const [bucket, bucketPaths] of grouped) {
    const { data: signed, error: signError } = await svc.storage
      .from(bucket)
      .createSignedUrls(
        bucketPaths.map((item) => item.path),
        ttl
      );
    if (signError || !signed) return failure('OPERATION_FAILED', 500, headers);
    for (const item of signed) {
      const match = bucketPaths.find((candidate) => candidate.path === item.path);
      if (match && item.signedUrl) urls.push({ id: match.id, url: item.signedUrl, expiresAt });
    }
  }

  return json(200, { urls }, headers);
}

async function replaceAvatar(
  body: Record<string, unknown>,
  authHeader: string,
  config: Env,
  headers: Record<string, string>
): Promise<Response> {
  const supabaseUrl = config.SUPABASE_URL;
  const anonKey = config.SUPABASE_ANON_KEY;
  const serviceKey = config.SERVICE_ROLE_KEY;
  if (!supabaseUrl || !anonKey || !serviceKey) return failure('OPERATION_FAILED', 500, headers);
  if (typeof body.assetId !== 'string') return failure('VALIDATION_ERROR', 400, headers);

  const caller = userClient(supabaseUrl, anonKey, authHeader);
  if (!(await authenticatedUser(caller, authHeader))) return failure('UNAUTHENTICATED', 401, headers);

  const { data: oldAvatars, error } = await caller.rpc('replace_avatar', {
    p_asset_id: body.assetId,
  });
  if (error || !oldAvatars) return failure('OPERATION_FAILED', 400, headers);

  const old = oldAvatars as ReplacedAvatar[];
  if (!(await removeRetiredAvatars(old, config))) {
    return failure('OPERATION_FAILED', 500, headers);
  }

  return json(200, { ok: true }, headers);
}

async function removeAvatar(
  authHeader: string,
  config: Env,
  headers: Record<string, string>
): Promise<Response> {
  const supabaseUrl = config.SUPABASE_URL;
  const anonKey = config.SUPABASE_ANON_KEY;
  const serviceKey = config.SERVICE_ROLE_KEY;
  if (!supabaseUrl || !anonKey || !serviceKey) return failure('OPERATION_FAILED', 500, headers);

  const caller = userClient(supabaseUrl, anonKey, authHeader);
  if (!(await authenticatedUser(caller, authHeader))) return failure('UNAUTHENTICATED', 401, headers);

  const { data: removedAvatars, error } = await caller.rpc('remove_avatar');
  if (error || !removedAvatars) return failure('OPERATION_FAILED', 400, headers);

  if (!(await removeRetiredAvatars(removedAvatars as ReplacedAvatar[], config))) {
    return failure('OPERATION_FAILED', 500, headers);
  }

  return json(200, { ok: true }, headers);
}

/** Saves a preset seed and retires any uploaded photo in the same RPC. */
async function setAvatarSeed(
  body: Record<string, unknown>,
  authHeader: string,
  config: Env,
  headers: Record<string, string>
): Promise<Response> {
  const supabaseUrl = config.SUPABASE_URL;
  const anonKey = config.SUPABASE_ANON_KEY;
  if (!supabaseUrl || !anonKey) return failure('OPERATION_FAILED', 500, headers);
  if (typeof body.seed !== 'string' || body.seed.trim().length > 64) {
    return failure('VALIDATION_ERROR', 400, headers);
  }

  const caller = userClient(supabaseUrl, anonKey, authHeader);
  if (!(await authenticatedUser(caller, authHeader))) return failure('UNAUTHENTICATED', 401, headers);

  const { data: oldAvatars, error } = await caller.rpc('set_avatar_seed', {
    p_seed: body.seed,
  });
  if (error || !oldAvatars) return failure('OPERATION_FAILED', 400, headers);

  const old = oldAvatars as ReplacedAvatar[];
  if (!(await removeRetiredAvatars(old, config))) {
    return failure('OPERATION_FAILED', 500, headers);
  }

  return json(200, { seed: body.seed.trim() }, headers);
}

async function createReport(
  body: Record<string, unknown>,
  authHeader: string,
  config: Env,
  headers: Record<string, string>
): Promise<Response> {
  const supabaseUrl = config.SUPABASE_URL;
  const anonKey = config.SUPABASE_ANON_KEY;
  const serviceKey = config.SERVICE_ROLE_KEY;
  if (!supabaseUrl || !anonKey || !serviceKey) return failure('OPERATION_FAILED', 500, headers);
  if (typeof body.assetId !== 'string' || typeof body.reason !== 'string') {
    return failure('VALIDATION_ERROR', 400, headers);
  }

  const caller = userClient(supabaseUrl, anonKey, authHeader);
  if (!(await authenticatedUser(caller, authHeader))) return failure('UNAUTHENTICATED', 401, headers);

  const { data: reportId, error } = await caller.rpc('report_image', {
    p_asset_id: body.assetId,
    p_reason: body.reason,
  });
  if (error || typeof reportId !== 'string') return failure('OPERATION_FAILED', 400, headers);

  const svc = serviceClient(supabaseUrl, serviceKey);
  const { data: snapshot, error: snapshotError } = await svc.rpc('authorize_report_snapshot', {
    p_report_id: reportId,
  });
  if (snapshotError || !snapshot || snapshot.length === 0) {
    return failure('OPERATION_FAILED', 500, headers);
  }

  const source = snapshot[0];
  const quarantinePath = `quarantine/${reportId}/${source.asset_id}.${source.extension}`;
  const { error: copyError } = await svc.storage
    .from(source.bucket)
    .copy(source.path, quarantinePath);
  if (copyError) return failure('OPERATION_FAILED', 500, headers);

  const { error: attachError } = await svc.rpc('attach_image_report_snapshot', {
    p_report_id: reportId,
    p_snapshot_path: quarantinePath,
  });
  if (attachError) return failure('OPERATION_FAILED', 500, headers);

  return json(200, { reportId }, headers);
}

async function cleanup(
  req: Request,
  config: Env,
  headers: Record<string, string>
): Promise<Response> {
  const secret = config.IMAGE_CLEANUP_SECRET;
  const presentedSecret = req.headers.get('x-internal-secret') ?? '';
  if (!secret || !(await timingSafeEqual(presentedSecret, secret))) {
    return failure('UNAUTHENTICATED', 401, headers);
  }

  const supabaseUrl = config.SUPABASE_URL;
  const serviceKey = config.SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey) return failure('OPERATION_FAILED', 500, headers);
  const svc = serviceClient(supabaseUrl, serviceKey);

  const { data: targets, error } = await svc.rpc('get_image_cleanup_targets');
  if (error || !targets || targets.length === 0) {
    return json(200, { deleted: 0 }, headers);
  }

  const rows = targets as CleanupTarget[];
  const grouped = new Map<string, string[]>();
  for (const row of rows) {
    const bucketPaths = grouped.get(row.bucket) ?? [];
    bucketPaths.push(row.path);
    grouped.set(row.bucket, bucketPaths);
  }

  let deleted = 0;
  for (const [bucket, paths] of grouped) {
    const { error: removeError } = await svc.storage.from(bucket).remove(paths);
    if (removeError) return failure('OPERATION_FAILED', 500, headers);
    deleted += paths.length;
  }

  const { error: confirmError } = await svc.rpc('confirm_image_cleanup', {
    p_asset_ids: rows.map((row) => row.asset_id).filter((id): id is string => Boolean(id)),
    p_report_ids: rows.map((row) => row.report_id).filter((id): id is string => Boolean(id)),
  });
  if (confirmError) return failure('OPERATION_FAILED', 500, headers);

  return json(200, { deleted }, headers);
}

export async function handleImageGuardRequest(
  req: Request,
  config: Env = env()
): Promise<Response> {
  const headers = corsHeaders(req, config);
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (req.method !== 'POST') return failure('VALIDATION_ERROR', 405, headers);

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return failure('VALIDATION_ERROR', 400, headers);
  }

  const action = body.action;
  if (action === 'sign') return signImages(body, req.headers.get('Authorization') ?? '', config, headers);
  if (action === 'signPublicBanners') return signPublicBanners(body, config, headers);
  if (action === 'replaceAvatar') {
    return replaceAvatar(body, req.headers.get('Authorization') ?? '', config, headers);
  }
  if (action === 'removeAvatar') {
    return removeAvatar(req.headers.get('Authorization') ?? '', config, headers);
  }
  if (action === 'setAvatarSeed') {
    return setAvatarSeed(body, req.headers.get('Authorization') ?? '', config, headers);
  }
  if (action === 'report') {
    return createReport(body, req.headers.get('Authorization') ?? '', config, headers);
  }
  if (action === 'cleanup') return cleanup(req, config, headers);
  return failure('VALIDATION_ERROR', 400, headers);
}

if (typeof Deno !== 'undefined' && typeof Deno.serve === 'function') {
  Deno.serve((req: Request) => handleImageGuardRequest(req));
}
