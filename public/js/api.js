import { request as sendRequest } from './http-client.js';
import './category-loading-guard.js';
import './event-categories-ui.js';
import './multi-event-ui.js';
import './roadmap-client.js';

// The current UI is a single module graph, never an optional prototype upgrade.
import './events-view-ui.js';
import './category-gestures-ui.js';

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
  return request('/api/ai/analyze', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function listGoogleEvents() {
  return request('/api/calendar/events');
}

export async function checkCalendarSync() { return request('/api/calendar/sync', {method:'POST',body:'{}'}); }

export async function createGoogleEvent(event) {
  const { confirmAvailability } = await import('./availability.js');
  const approved = await confirmAvailability(event);
  if (!approved) throw new Error('No se guardó el evento. Puedes ajustar el horario.');
  const result=await request('/api/calendar/events', {
    method: 'POST',
    body: JSON.stringify({...approved,calendarId: 'primary'}),
  });
  if(result?.event?.id) window.dispatchEvent(new CustomEvent('calendaria:event-created',{detail:result.event}));
  return result;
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
