'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { checkAvailability, parseAvailability, calendarAvailability } = require('../src/services/availability');
const { normalizeCalendarEvent } = require('../src/services/google');

const date = '2027-01-05';
const base = { date, time: '09:00' };
const busy = {
  id: 'meeting',
  start: { dateTime: date + 'T15:00:00Z' },
  end: { dateTime: date + 'T16:00:00Z' },
  creator: { self: false },
  summary: 'Confidencial',
};
function check(overrides, events = [busy]) {
  return checkAvailability(events, parseAvailability({ ...base, ...overrides }), 'America/Monterrey', 0);
}

test('availability checks guest events in local time, with half-open boundaries', () => {
  assert.equal(check({}).conflict, true);
  assert.equal(check({ time: '08:00' }).conflict, false);
  assert.equal(check({ time: '08:00', minutes: '61' }).conflict, true);
  assert.equal(check({ time: '10:00' }).conflict, false);
  assert.equal(check({ excludeId: busy.id }).conflict, false);
  assert.equal(check({}).slots.includes('08:30'), false);
  assert.equal(check({}).slots.includes('10:00'), true);
  assert.equal(check({ time: '', minutes: '90' }).slots.includes('23:00'), false);
});

test('free, declined and cancelled events leave the calendar available', () => {
  for (const extra of [{ transparency:'transparent' }, { status:'cancelled' }, { attendees:[{ self:true, responseStatus:'declined' }] }]) {
    assert.equal(check({}, [{ ...busy, ...extra }]).conflict, false);
  }
});

test('overnight and exclusive all-day boundaries', () => {
  const away = [{ start:{ date }, end:{ date:'2027-01-06' } }];
  assert.equal(check({ date:'2027-01-04', time:'23:30' }, away).conflict, true);
  assert.equal(check({ date:'2027-01-04', time:'23:00' }, away).conflict, false);
  assert.equal(check({ date:'2027-01-06' }, away).conflict, false);
  assert.equal(check({ allDay:'true' }).conflict, true);
  assert.equal(check({ allDay:'true', date:'2027-01-04', minutes:'2880' }).conflict, true);
  assert.deepEqual(check({ time:'' }, away).slots, []);
});

test('rejects malformed inputs and ambiguous DST hours, skips past suggestions', () => {
  for (const invalid of [{ date:'2027-02-29' }, { minutes:'0' }, { minutes:'99999' }, { time:'24:50' }, { time:['09:15'] }]) {
    assert.throws(() => parseAvailability({ ...base, ...invalid }));
  }
  for (const entry of [{ date:'2026-03-08', time:'02:30' }, { date:'2026-11-01', time:'01:30' }]) {
    assert.throws(() => checkAvailability([], parseAvailability(entry), 'America/New_York'), /ambigua/);
  }
  const result = checkAvailability([], parseAvailability({ date }), 'UTC', Date.parse(date + 'T18:10:00Z'));
  assert.equal(result.slots[0], '18:30');
});

test('calendar query requests minimal data, handles pagination and returns no other event details', async t => {
  let calls = 0;
  t.mock.method(global, 'fetch', async url => {
    const query = new URL(url).searchParams;
    assert.doesNotMatch(query.get('fields'), /summary|email|description|location/);
    assert.equal(query.get('singleEvents'),'true');
    calls++;
    return Response.json(query.has('pageToken') ? { items: [busy] } : { items: [], nextPageToken: 'next' });
  });
  const result = await calendarAvailability('test', parseAvailability(base), 'America/Monterrey');
  assert.equal(calls, 2);
  assert.equal(result.conflict, true);
  assert.deepEqual(Object.keys(result).sort(), ['conflict','slots']);
});

test('never treats truncated data as free', async t => {
  t.mock.method(global, 'fetch', async () => Response.json({ items: [], nextPageToken:'more' }));
  await assert.rejects(calendarAvailability('test', parseAvailability(base), 'UTC'), { code:'CALENDAR_INCOMPLETE' });
});

test('agenda cards include safe Meet URLs, category key and end dates', () => {
  const event = normalizeCalendarEvent({
    ...busy, location:'FIME', description:'Categoría: uni-1\nCreado con CalendarIA.', hangoutLink:'https://meet.google.com/abc-defg-hij',
  });
  assert.equal(event.endDateTime, busy.end.dateTime);
  assert.equal(event.category,'uni-1');
  assert.equal(event.location,'FIME');
  assert.equal(event.meetLink,'https://meet.google.com/abc-defg-hij');
  assert.equal(normalizeCalendarEvent({ hangoutLink:'https://meet.google.com.invalid/' }).meetLink,'');
});
