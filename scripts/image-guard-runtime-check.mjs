/**
 * Real-stack image-guard runtime check.
 *
 * One command: npm run test:image-guard-runtime
 *
 * Starts a local `supabase functions serve image-guard` process with a generated
 * cleanup secret, exercises sign / replaceAvatar / setAvatarSeed / report /
 * cleanup over HTTP, and verifies physical Storage objects and database state
 * through service role.
 * The cleanup secret is generated in memory, written to a temporary env file
 * for the child process, and deleted when the script exits.
 */
import { execSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import nodePath from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import WebSocket from 'ws';

if (typeof globalThis.WebSocket === 'undefined') {
  globalThis.WebSocket = WebSocket;
}

const rootDir = nodePath.resolve(nodePath.dirname(fileURLToPath(import.meta.url)), '..');
const origin = 'http://127.0.0.1:3000';
const password = 'ImageGuardRuntime123!';
const stamp = Date.now().toString(36);
let passCount = 0;
let functionProcess = null;
let envFile = null;
let functionOutput = '';

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function clientWithToken(status, token) {
  return createClient(status.API_URL, status.ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    realtime: { transport: WebSocket },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
}

function pass(message) {
  passCount += 1;
  console.log(`PASS: ${message}`);
}

function assert(condition, message) {
  if (!condition) throw new Error(`FAIL: ${message}`);
  pass(message);
}

function readSupabaseStatus() {
  const raw = execSync('supabase status -o json', {
    cwd: rootDir,
    encoding: 'utf8',
    shell: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start === -1 || end === -1) throw new Error('FAIL: could not read supabase status');
  return JSON.parse(raw.slice(start, end + 1));
}

function pngBlob(sizeBytes = 100) {
  const bytes = new Uint8Array(sizeBytes);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return new Blob([bytes], { type: 'image/png' });
}

async function callImageGuard(url, body, { token, secret } = {}) {
  const headers = { 'Content-Type': 'application/json', Origin: origin };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (secret) headers['x-internal-secret'] = secret;
  return fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
}

async function waitForFunction(url) {
  for (let attempt = 0; attempt < 240; attempt += 1) {
    try {
      const response = await fetch(url, {
        method: 'OPTIONS',
        headers: { Origin: origin },
        signal: AbortSignal.timeout(2000),
      });
      if (attempt < 3 || attempt % 30 === 0) {
        console.log(`INFO: readiness attempt ${attempt + 1} status ${response.status}`);
      }
      if (response.status === 204) return;
    } catch (error) {
      if (attempt < 3 || attempt % 30 === 0) {
        console.log(`INFO: readiness attempt ${attempt + 1} error ${error.message}`);
      }
    }
    await delay(1000);
  }
  captureDockerLogs();
  throw new Error(`FAIL: image-guard local function did not start\nFUNCTION LOG:\n${functionOutput}`);
}

function removeExistingEdgeRuntime() {
  try {
    const projectName = nodePath.basename(rootDir);
    const names = execSync(
      'docker ps -a --filter name=supabase_edge_runtime_ --format {{.Names}}',
      { encoding: 'utf8', shell: true, stdio: ['ignore', 'pipe', 'pipe'] }
    )
      .trim()
      .split(/\r?\n/)
      .filter(Boolean);
    for (const name of names) {
      if (name === `supabase_edge_runtime_${projectName}` || name.startsWith('supabase_edge_runtime_')) {
        execSync(`docker rm -f ${name}`, { stdio: 'ignore', shell: true });
      }
    }
  } catch {
    // Docker may not be available; the CLI will report any start failure.
  }
}

function captureDockerLogs() {
  try {
    const names = execSync(
      'docker ps -a --filter name=supabase_edge_runtime_ --format {{.Names}}',
      { encoding: 'utf8', shell: true, stdio: ['ignore', 'pipe', 'pipe'] }
    )
      .trim()
      .split(/\r?\n/)
      .filter(Boolean);
    for (const name of names) {
      try {
        const logs = execSync(`docker logs --tail 200 ${name}`, {
          encoding: 'utf8',
          shell: true,
          stdio: ['ignore', 'pipe', 'pipe'],
        });
        functionOutput = `${functionOutput}\nDOCKER LOGS (${name}):\n${logs}`.slice(-16000);
      } catch {
        // Container may not have logs yet.
      }
    }
  } catch {
    // Docker may not be available.
  }
}

function stopFunction() {
  if (!functionProcess?.pid) return;
  if (process.platform === 'win32') {
    try {
      execSync(`taskkill /PID ${functionProcess.pid} /T /F`, { stdio: 'ignore' });
    } catch {
      // Process may already have exited.
    }
  } else {
    functionProcess.kill('SIGTERM');
  }
}

async function createUser(label, service, anon) {
  const username = `guard_${label}_${stamp}`.slice(0, 30);
  const email = `${username}@guard.test`;
  const created = await service.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { username, display_name: `Guard ${label}` },
  });
  if (created.error || !created.data.user) {
    throw new Error(`FAIL: admin-created user ${label}: ${created.error?.message ?? 'no user'}`);
  }
  pass(`admin-created user ${label}`);

  const signedIn = await anon.auth.signInWithPassword({ email, password });
  if (signedIn.error || !signedIn.data.session) {
    throw new Error(`FAIL: signed in user ${label}: ${signedIn.error?.message ?? 'no session'}`);
  }
  pass(`signed in user ${label}`);
  return { id: created.data.user.id, token: signedIn.data.session.access_token };
}

async function makeAvatar(client) {
  const prepared = await client.rpc('prepare_image_upload', {
    p_bucket: 'avatars',
    p_mime_type: 'image/png',
    p_size_bytes: 100,
    p_scope_id: null,
  });
  if (prepared.error || !prepared.data?.[0]) {
    throw new Error(
      `FAIL: prepared avatars asset: ${prepared.error?.message ?? JSON.stringify(prepared.data)}`
    );
  }
  pass('prepared avatars asset');

  const assetId = prepared.data[0].asset_id;
  const path = prepared.data[0].path;
  const uploaded = await client.storage.from('avatars').upload(path, pngBlob(), {
    contentType: 'image/png',
  });
  assert(!uploaded.error, `uploaded avatars object`);

  const finalized = await client.rpc('finalize_image_upload', { p_asset_id: assetId });
  assert(!finalized.error, `finalized avatars asset`);
  return { assetId, path, fileName: nodePath.posix.basename(path), prefix: path.split('/')[0] };
}

async function main() {
  const status = readSupabaseStatus();
  const url = process.env.IMAGE_GUARD_URL || `${status.API_URL}/functions/v1/image-guard`;
  const externalSecret = process.env.IMAGE_CLEANUP_SECRET;
  const secret = externalSecret || randomBytes(32).toString('hex');

  if (!externalSecret) {
    removeExistingEdgeRuntime();
    const envDir = nodePath.join(nodePath.parse(rootDir).root, 'opencode-image-guard-tmp');
    mkdirSync(envDir, { recursive: true });
    envFile = nodePath.join(envDir, `thread-image-guard-${process.pid}.env`);
    writeFileSync(
      envFile,
      [
        `SUPABASE_URL=${status.API_URL}`,
        `SUPABASE_ANON_KEY=${status.ANON_KEY}`,
        `SERVICE_ROLE_KEY=${status.SERVICE_ROLE_KEY}`,
        `IMAGE_CLEANUP_SECRET=${secret}`,
        `ALLOWED_ORIGINS=${origin}`,
        '',
      ].join('\n'),
      { mode: 0o600 }
    );
    const command = process.platform === 'win32' ? 'supabase.cmd' : 'supabase';
    const envArg = nodePath.relative(rootDir, envFile);
    functionProcess = spawn(
      command,
      ['functions', 'serve', 'image-guard', '--env-file', envArg, '--no-verify-jwt'],
      { cwd: rootDir, shell: false, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }
    );
    functionProcess.stdout.on('data', (chunk) => {
      functionOutput = `${functionOutput}${chunk}`.slice(-8000);
    });
    functionProcess.stderr.on('data', (chunk) => {
      functionOutput = `${functionOutput}${chunk}`.slice(-8000);
    });
  }
  await waitForFunction(url);

  const anon = createClient(status.API_URL, status.ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    realtime: { transport: WebSocket },
  });
  const service = createClient(status.API_URL, status.SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    realtime: { transport: WebSocket },
  });

  const userA = await createUser('a', service, anon);
  const userB = await createUser('b', service, anon);
  const clientA = clientWithToken(status, userA.token);

  const conversation = await clientA.rpc('get_or_create_direct_conversation', {
    p_other_user_id: userB.id,
  });
  assert(!conversation.error && Boolean(conversation.data), 'created direct conversation');

  // sign: one authorized avatar, signed by service role after the RPC check.
  const signAsset = await makeAvatar(clientA);
  const signed = await callImageGuard(url, { action: 'sign', assetIds: [signAsset.assetId] }, {
    token: userA.token,
  });
  if (signed.status !== 200) {
    const body = await signed.text();
    captureDockerLogs();
    throw new Error(
      `FAIL: sign returned HTTP ${signed.status}: ${body}\nFUNCTION LOG:\n${functionOutput}`
    );
  }
  pass('sign returned HTTP 200');
  const signedBody = await signed.json();
  assert(signedBody.urls?.length === 1, 'sign returned exactly one authorized URL');
  assert(
    typeof signedBody.urls?.[0]?.url === 'string' &&
      signedBody.urls[0].url.includes('/storage/v1/object/sign/avatars/'),
    'sign returned a signed avatars URL'
  );
  assert(Boolean(Date.parse(signedBody.urls?.[0]?.expiresAt)), 'sign returned an expiry');
  const corsHeader = signed.headers.get('Access-Control-Allow-Headers') ?? '';
  console.log(`INFO: sign CORS header = ${corsHeader}`);
  if (corsHeader.toLowerCase().includes('x-internal-secret')) {
    throw new Error('FAIL: browser CORS headers advertise x-internal-secret');
  }
  const deniedSign = await callImageGuard(url, { action: 'sign', assetIds: [signAsset.assetId] });
  assert(deniedSign.status === 401, 'sign rejected an unauthenticated request');

  // replaceAvatar: the old object and metadata row are removed.
  const oldAvatar = await makeAvatar(clientA);
  const setCurrent = await clientA.rpc('replace_avatar', { p_asset_id: oldAvatar.assetId });
  if (setCurrent.error) throw new Error(`FAIL: set current avatar: ${setCurrent.error.message}`);
  const newAvatar = await makeAvatar(clientA);
  const replaced = await callImageGuard(
    url,
    { action: 'replaceAvatar', assetId: newAvatar.assetId },
    { token: userA.token }
  );
  assert(replaced.status === 200 && (await replaced.json()).ok === true, 'replaceAvatar returned ok');
  const oldRow = await service
    .from('image_assets')
    .select('status, storage_deleted_at')
    .eq('id', oldAvatar.assetId)
    .single();
  if (oldRow.data?.status !== 'deleted' || !oldRow.data.storage_deleted_at) {
    throw new Error(
      `FAIL: replaceAvatar marked the old asset cleaned (${oldAvatar.assetId}: ${JSON.stringify(oldRow.data)}; ${oldRow.error?.message ?? ''})`
    );
  }
  pass('replaceAvatar marked the old asset cleaned');
  const afterReplace = await service.storage.from('avatars').list(oldAvatar.prefix);
  assert(!afterReplace.error, 'listed avatars prefix');
  assert(
    !(afterReplace.data ?? []).some((item) => item.name === oldAvatar.fileName),
    'replaceAvatar removed the old physical object'
  );

  // setAvatarSeed: saving a preset seed also retires an uploaded photo.
  const presetAvatar = await makeAvatar(clientA);
  const presetSaved = await callImageGuard(
    url,
    { action: 'setAvatarSeed', seed: 'aurora' },
    { token: userA.token }
  );
  const presetSavedBody = await presetSaved.json();
  assert(
    presetSaved.status === 200 && presetSavedBody.seed === 'aurora',
    'setAvatarSeed returned the saved seed'
  );
  const presetRow = await service
    .from('image_assets')
    .select('status, storage_deleted_at')
    .eq('id', presetAvatar.assetId)
    .single();
  assert(
    presetRow.data?.status === 'deleted' && Boolean(presetRow.data.storage_deleted_at),
    'setAvatarSeed marked the uploaded avatar cleaned'
  );
  const presetProfile = await clientA
    .from('profiles')
    .select('avatar_seed')
    .eq('id', userA.id)
    .single();
  assert(
    !presetProfile.error && presetProfile.data?.avatar_seed === 'aurora',
    'setAvatarSeed saved the preset seed'
  );
  const afterPreset = await service.storage.from('avatars').list(presetAvatar.prefix);
  assert(!afterPreset.error, 'listed avatars prefix after preset save');
  assert(
    !(afterPreset.data ?? []).some((item) => item.name === presetAvatar.fileName),
    'setAvatarSeed removed the physical object'
  );

  // report: a private quarantine snapshot is copied and attached once.
  const reported = await makeAvatar(clientA);
  const reportedByB = await callImageGuard(
    url,
    { action: 'report', assetId: reported.assetId, reason: 'Runtime check' },
    { token: userB.token }
  );
  assert(reportedByB.status === 200, 'report returned a report id');
  const { reportId } = await reportedByB.json();
  if (typeof reportId !== 'string') throw new Error('FAIL: report did not return a report id');
  const snapshot = await service
    .from('image_reports')
    .select('snapshot_path')
    .eq('id', reportId)
    .single();
  if (!snapshot.data?.snapshot_path?.startsWith(`quarantine/${reportId}/`)) {
    throw new Error(
      `FAIL: report attached a quarantine snapshot path (${reportId}: ${JSON.stringify(snapshot.data)}; ${snapshot.error?.message ?? ''})`
    );
  }
  pass('report attached a quarantine snapshot path');
  const quarantinePrefix = `quarantine/${reportId}`;
  const quarantineList = await service.storage.from('avatars').list(quarantinePrefix);
  assert(!quarantineList.error, 'listed quarantine prefix');
  assert((quarantineList.data ?? []).length >= 1, 'report copied the snapshot into private quarantine');
  const duplicateSnapshot = await service.rpc('authorize_report_snapshot', { p_report_id: reportId });
  assert(duplicateSnapshot.data?.length === 0, 'report snapshot cannot be duplicated');

  // cleanup: service-only, idempotent, and authorized by the internal secret.
  const cleanupAsset = await makeAvatar(clientA);
  const marked = await service
    .from('image_assets')
    .update({ status: 'deleted', deleted_at: new Date().toISOString() })
    .eq('id', cleanupAsset.assetId)
    .select('id');
  if (marked.error || marked.data?.length !== 1) {
    throw new Error(
      `FAIL: marked an asset as a cleanup target (${cleanupAsset.assetId}: ${JSON.stringify(marked.data)}; ${marked.error?.message ?? ''})`
    );
  }
  pass('marked an asset as a cleanup target');
  const cleaned = await callImageGuard(url, { action: 'cleanup' }, { secret });
  const cleanupBody = await cleaned.json();
  if (cleaned.status !== 200 || !Number.isInteger(cleanupBody.deleted)) {
    throw new Error(
      `FAIL: cleanup returned a deleted count (${cleaned.status}: ${JSON.stringify(cleanupBody)})`
    );
  }
  pass('cleanup returned a deleted count');
  assert(cleanupBody.deleted >= 1, 'cleanup deleted at least one physical object');
  const cleanedRow = await service
    .from('image_assets')
    .select('status, storage_deleted_at')
    .eq('id', cleanupAsset.assetId)
    .single();
  assert(
    cleanedRow.data?.status === 'deleted' && Boolean(cleanedRow.data.storage_deleted_at),
    'cleanup confirmed the asset in the database'
  );
  const afterCleanup = await service.storage.from('avatars').list(cleanupAsset.prefix);
  assert(!afterCleanup.error, 'listed cleanup prefix');
  assert(
    !(afterCleanup.data ?? []).some((item) => item.name === cleanupAsset.fileName),
    'cleanup removed the physical object'
  );
  const deniedCleanup = await callImageGuard(
    url,
    { action: 'cleanup' },
    { secret: `${secret}-wrong` }
  );
  assert(deniedCleanup.status === 401, 'cleanup rejected a missing/invalid internal secret');

  console.log(`IMAGE_GUARD_RUNTIME_SUMMARY: ${passCount} checks passed.`);
}

try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
} finally {
  stopFunction();
  if (envFile) {
    try {
      unlinkSync(envFile);
      rmSync(nodePath.dirname(envFile), { recursive: true, force: true });
    } catch {
      // File may already be gone.
    }
  }
}
