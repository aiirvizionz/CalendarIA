'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const app = fs.readFileSync('public/js/app.js', 'utf8');
const api = fs.readFileSync('public/js/api.js', 'utf8');
test('no persiste eventos de CalendarIA en localStorage', () => {
  assert.doesNotMatch(app, /localStorage\.setItem|transientEvents|writeStore/);
});
test('la aplicación activa purga las claves históricas de eventos locales', () => {
  assert.match(app, /calendaria_events_v2/);
  assert.match(app, /ag_events/);
  assert.match(app, /purgeLegacyLocalEvents\(\);/);
});
test('Google Calendar es la única fuente de verdad para la agenda y creación', () => {
  assert.match(api, /request\('\/api\/calendar\/events'/);
  assert.match(api, /calendarId:\s*'primary'/);
  assert.match(app, /await createGoogleEvent\(event\)/);
  assert.match(app, /await listGoogleEvents\(/);
});
