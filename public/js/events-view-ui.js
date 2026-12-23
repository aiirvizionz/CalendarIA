import { prefs } from './preferences.js';
import { installAgendaGestures } from './agenda-gestures.js';
import { renderInsights } from './agenda-insights.js';
import { GOOGLE_COLOR_HEX as GOOGLE_EVENT_COLORS } from './google-colors.mjs';

const state = {
  mode: 'list',
  month: startOfMonth(new Date()),
  selectedDate: '',
  monthCache: new Map(),
  monthRequests: new Map(),
  reloadTimer: null,
  preloadStarted: false,
  accountGeneration: 0,
  accountKey: '',
};

function $(id) { return document.getElementById(id); }


function startOfMonth(date) {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

function monthKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function ymd(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function eventDateKey(event) {
  if (event?.startDate) return String(event.startDate).slice(0, 10);
  if (!event?.startDateTime) return '';
  const parsed = new Date(event.startDateTime);
  return Number.isNaN(parsed.getTime()) ? '' : ymd(parsed);
}

function eventTimeLabel(event) {
  if (event?.startDate && !event?.startDateTime) return 'Todo el día';
  const parsed = new Date(event?.startDateTime || '');
  if (Number.isNaN(parsed.getTime())) return '';
  return new Intl.DateTimeFormat('es-MX', { hour: '2-digit', minute: '2-digit', hour12: prefs.hour12 }).format(parsed);
}

function currentMonthEvents() {
  return state.monthCache.get(monthKey(state.month)) || [];
}

let appendCards;
let weekStart = firstDayOfWeek(new Date());
let selectedDay = '';
let weekVersion = 0;

export function registerAgendaCards(render) {
  appendCards = render;
}

function offsetDay(date, days) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days, 12);
}

function firstDayOfWeek(date) {
  return offsetDay(date, -((date.getDay() + 7 - prefs.weekStart) % 7));
}

function weeklyMode() {
  return ['week', 'timeline', 'summary'].includes(state.mode);
}

export async function agendaForDay(date) {
  const key = ymd(date);
  const events = await loadMonth(date);
  return events.filter(event => intersectsDay(event, key));
}

function intersectsDay(event, key) {
  const start = eventDateKey(event);
  if (!start || start > key) return false;
  if (start === key) return true;
  // Google all-day end dates are exclusive. Timed events ending at midnight
  // likewise do not count as occurring on the following day.
  if (event.endDate) return event.endDate > key;
  return Date.parse(event.endDateTime) > Date.parse(key + 'T00:00:00');
}

let lastTap;
function dateAction(key, event, select) {
  // Re-rendering replaces the day button, so compare the date instead of DOM identity.
  const now = performance.now();
  if (event.detail && lastTap?.key === key && now - lastTap.at < 350) {
    lastTap = null;
    createAt(key);
  } else {
    lastTap = event.detail ? { key, at: now } : null;
    select();
  }
}

function createAt(key) {
  window.dispatchEvent(new CustomEvent('calendaria:create-date', { detail: key }));
}

function createDateButton(date) {
  const create = document.createElement('button');
  create.type = 'button';
  create.className = 'create-at-date';
  create.textContent = '+ Crear el ' + new Date(date + 'T12:00:00').toLocaleDateString('es-MX', {day:'numeric', month:'long'});
  create.onclick = () => createAt(date);
  return create;
}

function updateTimelineClock() {
  if (state.mode !== 'timeline') return;
  const list = $('weekItems');
  const now = new Date();
  const heading = list.querySelector('[data-date="' + ymd(now) + '"]');
  let marker = list.querySelector('.time-marker');
  const rows = list.querySelectorAll('details');
  for (const row of rows) {
    row.classList.toggle('time-past', Number(row.dataset.end) <= now.getTime());
  }
  if (!heading) return marker?.remove();
  if (!marker) {
    marker = document.createElement('div');
    marker.className = 'time-marker';
  }
  marker.textContent = eventTimeLabel({ startDateTime: now }) + ' · Ahora';
  let previous = heading;
  for (const row of rows) {
    if (row.dataset.date === ymd(now) && !(Number(row.dataset.start) > now.getTime())) previous = row;
  }
  if (previous.nextElementSibling !== marker) previous.after(marker);
}

function installWeek(switcher, calendarView) {
  const toggle = document.createElement('button');
  toggle.className = 'icon-button events-view-button';
  toggle.type = 'button';
  toggle.dataset.eventsView = 'week';
  toggle.setAttribute('aria-label', 'Vista semanal');
  toggle.title = 'Semana';
  toggle.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4M17 3v4M3 10h18M9 10v11M15 10v11"/></svg>';
  switcher.prepend(toggle);
  switcher.insertAdjacentHTML('beforeend', `
    <button type="button" class="icon-button events-view-button" data-events-view="summary" aria-label="Resumen semanal" title="Resumen semanal">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M5 19v-5m7 5V5m7 14V9"/></svg>
    </button>`);
  const view = document.createElement('section');
  view.id = 'weekView';
  view.setAttribute('aria-label', 'Agenda semanal');
  view.innerHTML = `
    <div class="week-strip">
      <div class="week-bar">
        <button type="button" id="previousWeek" aria-label="Semana anterior">‹</button>
        <strong id="weekRange" aria-live="polite"></strong>
        <button type="button" id="nextWeek" aria-label="Semana siguiente">›</button>
      </div>
      <div id="weekDays"></div>
    </div>
    <div class="week-actions">
      <button type="button" id="allWeek">Toda la semana</button>
      <button type="button" id="timelineToggle" data-events-view="timeline" aria-label="Línea de tiempo">Cronología</button>
      <button type="button" id="weekToday">Hoy</button>
    </div>
    <div id="weekItems" class="events-list" aria-live="polite"></div>`;
  calendarView.before(view);
  function move(weeks) {
    weekStart = firstDayOfWeek(weeks ? offsetDay(weekStart, weeks * 7) : new Date());
    selectedDay = weeks ? '' : ymd(new Date());
    renderWeek();
    if (weeks && document.documentElement.dataset.motion !== 'off' &&
        !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      $('weekDays').animate([{ opacity: .2, transform: 'translateX(' + weeks * 16 + 'px)' },
        { opacity: 1, transform: 'none' }], { duration: 200, easing: 'ease-out' });
    }
  }
  $('timelineToggle').onclick = () => showAgenda(state.mode === 'timeline' ? 'week' : 'timeline');
  $('previousWeek').onclick = () => move(-1);
  $('nextWeek').onclick = () => move(1);
  $('weekToday').onclick = () => move(0);
  $('allWeek').onclick = () => { selectedDay = ''; renderWeek(); };
  let touch;
  const strip = view.querySelector('.week-strip');
  strip.addEventListener('touchstart', e => { touch = e.touches.length === 1 ? e.touches[0] : null; }, { passive: true });
  strip.addEventListener('touchend', e => {
    if (!touch) return;
    const dx = e.changedTouches[0].clientX - touch.clientX;
    const dy = e.changedTouches[0].clientY - touch.clientY;
    if (Math.abs(dx) > 45 && Math.abs(dx) > 1.5 * Math.abs(dy)) move(dx < 0 ? 1 : -1);
    touch = null;
  }, { passive: true });
}

async function renderWeek() {
  if (!weeklyMode()) return;
  const version = ++weekVersion;
  const report = state.mode === 'summary';
  const timeline = state.mode === 'timeline';
  $('weekDays').hidden = report;
  $('allWeek').hidden = report;
  $('timelineToggle').hidden = report;
  $('weekToday').textContent = report ? 'Esta semana' : 'Hoy';
  const days = Array.from({ length: 7 }, (_, i) => offsetDay(weekStart, i));
  const label = new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short', year: 'numeric' });
  $('weekRange').textContent = label.formatRange(days[0], days[6]);
  $('allWeek').setAttribute('aria-pressed', String(!selectedDay));
  const list = $('weekItems');
  list.scrollTop = 0;
  const focusKey = document.activeElement?.dataset.weekDay;
  const today = ymd(new Date());
  const buttons = days.map(date => {
    const key = ymd(date);
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.weekDay = key;
    button.setAttribute('aria-label', date.toLocaleDateString('es-MX', { dateStyle: 'full' }));
    button.setAttribute('aria-pressed', String(selectedDay === key));
    button.title = 'Doble toque para crear un evento';
    if (today === key) button.setAttribute('aria-current', 'date');
    button.innerHTML = '<small>' + 'DLMXJVS'[date.getDay()] + '</small>' + date.getDate();
    button.onclick = event => dateAction(key, event, () => {
      selectedDay = selectedDay === key ? '' : key;
      renderWeek();
    });
    return button;
  });
  $('weekDays').replaceChildren(...buttons);
  buttons.find(button => button.dataset.weekDay === focusKey)?.focus({ preventScroll: true });
  function message(text) {
    const copy = document.createElement('p');
    copy.className = text.startsWith('Cargando') ? 'week-message week-skeleton' : 'week-message';
    copy.textContent = text;
    list.replaceChildren(copy);
  }
  if (!state.accountKey) return message('Conecta Google Calendar para ver tu agenda.');
  // Each monthly response includes boundary days. Read each day from its own month.
  const months = new Map(days.map(day => [monthKey(day), day]));
  if ([...months.keys()].some(key => !state.monthCache.has(key))) message('Cargando semana…');
  try {
    await Promise.all([...months.values()].map(day => loadMonth(day)));
  } catch {
    if (version === weekVersion && weeklyMode()) message('No se pudo cargar la semana. Pulsa Actualizar para reintentar.');
    return;
  }
  if (version !== weekVersion || !weeklyMode()) return;
  const byDay = days.map(day => {
    const key = ymd(day);
    return (state.monthCache.get(monthKey(day)) || []).filter(event => intersectsDay(event, key));
  });
  list.replaceChildren();
  if (report) {
    const events = new Map(byDay.flat().map(event => [event.id, event]));
    renderInsights(list, days, [...events.values()], GOOGLE_EVENT_COLORS);
    return;
  }
  days.forEach((day, i) => {
    const key = ymd(day);
    const items = byDay[i];
    if (items.length) buttons[i].classList.add('has-events');
    else if (!timeline || key !== today) return;
    if (selectedDay && selectedDay !== key) return;
    const heading = document.createElement('h3');
    heading.textContent = day.toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'short' });
    heading.dataset.date = key;
    list.append(heading);
    for (const event of items) {
      const details = document.createElement('details');
      if (timeline) {
        details.dataset.date = key;
        details.dataset.start = Date.parse(event.startDateTime);
        details.dataset.end = Date.parse(event.endDateTime || (event.endDate ? event.endDate + 'T00:00:00' : ''));
      }
      const summary = document.createElement('summary');
      const accent = document.createElement('span');
      accent.className = 'event-accent';
      accent.style.background = GOOGLE_EVENT_COLORS[Number(event.colorId)] || '#8f949b';
      const title = document.createElement('strong');
      title.textContent = event.title || 'Sin título';
      const time = document.createElement('time');
      const continues = event.startDateTime && eventDateKey(event) < key;
      time.textContent = continues ? 'Continúa' : eventTimeLabel(event);
      if (timeline && event.endDateTime) {
        const end = new Date(event.endDateTime);
        time.textContent += ymd(end) > key ? ' – medianoche' : ' – ' + eventTimeLabel({ startDateTime: end });
      }
      const row = document.createElement('span');
      row.className = 'week-content';
      row.append(accent, title, time);
      summary.append(row);
      details.append(summary);
      appendCards(details, [event]);
      list.append(details);
    }
  });
  if (timeline) updateTimelineClock();
  if (!list.childElementCount) message(selectedDay ? 'No tienes eventos este día.' : 'No tienes eventos esta semana.');
  if (selectedDay) list.append(createDateButton(selectedDay));
}

function invalidateAgenda() {
  state.accountGeneration++;
  state.monthRequests.clear();
  state.monthCache.clear();
  if (weeklyMode()) void renderWeek();
  else scheduleReload(100);
}

function injectUI() {
  const headingActions = document.querySelector('.events-heading-actions');
  const eventsCard = document.querySelector('.events-card');
  const eventsList = $('eventsList');
  if (!headingActions || !eventsCard || !eventsList || $('eventsViewSwitch')) return;

  const switcher = document.createElement('div');
  switcher.id = 'eventsViewSwitch';
  switcher.className = 'events-view-switch';
  switcher.setAttribute('role', 'group');
  switcher.setAttribute('aria-label', 'Vista de eventos');
  switcher.innerHTML = `
    <button class="icon-button events-view-button is-active" type="button" data-events-view="list" aria-pressed="true" aria-label="Vista de lista" title="Lista">
      <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
    </button>
    <button class="icon-button events-view-button" type="button" data-events-view="calendar" aria-pressed="false" aria-label="Vista de calendario" title="Calendario">
      <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M7 3v4M17 3v4M3 10h18M8 14h.01M12 14h.01M16 14h.01M8 18h.01M12 18h.01" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
    </button>`;
  headingActions.prepend(switcher);

  const calendarView = document.createElement('div');
  calendarView.id = 'eventsCalendarView';
  calendarView.className = 'events-calendar-view is-hidden';
  calendarView.innerHTML = `
    <div class="events-calendar-shell">
      <div class="events-calendar-toolbar">
        <button id="eventsCalendarPrev" class="events-calendar-nav" type="button" aria-label="Mes anterior"><svg class="ui-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="m15 18-6-6 6-6"/></svg></button>
        <div id="eventsCalendarMonth" class="events-calendar-month"></div>
        <button id="eventsCalendarNext" class="events-calendar-nav" type="button" aria-label="Mes siguiente"><svg class="ui-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="m9 18 6-6-6-6"/></svg></button>
      </div>
      <div class="events-calendar-weekdays" aria-hidden="true">
        <span>Dom</span><span>Lun</span><span>Mar</span><span>Mié</span><span>Jue</span><span>Vie</span><span>Sáb</span>
      </div>
      <div id="eventsCalendarGrid" class="events-calendar-grid"></div>
    </div>
    <div id="eventsCalendarDayEvents" class="events-calendar-day-events"></div>`;
  eventsCard.appendChild(calendarView);
  installWeek(switcher, calendarView);
  installAgendaGestures(eventsCard);
  window.setInterval(updateTimelineClock, 60000);
  window.addEventListener('calendaria:preferences', () => {
    weekStart = firstDayOfWeek(selectedDay ? new Date(selectedDay + 'T12:00:00') : offsetDay(weekStart, 3));
    if (weeklyMode()) void renderWeek();
    if (state.mode === 'calendar') renderCalendar();
  });

  switcher.addEventListener('click', (event) => {
    const button = event.target.closest('[data-events-view]');
    if (!button) return;
    showAgenda(button.dataset.eventsView);
  });

  $('eventsCalendarPrev').addEventListener('click', () => moveMonth(-1));
  $('eventsCalendarNext').addEventListener('click', () => moveMonth(1));

  $('refreshEventsButton')?.addEventListener('click', () => {
    invalidateAgenda();
  });
  window.addEventListener('calendaria:session-updated', (event) => {
    const session = event.detail;
    const key = session?.authenticated ? (session.csrfToken || session.user?.email || 'authenticated') : '';
    if (key === state.accountKey) return;
    weekVersion++;
    selectedDay = '';
    weekStart = firstDayOfWeek(new Date());
    $('weekItems').replaceChildren();
    $('eventsCalendarDayEvents').replaceChildren();
    $('eventsCalendarGrid').replaceChildren();
    state.accountKey = key; state.accountGeneration++;
    state.monthCache.clear(); state.monthRequests.clear(); state.selectedDate = '';
    if (weeklyMode()) void renderWeek();
    if (state.mode === 'calendar') renderCalendar();
    state.preloadStarted = false;
    if (key && state.mode === 'calendar') preloadCalendar();
  });
  let creationTimer;
  window.addEventListener('calendaria:event-created', () => {
    window.clearTimeout(creationTimer);
    creationTimer = window.setTimeout(invalidateAgenda, 500);
  });
  for (const name of ['calendar-changed', 'event-edited']) {
    window.addEventListener('calendaria:' + name, invalidateAgenda);
  }
  showAgenda('week');

  const observer = new MutationObserver(() => {
    if (state.mode === 'calendar' && state.accountKey && state.preloadStarted) scheduleReload(700);
  });
  observer.observe(eventsList, { childList: true, subtree: true });
}

export function showAgenda(mode) {
  if (!['week', 'list', 'calendar', 'timeline', 'summary'].includes(mode)) return;
  weekVersion++;
  if (mode === 'summary' || state.mode === 'summary') selectedDay = '';
  state.mode = mode;
  $('mobileEvents').dataset.view = mode;
  $('weekView').classList.toggle('is-hidden', !weeklyMode());
  $('eventsTitle').textContent = mode === 'summary' ? 'Resumen semanal' : 'Mi agenda';
  window.dispatchEvent(new CustomEvent('calendaria:agenda-mode', { detail: mode }));
  if (weeklyMode()) void renderWeek();
  document.querySelectorAll('[data-events-view]').forEach((button) => {
    const active = button.dataset.eventsView === mode || (mode === 'timeline' && button.dataset.eventsView === 'week');
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-pressed', String(active));
  });

  const list = $('eventsList');
  const empty = $('emptyState');
  const calendar = $('eventsCalendarView');
  const isCalendar = mode === 'calendar';
  list?.classList.toggle('is-hidden', mode !== 'list');
  if (empty) {
    if (mode !== 'list') empty.classList.add('is-hidden');
    else empty.classList.toggle('is-hidden', Boolean(list?.children.length));
  }
  calendar?.classList.toggle('is-hidden', !isCalendar);

  if (isCalendar) {
    if (state.accountKey) preloadCalendar();
    const key = monthKey(state.month);
    if (state.monthCache.has(key)) renderCalendar();
    else void loadMonth(state.month, { showLoading: true }).catch(() => {});
  }
}

function moveMonth(delta) {
  const current = startOfMonth(new Date());
  const next = new Date(state.month.getFullYear(), state.month.getMonth() + delta, 1);
  if (next < current) return;
  state.month = next;
  state.selectedDate = '';

  $('eventsCalendarDayEvents').replaceChildren();
  const key = monthKey(next);
  if (state.monthCache.has(key)) renderCalendar();
  else void loadMonth(next, { showLoading: true }).catch(() => {});

  const following = new Date(next.getFullYear(), next.getMonth() + 1, 1);
  void loadMonth(following, { showLoading: false }).catch(() => {});
}

function scheduleReload(delay = 400) {
  window.clearTimeout(state.reloadTimer);
  if (state.mode !== 'calendar' || !state.accountKey) return;
  state.reloadTimer = window.setTimeout(() => {
    void loadMonth(state.month, { force: true, showLoading: false }).catch(()=>{});
  }, delay);
}

function renderLoading() {
  if (state.mode !== 'calendar') return;
  const grid = $('eventsCalendarGrid');
  if (grid) grid.innerHTML = '<div class="events-calendar-loading" style="grid-column:1/-1">Actualizando calendario…</div>';
}

function renderLoadError() {
  if (state.mode !== 'calendar') return;
  const grid = $('eventsCalendarGrid');
  if (grid) grid.innerHTML = '<div class="events-calendar-empty" style="grid-column:1/-1">No se pudo actualizar este mes.</div>';
}

async function loadMonth(date, { force = false, showLoading = false } = {}) {
  if (!state.accountKey) { if (showLoading) renderLoadError(); return []; }
  const key = monthKey(date);
  const accountGeneration = state.accountGeneration;
  if (showLoading && !state.monthCache.has(key)) renderLoading();
  if (state.monthRequests.has(key)) return state.monthRequests.get(key);
  if (!force && state.monthCache.has(key)) return state.monthCache.get(key);

  const request = (async () => {
    try {
      const response = await fetch(`/api/calendar/events?view=calendar&month=${encodeURIComponent(key)}`, {
        credentials: 'same-origin',
        headers: { 'X-Time-Zone': Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' },
      });
      if (!response.ok) throw new Error('No se pudieron cargar los eventos');
      const payload = await response.json();
      const events = Array.isArray(payload?.events) ? payload.events : [];
      if (accountGeneration !== state.accountGeneration) return [];
      state.monthCache.set(key, events);
      if (state.mode === 'calendar' && monthKey(state.month) === key) renderCalendar();
      return events;
    } catch (error) {
      if (accountGeneration === state.accountGeneration && state.mode === 'calendar' && monthKey(state.month) === key && !state.monthCache.has(key)) renderLoadError();
      throw error;
    } finally {
      if (accountGeneration === state.accountGeneration) state.monthRequests.delete(key);
    }
  })();

  state.monthRequests.set(key, request);
  return request;
}

function preloadCalendar() {
  if (state.preloadStarted) return;
  state.preloadStarted = true;
  const current = startOfMonth(new Date());
  const following = new Date(current.getFullYear(), current.getMonth() + 1, 1);
  void loadMonth(current, { showLoading: false }).catch(() => {});
  void loadMonth(following, { showLoading: false }).catch(() => {});
}

function eventsByDate(events) {
  const map = new Map();
  for (const event of events) {
    const key = eventDateKey(event);
    if (!key) continue;
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(event);
  }
  return map;
}

function renderCalendar() {
  const grid = $('eventsCalendarGrid');
  const monthLabel = $('eventsCalendarMonth');
  const previous = $('eventsCalendarPrev');
  if (!grid || !monthLabel || !previous) return;

  const currentMonth = startOfMonth(new Date());
  previous.disabled = state.month <= currentMonth;
  monthLabel.textContent = new Intl.DateTimeFormat('es-MX', { month: 'long', year: 'numeric' }).format(state.month);

  const grouped = eventsByDate(currentMonthEvents());
  const weekdays = ['Dom','Lun','Mar','Mié','Jue','Vie','Sáb'];
  document.querySelectorAll('.events-calendar-weekdays span').forEach((el, i) => {
    el.textContent = weekdays[(i + prefs.weekStart) % 7];
  });
  const firstWeekday = (state.month.getDay() + 7 - prefs.weekStart) % 7;
  const gridStart = new Date(state.month.getFullYear(), state.month.getMonth(), 1 - firstWeekday);
  const todayKey = ymd(new Date());
  grid.replaceChildren();

  for (let index = 0; index < 42; index += 1) {
    const date = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + index);
    const key = ymd(date);
    const dayEvents = grouped.get(key) || [];
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'events-calendar-day';
    button.classList.toggle('is-outside', date.getMonth() !== state.month.getMonth());
    button.classList.toggle('is-today', key === todayKey);
    button.classList.toggle('has-events', dayEvents.length > 0);
    button.classList.toggle('is-selected', key === state.selectedDate);
    button.dataset.day = key;
    button.title = 'Doble toque para crear un evento';
    button.setAttribute('aria-pressed', String(key === state.selectedDate));
    button.setAttribute('aria-label', dayEvents.length
      ? `${date.getDate()} de ${new Intl.DateTimeFormat('es-MX', { month: 'long' }).format(date)}, ${dayEvents.length} evento${dayEvents.length === 1 ? '' : 's'}`
      : `${date.getDate()} de ${new Intl.DateTimeFormat('es-MX', { month: 'long' }).format(date)}`);

    const number = document.createElement('span');
    number.textContent = String(date.getDate());
    button.appendChild(number);

    if (dayEvents.length) {
      const dots = document.createElement('span');
      dots.className = 'events-calendar-dots';
      dayEvents.slice(0, 3).forEach((event) => {
        const dot = document.createElement('i');
        dot.className = 'events-calendar-dot';
        dot.style.background = GOOGLE_EVENT_COLORS[Number(event.colorId)] || '#8f949b';
        dots.appendChild(dot);
      });
      button.appendChild(dots);
      if (dayEvents.length > 3) {
        const count = document.createElement('span');
        count.className = 'events-calendar-day-count';
        count.textContent = String(dayEvents.length);
        button.appendChild(count);
      }
    }
    button.onclick = event => dateAction(key, event, () => {
      state.selectedDate = key;
      renderCalendar();
      grid.querySelector('[data-day="' + key + '"]')?.focus({ preventScroll: true });
    });
    grid.appendChild(button);
  }

  renderSelectedDay(grouped.get(state.selectedDate) || []);
}

function renderSelectedDay(events) {
  const container = $('eventsCalendarDayEvents');
  if (!container) return;
  container.replaceChildren();
  if (state.selectedDate) container.append(createDateButton(state.selectedDate));
  for (const event of events) {
    const item = document.createElement('div');
    item.className = 'events-calendar-day-event';
    const accent = document.createElement('span');
    accent.className = 'events-calendar-day-event-accent';
    accent.style.background = GOOGLE_EVENT_COLORS[Number(event.colorId)] || '#8f949b';
    const copy = document.createElement('div');
    const title = document.createElement('strong');
    title.textContent = event.title || 'Sin título';
    const meta = document.createElement('span');
    meta.textContent = eventTimeLabel(event) || 'Google Calendar';
    copy.append(title, meta);
    item.append(accent, copy);
    if (event.creatorSelf === true && event.organizerSelf === true) {
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'icon-button edit-event';
      edit.setAttribute('aria-label', 'Editar ' + event.title);
      edit.title = 'Editar evento';
      edit.innerHTML = '<svg class="ui-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="m14 5 5 5M4 20l4.5-1 11-11a2.8 2.8 0 0 0-4-4l-11 11L4 20Z"/></svg>';
      edit.addEventListener('click', async () => {
        const { openEventEditor } = await import('./event-editor.js');
        openEventEditor(event.id, edit);
      });
      item.appendChild(edit);
    }
    container.appendChild(item);
  }
}

function enhanceDesktopColorPicker() {
  const options = $('eventCategoryColorOptions');
  const panel = document.querySelector('.event-category-color-panel');
  if (!options || !panel || panel.querySelector('.event-category-color-desktop-current')) return;

  const current = document.createElement('div');
  current.className = 'event-category-color-desktop-current';
  current.textContent = 'Color seleccionado';
  panel.appendChild(current);

  const update = () => {
    const selected = options.querySelector('.event-category-color-option.is-selected');
    const label = selected?.querySelector('.event-category-color-option-label')?.textContent?.trim() || 'Color seleccionado';
    const swatch = selected?.querySelector('.event-category-color-option-swatch');
    const color = swatch ? getComputedStyle(swatch).backgroundColor : '#5484ed';
    current.textContent = label;
    current.style.setProperty('--selected-color', color);
  };

  options.addEventListener('click', () => window.setTimeout(update, 0));
  new MutationObserver(update).observe(options, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style'] });
  update();
}

function initialize() {
  injectUI();
  const tryColorPicker = () => {
    enhanceDesktopColorPicker();
    if (!$('eventCategoryColorOptions')) window.setTimeout(tryColorPicker, 250);
  };
  tryColorPicker();
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initialize, { once: true });
else initialize();
