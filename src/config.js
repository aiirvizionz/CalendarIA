'use strict';

const crypto = require('crypto');

const isProduction = process.env.NODE_ENV === 'production';

function readEnv(...names) {
  for (const name of names) {
    const value = String(process.env[name] || '').trim();
    if (value) return value;
  }
  return '';
}

function requireCoreEnv(name, fallback = '') {
  const value = readEnv(name) || fallback;
  if (isProduction && !value) {
    throw new Error(`Falta la variable de entorno obligatoria ${name}`);
  }
  return value;
}

function normalizeBaseUrl(value, name) {
  const url = new URL(value || 'http://localhost:3000');
  const loopback = ['localhost','127.0.0.1','[::1]'].includes(url.hostname);
  if (url.username || url.password || url.search || url.hash || url.pathname !== '/' ||
      (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback && name === 'APP_BASE_URL'))) {
    throw new Error('URL de entorno inválida: ' + name);
  }
  if (isProduction && url.protocol !== 'https:' && process.env.RENDER === 'true') throw new Error('HTTPS obligatorio: ' + name);
  return url.origin;
}

function sampleRate(name, fallback) {
  const parsed = Number.parseFloat(readEnv(name));
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(1, Math.max(0, parsed));
}

const sessionSecret = requireCoreEnv('SESSION_SECRET', isProduction ? '' : 'dev-only-change-this-session-secret');
if (Buffer.byteLength(sessionSecret, 'utf8') < 32) {
  throw new Error('SESSION_SECRET debe tener al menos 32 bytes');
}

const geminiApiKey = readEnv('GEMINI_API_KEY', 'GOOGLE_API_KEY', 'API_KEY_GEMINI');
const googleClientId = readEnv('GOOGLE_OAUTH_CLIENT_ID', 'GOOGLE_AUTH_API_KEY');
const googleClientSecret = readEnv('GOOGLE_OAUTH_CLIENT_SECRET');
const supabaseUrl = readEnv('SUPABASE_URL');
const sentryDsn = readEnv('SENTRY_DSN');
const sentryEnvironment = readEnv('SENTRY_ENVIRONMENT') || (isProduction ? 'production' : 'development');
const sentryRelease = readEnv('SENTRY_RELEASE', 'RENDER_GIT_COMMIT');

const integrations = Object.freeze({
  gemini: Boolean(geminiApiKey),
  google: Boolean(googleClientId && googleClientSecret),
});

const config = Object.freeze({
  nodeEnv: process.env.NODE_ENV || 'development',
  isProduction,
  port: Number.parseInt(process.env.PORT || '3000', 10),
  appBaseUrl: normalizeBaseUrl(readEnv('APP_BASE_URL'), 'APP_BASE_URL'),
  geminiApiKey,
  geminiModel: readEnv('GEMINI_MODEL') || 'gemini-3.5-flash',
  googleClientId,
  googleClientSecret,
  supabaseUrl: supabaseUrl ? normalizeBaseUrl(supabaseUrl, 'SUPABASE_URL') : '',
  sentry: Object.freeze({
    enabled: Boolean(sentryDsn),
    dsn: sentryDsn,
    environment: sentryEnvironment,
    release: sentryRelease,
    browserTracesSampleRate: sampleRate('SENTRY_BROWSER_TRACES_SAMPLE_RATE', isProduction ? 0.05 : 0),
    replaysSessionSampleRate: sampleRate('SENTRY_REPLAYS_SESSION_SAMPLE_RATE', isProduction ? 0.02 : 0),
    replaysOnErrorSampleRate: sampleRate('SENTRY_REPLAYS_ON_ERROR_SAMPLE_RATE', isProduction ? 1 : 0),
  }),
  integrations,
  features: Object.freeze({
    incrementalSync: readEnv('ENABLE_INCREMENTAL_SYNC') === 'true',
    calendarWebhooks: readEnv('ENABLE_CALENDAR_WEBHOOKS') === 'true',
    redisSessions: readEnv('ENABLE_REDIS_SESSIONS') === 'true',
    distributedRateLimit: readEnv('ENABLE_DISTRIBUTED_RATE_LIMIT') === 'true',
  }),
  redis: Object.freeze({ url: readEnv('UPSTASH_REDIS_REST_URL'), token: readEnv('UPSTASH_REDIS_REST_TOKEN') }),
  sessionSecret,
  sessionKey: crypto.createHash('sha256').update(sessionSecret).digest(),
  aiLimits: Object.freeze({
    textMaxChars: 3000,
    imageMaxBytes: 4 * 1024 * 1024,
    audioMaxBytes: 8 * 1024 * 1024,
  }),
});

module.exports = config;
