import { execSync } from 'child_process';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../../src/types/database';

let cachedUrl: string | null = null;
let cachedKey: string | null = null;
let cachedServiceRoleKey: string | null = null;

export function getLocalSupabaseConfig(): {
  url: string;
  anonKey: string;
  serviceRoleKey: string;
} {
  if (cachedUrl && cachedKey && cachedServiceRoleKey) {
    return { url: cachedUrl, anonKey: cachedKey, serviceRoleKey: cachedServiceRoleKey };
  }

  if (process.env.SUPABASE_URL && process.env.SUPABASE_ANON_KEY) {
    cachedUrl = process.env.SUPABASE_URL;
    cachedKey = process.env.SUPABASE_ANON_KEY;
    cachedServiceRoleKey =
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU';
    return { url: cachedUrl, anonKey: cachedKey, serviceRoleKey: cachedServiceRoleKey };
  }

  try {
    const raw = execSync('supabase status -o json', { encoding: 'utf8' });
    const jsonStart = raw.indexOf('{');
    const jsonEnd = raw.lastIndexOf('}');
    if (jsonStart !== -1 && jsonEnd !== -1) {
      const parsed = JSON.parse(raw.slice(jsonStart, jsonEnd + 1));
      cachedUrl = parsed.API_URL;
      cachedKey = parsed.ANON_KEY;
      cachedServiceRoleKey = parsed.SERVICE_ROLE_KEY;
      if (cachedUrl && cachedKey && cachedServiceRoleKey) {
        return {
          url: cachedUrl,
          anonKey: cachedKey,
          serviceRoleKey: cachedServiceRoleKey,
        };
      }
    }
  } catch {
    // fallback
  }

  cachedUrl = process.env.VITE_SUPABASE_URL || 'http://127.0.0.1:54321';
  cachedKey = process.env.VITE_SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0';
  cachedServiceRoleKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU';
  return { url: cachedUrl, anonKey: cachedKey, serviceRoleKey: cachedServiceRoleKey };
}

export function createTestClient(): SupabaseClient<Database> {
  const { url, anonKey } = getLocalSupabaseConfig();
  return createClient<Database>(url, anonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

export async function createAuthenticatedClient(session: {
  access_token: string;
  refresh_token: string;
}): Promise<SupabaseClient<Database>> {
  const { url, anonKey } = getLocalSupabaseConfig();
  const client = createClient<Database>(url, anonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
  await client.auth.setSession(session);
  return client;
}

export function createServiceRoleClient(): SupabaseClient<Database> {
  const { url, serviceRoleKey } = getLocalSupabaseConfig();
  return createClient<Database>(url, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}
