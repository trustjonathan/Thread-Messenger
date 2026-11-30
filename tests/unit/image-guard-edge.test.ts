import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  createClient: vi.fn(),
}));

vi.mock('npm:@supabase/supabase-js@2', () => ({
  createClient: mocks.createClient,
}));

import { handleImageGuardRequest } from '../../supabase/functions/image-guard/index';

const CONFIG = {
  SUPABASE_URL: 'http://local.test',
  SUPABASE_ANON_KEY: 'anon-key',
  SERVICE_ROLE_KEY: 'service-key',
  IMAGE_CLEANUP_SECRET: 'cleanup-secret',
  ALLOWED_ORIGINS:
    'https://thread-messenger.onrender.com, https://staging.thread-messenger.onrender.com/',
};

const ASSET_ID = '11111111-1111-1111-1111-111111111111';
const ASSET_PATH = '22222222-2222-2222-2222-222222222222/33333333-3333-3333-3333-333333333333.png';

function request({
  method = 'POST',
  origin,
  authorization,
  internalSecret,
  body,
}: {
  method?: string;
  origin?: string;
  authorization?: string;
  internalSecret?: string;
  body?: Record<string, unknown>;
}): Request {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (origin) headers.Origin = origin;
  if (authorization) headers.Authorization = authorization;
  if (internalSecret) headers['x-internal-secret'] = internalSecret;
  return new Request('http://local.test/functions/v1/image-guard', {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
}

function makeUserClient({
  user = { id: '22222222-2222-2222-2222-222222222222' },
  getUserError = null,
  rpc,
}: {
  user?: { id: string } | null;
  getUserError?: unknown;
  rpc?: (name: string, params?: unknown) => Promise<{ data: unknown; error: unknown }>;
} = {}) {
  const getUser = vi.fn().mockResolvedValue({ data: { user }, error: getUserError });
  const rpcMock = vi.fn(
    rpc ?? (async () => ({ data: null, error: null }))
  );
  return { auth: { getUser }, rpc: rpcMock, getUser, rpcMock };
}

function makeServiceClient(
  authorizedPaths: string[] = [],
  rpc: (name: string, params?: unknown) => Promise<{ data: unknown; error: unknown }> = async () => ({
    data: null,
    error: null,
  })
) {
  const createSignedUrls = vi.fn(async () => ({
    data: authorizedPaths.map((path) => ({
      path,
      signedUrl: `http://local.test/signed/${encodeURIComponent(path)}`,
    })),
    error: null,
  }));
  const remove = vi.fn(async () => ({ error: null }));
  return {
    storage: { from: vi.fn(() => ({ createSignedUrls, remove })) },
    createSignedUrls,
    remove,
    rpc: vi.fn(rpc),
  };
}

function useClients(userClient: ReturnType<typeof makeUserClient>, serviceClient = makeServiceClient()) {
  mocks.createClient.mockImplementation((_url: string, key: string) =>
    key === CONFIG.SERVICE_ROLE_KEY ? serviceClient : userClient
  );
  return serviceClient;
}

interface EdgeBody {
  urls?: Array<{ id: string; url: string; expiresAt: string }>;
  error?: { code: string; message: string };
}

async function jsonBody(response: Response): Promise<EdgeBody> {
  return response.json();
}

describe('image-guard edge handler', () => {
  beforeEach(() => {
    mocks.createClient.mockReset();
  });

  it('answers OPTIONS first with the production origin and skips auth entirely', async () => {
    const response = await handleImageGuardRequest(
      request({ method: 'OPTIONS', origin: 'https://thread-messenger.onrender.com' }),
      CONFIG
    );

    expect(response.status).toBe(204);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe(
      'https://thread-messenger.onrender.com'
    );
    expect(response.headers.get('Access-Control-Allow-Methods')).toBe('POST, OPTIONS');
    expect(response.headers.get('Access-Control-Allow-Headers')).not.toContain('x-internal-secret');
    expect(mocks.createClient).not.toHaveBeenCalled();
  });

  it('allows a configured staging origin on an error response', async () => {
    useClients(makeUserClient({ user: null, getUserError: new Error('invalid JWT') }));

    const response = await handleImageGuardRequest(
      request({
        origin: 'https://staging.thread-messenger.onrender.com',
        authorization: 'Bearer invalid',
        body: { action: 'sign', assetIds: [ASSET_ID] },
      }),
      CONFIG
    );

    expect(response.status).toBe(401);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe(
      'https://staging.thread-messenger.onrender.com'
    );
    expect(response.headers.get('Vary')).toBe('Origin');
    expect((await jsonBody(response)).error?.code).toBe('UNAUTHENTICATED');
  });

  it('never emits a wildcard or disallowed origin on an error response', async () => {
    useClients(makeUserClient({ user: null, getUserError: new Error('invalid JWT') }));

    const response = await handleImageGuardRequest(
      request({
        origin: 'https://evil.example.com',
        authorization: 'Bearer invalid',
        body: { action: 'sign', assetIds: [ASSET_ID] },
      }),
      CONFIG
    );

    expect(response.status).toBe(401);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBeNull();
    expect(response.headers.get('Access-Control-Allow-Headers')).toContain('authorization');
    expect(response.headers.get('Access-Control-Allow-Headers')).not.toContain('*');
    expect(response.headers.get('Access-Control-Allow-Headers')).not.toContain('x-internal-secret');
  });

  it('verifies the user JWT inside the function before any RPC', async () => {
    const user = makeUserClient({ user: null, getUserError: new Error('invalid JWT') });
    useClients(user);

    const response = await handleImageGuardRequest(
      request({
        origin: 'https://thread-messenger.onrender.com',
        authorization: 'Bearer invalid',
        body: { action: 'sign', assetIds: [ASSET_ID] },
      }),
      CONFIG
    );

    expect(response.status).toBe(401);
    expect(user.getUser).toHaveBeenCalledOnce();
    expect(user.rpcMock).not.toHaveBeenCalled();
  });

  it('rejects a missing Authorization header without calling getUser', async () => {
    const user = makeUserClient();
    useClients(user);

    const response = await handleImageGuardRequest(
      request({
        origin: 'https://thread-messenger.onrender.com',
        body: { action: 'sign', assetIds: [ASSET_ID] },
      }),
      CONFIG
    );

    expect(response.status).toBe(401);
    expect(user.getUser).not.toHaveBeenCalled();
  });

  it('signs only the path returned by authorize_image_read', async () => {
    const user = makeUserClient({
      rpc: async (name: string) => {
        if (name === 'get_image_config') return { data: { signedUrlTtlSeconds: 600 }, error: null };
        if (name === 'authorize_image_read') {
          return {
            data: [{ id: ASSET_ID, bucket: 'avatars', path: ASSET_PATH, expires_in: 600 }],
            error: null,
          };
        }
        return { data: null, error: null };
      },
    });
    const service = useClients(user, makeServiceClient([ASSET_PATH]));

    const response = await handleImageGuardRequest(
      request({
        origin: 'https://thread-messenger.onrender.com',
        authorization: 'Bearer valid',
        body: { action: 'sign', assetIds: [ASSET_ID] },
      }),
      CONFIG
    );

    expect(response.status).toBe(200);
    expect(user.rpcMock).toHaveBeenCalledWith('authorize_image_read', { p_asset_ids: [ASSET_ID] });
    expect(service.createSignedUrls).toHaveBeenCalledWith([ASSET_PATH], 600);
    expect((await jsonBody(response)).urls?.[0]?.id).toBe(ASSET_ID);
  });

  it('does not call Storage when authorization returns no rows', async () => {
    const user = makeUserClient({
      rpc: async (name: string) => {
        if (name === 'get_image_config') return { data: { signedUrlTtlSeconds: 600 }, error: null };
        if (name === 'authorize_image_read') return { data: [], error: null };
        return { data: null, error: null };
      },
    });
    const service = useClients(user);

    const response = await handleImageGuardRequest(
      request({
        origin: 'https://thread-messenger.onrender.com',
        authorization: 'Bearer valid',
        body: { action: 'sign', assetIds: [ASSET_ID] },
      }),
      CONFIG
    );

    expect(response.status).toBe(200);
    expect(user.rpcMock).toHaveBeenCalledWith('authorize_image_read', { p_asset_ids: [ASSET_ID] });
    expect(service.createSignedUrls).not.toHaveBeenCalled();
    expect((await jsonBody(response)).urls).toEqual([]);
  });

  it('signs public banners through the anonymous allow-listed RPC', async () => {
    const user = makeUserClient({
      rpc: async (name: string) => {
        if (name === 'authorize_public_forum_banner') {
          return {
            data: [{ id: ASSET_ID, bucket: 'forum-images', path: ASSET_PATH, expires_in: 600 }],
            error: null,
          };
        }
        return { data: null, error: null };
      },
    });
    const service = useClients(user, makeServiceClient([ASSET_PATH]));

    const response = await handleImageGuardRequest(
      request({
        origin: 'https://thread-messenger.onrender.com',
        body: { action: 'signPublicBanners', assetIds: [ASSET_ID] },
      }),
      CONFIG
    );

    expect(response.status).toBe(200);
    expect(user.getUser).not.toHaveBeenCalled();
    expect(user.rpcMock).toHaveBeenCalledWith('authorize_public_forum_banner', {
      p_asset_ids: [ASSET_ID],
    });
    expect(service.createSignedUrls).toHaveBeenCalledWith([ASSET_PATH], 600);
    expect((await jsonBody(response)).urls?.[0]?.id).toBe(ASSET_ID);
  });

  it('rejects empty public banner requests before any RPC', async () => {
    const user = makeUserClient();
    useClients(user);

    const response = await handleImageGuardRequest(
      request({
        origin: 'https://thread-messenger.onrender.com',
        body: { action: 'signPublicBanners', assetIds: [] },
      }),
      CONFIG
    );

    expect(response.status).toBe(400);
    expect((await jsonBody(response)).error?.code).toBe('VALIDATION_ERROR');
    expect(user.rpcMock).not.toHaveBeenCalled();
  });

  it('replaceAvatar ignores any client-supplied path and passes only the asset id', async () => {
    const user = makeUserClient({
      rpc: async (name: string) => {
        if (name === 'replace_avatar') return { data: [], error: null };
        return { data: null, error: null };
      },
    });
    useClients(user);

    const response = await handleImageGuardRequest(
      request({
        origin: 'https://thread-messenger.onrender.com',
        authorization: 'Bearer valid',
        body: {
          action: 'replaceAvatar',
          assetId: ASSET_ID,
          path: '22222222-2222-2222-2222-222222222222/owned.png',
        },
      }),
      CONFIG
    );

    expect(response.status).toBe(200);
    expect(user.rpcMock).toHaveBeenCalledExactlyOnceWith('replace_avatar', {
      p_asset_id: ASSET_ID,
    });
  });

  it('removeAvatar retires only the caller-owned photo through the cleanup path', async () => {
    const user = makeUserClient({
      rpc: async (name: string) => {
        if (name === 'remove_avatar') {
          return {
            data: [{ id: ASSET_ID, bucket: 'avatars', path: ASSET_PATH }],
            error: null,
          };
        }
        return { data: null, error: null };
      },
    });
    const service = makeServiceClient();
    useClients(user, service);

    const response = await handleImageGuardRequest(
      request({
        origin: 'https://thread-messenger.onrender.com',
        authorization: 'Bearer valid',
        body: { action: 'removeAvatar' },
      }),
      CONFIG
    );

    expect(response.status).toBe(200);
    expect(await jsonBody(response)).toEqual({ ok: true });
    expect(user.rpcMock).toHaveBeenCalledExactlyOnceWith('remove_avatar');
    expect(service.remove).toHaveBeenCalledWith([ASSET_PATH]);
    expect(service.rpc).toHaveBeenCalledWith('confirm_image_cleanup', {
      p_asset_ids: [ASSET_ID],
      p_report_ids: [],
    });
  });

  it('setAvatarSeed retires the uploaded photo after saving the preset seed', async () => {
    const user = makeUserClient({
      rpc: async (name: string) => {
        if (name === 'set_avatar_seed') {
          return {
            data: [{ id: ASSET_ID, bucket: 'avatars', path: ASSET_PATH }],
            error: null,
          };
        }
        return { data: null, error: null };
      },
    });
    const service = makeServiceClient();
    useClients(user, service);

    const response = await handleImageGuardRequest(
      request({
        origin: 'https://thread-messenger.onrender.com',
        authorization: 'Bearer valid',
        body: { action: 'setAvatarSeed', seed: ' aurora ' },
      }),
      CONFIG
    );

    expect(response.status).toBe(200);
    expect(await jsonBody(response)).toEqual({ seed: 'aurora' });
    expect(user.rpcMock).toHaveBeenCalledExactlyOnceWith('set_avatar_seed', {
      p_seed: ' aurora ',
    });
    expect(service.remove).toHaveBeenCalledWith([ASSET_PATH]);
    expect(service.rpc).toHaveBeenCalledWith('confirm_image_cleanup', {
      p_asset_ids: [ASSET_ID],
      p_report_ids: [],
    });
  });

  it('accepts the exact internal secret for server-side cleanup', async () => {
    const service = makeServiceClient([], async (name) => {
      if (name === 'get_image_cleanup_targets') return { data: [], error: null };
      return { data: null, error: null };
    });
    useClients(makeUserClient(), service);

    const response = await handleImageGuardRequest(
      request({
        origin: 'https://evil.example.com',
        internalSecret: CONFIG.IMAGE_CLEANUP_SECRET,
        body: { action: 'cleanup' },
      }),
      CONFIG
    );

    expect(response.status).toBe(200);
    expect(await jsonBody(response)).toEqual({ deleted: 0 });
    expect(service.rpc).toHaveBeenCalledWith('get_image_cleanup_targets');
  });

  it('rejects a wrong internal secret without calling any RPC', async () => {
    const service = makeServiceClient();
    useClients(makeUserClient(), service);

    const response = await handleImageGuardRequest(
      request({
        internalSecret: 'cleanup-secret-but-wrong',
        body: { action: 'cleanup' },
      }),
      CONFIG
    );

    expect(response.status).toBe(401);
    expect((await jsonBody(response)).error?.code).toBe('UNAUTHENTICATED');
    expect(service.rpc).not.toHaveBeenCalled();
  });
});
