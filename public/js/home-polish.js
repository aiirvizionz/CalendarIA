import { prefs } from './preferences.js';
import { GOOGLE_COLOR_HEX } from './google-colors.mjs';
import { agendaForDay } from './events-view-ui.js';

const dayFormat = new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short', weekday: 'short' });
const shortDay = new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short' });
const localDay = date => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
const nextDay = date => new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1);

function appointment(event) {
  // Date-only values are civil dates in Google Calendar, not UTC instants.
  const start = new Date(event.startDateTime || (event.startDate + 'T00:00:00'));
  const end = event.endDateTime ? new Date(event.endDateTime)
    : event.endDate ? new Date(event.endDate + 'T00:00:00')
    : event.startDateTime ? start : nextDay(start);
  return { event, start, end, allDay: !event.startDateTime };
}

function meetingURL(value) {
  if (!value) return '';
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && !url.username && !url.password && url.host === 'meet.google.com') return url.href;
  } catch { /* Omit malformed links. */ }
  return '';
}

function timeLabel(item, today, tomorrow) {
  const { start, end, allDay } = item;
  const day = localDay(start);
  const date = day === today ? 'Hoy' : day === tomorrow ? 'Mañana' : shortDay.format(start);
  if (allDay) return date + ' · Todo el día';
  const clock = new Intl.DateTimeFormat('es-MX', { hour: 'numeric', minute: '2-digit', hour12: prefs.hour12 });
  const until = end > start && localDay(end) === day ? ' – ' + clock.format(end) : '';
  return date + ' · ' + clock.format(start) + until;
}

function relativeTime({ start, end, allDay }, now) {
  if (allDay) return '';
  if (now >= start && now < end) return 'En curso';
  const minutes = Math.ceil((start - now) / 60000);
  if (minutes <= 0 || minutes >= 1440) return '';
  if (minutes < 60) return 'En ' + minutes + ' min';
  return 'En ' + Math.floor(minutes / 60) + ' h' + (minutes % 60 ? ' ' + minutes % 60 + ' min' : '');
}

function initGreeting() {
  const panel = document.getElementById('panelAi');
  const hero = panel.querySelector('.composer-hero');
  const title = hero.querySelector('h2');
  const subtitle = hero.querySelector('p');
  const date = document.createElement('time');
  date.className = 'home-date';
  const shortcut = document.createElement('button');
  shortcut.id = 'todayShortcut';
  shortcut.type = 'button';
  shortcut.setAttribute('aria-label', 'Ver esta semana en la agenda');
  shortcut.append(date);
  document.querySelector('.site-header').append(shortcut);
  shortcut.onclick = () => {
    if (document.getElementById('voiceBack').disabled) return;
    document.querySelector('[data-dock="agenda"]').click();
    window.dispatchEvent(new CustomEvent('calendaria:open-agenda', { detail: 'week' }));
    if (!document.getElementById('mobileEvents').hidden) document.getElementById('weekToday')?.click();
  };
  const card = document.createElement('section');
  card.className = 'home-next';
  card.hidden = true;
  card.setAttribute('aria-label', 'Próximo evento');
  card.innerHTML = `
    <div class="home-next-meta"><span>Próximo evento</span><span class="home-until"></span></div>
    <div class="home-next-row">
      <button type="button" class="home-next-info" title="Ver en la agenda">
        <strong></strong><time></time><span class="home-location"></span>
      </button>
      <a class="home-meet" aria-label="Unirme por Google Meet" target="_blank" rel="noopener noreferrer">Unirme</a>
    </div>`;
  panel.querySelector('.composer-box').after(card);
  const info = card.querySelector('button');
  const meet = card.querySelector('a');
  const location = card.querySelector('.home-location');
  info.onclick = () => window.dispatchEvent(new CustomEvent('calendaria:open-agenda', {detail: 'list'}));

  let generation = 0;
  let session = {};
  let days = null;
  let fetchedDay;
  function render() {
    const now = new Date();
    const today = localDay(now);
    const tomorrow = nextDay(now).getTime();
    const { authenticated, user, loading, ready, error, events = [] } = session;
    const pending = authenticated && loading && !ready;
    hero.classList.toggle('home-personal', Boolean(authenticated));
    hero.classList.toggle('home-loading', Boolean(pending));
    card.hidden = true;
    meet.removeAttribute('href');
    if (!authenticated) {
      title.textContent = '¿Qué agendamos?';
      subtitle.textContent = 'Cuéntamelo y organizamos tu agenda.';
      location.textContent = info.querySelector('strong').textContent = '';
      return;
    }
    const name = user?.name?.trim().split(/\s+/)[0];
    const personal = name && !name.includes('@') && name.length <= 18;
    title.textContent = personal ? '¿Qué agendamos, ' + name + '?' : '¿Qué agendamos?';
    date.textContent = dayFormat.format(now);
    date.dateTime = [now.getFullYear(), String(now.getMonth()+1).padStart(2,'0'), String(now.getDate()).padStart(2,'0')].join('-');
    if (pending || error || !ready) {
      subtitle.textContent = error ? 'No se pudo actualizar la agenda.' : 'Consultando tu agenda…';
      return;
    }

    // The upcoming list collapses recurring series. Prefer individual occurrences for both days.
    const candidates = (days || events).map(appointment).filter(item => item.end > now && Number.isFinite(+item.start));
    const count = day => candidates.filter(item => localDay(item.start) === day).length;
    const formatCount = n => n + (n === 1 ? ' evento' : ' eventos');
    const todayCount = count(today);
    const tomorrowCount = count(tomorrow);
    subtitle.textContent = todayCount || tomorrowCount
      ? [todayCount ? formatCount(todayCount) + ' hoy' : 'Sin eventos hoy',
         tomorrowCount ? formatCount(tomorrowCount) + ' mañana' : 'Sin eventos mañana'].join(' · ')
      : 'Sin eventos para hoy ni mañana';
    const ordered = candidates.sort((a,b) => a.start - b.start);
    const next = ordered.find(item => !item.allDay && localDay(item.start) <= today)
      || ordered[0] || events.map(appointment).find(item => item.end > now);
    if (!next) return;
    card.hidden = false;
    const item = next.event;
    info.style.setProperty('--event-color', GOOGLE_COLOR_HEX[Number(item.colorId)] || '#999dba');
    card.querySelector('.home-until').textContent = relativeTime(next, now);
    info.querySelector('strong').textContent = item.title || 'Sin título';
    info.querySelector('time').textContent = timeLabel(next, today, tomorrow);
    location.textContent = item.location || '';
    const link = meetingURL(item.meetLink);
    meet.hidden = !link;
    if (link) meet.href = link;
  }
  async function update(detail) {
    session = detail;
    const tick = ++generation;
    const now = new Date();
    fetchedDay = localDay(now);
    days = null;
    render();
    if (!session.authenticated || !session.ready || session.loading || session.error) return;
    try {
      const responses = await Promise.all([agendaForDay(now), agendaForDay(nextDay(now))]);
      if (tick !== generation) return;
      days = [...new Map(responses.flat().map(event => [event.id,event])).values()];
      render();
    } catch { /* The upcoming list remains useful when the month request fails. */ }
  }
  function refresh() {
    if (document.hidden || !session.authenticated) return;
    if (fetchedDay !== localDay(new Date())) void update(session);
    else render();
  }
  window.addEventListener('calendaria:agenda-data', e => update(e.detail));
  window.addEventListener('calendaria:session-updated', e => {
    if (!e.detail?.authenticated) void update({});
  });
  window.addEventListener('calendaria:preferences', render);
  document.addEventListener('visibilitychange', refresh);
  window.setInterval(refresh, 60000);
}

export function initHome() {
  if (document.querySelector('.home-next')) return;
  initGreeting();
  const bars = Array.from(document.querySelectorAll('#voiceWave span'));
  const levels = bars.map(() => 0);
  window.addEventListener('calendaria:audio-level', ({detail}) => {
    if (document.documentElement.dataset.motion === 'off' || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (detail === null) levels.fill(0);
    else { levels.shift(); levels.push(detail); }
    bars.forEach((bar, i) => bar.style.setProperty('--level', String(.22 + .78 * levels[i])));
  });
}
