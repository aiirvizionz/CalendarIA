'use strict';

const { Sentry, enabled: sentryEnabled } = require('./instrument');
const crypto = require('crypto');
const path = require('path');
const express = require('express');
const dotenv = require('dotenv');

dotenv.config({ quiet: true });

const config = require('./src/config');
const { ValidationError, validateEvent } = require('./src/lib/event');
const { createRateLimiter } = require('./src/lib/rate-limit');
const { reserveAiBudget } = require('./src/lib/ai-budget');
const {
  clearGoogleGrant,
  clearOAuthState,
  clearSession,
  createCsrfToken,
  readGoogleGrant,
  readOAuthState,
  readSession,
  requireCsrf,
  requireSession,
  setGoogleGrant,
  setOAuthState,
  setSession,
} = require('./src/lib/session');
const { analyzeEvent } = require('./src/services/gemini');
const {
  createAuthorizationRequest,
  createCalendarEvent,
  deleteCalendarEvent,
  ensureAccessToken,
  exchangeAuthorizationCode,
  getUserInfo,
  listCalendarEvents,
  revokeToken,
  normalizeCalendarEvent,
  parseRecurrenceRule,
  resolveLoginRefreshToken,
  updateCalendarEvent,
  getEditableCalendarEvent,
  eventEditDetails,
} = require('./src/services/google');
const { listCalendarMonthEvents } = require('./src/services/google-calendar-month');
const { calendarAvailability, parseAvailability } = require('./src/services/availability');
const { syncCalendar, acceptNotification, releaseSync } = require('./src/services/calendar-sync');
const {
  listEventTypes,
  deleteEventTypes,
  replaceEventTypes,
  resolveEventTypeColor,
} = require('./src/services/supabase');

const app = express();
const publicDir = path.join(__dirname, 'public');

app.disable('x-powered-by');
if (config.isProduction) app.set('trust proxy', 1);

function securityHeaders(req, res, next) {
  const csp = [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self' https://accounts.google.com",
    "script-src 'self' https://browser.sentry-cdn.com",
    "style-src 'self' https://fonts.googleapis.com 'sha256-cBVAwNFfOToJi5kD8679aAjms8S63D2Kg4q3uBh3qzc='",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data: blob: https://*.googleusercontent.com",
    "media-src 'self' blob:",
    "connect-src 'self' https://*.ingest.sentry.io https://*.ingest.us.sentry.io https://*.ingest.de.sentry.io",
  ];
  if (config.isProduction) csp.push('upgrade-insecure-requests');

  res.setHeader('Content-Security-Policy', csp.join('; '));
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), geolocation=(), microphone=(self)');
  if (config.isProduction) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
}

function requestContext(req, res, next) {
  req.requestId = crypto.randomUUID();
  res.setHeader('X-Request-Id', req.requestId);
  if (req.path.startsWith('/api/')) res.setHeader('Cache-Control', 'no-store');
  if (req.path === '/' && Object.hasOwn(req.query, 'auth')) {
    res.setHeader('X-Robots-Tag', 'noindex');
  }
  next();
}

function requireIntegration(name) {
  return function configuredIntegration(req, res, next) {
    if (config.integrations[name]) return next();

    const labels = {
      gemini: 'Gemini',
      google: 'Google OAuth',
    };
    return res.status(503).json({
      error: {
        code: `${name.toUpperCase()}_NOT_CONFIGURED`,
        message: `${labels[name] || name} no está configurado en el servidor`,
        requestId: req.requestId,
      },
    });
  };
}

function requireSupabase(req, res, next) {
  if (config.supabaseUrl) return next();
  return res.status(503).json({
    error: {
      code: 'SUPABASE_NOT_CONFIGURED',
      message: 'Supabase no está configurado en el servidor',
      requestId: req.requestId,
    },
  });
}

function getTimeZone(req) {
  const timeZone = String(req.get('x-time-zone') || 'UTC');
  try {
    new Intl.DateTimeFormat('en-US', { timeZone }).format(new Date());
    return timeZone;
  } catch {
    throw new ValidationError('La zona horaria no es válida');
  }
}

async function googleContext(req, res) {
  try {
    const context = await ensureAccessToken(req.session);
    if (context.refreshed) {
      const oldRefreshToken = req.session.refreshToken;
      req.session = await setSession(res, context.session);
      if (context.session.refreshToken !== oldRefreshToken) {
        const previousGrant = await readGoogleGrant(req);
        await setGoogleGrant(res, { ...(previousGrant?.sub === req.session.user.sub ? { _redisId: previousGrant._redisId, _localId: previousGrant._localId } : {}), sub: req.session.user.sub, email: req.session.user.email, refreshToken: context.session.refreshToken });
      }
    }
    return context.accessToken;
  } catch (error) {
    if (error.code === 'GOOGLE_AUTH_EXPIRED') {
      try { await clearSession(req, res); } catch {} try { await clearGoogleGrant(res, req); } catch { /* Preserve the original auth error. */ }
    }
    throw error;
  }
}

const requireGeminiIntegration = requireIntegration('gemini');
const requireGoogleIntegration = requireIntegration('google');

const publicLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 120,
  keyFn: (req) => req.ip,
  code: 'PUBLIC_RATE_LIMITED',
});

const aiIpLimiter = createRateLimiter({
  windowMs: 15 * 60_000,
  max: 60,
  keyFn: (req) => req.ip,
  code: 'AI_IP_RATE_LIMITED',
});

const aiUserLimiter = createRateLimiter({
  windowMs: 15 * 60_000,
  max: 20,
  keyFn: (req) => req.session?.user?.sub,
  code: 'AI_USER_RATE_LIMITED',
});

// A 30-event review checks availability before every write. Keep those checks
// and background refreshes out of the write budget. The shared IP limit still applies.
const calendarWriteLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 30,
  keyFn: (req) => req.session?.user?.sub,
  code: 'CALENDAR_WRITE_RATE_LIMITED',
});
const availabilityLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 30,
  keyFn: (req) => req.session?.user?.sub,
  code: 'AVAILABILITY_RATE_LIMITED',
});
const calendarUserLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 30,
  keyFn: (req) => req.session?.user?.sub,
  code: 'CALENDAR_RATE_LIMITED',
});

app.use(securityHeaders);
app.use(requestContext);
app.use(['/api', '/health', '/categorias', '/offline.html', '/service-worker.js', '/manifest.webmanifest'], (req, res, next) => {
  res.setHeader('X-Robots-Tag', 'noindex');
  next();
});
// Liveness must not depend on an external provider or limiter.
app.get('/health', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({
    ok: true,
    service: 'calendaria',
  });
});

// HTML and static resources must never consume the API quota: one page loads many assets.
app.use('/api', publicLimiter);
const smallJson = express.json({ limit: '32kb', strict: true, type: 'application/json' });
app.use('/api', (req,res,next) => req.method === 'POST' && req.path === '/ai/analyze' ? next() : smallJson(req,res,next));

app.get('/api/observability/config', (req, res) => {
  res.json({
    enabled: config.sentry.enabled,
    dsn: config.sentry.enabled ? config.sentry.dsn : '',
    environment: config.sentry.environment,
    release: config.sentry.release,
    tracesSampleRate: config.sentry.browserTracesSampleRate,
    replaysSessionSampleRate: config.sentry.replaysSessionSampleRate,
    replaysOnErrorSampleRate: config.sentry.replaysOnErrorSampleRate,
  });
});

app.get('/api/session', async (req, res, next) => {
  let session;
  try { session = await readSession(req); } catch (error) { return next(error); }
  if (!session) {
    return res.json({
      authenticated: false,
      integrations: config.integrations,
    });
  }

  try {
    if (config.integrations.google) {
      const context = await ensureAccessToken(session);
      if (context.refreshed) {
        req.session = await setSession(res, context.session);
        if (context.session.refreshToken !== session.refreshToken) {
          const previousGrant = await readGoogleGrant(req);
          await setGoogleGrant(res, { ...(previousGrant?.sub === session.user.sub ? { _redisId: previousGrant._redisId, _localId: previousGrant._localId } : {}), sub: session.user.sub, email: session.user.email, refreshToken: context.session.refreshToken });
        }
      }
    }
  } catch (error) {
    if (error.code === 'GOOGLE_AUTH_EXPIRED') {
      try { await clearSession(req, res); } catch {} try { await clearGoogleGrant(res, req); } catch { /* Preserve the original auth error. */ }
      return res.json({ authenticated: false, authExpired: true, integrations: config.integrations });
    }
    return next(error);
  }

  return res.json({
    authenticated: true,
    integrations: config.integrations,
    csrfToken: session.csrfToken,
    features: { incrementalSync: config.features.incrementalSync },
    user: {
      name: session.user.name,
      email: session.user.email,
      picture: session.user.picture,
    },
  });
});

// A fresh OAuth login can proceed without a saved grant; a remote session
// must still be validated against Redis before it authorizes any request.
async function readGrantForLogin(req) {
  try { return await readGoogleGrant(req); }
  catch (error) { if (error.code === 'REDIS_UNAVAILABLE') return null; throw error; }
}

function beginGoogleAuthorization(res, forceConsent = false) {
  const authorization = createAuthorizationRequest({ forceConsent });
  setOAuthState(res, {
    state: authorization.state,
    verifier: authorization.verifier,
    expiresAt: authorization.expiresAt,
    consentRetried: forceConsent,
  });
  return res.redirect(authorization.url);
}

app.get('/api/auth/google/start', requireGoogleIntegration, (_req, res, next) => {
  try { return beginGoogleAuthorization(res); }
  catch (error) { return next(error); }
});

app.get('/api/auth/google/callback', requireGoogleIntegration, async (req, res) => {
  const oauthState = readOAuthState(req);
  clearOAuthState(res);

  try {
    const code = String(req.query.code || '');
    const state = String(req.query.state || '');
    if (!oauthState || oauthState.expiresAt < Date.now() || !state || state !== oauthState.state || !code) {
      const error = new Error('La autorización de Google no pudo validarse');
      error.statusCode = 400;
      error.code = 'OAUTH_STATE_INVALID';
      throw error;
    }

    const tokens = await exchangeAuthorizationCode(code, oauthState.verifier);
    const user = await getUserInfo(tokens.access_token);
    if (!user?.sub || !user?.email || user.email_verified !== true) {
      const error = new Error('Google no devolvió un perfil válido');
      error.statusCode = 502;
      error.code = 'GOOGLE_PROFILE_INVALID';
      throw error;
    }

    const savedGrant = await readGrantForLogin(req);
    const refreshToken = await resolveLoginRefreshToken(tokens, user, savedGrant);
    // First let Google reuse its existing authorization. Request consent only
    // if no valid refresh token can be obtained, and never loop indefinitely.
    if (!refreshToken) {
      if (!oauthState.consentRetried) return beginGoogleAuthorization(res, true);
      return res.redirect('/?auth=error');
    }

    await setSession(res, {
      user: {
        sub: user.sub,
        name: user.name || user.email,
        email: user.email,
        picture: user.picture || '',
      },
      accessToken: tokens.access_token,
      refreshToken,
      accessTokenExpiresAt: Date.now() + Number(tokens.expires_in || 3600) * 1000,
      csrfToken: createCsrfToken(),
    });

    if (refreshToken) {
      await setGoogleGrant(res, {
        ...(savedGrant?.sub === user.sub ? { _redisId: savedGrant._redisId, _localId: savedGrant._localId } : {}),
        sub: user.sub,
        email: user.email,
        refreshToken,
      });
    }

    return res.redirect('/?auth=success');
  } catch (error) {
    if (!error.statusCode || error.statusCode >= 500) {
      console.error(JSON.stringify({ requestId: req.requestId, code: error.code || 'OAUTH_ERROR', message: error.message }));
      if (sentryEnabled) {
        Sentry.withScope((scope) => {
          scope.setTag('request_id', req.requestId);
          scope.setTag('flow', 'google_oauth_callback');
          Sentry.captureException(error);
        });
      }
    }
    return res.redirect('/?auth=error');
  }
});

app.post('/api/auth/logout', requireSession, requireCsrf, async (req, res, next) => {
  try { await clearSession(req, res); await releaseSync(req.session); return res.status(204).end(); } catch(error){return next(error);}
});

app.post('/api/auth/google/disconnect', requireSession, requireCsrf, async (req, res, next) => {
  try {
    const accessToken = await googleContext(req, res);
    await deleteEventTypes(accessToken);
    await revokeToken(req.session.refreshToken || accessToken);
    await releaseSync(req.session);
    await clearGoogleGrant(res, req);
    await clearSession(req, res);
    return res.status(204).end();
  } catch(error){return next(error);}
});

app.post(
  '/api/ai/analyze',
  requireSession,
  requireCsrf,
  requireGeminiIntegration,
  aiIpLimiter,
  aiUserLimiter,
  express.json({ limit: '12mb', strict: true, type: 'application/json' }),
  async (req, res, next) => {
    let release;
    const controller = new AbortController();
    const abort = () => { if (!res.writableEnded) controller.abort(); };
    res.on('close', abort);
    try {
      release = await reserveAiBudget(req.session.user.sub);
      const eventTypes = await listEventTypes(await googleContext(req,res));
      if (!eventTypes.length) throw Object.assign(new Error('No se encontraron categorías guardadas'),{statusCode:503,code:'SUPABASE_EVENT_TYPES_UNAVAILABLE'});
      const event = await analyzeEvent({...req.body,eventTypes}, getTimeZone(req), req.requestId, controller.signal);
      return res.json({ event, eventTypes });
    } catch (error) {
      return next(error);
    } finally { release?.(); res.off('close',abort); }
  },
);

app.get(
  '/api/preferences/event-types',
  requireSession,
  requireGoogleIntegration,
  requireSupabase,
  calendarUserLimiter,
  async (req, res, next) => {
    try {
      const accessToken = await googleContext(req, res);
      const eventTypes = await listEventTypes(accessToken);
      return res.json({ eventTypes });
    } catch (error) {
      return next(error);
    }
  },
);

app.put(
  '/api/preferences/event-types',
  requireSession,
  requireCsrf,
  requireGoogleIntegration,
  requireSupabase,
  calendarUserLimiter,
  async (req, res, next) => {
    try {
      const accessToken = await googleContext(req, res);
      const eventTypes = await replaceEventTypes(accessToken, req.body?.eventTypes);
      return res.json({ eventTypes });
    } catch (error) {
      return next(error);
    }
  },
);

// Legacy clients may still request destinations; creation is primary-only.
app.get('/api/calendar/destinations', requireSession, requireGoogleIntegration, calendarUserLimiter, (_req,res)=>{
  return res.json({enabled:false,calendars:[{id:'primary',name:'Calendario principal'}]});
});
app.post('/api/calendar/sync', requireSession, requireCsrf, requireGoogleIntegration, calendarUserLimiter, async(req,res,next)=>{
  if(!config.features.incrementalSync)return res.json({enabled:false,changed:false});
  try{return res.json(await syncCalendar(req.session,await googleContext(req,res)));}catch(error){return next(error);}
});
app.post('/api/calendar/webhook',(req,res)=>{
  if(!config.features.incrementalSync||!config.features.calendarWebhooks)return res.sendStatus(404);
  return res.sendStatus(acceptNotification(req.headers)?204:403);
});

app.get('/api/calendar/availability', requireSession, requireGoogleIntegration, availabilityLimiter, async (req, res, next) => {
  try {
    const input = parseAvailability(req.query);
    const timeZone = getTimeZone(req);
    const accessToken = await googleContext(req, res);
    return res.json(await calendarAvailability(accessToken, input, timeZone));
  } catch (error) {
    return next(error);
  }
});

app.get(
  '/api/calendar/events',
  requireSession,
  requireGoogleIntegration,
  calendarUserLimiter,
  async (req, res, next) => {
    try {
      const accessToken = await googleContext(req, res);
      const timeZone = getTimeZone(req);
      if (String(req.query.view || '') === 'calendar') {
        const month = String(req.query.month || '');
        if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
          throw new ValidationError('El mes solicitado no es válido');
        }
        const events = await listCalendarMonthEvents(accessToken, timeZone, month);
        return res.json({ events, month });
      }
      const events = await listCalendarEvents(accessToken, timeZone);
      return res.json({ events });
    } catch (error) {
      return next(error);
    }
  },
);

app.post(
  '/api/calendar/events',
  requireSession,
  requireCsrf,
  requireGoogleIntegration,
  calendarWriteLimiter,
  async (req, res, next) => {
    try {
      const event = validateEvent(req.body);
      const timeZone = getTimeZone(req);
      const accessToken = await googleContext(req, res);
      const googleColorId = await resolveEventTypeColor(accessToken, event.category);
      const calendarId = 'primary';
      if (req.body.calendarId != null && req.body.calendarId !== calendarId) throw new ValidationError('Solo se permite el calendario principal de Google');
      const result = await createCalendarEvent(accessToken, { ...event, googleColorId }, timeZone, calendarId);
      return res.status(result.duplicate ? 200 : 201).json({
        event: normalizeCalendarEvent(result.event, parseRecurrenceRule(result.event.recurrence)),
        googleEventId: result.event.id,
        htmlLink: result.event.htmlLink || '',
        duplicate: Boolean(result.duplicate),
        calendarId,
      });
    } catch (error) {
      return next(error);
    }
  },
);

app.get(
  '/api/calendar/events/:eventId',
  requireSession,
  requireGoogleIntegration,
  calendarUserLimiter,
  async (req, res, next) => {
    try {
      const accessToken = await googleContext(req, res);
      const event = await getEditableCalendarEvent(accessToken, req.params.eventId);
      return res.json({ event: eventEditDetails(event, getTimeZone(req)) });
    } catch (error) {
      return next(error);
    }
  },
);

app.patch(
  '/api/calendar/events/:eventId',
  requireSession,
  requireCsrf,
  requireGoogleIntegration,
  calendarWriteLimiter,
  async (req, res, next) => {
    try {
      const timeZone = getTimeZone(req);
      const accessToken = await googleContext(req, res);
      const updated = await updateCalendarEvent(accessToken, req.params.eventId, req.body, timeZone, listEventTypes);
      return res.json({ googleEventId: updated.id, htmlLink: updated.htmlLink || '' });
    } catch (error) {
      return next(error);
    }
  },
);

app.delete(
  '/api/calendar/events/:eventId',
  requireSession,
  requireCsrf,
  requireGoogleIntegration,
  calendarWriteLimiter,
  async (req, res, next) => {
    try {
      const accessToken = await googleContext(req, res);
      await deleteCalendarEvent(accessToken, req.params.eventId);
      return res.status(204).end();
    } catch (error) {
      return next(error);
    }
  },
);

function servePage(fileName) {
  return (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.sendFile(path.join(publicDir, fileName));
  };
}

function redirectToPage(pathname) {
  return (req, res) => {
    const queryStart = req.originalUrl.indexOf('?');
    const query = queryStart === -1 ? '' : req.originalUrl.slice(queryStart);
    res.redirect(301, pathname + query);
  };
}

app.get('/', servePage('index.html'));
app.get('/categorias', servePage('index.html'));
app.get('/welcome', servePage('welcome.html'));
app.get('/privacy.html', servePage('privacy.html'));
app.get('/terms.html', servePage('terms.html'));
app.get('/index.html', redirectToPage('/'));
app.get('/welcome.html', redirectToPage('/welcome'));
app.get('/privacy', redirectToPage('/privacy.html'));
app.get('/terms', redirectToPage('/terms.html'));

app.use(express.static(publicDir, {
  dotfiles: 'deny',
  index: false,
  maxAge: 0,
  etag: true,
  setHeaders(res, filePath) {
    res.setHeader('Cache-Control', /(?:service-worker\.js|offline\.html|manifest\.webmanifest)$/.test(filePath) ? 'no-cache, must-revalidate' : 'public, max-age=0, must-revalidate');
  },
}));

app.use((req, res) => {
  if (req.path.startsWith('/api/') || !req.accepts('html')) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Recurso no encontrado' } });
  res.status(404).set('X-Robots-Tag','noindex').type('html').send('<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>404 · CalendarIA</title><link rel="stylesheet" href="/offline.css"><main><strong>CalendarIA · 404</strong><h1>Página no encontrada</h1><p>Revisa la dirección o vuelve a tu agenda.</p><a href="/">Volver a CalendarIA</a></main></html>');
});

if (sentryEnabled) {
  Sentry.setupExpressErrorHandler(app);
}

app.use(async (error, req, res, next) => {
  if (res.headersSent) return next(error);
  // A revoked Google access token may fail during an API call even before its
  // reported expiry. Clear both encrypted cookies so reconnection works immediately.
  if (error?.code === 'GOOGLE_AUTH_EXPIRED') {
    try { await clearSession(req, res); } catch {} try { await clearGoogleGrant(res, req); } catch { /* The error response must still finish. */ }
  }

  const reportedStatus = Number(error.statusCode || error.status);
  const statusCode = reportedStatus || (error.type === 'entity.too.large' ? 413 : 500);
  const code = error.code
    || (statusCode === 413 ? 'PAYLOAD_TOO_LARGE' : null)
    || (error.type === 'entity.parse.failed' ? 'INVALID_JSON' : null)
    || 'INTERNAL_ERROR';
  const safeMessage = code === 'GOOGLE_REFRESH_UNAVAILABLE'
    ? 'Google no pudo renovar la conexión temporalmente. Espera un momento y vuelve a intentarlo.'
    : code === 'SUPABASE_EVENT_TYPES_UNAVAILABLE' ? 'La sincronización de categorías no está disponible temporalmente. Tus categorías guardadas no se han eliminado. Reintenta en un momento.'
    : code === 'AI_BUDGET_UNAVAILABLE' ? 'La IA está temporalmente pausada porque no podemos comprobar su presupuesto compartido. La agenda sigue disponible.'
    : code === 'GOOGLE_REVOKE_UNAVAILABLE' ? 'No se pudo confirmar la revocación de Google. Reintenta.'
    : code === 'REDIS_UNAVAILABLE' ? 'El servicio compartido no está disponible temporalmente. Intenta de nuevo.'
    : statusCode < 500
      ? (error.type === 'entity.parse.failed' ? 'El cuerpo JSON de la solicitud es inválido' : error.message)
      : 'Ocurrió un error interno. Intenta nuevamente.';

  if (statusCode >= 500) {
    console.error(JSON.stringify({
      requestId: req.requestId,
      code,
      message: error.message,
      provider: error.provider || undefined,
      stack: config.isProduction ? undefined : error.stack,
    }));
  }

  return res.status(statusCode).json({
    error: {
      code,
      message: safeMessage,
      requestId: req.requestId,
    },
  });
});

const server = app.listen(config.port, () => {
  console.log(JSON.stringify({
    event: 'server_started',
    service: 'calendaria',
    baseUrl: config.appBaseUrl,
    integrations: config.integrations,
  }));

  if (!config.integrations.gemini) {
    console.warn('Gemini no configurado: define GEMINI_API_KEY (o el alias temporal API_KEY_GEMINI).');
  }
  if (!config.integrations.google) {
    console.warn('Google OAuth no configurado: define GOOGLE_OAUTH_CLIENT_ID y GOOGLE_OAUTH_CLIENT_SECRET.');
  }
  if (!config.supabaseUrl) {
    console.warn('Supabase no configurado: define SUPABASE_URL para preferencias persistentes.');
  }
});

server.requestTimeout = 45_000;
server.headersTimeout = 50_000;
server.keepAliveTimeout = 5_000;

server.on('error', (error) => {
  console.error('Error iniciando servidor:', error.message || error);
  if (sentryEnabled) Sentry.captureException(error);
  process.exit(1);
});

module.exports = app;
