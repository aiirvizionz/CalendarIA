import postgres from 'npm:postgres@3.4.8';
import { createCategoryStore, isTransient } from './category-store.mjs';
import { validateTokenClaims, readLimitedJson } from './token-claims.mjs';

const GOOGLE_USERINFO_URL = 'https://openidconnect.googleapis.com/v1/userinfo';
const DEFAULT_EVENT_TYPES = Object.freeze([
  { name: 'Examen', name_key: 'examen', google_color_id: 11, position: 0 },
  { name: 'Estudio', name_key: 'estudio', google_color_id: 2, position: 1 },
  { name: 'Tarea', name_key: 'tarea', google_color_id: 6, position: 2 },
  { name: 'Presentación', name_key: 'presentacion', google_color_id: 9, position: 3 },
  { name: 'Social', name_key: 'social', google_color_id: 4, position: 4 },
  { name: 'Otro', name_key: 'otro', google_color_id: 8, position: 5 },
]);

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

// Built-in Supabase database URL, not the failing HTTPS Data API.
const dbUrl = Deno.env.get('SUPABASE_DB_URL');
const pool = dbUrl ? postgres(dbUrl, {
  ssl: { rejectUnauthorized: true },
  prepare: false, max: 1, connect_timeout: 4, idle_timeout: 20,
  max_lifetime: 300,
}) : null;
const store = pool ? createCategoryStore(pool, DEFAULT_EVENT_TYPES) : null;

function database() {
  if (!store) throw Object.assign(new Error('Database unavailable'), { code: 'DB_CONFIGURATION' });
  return store;
}

let probeUntil = 0;
let probeResult = false;
let probeInFlight: Promise<boolean> | null = null;
async function health() {
  if (Date.now() >= probeUntil) {
    if (!probeInFlight) probeInFlight = (async () => {
      try { await database().probe(); probeResult = true; }
      catch { probeResult = false; }
      finally { probeUntil = Date.now() + 15000; }
      console.info(JSON.stringify({ event: 'event_types_db_probe', ok: probeResult }));
      return probeResult;
    })().finally(() => { probeInFlight = null; });
    await probeInFlight;
  }
  return json({ ok: probeResult }, probeResult ? 200 : 503);
}

async function googleIdentity(req: Request) {
  const authorization = String(req.headers.get('authorization') || '');
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  if (!match || match[1].length > 4096) return null;
  const clientId=Deno.env.get('GOOGLE_OAUTH_CLIENT_ID');
  if(!clientId)throw Object.assign(new Error('OAuth audience unavailable'),{code:'DB_CONFIGURATION'});
  const inspection=await fetch('https://oauth2.googleapis.com/tokeninfo?'+new URLSearchParams({access_token:match[1]}),{signal:AbortSignal.timeout(5000),redirect:'error'});
  if(inspection.status===400||inspection.status===401||inspection.status===403)return null;
  if(!inspection.ok)throw Object.assign(new Error('Google identity unavailable'),{code:'IDENTITY_UNAVAILABLE'});
  const claims=await inspection.json();
  if(!validateTokenClaims(claims,clientId))return null;

  const response = await fetch(GOOGLE_USERINFO_URL, {
    headers: { Authorization: `Bearer ${match[1]}` },
    signal: AbortSignal.timeout(5000), redirect: 'error',
  });
  if (response.status === 401 || response.status === 403) return null;
  if (!response.ok) throw Object.assign(new Error('Google identity unavailable'), { code: 'IDENTITY_UNAVAILABLE' });
  const profile = await response.json();
  const sub = typeof profile?.sub === 'string' ? profile.sub.trim() : '';
  if (!sub || sub.length > 255 || (claims.sub && claims.sub!==sub) || (claims.user_id && claims.user_id!==sub)) return null;
  return { sub };
}

function nameKey(value: string) {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('es-MX')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

function isValidKey(value: string) {
  return value.length <= 80 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
}

function validateReplacement(value: unknown) {
  if (!Array.isArray(value) || value.length < 1 || value.length > 12) {
    throw new Error('INVALID_EVENT_TYPES');
  }

  const seenKeys = new Set<string>();
  const seenNames = new Set<string>();
  return value.map((entry, index) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new Error('INVALID_EVENT_TYPE');
    const item = entry as Record<string, unknown>;
    const name = String(item.name || '').replace(/\s+/g, ' ').trim();
    const normalizedName = nameKey(name);
    const providedKey = String(item.key || '').trim();
    if (providedKey && !isValidKey(providedKey)) throw new Error('INVALID_EVENT_TYPE_KEY');
    const key = providedKey || normalizedName;
    const googleColorId = Number(item.googleColorId);
    const position = item.position == null ? index : Number(item.position);

    if (!name || name.length > 40 || !normalizedName || seenNames.has(normalizedName)) {
      throw new Error('INVALID_EVENT_TYPE_NAME');
    }
    if (!key || !isValidKey(key) || seenKeys.has(key)) throw new Error('INVALID_EVENT_TYPE_KEY');
    if (!Number.isInteger(googleColorId) || googleColorId < 1 || googleColorId > 11) throw new Error('INVALID_GOOGLE_COLOR');
    if (!Number.isInteger(position) || position < 0 || position > 99) throw new Error('INVALID_POSITION');
    seenNames.add(normalizedName);
    seenKeys.add(key);

    return { name, name_key: key, google_color_id: googleColorId, position };
  });
}

Deno.serve(async (req: Request) => {
  try {
    // Public probe reports only availability, never account data.
    if (req.method === 'GET' && new URL(req.url).pathname.endsWith('/event-types/health')) return await health();
    const identity = await googleIdentity(req);
    if (!identity) return json({ error: { code: 'GOOGLE_AUTH_REQUIRED', message: 'Valid Google access token required' } }, 401);

    if (req.method === 'GET') {
      return json({ eventTypes: await database().list(identity.sub) });
    }

    if (req.method === 'PUT') {
      let body: Record<string, unknown>;
      try { body = await readLimitedJson(req); } catch (error) { return json({ error: { code: error?.status===413?'PAYLOAD_TOO_LARGE':'INVALID_JSON', message: 'Invalid or oversized JSON body' } }, error?.status===413?413:400); }
      try {
        const eventTypes = await database().replace(identity.sub, validateReplacement(body?.eventTypes));
        return json({ eventTypes });
      } catch (error) {
        if (String(error?.message || '').startsWith('INVALID_')) {
          return json({ error: { code: String(error.message), message: 'Invalid event type preferences' } }, 400);
        }
        throw error;
      }
    }

    if (req.method === 'DELETE') {
      await database().remove(identity.sub);
      return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
    }

    return json({ error: { code: 'METHOD_NOT_ALLOWED', message: 'Method not allowed' } }, 405);
  } catch (error) {
    // Do not disclose connection strings, tokens, queries or account identifiers.
    const code = String(error?.code || '');
    const transient = isTransient(error) || ['DB_CONFIGURATION','IDENTITY_UNAVAILABLE'].includes(code)
      || ['AbortError','TimeoutError','TypeError'].includes(String(error?.name || ''));
    const safeCode = /^[A-Z0-9_]{1,40}$/.test(code) ? code : 'UNKNOWN';
    console.error(JSON.stringify({ event: 'event_types_function_error', code: safeCode, transient }));
    return json({ error: { code: transient ? 'EVENT_TYPES_UNAVAILABLE' : 'INTERNAL_ERROR',
      message: transient ? 'Temporarily unavailable' : 'Unexpected error' } }, transient ? 503 : 500);
  }
});
