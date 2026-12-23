'use strict';

const { isValidDate, isValidTime, ValidationError } = require('../lib/event');
const { listCalendarPages } = require('./google');

const MINUTE = 60_000;
const DAY = 1440 * MINUTE;

function parseAvailability(query) {
  const { date, time = '', minutes = '60', excludeId = '', allDay = 'false' } = query;
  if (typeof date !== 'string' || !isValidDate(date) ||
      typeof time !== 'string' || (time !== '' && !isValidTime(time)) ||
      typeof minutes !== 'string' || !/^\d{1,5}$/.test(minutes) || +minutes < 1 || +minutes > 31 * 1440 ||
      !['true', 'false'].includes(allDay) || typeof excludeId !== 'string' || excludeId.length > 1024) {
    throw new ValidationError('Revisa la fecha, la hora y la duración.');
  }
  const duration = allDay === 'true' ? Math.ceil(+minutes / 1440) * 1440 : +minutes;
  return { date, time, minutes: duration, excludeId, allDay: allDay === 'true' };
}

// Interpret wall-clock minutes in the same zone used to create the Google event.
// Around a DST transition a local time can correspond to zero or two instants.
function localClock(base, timeZone, duration) {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit',
  });
  function wallTime(ms) {
    const v = Object.fromEntries(fmt.formatToParts(ms).map(p => [p.type, p.value]));
    return Date.UTC(+v.year, +v.month - 1, +v.day, +v.hour, +v.minute);
  }
  const offsets = new Set();
  for (let t = base - DAY; t <= base + 2 * DAY + duration * MINUTE; t += DAY / 2) offsets.add(wallTime(t) - t);
  return minute => {
    const wall = base + minute * MINUTE;
    const matches = [...offsets].map(offset => wall - offset).filter(ms => wallTime(ms) === wall);
    return matches.length === 1 ? matches[0] : NaN;
  };
}

function checkAvailability(events, input, timeZone, now = Date.now()) {
  const { date, time, minutes, excludeId, allDay } = input;
  const base = Date.parse(date);
  const clock = localClock(base, timeZone, minutes);
  const busy = [];
  for (const item of events) {
    if (item.status === 'cancelled' || item.transparency === 'transparent' ||
        (excludeId && item.id === excludeId) ||
        item.attendees?.some(a => a.self && a.responseStatus === 'declined')) continue;
    // All-day dates are floating calendar dates with an exclusive end.
    const floating = Boolean(item.start?.date);
    const start = Date.parse(floating ? item.start.date : item.start?.dateTime);
    const end = Date.parse(floating ? item.end?.date : item.end?.dateTime);
    if (!(end >= start)) throw Object.assign(new Error('Horario incompleto'), { statusCode: 502 });
    if (end > start) busy.push({ floating, start, end });
  }
  const duration = minutes;
  function conflict(minute, suggestion) {
    const start = clock(minute);
    const end = clock(minute + duration);
    if (!(end > start)) {
      if (suggestion) return true;
      throw new ValidationError('La hora es ambigua o no existe en esta zona horaria. Selecciona otra hora.');
    }
    if (suggestion && start < now) return true;
    return busy.some(b => b.floating
      ? base + minute * MINUTE < b.end && base + (minute + duration) * MINUTE > b.start
      : start < b.end && end > b.start);
  }
  const requested = allDay || Boolean(time);
  const at = time ? Number(time.slice(0,2)) * 60 + Number(time.slice(3)) : 0;
  const overlap = requested && conflict(allDay ? 0 : at, false);
  const slots = [];
  if (!allDay && (!requested || overlap)) {
    for (let i = 0; i + duration <= 1440; i += 30) {
      if (!conflict(i, true)) slots.push(new Date(base + i * MINUTE).toISOString().slice(11, 16));
    }
  }
  return { conflict: overlap, slots };
}

async function calendarAvailability(token, input, timeZone) {
  // Include adjacent UTC days for extreme offsets and overnight events.
  const base = Date.parse(input.date);
  const events = await listCalendarPages(token, {
    singleEvents: 'true', showDeleted: 'false', timeZone, maxResults: '2500',
    timeMin: new Date(base - DAY).toISOString(),
    timeMax: new Date(base + 2 * DAY + input.minutes * MINUTE).toISOString(),
    fields: 'nextPageToken,items(id,start,end,status,transparency,attendees(self,responseStatus))',
  }, 10000, 'primary', true);
  return checkAvailability(events, input, timeZone);
}

module.exports = { parseAvailability, checkAvailability, calendarAvailability };
