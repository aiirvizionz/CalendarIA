'use strict';

const crypto = require('crypto');
const config = require('../config');
const { addMinutesToLocalDateTime, isValidDate, isValidTime, ValidationError } = require('../lib/event');

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
const GOOGLE_USERINFO_URL = 'https://openidconnect.googleapis.com/v1/userinfo';
const GOOGLE_CALENDAR_URL = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
const OAUTH_SCOPES = ['openid', 'email', 'profile', 'https://www.googleapis.com/auth/calendar.events'];
function calendarEventsUrl(calendarId = 'primary') {
  return 'https://www.googleapis.com/calendar/v3/calendars/' + encodeURIComponent(calendarId) + '/events';
}
const DEFAULT_TIMEOUT_MS = 15000;
const CALENDAR_PAGE_SIZE = 250;
const MAX_CALENDAR_EVENTS = 500;
const CATEGORY_COLOR_IDS = Object.freeze({
  examen: '11',
  estudio: '2',
  tarea: '6',
  presentacion: '9',
  social: '4',
  otro: '8',
});

function normalizeModelSafeText(value) {
  return String(value || '').replace(/[\u0000-\u001F\u007F]/g, ' ').trim();
}

function normalizeEventTitle(value) {
  return normalizeModelSafeText(value)
    .normalize('NFKC')
    .toLocaleLowerCase('es-MX')
    .replace(/\s+/g, ' ')
    .trim();
}

function createPkcePair() {
  const verifier = crypto.randomBytes(48).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

function createAuthorizationRequest({ forceConsent = false } = {}) {
  const state = crypto.randomBytes(32).toString('base64url');
  const { verifier, challenge } = createPkcePair();
  const redirectUri = `${config.appBaseUrl}/api/auth/google/callback`;
  const params = new URLSearchParams({
    client_id: config.googleClientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: OAUTH_SCOPES.join(' '),
    include_granted_scopes: 'true',
    access_type: 'offline',
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  });

  if (forceConsent) params.set('prompt', 'consent');
  return {
    url: `${GOOGLE_AUTH_URL}?${params.toString()}`,
    state,
    verifier,
    expiresAt: Date.now() + 10 * 60 * 1000,
  };
}

async function fetchWithTimeout(url, options = {}, timeoutMs = DEFAULT_TIMEOUT_MS) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
}

async function readGoogleResponse(response, fallbackMessage) {
  const raw = await response.text();
  let payload = null;
  try {
    payload = raw ? JSON.parse(raw) : null;
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const message = normalizeModelSafeText(payload?.error_description || payload?.error?.message || fallbackMessage);
    const error = new Error(message || fallbackMessage);
    error.statusCode = response.status === 401 ? 401 : 502;
    error.code = response.status === 401 ? 'GOOGLE_AUTH_EXPIRED' : 'GOOGLE_API_ERROR';
    throw error;
  }
  return payload;
}

async function exchangeAuthorizationCode(code, verifier) {
  const redirectUri = `${config.appBaseUrl}/api/auth/google/callback`;
  const response = await fetchWithTimeout(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: config.googleClientId,
      client_secret: config.googleClientSecret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
      code_verifier: verifier,
    }),
  });
  return readGoogleResponse(response, 'No se pudo completar la autorización con Google');
}

async function refreshAccessToken(refreshToken) {
  if (!refreshToken) {
    const error = new Error('La sesión de Google expiró');
    error.statusCode = 401;
    error.code = 'GOOGLE_AUTH_EXPIRED';
    throw error;
  }

  const response = await fetchWithTimeout(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: config.googleClientId,
      client_secret: config.googleClientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  });
  if (!response.ok) {
    let payload = null;
    try { payload = await response.json(); } catch { /* Provider may return non-JSON. */ }
    const permanent = ['invalid_grant', 'invalid_client', 'unauthorized_client'].includes(payload?.error);
    const error = new Error(permanent
      ? 'Tu autorización de Google expiró o fue revocada. Vuelve a iniciar sesión.'
      : 'Google no pudo renovar la sesión temporalmente. Intenta de nuevo.');
    error.statusCode = permanent ? 401 : 503;
    error.code = permanent ? 'GOOGLE_AUTH_EXPIRED' : 'GOOGLE_REFRESH_UNAVAILABLE';
    throw error;
  }
  return response.json();
}

// Multiple independent UI panels can simultaneously refresh the same stateless
// cookie. Share one in-flight token exchange to avoid needless refresh races.
const pendingRefreshes = new Map();
function refreshTokenOnce(refreshToken) {
  const fingerprint = crypto.createHash('sha256').update(refreshToken).digest('hex');
  const pending = pendingRefreshes.get(fingerprint);
  if (pending) return pending;
  const request = refreshAccessToken(refreshToken).finally(() => pendingRefreshes.delete(fingerprint));
  pendingRefreshes.set(fingerprint, request);
  return request;
}

async function getUserInfo(accessToken) {
  const response = await fetchWithTimeout(GOOGLE_USERINFO_URL, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  return readGoogleResponse(response, 'No se pudo obtener el perfil de Google');
}

async function ensureAccessToken(session) {
  if (session.accessToken && Number(session.accessTokenExpiresAt) > Date.now() + 60_000) {
    return { accessToken: session.accessToken, session, refreshed: false };
  }

  const tokens = await refreshTokenOnce(session.refreshToken);
  const updatedSession = {
    ...session,
    accessToken: tokens.access_token,
    accessTokenExpiresAt: Date.now() + Number(tokens.expires_in || 3600) * 1000,
    refreshToken: tokens.refresh_token || session.refreshToken,
  };
  return { accessToken: updatedSession.accessToken, session: updatedSession, refreshed: true };
}

// A prior grant can only be reused after Google verifies the same identity.
async function resolveLoginRefreshToken(tokens, user, savedGrant) {
  if (tokens.refresh_token) return tokens.refresh_token;
  if (!savedGrant?.refreshToken || savedGrant.sub !== user.sub) return '';
  try {
    const refreshed = await refreshTokenOnce(savedGrant.refreshToken);
    return refreshed.refresh_token || savedGrant.refreshToken;
  } catch (error) {
    if (error.code === 'GOOGLE_AUTH_EXPIRED') return '';
    throw error;
  }
}

function escapeCalendarText(value) {
  return String(value).replace(/[&<>]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[char]);
}

function buildCalendarEvent(event, timeZone) {
  const allDay = event.allDay === true;
  const end = addMinutesToLocalDateTime(event.date, allDay ? '00:00' : event.time,
    allDay ? 1440 : (event.durationMinutes ?? 60));
  const recurrence = event.recurrence;
  const series = recurrence
    ? ['RRULE:FREQ=' + recurrence.frequency.toUpperCase() + ';INTERVAL=' + recurrence.interval
      + (recurrence.count == null ? '' : ';COUNT=' + recurrence.count)]
    : null;
  const description = 'Categoría: ' + event.category + '\nCreado con CalendarIA.'
    + (event.description ? '\n\n' + escapeCalendarText(event.description) : '');
  return {
    summary: event.title,
    description,
    ...(event.location ? { location: event.location } : {}),
    colorId: String(event.googleColorId || CATEGORY_COLOR_IDS[event.category] || ''),
    start: allDay ? { date: event.date, ...(series ? { timeZone } : {}) } : { dateTime: event.date + 'T' + event.time + ':00', timeZone },
    end: allDay ? { date: end.date, ...(series ? { timeZone } : {}) } : { dateTime: end.date + 'T' + end.time + ':00', timeZone },
    ...(series ? { recurrence: series } : {}),
    reminders: {
      useDefault: false,
      overrides: event.reminders.map((minutes) => ({ method: 'popup', minutes })),
    },
  };
}

function parseRecurrenceRule(lines) {
  if (!Array.isArray(lines)) return null;
  const rrule = lines.find((line) => typeof line === 'string' && line.startsWith('RRULE:'));
  if (!rrule) return null;

  const fields = Object.fromEntries(
    rrule.slice('RRULE:'.length)
      .split(';')
      .map((field) => field.split('=', 2))
      .filter(([key, value]) => key && value),
  );
  const frequencyMap = {
    DAILY: 'daily',
    WEEKLY: 'weekly',
    MONTHLY: 'monthly',
    YEARLY: 'yearly',
  };
  const interval = Number.parseInt(fields.INTERVAL || '1', 10);
  return {
    frequency: frequencyMap[fields.FREQ] || 'custom',
    interval: Number.isInteger(interval) && interval > 0 ? interval : 1,
  };
}

function calendarEventStartTimestamp(event) {
  if (event?.start?.dateTime) {
    const timestamp = Date.parse(event.start.dateTime);
    return Number.isFinite(timestamp) ? timestamp : Number.MAX_SAFE_INTEGER;
  }
  if (event?.start?.date) {
    const timestamp = Date.parse(`${event.start.date}T00:00:00Z`);
    return Number.isFinite(timestamp) ? timestamp : Number.MAX_SAFE_INTEGER;
  }
  return Number.MAX_SAFE_INTEGER;
}

function calendarEventEndTimestamp(event) {
  if (event?.end?.dateTime) {
    const timestamp = Date.parse(event.end.dateTime);
    return Number.isFinite(timestamp) ? timestamp : Number.MIN_SAFE_INTEGER;
  }
  if (event?.end?.date) {
    const timestamp = Date.parse(`${event.end.date}T00:00:00Z`);
    return Number.isFinite(timestamp) ? timestamp : Number.MIN_SAFE_INTEGER;
  }
  return calendarEventStartTimestamp(event);
}

function eventStartIdentity(event) {
  if (event?.start?.dateTime) {
    const timestamp = Date.parse(event.start.dateTime);
    return Number.isFinite(timestamp) ? `time:${new Date(timestamp).toISOString()}` : `time:${event.start.dateTime}`;
  }
  return event?.start?.date ? `date:${event.start.date}` : 'date:unknown';
}

function eventContentKey(event) {
  return `${normalizeEventTitle(event?.summary)}|${eventStartIdentity(event)}`;
}

function categoryColorIdFromDescription(description) {
  const match = normalizeModelSafeText(description).match(/Categoría:\s*(examen|estudio|tarea|presentacion|social|otro)\b/i);
  if (!match) return '';
  return CATEGORY_COLOR_IDS[match[1].toLocaleLowerCase('es-MX')] || '';
}

function safeMeetLink(event) {
  const url = event.hangoutLink || event.conferenceData?.entryPoints?.find(point => point.entryPointType === 'video')?.uri;
  if (typeof url !== 'string') return '';
  try {
    const parsed = new URL(url);
    return parsed.origin === 'https://meet.google.com' && !parsed.username && !parsed.password ? parsed.href : '';
  } catch { return ''; }
}

function normalizeCalendarEvent(event, recurrence = null) {
  const start = event?.start || {};
  const end = event?.end || {};
  const reminders = Array.isArray(event?.reminders?.overrides)
    ? event.reminders.overrides
      .map((reminder) => Number(reminder?.minutes))
      .filter((minutes) => Number.isInteger(minutes) && minutes >= 0)
    : [];
  const recurringEventId = typeof event?.recurringEventId === 'string' ? event.recurringEventId : '';
  const colorId = typeof event?.colorId === 'string' && event.colorId
    ? event.colorId
    : categoryColorIdFromDescription(event?.description);

  return {
    id: String(event?.id || ''),
    deleteId: recurringEventId || String(event?.id || ''),
    title: normalizeModelSafeText(event?.summary) || 'Sin título',
    startDateTime: typeof start.dateTime === 'string' ? start.dateTime : '',
    startDate: typeof start.date === 'string' ? start.date : '',
    endDateTime: typeof end.dateTime === 'string' ? end.dateTime : '',
    endDate: typeof end.date === 'string' ? end.date : '',
    location: normalizeModelSafeText(event.location),
    meetLink: safeMeetLink(event),
    ...(event.transparency === 'transparent' ? { transparency: 'transparent' } : {}),
    category: /^Categoría: ([a-z0-9]+(?:-[a-z0-9]+)*)\r?\nCreado con CalendarIA\./.exec(event.description || '')?.[1] || '',
    timeZone: typeof start.timeZone === 'string' ? start.timeZone : '',
    htmlLink: typeof event?.htmlLink === 'string' ? event.htmlLink : '',
    eventType: typeof event?.eventType === 'string' ? event.eventType : 'default',
    colorId,
    reminders,
    useDefaultReminders: Boolean(event?.reminders?.useDefault),
    creatorSelf: Boolean(event?.creator?.self),
    organizerSelf: Boolean(event?.organizer?.self),
    recurringEventId,
    recurring: Boolean(recurringEventId || event?.recurrence?.length),
    recurrence: recurringEventId || event?.recurrence?.length ? recurrence || { frequency: 'custom', interval: 1 } : null,
  };
}

function selectUpcomingOwnedEvents(expandedEvents, recurrenceById = new Map(), nowMs = Date.now()) {
  const sorted = [...(Array.isArray(expandedEvents) ? expandedEvents : [])]
    .filter((event) => event?.status !== 'cancelled'
      && event?.id
      && (event.eventType || 'default') === 'default'
      && event?.creator?.self === true
      && calendarEventEndTimestamp(event) > nowMs)
    .sort((a, b) => calendarEventStartTimestamp(a) - calendarEventStartTimestamp(b));

  const events = [];
  const seenSeries = new Set();
  const seenContent = new Set();

  for (const event of sorted) {
    const seriesId = typeof event.recurringEventId === 'string' ? event.recurringEventId : '';
    if (seriesId && seenSeries.has(seriesId)) continue;

    const contentKey = eventContentKey(event);
    if (seenContent.has(contentKey)) continue;

    if (seriesId) seenSeries.add(seriesId);
    seenContent.add(contentKey);
    events.push(normalizeCalendarEvent(event, seriesId ? recurrenceById.get(seriesId) || null : null));
  }
  return events;
}

async function listCalendarPages(accessToken, query, maxEvents = MAX_CALENDAR_EVENTS, calendarId = 'primary', requireComplete = false) {
  const events = [];
  let pageToken = '';
  let pages = 0;

  do {
    pages++;
    const params = new URLSearchParams(query);
    if (pageToken) params.set('pageToken', pageToken);
    const response = await fetchWithTimeout(`${calendarEventsUrl(calendarId)}?${params.toString()}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const payload = await readGoogleResponse(response, 'No se pudieron obtener los eventos de Google Calendar');
    if (requireComplete && (!Array.isArray(payload?.items) || events.length + payload.items.length > maxEvents ||
        (payload.nextPageToken && (pages >= 4 || events.length + payload.items.length >= maxEvents)))) {
      throw Object.assign(new Error('Disponibilidad incompleta'), { statusCode: 502, code: 'CALENDAR_INCOMPLETE' });
    }

    for (const event of Array.isArray(payload?.items) ? payload.items : []) {
      events.push(event);
      if (events.length >= maxEvents) break;
    }
    pageToken = events.length < maxEvents ? String(payload?.nextPageToken || '') : '';
  } while (pageToken && pages < 4);

  return events;
}

async function listCalendarEvents(accessToken, timeZone) {
  const nowMs = Date.now();
  const expandedEvents = await listCalendarPages(accessToken, {
    singleEvents: 'true',
    orderBy: 'startTime',
    showDeleted: 'false',
    eventTypes: 'default',
    timeMin: new Date(nowMs).toISOString(),
    timeZone,
    maxResults: String(CALENDAR_PAGE_SIZE),
  });

  const recurringIds = new Set(
    expandedEvents
      .filter((event) => event?.creator?.self === true && typeof event?.recurringEventId === 'string')
      .map((event) => event.recurringEventId),
  );
  const recurrenceById = new Map();

  if (recurringIds.size) {
    const masters = await listCalendarPages(accessToken, {
      singleEvents: 'false',
      showDeleted: 'false',
      eventTypes: 'default',
      maxResults: String(CALENDAR_PAGE_SIZE),
    });

    for (const event of masters) {
      if (!recurringIds.has(event?.id) || event?.creator?.self !== true) continue;
      recurrenceById.set(event.id, parseRecurrenceRule(event.recurrence));
      if (recurrenceById.size >= recurringIds.size) break;
    }
  }

  return selectUpcomingOwnedEvents(expandedEvents, recurrenceById, nowMs);
}

function localEventDateTime(event, timeZone) {
  const start = event?.start?.dateTime;
  if (!start) return null;
  const parsed = new Date(start);
  if (Number.isNaN(parsed.getTime())) return null;

  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(parsed);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return { date: `${values.year}-${values.month}-${values.day}`, time: `${values.hour}:${values.minute}` };
}

function utcSearchWindow(date) {
  const [year, month, day] = String(date).split('-').map(Number);
  return {
    timeMin: new Date(Date.UTC(year, month - 1, day - 1)).toISOString(),
    timeMax: new Date(Date.UTC(year, month - 1, day + 2)).toISOString(),
  };
}

async function findDuplicateCalendarEvent(accessToken, event, timeZone, calendarId = 'primary') {
  const targetKey = `${normalizeEventTitle(event.title)}|${event.date}|${event.allDay ? 'all-day' : event.time}`;
  const window = utcSearchWindow(event.date);
  const candidates = await listCalendarPages(accessToken, {
    singleEvents: 'true',
    orderBy: 'startTime',
    showDeleted: 'false',
    eventTypes: 'default',
    timeMin: window.timeMin,
    timeMax: window.timeMax,
    timeZone,
    maxResults: String(CALENDAR_PAGE_SIZE),
  }, CALENDAR_PAGE_SIZE, calendarId);

  return candidates.find((candidate) => {
    if (candidate?.creator?.self !== true || (candidate?.eventType || 'default') !== 'default') return false;
    if (Boolean(event.recurrence) !== Boolean(candidate.recurringEventId || candidate.recurrence?.length)) return false;
    if (candidate.start?.date) {
      return event.allDay === true && `${normalizeEventTitle(candidate.summary)}|${candidate.start.date}|all-day` === targetKey;
    }
    if (event.allDay) return false;
    const local = localEventDateTime(candidate, timeZone);
    if (!local) return false;
    return `${normalizeEventTitle(candidate.summary)}|${local.date}|${local.time}` === targetKey;
  }) || null;
}

async function createCalendarEvent(accessToken, event, timeZone, calendarId = 'primary') {
  const duplicate = await findDuplicateCalendarEvent(accessToken, event, timeZone, calendarId);
  if (duplicate) return { event: duplicate, duplicate: true };

  const response = await fetchWithTimeout(calendarEventsUrl(calendarId), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(buildCalendarEvent(event, timeZone)),
  });
  const created = await readGoogleResponse(response, 'No se pudo crear el evento en Google Calendar');
  return { event: created, duplicate: false };
}

function editError(message, statusCode, code) {
  return Object.assign(new Error(message), { statusCode, code });
}

function assertEditableEvent(event) {
  if (!event?.id || event.status === 'cancelled' || (event.eventType || 'default') !== 'default'
    || event.creator?.self !== true || event.organizer?.self !== true || event.locked || event.recurrence?.length) {
    throw editError('Este evento no se puede editar desde CalendarIA. Abre Google Calendar para modificarlo.', 403, 'EVENT_NOT_EDITABLE');
  }
}

async function getEditableCalendarEvent(accessToken, id) {
  const response = await fetchWithTimeout(GOOGLE_CALENDAR_URL + '/' + encodeURIComponent(id), {
    headers: { Authorization: 'Bearer ' + accessToken },
  });
  if (response.status === 404 || response.status === 410) throw editError('El evento ya no está disponible.', 404, 'EVENT_NOT_FOUND');
  const event = await readGoogleResponse(response, 'No se pudo consultar el evento');
  assertEditableEvent(event);
  return event;
}

function eventEditDetails(event, fallbackZone) {
  assertEditableEvent(event);
  const allDay = Boolean(event.start?.date);
  const timeZone = event.start?.timeZone || fallbackZone;
  const local = (boundary) => {
    if (allDay) return boundary?.date || '';
    const value = localEventDateTime({start: boundary}, timeZone);
    return value ? value.date + 'T' + value.time : '';
  };
  const raw = String(event.description || '');
  const marker = /^Categoría: ([a-z0-9]+(?:-[a-z0-9]+)*)\r?\nCreado con CalendarIA\.(?:\r?\n\r?\n|$)/.exec(raw);
  return {
    id: event.id,
    etag: event.etag,
    title: String(event.summary || ''),
    allDay,
    start: local(event.start),
    end: local(event.end),
    timeZone,
    location: String(event.location || ''),
    description: marker ? raw.slice(marker[0].length) : raw,
    category: marker?.[1] || '',
    colorId: String(event.colorId || ''),
    reminders: Array.isArray(event.reminders?.overrides)
      ? event.reminders.overrides.map(({method,minutes}) => ({method,minutes})) : [],
    useDefaultReminders: event.reminders?.useDefault === true,
    recurring: Boolean(event.recurringEventId),
    hasGuests: Boolean(event.attendees?.length),
  };
}

function buildCalendarEditPatch(event, input, fallbackZone, eventTypes = []) {
  const current = eventEditDetails(event, fallbackZone);
  if (!input || typeof input !== 'object' || Array.isArray(input)
    || typeof input.etag !== 'string' || !current.etag) throw new ValidationError('No se pudo verificar la versión del evento');
  if (input.etag !== current.etag) throw editError('El evento cambió en Google Calendar. Cierra el editor y vuelve a abrirlo.', 409, 'EVENT_CONFLICT');
  const allowed = new Set(['etag','title','start','end','location','description','category','reminders','useDefaultReminders']);
  if (Object.keys(input).some((key) => !allowed.has(key))) throw new ValidationError('La edición contiene campos no permitidos');
  const patch = {};
  const has = (key) => Object.hasOwn(input, key);
  const str = (key,max,required=false) => {
    const value = input[key];
    if (typeof value !== 'string' || value.length > max || (required && !value.trim())) throw new ValidationError('Revisa el campo ' + key);
    return value.trim();
  };
  if (has('title')) patch.summary = str('title',120,true);
  if (has('location')) patch.location = str('location',300);
  if (has('start') || has('end')) {
    const start = has('start') ? input.start : current.start;
    const end = has('end') ? input.end : current.end;
    const valid = (value) => typeof value === 'string' && (current.allDay
      ? isValidDate(value)
      : /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value) && isValidDate(value.slice(0,10)) && isValidTime(value.slice(11)));
    if (!valid(start) || !valid(end) || end <= start) throw new ValidationError('La fecha y hora de fin deben ser posteriores al inicio');
    const boundary = (value) => current.allDay ? {date:value} : {dateTime:value+':00',timeZone:current.timeZone};
    if (start !== current.start) patch.start = boundary(start);
    if (end !== current.end) patch.end = boundary(end);
  }
  let category = current.category;
  if (has('category')) {
    const chosen = eventTypes.find((entry) => entry.key === input.category);
    if (!chosen || !Number.isInteger(chosen.googleColorId) || chosen.googleColorId < 1 || chosen.googleColorId > 11) throw new ValidationError('Selecciona una categoría guardada válida');
    category = chosen.key;
    patch.colorId = String(chosen.googleColorId);
  }
  if (has('description') || has('category')) {
    const copy = has('description') ? escapeCalendarText(str('description',2000)) : current.description;
    patch.description = category ? 'Categoría: ' + category + '\nCreado con CalendarIA.' + (copy ? '\n\n' + copy : '') : copy;
  }
  if (has('reminders') || has('useDefaultReminders')) {
    if (typeof input.useDefaultReminders !== 'boolean') throw new ValidationError('Selecciona un tipo de aviso');
    if (input.useDefaultReminders) patch.reminders = {useDefault:true};
    else {
      if (!Array.isArray(input.reminders) || input.reminders.length > 5 || input.reminders.some((r) => !r || !['popup','email'].includes(r.method) || !Number.isInteger(r.minutes) || r.minutes < 0 || r.minutes > 40320)) {
        throw new ValidationError('Configura hasta cinco avisos de 0 minutos a 4 semanas');
      }
      const seen = new Set();
      const overrides = input.reminders.map(({method,minutes}) => ({method,minutes})).filter((r) => {
        const key = r.method + ':' + r.minutes;
        if (seen.has(key)) return false;
        seen.add(key); return true;
      });
      patch.reminders = {useDefault:false,overrides};
    }
  }
  return patch;
}

async function updateCalendarEvent(accessToken, googleEventId, input, timeZone, resolveCategories) {
  const original = await getEditableCalendarEvent(accessToken, googleEventId);
  // Compare the version before any secondary request. If-Match also protects the write.
  if (input?.etag !== original.etag) throw editError('El evento cambió en Google Calendar. Cierra el editor y vuelve a abrirlo.', 409, 'EVENT_CONFLICT');
  const categories = Object.hasOwn(input, 'category') ? await resolveCategories(accessToken) : [];
  const patch = buildCalendarEditPatch(original, input, timeZone, categories);
  if (!Object.keys(patch).length) return original;
  const sendUpdates = input?.notifyGuests === true ? 'all' : 'none';
  const url = GOOGLE_CALENDAR_URL + '/' + encodeURIComponent(googleEventId) + '?sendUpdates=' + sendUpdates;
  const response = await fetchWithTimeout(url, {
    method: 'PATCH',
    headers: { Authorization: 'Bearer ' + accessToken, 'Content-Type':'application/json', 'If-Match': original.etag },
    body: JSON.stringify(patch),
  });
  if (response.status === 412) throw editError('El evento cambió mientras lo editabas. Vuelve a abrirlo.', 409, 'EVENT_CONFLICT');
  return readGoogleResponse(response, 'No se pudo actualizar el evento en Google Calendar');
}

async function deleteCalendarEvent(accessToken, googleEventId) {
  const url = `${GOOGLE_CALENDAR_URL}/${encodeURIComponent(googleEventId)}`;
  const lookup = await fetchWithTimeout(url, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (lookup.status === 404 || lookup.status === 410) return;
  const original = await readGoogleResponse(lookup, 'No se pudo comprobar el evento');
  if (!original?.id || original.creator?.self !== true || original.organizer?.self !== true ||
      original.locked || (original.eventType || 'default') !== 'default') {
    throw editError('No tienes permiso para eliminar este evento desde CalendarIA.', 403, 'EVENT_NOT_EDITABLE');
  }
  const response = await fetchWithTimeout(url, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${accessToken}`, ...(original.etag ? {'If-Match':original.etag} : {}) },
  });
  if (response.status === 412) throw editError('El evento cambió. Actualiza la agenda.', 409, 'EVENT_CONFLICT');
  if (response.status === 204 || response.status === 410) return;
  await readGoogleResponse(response, 'No se pudo eliminar el evento de Google Calendar');
}

async function revokeToken(token) {
  if (!token) throw editError('No hay una autorización para revocar.', 409, 'GOOGLE_AUTH_REQUIRED');
  const response = await fetchWithTimeout(GOOGLE_REVOKE_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ token }),
  }, 5000);
  if (!response.ok) throw editError('No se pudo confirmar la revocación de Google. Reintenta.', 503, 'GOOGLE_REVOKE_UNAVAILABLE');
}

module.exports = {
  buildCalendarEvent,
  buildCalendarEditPatch,
  eventEditDetails,
  getEditableCalendarEvent,
  createAuthorizationRequest,
  createCalendarEvent,
  deleteCalendarEvent,
  ensureAccessToken,
  eventContentKey,
  exchangeAuthorizationCode,
  findDuplicateCalendarEvent,
  getUserInfo,
  listCalendarEvents,
  listCalendarPages,
  normalizeCalendarEvent,
  parseRecurrenceRule,
  revokeToken,
  resolveLoginRefreshToken,
  selectUpcomingOwnedEvents,
  updateCalendarEvent,
};
