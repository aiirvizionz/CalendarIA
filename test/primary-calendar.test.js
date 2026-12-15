'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const read = path => fs.readFileSync(path, 'utf8');
test('all creation flows target only the primary Google calendar', () => {
  assert.doesNotMatch(read('public/index.html'), /calendarDestinationField|id="calendarDestination"/);
  for (const path of ['public/js/api.js','public/js/multi-event-ui.js']) {
    assert.match(read(path), /calendarId:\s*'primary'/);
    assert.doesNotMatch(read(path), /calendarDestination/);
  }
  assert.doesNotMatch(read('public/js/event-categories-ui.js'), /\/api\/calendar\/events/);
  const server = read('server.js');
  assert.match(server, /const calendarId = 'primary';/);
  assert.match(server, /req\.body\.calendarId != null && req\.body\.calendarId !== calendarId/);
  assert.doesNotMatch(read('src/services/google.js'), /calendar\.calendarlist\.readonly/);
  assert.doesNotMatch(read('public/js/roadmap-client.js'), /listCalendarDestinations/);
});
