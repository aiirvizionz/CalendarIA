'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { validateEvent } = require('../src/lib/event');
const { buildCalendarEvent } = require('../src/services/google');
const basic = { title: 'Actividad', date: '2027-01-31', time: '23:30', category: 'proyecto', reminders: [300, 1440] };
const zone = 'America/Monterrey';

test('custom duration crosses midnight and preserves the configured category color', () => {
  const event = validateEvent({ ...basic, durationMinutes: 90, location: 'Aula 5', description: 'A < B' });
  const body = buildCalendarEvent({ ...event, googleColorId: '7' }, zone);
  assert.equal(body.end.dateTime, '2027-02-01T01:00:00');
  assert.equal(body.colorId, '7');
  assert.equal(body.location, 'Aula 5');
  assert.match(body.description, /A &lt; B/);
  assert.deepEqual(body.reminders.overrides, [{method:'popup',minutes:300},{method:'popup',minutes:1440}]);
});
test('all-day uses exclusive next date and does not require a time', () => {
  const event = validateEvent({ ...basic, time: '', allDay: true });
  const body = buildCalendarEvent(event, zone);
  assert.deepEqual(body.start, {date:'2027-01-31'});
  assert.deepEqual(body.end, {date:'2027-02-01'});
});
test('structured recurrence creates a safe RRULE with time zone', () => {
  const event = validateEvent({ ...basic, recurrence: {frequency:'weekly',interval:2,count:8} });
  const body = buildCalendarEvent(event, zone);
  assert.deepEqual(body.recurrence, ['RRULE:FREQ=WEEKLY;INTERVAL=2;COUNT=8']);
  assert.equal(body.start.timeZone, zone);
});
test('legacy proposals remain one-hour events without extra fields', () => {
  assert.deepEqual(validateEvent(basic), basic);
  assert.equal(buildCalendarEvent(basic, zone).end.dateTime,'2027-02-01T00:30:00');
});
test('invalid options fail before calendar writes', () => {
  for (const extra of [{durationMinutes:0},{durationMinutes:1441},{allDay:'false'},{location:'x'.repeat(301)},{description:'x'.repeat(2001)},{recurrence:{frequency:'weekly;COUNT=999',interval:1}},{recurrence:{frequency:'daily',interval:0}},{recurrence:{frequency:'daily',count:1}}]) {
    assert.throws(()=>validateEvent({...basic,...extra}), {name:'ValidationError'});
  }
});
test('both manual submit paths use shared options and accept all-day', () => {
  for(const path of ['public/js/app.js','public/js/event-categories-ui.js']){
    const source=fs.readFileSync(path,'utf8');
    assert.ok(source.includes('...manualEventOptions()'));
    assert.match(source,/!\w+\.allDay &&/);
  }
  const html=fs.readFileSync('public/index.html','utf8');
  for(const id of ['manualAllDay','manualDuration','manualFrequency','manualLocation','manualDescription','manualAddReminder']) assert.ok(html.includes('id="'+id+'"'));
});
