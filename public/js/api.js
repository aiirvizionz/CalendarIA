import { request as sendRequest } from './http-client.js';
import './category-loading-guard.js';
import './event-categories-ui.js';
import './multi-event-ui.js';
import './shared-footer.js';
import './roadmap-client.js';

// Progressive UI enhancements. They are intentionally not awaited so a visual
// enhancement can never prevent the main CalendarIA application from starting.
void import('./events-view-ui.js?v=4').catch((error) => {
  console.error('events_view_enhancement_failed', error);
});
void import('./category-gestures-ui.js?v=4').catch((error) => {
  console.error('category_gestures_enhancement_failed', error);
});

let csrfToken = '';

function request(url, options = {}) {
  return sendRequest(url, options, csrfToken);
}

export async function loadSession() {
  const session = await request('/api/session');
  csrfToken = session?.csrfToken || '';
  return session;
}

export function startGoogleAuth() {
  window.location.assign('/api/auth/google/start');
}

export async function logout() {
  await request('/api/auth/logout', { method: 'POST' });
  csrfToken = '';
}

export async function listEventTypes() {
  return request('/api/preferences/event-types');
}

export async function analyzeEvent(input) {
  // Resolve the current saved categories immediately before classification so
  // Gemini uses their current names instead of any historical storage meaning.
  const preferences = await listEventTypes();
  const eventTypes = Array.isArray(preferences?.eventTypes) ? preferences.eventTypes : [];
  if (!eventTypes.length) {
    throw new Error('No se encontraron categorías guardadas para analizar el evento');
  }

  const result = await request('/api/ai/analyze', {
    method: 'POST',
    body: JSON.stringify({ ...input, eventTypes }),
  });
  return { ...result, eventTypes };
}

export async function listGoogleEvents() {
  return request('/api/calendar/events');
}

export async function checkCalendarSync() { return request('/api/calendar/sync', {method:'POST',body:'{}'}); }

export async function createGoogleEvent(event) {
  return request('/api/calendar/events', {
    method: 'POST',
    body: JSON.stringify({...event,calendarId: 'primary'}),
  });
}

export async function getGoogleEvent(googleEventId) {
  return request(`/api/calendar/events/${encodeURIComponent(googleEventId)}`);
}

export async function updateGoogleEvent(googleEventId, event) {
  return request(`/api/calendar/events/${encodeURIComponent(googleEventId)}`, {
    method: 'PATCH',
    body: JSON.stringify(event),
  });
}

export async function deleteGoogleEvent(googleEventId) {
  return request(`/api/calendar/events/${encodeURIComponent(googleEventId)}`, {
    method: 'DELETE',
  });
}
