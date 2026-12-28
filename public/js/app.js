import { intent } from './interpret.mjs';
import { prefs } from './preferences.js';
import { initHome } from './home-polish.js';
import { initExperience } from './experience.js';
import { initAssistant } from './assistant.js';
import { registerAgendaCards } from './events-view-ui.js';
import {
  analyzeEvent,
  createGoogleEvent,
  deleteGoogleEvent,
  listGoogleEvents,
  loadSession,
  logout,
  startGoogleAuth,
} from './api.js';
import './navigation.js';
import { openEventEditor } from './event-editor.js';
import { mountAdvancedReview, reviewAdvancedOptions } from './advanced-review.js';
import { manualEventOptions, bindManualEventOptions, resetManualEventOptions } from './manual-event-options.js';
import { usePreparedImage } from './multi-event-ui.js';
import { readImage, startAudioCapture } from './media.js';

import { GOOGLE_EVENT_ACCENT_HEX as GOOGLE_EVENT_COLORS } from './google-colors.mjs';
import { errorMessage, showToast } from './ui-feedback.js';

const REMINDER_LABELS = Object.freeze({
  10: '10 min',
  60: '1 hora',
  360: '6 horas',
  1440: '1 día',
  10080: '1 semana',
});

const RECURRENCE_LABELS = Object.freeze({
  daily: { single: 'diaria', plural: 'días' },
  weekly: { single: 'semanal', plural: 'semanas' },
  monthly: { single: 'mensual', plural: 'meses' },
  yearly: { single: 'anual', plural: 'años' },
  custom: { single: 'personalizada', plural: 'periodos' },
});

const state = {
  session: { authenticated: false, integrations: null },
  activeTab: 'ai',
  pendingEvent: null,
  image: null,
  audioCapture: null,
  audioProcessing: false,
  calendarEvents: [],
  calendarEventsLoaded: false,
  eventsError: '',
  eventsLoading: false,
  reconcileTimer: null,
  reconcileAttempt: 0,
  pendingCreated: new Map(),
  refreshGeneration: 0,
};

const $ = (id) => document.getElementById(id);

function clearDefaultSelections() {
  document.querySelectorAll('#categoryOptions input, [data-reminder-group="review"] input')
    .forEach((input) => {
      input.checked = false;
    });
  $('reviewCategoryInput').selectedIndex = -1;
}

function purgeLegacyLocalEvents() {
  for (const key of ['calendaria_events_v2', 'ag_events']) {
    try {
      window.localStorage.removeItem(key);
    } catch {
      // CalendarIA no depende de almacenamiento local; fallar al limpiar no bloquea la aplicación.
    }
  }
}

function normalizeComparableText(value) {
  return String(value || '')
    .normalize('NFKC')
    .toLocaleLowerCase('es-MX')
    .replace(/\s+/g, ' ')
    .trim();
}

function localDateValue(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}



function setButtonBusy(button, busy, busyLabel) {
  if (!button.dataset.defaultLabel) button.dataset.defaultLabel = button.textContent;
  button.disabled = busy;
  button.textContent = busy ? busyLabel : button.dataset.defaultLabel;
}

function selectedReminders(group) {
  const values = [...document.querySelectorAll(`[data-reminder-group="${group}"] input:checked`)]
    .map((input) => Number(input.value))
    .filter(Number.isInteger);
  return [...new Set(values)].sort((a, b) => a - b);
}

function setSelectedReminders(group, reminders = []) {
  const container = document.querySelector(`[data-reminder-group="${group}"]`);
  if (!container) return;

  container.querySelectorAll('[data-dynamic-reminder="true"]').forEach((choice) => choice.remove());

  const selected = new Set((Array.isArray(reminders) ? reminders : [])
    .map(Number)
    .filter((minutes) => Number.isInteger(minutes) && minutes >= 0));
  const presetValues = new Set();

  container.querySelectorAll('input').forEach((input) => {
    const minutes = Number(input.value);
    presetValues.add(minutes);
    input.checked = selected.has(minutes);
  });

  [...selected]
    .filter((minutes) => !presetValues.has(minutes))
    .sort((a, b) => a - b)
    .forEach((minutes) => {
      const choice = document.createElement('label');
      choice.className = 'choice';
      choice.dataset.dynamicReminder = 'true';

      const input = document.createElement('input');
      input.type = 'checkbox';
      input.value = String(minutes);
      input.checked = true;

      const label = document.createElement('span');
      label.textContent = reminderLabel(minutes);

      choice.append(input, label);
      container.appendChild(choice);
    });
}

function reminderLabel(value) {
  const minutes = Number(value);
  if (REMINDER_LABELS[minutes]) return REMINDER_LABELS[minutes];
  if (minutes === 0) return 'Al iniciar';
  if (Number.isInteger(minutes) && minutes > 0) {
    if (minutes % 10080 === 0) {
      const weeks = minutes / 10080;
      return `${weeks} ${weeks === 1 ? 'semana' : 'semanas'}`;
    }
    if (minutes % 1440 === 0) {
      const days = minutes / 1440;
      return `${days} ${days === 1 ? 'día' : 'días'}`;
    }
    if (minutes % 60 === 0) {
      const hours = minutes / 60;
      return `${hours} ${hours === 1 ? 'hora' : 'horas'}`;
    }
  }
  return `${minutes} min`;
}

function formatGoogleEventDate(event) {
  if (event.startDateTime) {
    const parsed = new Date(event.startDateTime);
    if (!Number.isNaN(parsed.getTime())) {
      return new Intl.DateTimeFormat('es-MX', {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour12: prefs.hour12, hour: '2-digit',
        minute: '2-digit',
      }).format(parsed);
    }
  }

  if (event.startDate) {
    const parsed = new Date(`${event.startDate}T00:00:00`);
    if (!Number.isNaN(parsed.getTime())) {
      const date = new Intl.DateTimeFormat('es-MX', {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }).format(parsed);
      return `${date} · Todo el día`;
    }
  }

  return 'Fecha no disponible';
}

function googleEventTimestamp(event) {
  const value = event.startDateTime || (event.startDate ? `${event.startDate}T00:00:00` : '');
  const timestamp = value ? new Date(value).getTime() : Number.NaN;
  return Number.isFinite(timestamp) ? timestamp : Number.MAX_SAFE_INTEGER;
}

function recurrenceLabel(recurrence) {
  if (!recurrence) return '';
  const definition = RECURRENCE_LABELS[recurrence.frequency] || RECURRENCE_LABELS.custom;
  const interval = Number(recurrence.interval) || 1;
  return interval === 1
    ? `Recurrente · ${definition.single}`
    : `Recurrente · cada ${interval} ${definition.plural}`;
}

function integrationEnabled(name) {
  return Boolean(state.session.integrations?.[name]);
}

function setAuthGate(gateId, title, description, hidden) {
  const gate = $(gateId);
  gate.classList.toggle('is-hidden', hidden);
  if (hidden) return;
  gate.querySelector('strong').textContent = title;
  gate.querySelector('p').textContent = description;
}

function showAvatarFallback(name) {
  const fallback = $('userAvatarFallback');
  fallback.textContent = String(name || '?').trim().charAt(0) || '?';
  fallback.classList.remove('is-hidden');
  $('userAvatar').classList.add('is-hidden');
}

function updateAvatar() {
  const name = state.session.user?.name || state.session.user?.email || '';
  const picture = state.session.user?.picture || '';
  const avatar = $('userAvatar');

  avatar.onerror = () => showAvatarFallback(name);
  avatar.onload = () => {
    avatar.classList.remove('is-hidden');
    $('userAvatarFallback').classList.add('is-hidden');
  };

  if (!picture) {
    avatar.removeAttribute('src');
    avatar.alt = '';
    showAvatarFallback(name);
    return;
  }

  showAvatarFallback(name);
  avatar.alt = name ? `Foto de ${name}` : 'Foto de perfil';
  avatar.src = picture;
}

function updateAuthUI() {
  const statusKnown = state.session.integrations !== null;
  const sessionError = Boolean(state.session.sessionError);
  const authenticated = Boolean(state.session.authenticated);
  document.body.classList.toggle('is-authenticated', authenticated);
  document.body.classList.toggle('is-session-pending', !statusKnown && !sessionError);
  if(!authenticated){state.pendingCreated.clear();if(state.reconcileTimer)window.clearTimeout(state.reconcileTimer);}
  const googleConfigured = integrationEnabled('google');
  const geminiConfigured = integrationEnabled('gemini');
  const aiAvailable = authenticated && geminiConfigured;

  $('authButton').disabled = (!statusKnown && !sessionError) || (statusKnown && !authenticated && !googleConfigured);
  $('authButtonText').textContent = sessionError
    ? 'Reintentar conexión'
    : !statusKnown
      ? 'Verificando…'
    : authenticated
      ? 'Cerrar sesión'
      : googleConfigured
        ? 'Conectar Google'
        : 'Google no configurado';

  $('userChip').classList.toggle('is-hidden', !authenticated);
  const canQuery = authenticated && !state.image && intent($('aiText').value) !== 'create';
  $('analyzeButton').disabled = (!aiAvailable && !canQuery) || $('aiForm').hasAttribute('aria-busy');
  $('recordButton').disabled = !aiAvailable;
  $('refreshEventsButton').disabled = !authenticated || !googleConfigured || state.eventsLoading;
  $('refreshEventsButton').classList.toggle('is-loading', state.eventsLoading);

  let gateTitle = 'Inicia sesión para usar Gemini';
  let gateDescription = 'Conecta Google para analizar tu evento y revisarlo antes de guardar.';
  if (sessionError) {
    gateTitle = 'No se pudo verificar la conexión';
    gateDescription = 'Google está tardando en responder. Pulsa Reintentar conexión para volver a comprobar tu sesión.';
  } else if (!statusKnown) {
    gateTitle = 'Verificando integraciones';
    gateDescription = 'CalendarIA está comprobando la disponibilidad del servidor.';
  } else if (!googleConfigured) {
    gateTitle = 'Google OAuth no está configurado';
    gateDescription = 'La IA y la creación de eventos requieren Google Calendar en este despliegue.';
  } else if (!geminiConfigured) {
    gateTitle = 'Gemini no está configurado';
    gateDescription = 'La creación manual y Google Calendar siguen disponibles, pero el análisis con IA está temporalmente deshabilitado.';
  }

  // The guest welcome already explains how to connect. Keep errors and voice guidance explicit.
  const guestWelcome = !authenticated && googleConfigured && geminiConfigured && !sessionError;
  $('guestStart').hidden = !guestWelcome;
  setAuthGate('authGateAi', gateTitle, gateDescription, aiAvailable || guestWelcome);
  setAuthGate(
    'authGateAudio',
    gateTitle.replace('usar Gemini', 'analizar voz'),
    guestWelcome ? 'Al terminar de grabar, Gemini analiza el audio. Tú revisas y confirmas el evento.' : gateDescription,
    aiAvailable,
  );

  if (authenticated) {
    const name = state.session.user?.name || state.session.user?.email || '';
    $('userName').textContent = name;
    updateAvatar();
  } else {
    $('userName').textContent = '';
    $('userAvatar').removeAttribute('src');
    $('userAvatar').alt = '';
    $('userAvatar').classList.add('is-hidden');
    $('userAvatarFallback').textContent = '';
    $('userAvatarFallback').classList.add('is-hidden');
  }
}

function setActiveTab(tab) {
  state.activeTab = tab;
  const map = { manual: 'panelManual', ai: 'panelAi', audio: 'panelAudio' };
  Object.entries(map).forEach(([key, panelId]) => {
    $(panelId).classList.toggle('is-hidden', key !== tab);
  });
  $('reviewPanel').classList.add('is-hidden');
  document.querySelector('.composer-card > .panel-wrap')?.scrollTo({ top: 0, behavior: 'instant' });
}

function agendaItems() {
  return [...state.calendarEvents]
    .filter((event) => event?.id)
    .sort((a, b) => googleEventTimestamp(a) - googleEventTimestamp(b));
}

function googleReminderText(event) {
  if (Array.isArray(event.reminders) && event.reminders.length) {
    return `Aviso: ${event.reminders.map(reminderLabel).join(', ')}`;
  }
  return event.useDefaultReminders ? 'Avisos de Google' : 'Sin aviso';
}

function renderEvents() {
  const items = agendaItems();
  window.dispatchEvent(new CustomEvent('calendaria:agenda-data',{detail:{
    events:items, user:state.session.user, authenticated:state.session.authenticated,
    loading:state.eventsLoading, ready:state.calendarEventsLoaded, error:Boolean(state.eventsError)
  }}));
  const list = $('eventsList');
  list.replaceChildren();
  $('eventCount').textContent = String(items.length);
  const empty = $('emptyState');
  empty.classList.toggle('is-hidden', items.length > 0 || state.eventsLoading);
  const emptyTitle = empty.querySelector('h3');
  const emptyCopy = empty.querySelector('p');
  if (state.eventsError) {
    emptyTitle.textContent = 'No se pudo sincronizar la agenda';
    emptyCopy.textContent = state.eventsError + ' Pulsa actualizar para reintentar.';
  } else if (state.session.integrations === null && !state.session.sessionError) {
    emptyTitle.textContent = 'Verificando tu sesión';
    emptyCopy.textContent = 'Estamos comprobando la conexión con Google Calendar.';
  } else if (state.session.sessionError) {
    emptyTitle.textContent = 'No se pudo verificar la conexión';
    emptyCopy.textContent = 'Pulsa Reintentar conexión para consultar tu agenda.';
  } else if (!state.session.authenticated) {
    emptyTitle.textContent = 'Conecta Google Calendar';
    emptyCopy.textContent = 'Inicia sesión para consultar y administrar tus próximos eventos.';
  } else {
    emptyTitle.textContent = 'Tu agenda está libre';
    emptyCopy.textContent = 'Tus próximos eventos de Google Calendar aparecerán aquí.';
  }
  const providerLabel = document.querySelector('.events-heading .eyebrow');
  if (providerLabel) providerLabel.textContent = state.eventsError ? 'Google Calendar · Sin sincronizar' : '';

  appendAgendaCards(list, items);
}

function appendAgendaCards(list, items) {
  for (const event of items) {
    const fragment = $('eventTemplate').content.cloneNode(true);
    const card = fragment.querySelector('.event-card');
    card.dataset.eventId = event.id;
    const accentColor = GOOGLE_EVENT_COLORS[String(event.colorId || '')];
    if (accentColor) fragment.querySelector('.event-accent').style.background = accentColor;
    fragment.querySelector('.event-title').textContent = event.title;
    fragment.querySelector('.event-date').textContent = formatGoogleEventDate(event);
    fragment.querySelector('.sync-badge').textContent = 'Google';
    fragment.querySelector('.event-category').textContent = event.recurring
      ? recurrenceLabel(event.recurrence)
      : 'Calendario';
    fragment.querySelector('.event-reminders').textContent = googleReminderText(event);

    const openLink = fragment.querySelector('.open-event');
    if (event.htmlLink) {
      openLink.href = event.htmlLink;
      openLink.classList.remove('is-hidden');
    }

    const edit = fragment.querySelector('.edit-event');
    edit.hidden = event.creatorSelf !== true || event.organizerSelf !== true;
    edit.addEventListener('click', () => openEventEditor(event.id, edit));
    const remove=fragment.querySelector('.delete-event');
    remove.hidden=event.creatorSelf!==true || event.organizerSelf!==true;
    remove.addEventListener('click', () => handleDeleteEvent(event));
    list.appendChild(fragment);
  }
}

function eventIdentity(event) {
  return event?.deleteId || event?.id || '';
}

function mergeCalendarEvent(event) {
  if (!event?.id) return;
  const identity = eventIdentity(event);
  state.calendarEvents = state.calendarEvents.filter((candidate) => {
    if (candidate.id === event.id) return false;
    if (identity && eventIdentity(candidate) === identity) return false;
    const sameTitle = normalizeComparableText(candidate.title) === normalizeComparableText(event.title);
    return !(sameTitle && googleEventTimestamp(candidate) === googleEventTimestamp(event));
  });
  state.calendarEvents.push(event);
  state.calendarEventsLoaded = true;
  renderEvents();
}

async function refreshGoogleEvents({ silent = false } = {}) {
  if (!state.session.authenticated || !integrationEnabled('google')) {
    state.calendarEvents = [];
    state.calendarEventsLoaded = false;
    state.eventsError = '';
    renderEvents();
    return;
  }

  const generation=++state.refreshGeneration;
  state.eventsError = '';
  state.eventsLoading = true;
  updateAuthUI();
  renderEvents();

  try {
    const result = await listGoogleEvents();
    if (generation!==state.refreshGeneration || !state.session.authenticated) return;
    const remote=Array.isArray(result?.events) ? result.events : [];
    for (const [id,pending] of state.pendingCreated) {
      if(remote.some(event=>eventIdentity(event)===id))state.pendingCreated.delete(id);
      else if(Date.now()<pending.until)remote.push(pending.event);
      else state.pendingCreated.delete(id);
    }
    state.calendarEvents = remote;
    state.calendarEventsLoaded = true;
    state.eventsError = '';
    renderEvents();
    if (!silent) showToast('Google Calendar actualizado', 'success');
  } catch (error) {
    if (generation!==state.refreshGeneration) return;
    if (error?.code === 'GOOGLE_AUTH_EXPIRED' || error?.code === 'AUTH_REQUIRED') {
      state.session = { authenticated: false, integrations: state.session.integrations };
      window.dispatchEvent(new CustomEvent('calendaria:session-updated', { detail: state.session }));
      state.calendarEvents = [];
      state.calendarEventsLoaded = false;
      state.eventsError = '';
      // The global session-expired handler already displays the reconnection message.
    } else {
      state.eventsError = errorMessage(error);
      if (!silent) showToast(state.eventsError, 'error');
    }
  } finally {
    if(generation===state.refreshGeneration){state.eventsLoading = false;updateAuthUI();renderEvents();}
  }
}

function scheduleCalendarReconciliation(reset = true) {
  if(reset)state.reconcileAttempt=0;
  if(state.reconcileTimer)window.clearTimeout(state.reconcileTimer);
  const delays=[1000,3000,8000];
  if(!state.pendingCreated.size || state.reconcileAttempt>=delays.length)return;
  state.reconcileTimer=window.setTimeout(async()=>{
    state.reconcileTimer=null;
    state.reconcileAttempt++;
    await refreshGoogleEvents({silent:true});
    if(state.pendingCreated.size)scheduleCalendarReconciliation(false);
  },delays[state.reconcileAttempt]);
}
function trackCreated(event){
  if(!event?.id)return;
  state.pendingCreated.set(eventIdentity(event),{event,until:Date.now()+120000});
  mergeCalendarEvent(event);
  scheduleCalendarReconciliation();
}

async function saveEvent(event) {
  if (!state.session.authenticated || !integrationEnabled('google')) {
    throw new Error('Conecta Google para guardar eventos en tu calendario');
  }

  const result = await createGoogleEvent(event);

  showToast(
    result?.duplicate
      ? 'Ese evento ya existía en Google Calendar; no se creó una copia.'
      : 'Evento guardado en Google Calendar',
    'success',
  );
  return result;
}

function confirmDelete(message) {
  return new Promise(resolve=>{
    const dialog=document.createElement('dialog');
    dialog.className='nav-overlay';
    dialog.setAttribute('aria-label','Eliminar evento');
    dialog.innerHTML='<form method="dialog" class="nav-modal"><h2>Eliminar evento</h2><p></p><div class="nav-modal-actions"><button class="nav-action" value="cancel">Cancelar</button><button class="nav-action nav-action-danger" value="delete">Eliminar</button></div></form>';
    dialog.querySelector('p').textContent=message;
    dialog.addEventListener('close',()=>{const accepted=dialog.returnValue==='delete';dialog.remove();resolve(accepted);},{once:true});
    document.body.append(dialog);dialog.showModal();dialog.querySelector('button').focus();
  });
}
async function handleDeleteEvent(event) {
  const targetId = event.deleteId || event.id;
  const subject = event.recurring ? 'la serie recurrente' : 'el evento';
  const confirmed = await confirmDelete(`¿Eliminar ${subject} “${event.title}” de Google Calendar?`);
  if (!confirmed) return;

  try {
    await deleteGoogleEvent(targetId);
    window.dispatchEvent(new Event('calendaria:calendar-changed'));
    state.pendingCreated.delete(targetId);
    state.calendarEvents = state.calendarEvents.filter((candidate) => eventIdentity(candidate) !== targetId);
    renderEvents();
    showToast(event.recurring ? 'Serie recurrente eliminada de Google Calendar' : 'Evento eliminado de Google Calendar', 'success');
    scheduleCalendarReconciliation();
  } catch (error) {
    showToast(errorMessage(error), 'error');
  }
}

function eventFromManualForm() {
  const form = new FormData($('manualForm'));
  return {
    title: String(form.get('title') || '').trim(),
    date: String(form.get('date') || ''),
    time: String(form.get('time') || ''),
    category: String(form.get('category') || ''),
    reminders: selectedReminders('manual'),
    ...manualEventOptions(),
  };
}

function eventFromReviewForm() {
  return {
    title: $('reviewTitleInput').value.trim(),
    date: $('reviewDateInput').value,
    time: $('reviewTimeInput').value,
    category: $('reviewCategoryInput').value,
    reminders: selectedReminders('review'),
    ...reviewAdvancedOptions(),
  };
}

function showFieldError(control, message) {
  if (!control) return;
  const id = control.id + '-error';
  let error = document.getElementById(id);
  if (!error) {
    error = document.createElement('p');
    error.id = id;
    error.className = 'field-validation-error';
    error.setAttribute('role','alert');
    control.insertAdjacentElement('afterend',error);
  }
  error.textContent=message;
  control.setAttribute('aria-invalid','true');
  const described=new Set((control.getAttribute('aria-describedby')||'').split(/\s+/).filter(Boolean));
  described.add(id);control.setAttribute('aria-describedby',[...described].join(' '));
  control.focus();
  const clear=()=>{
    error.remove();control.removeAttribute('aria-invalid');
    const remaining=(control.getAttribute('aria-describedby')||'').split(/\s+/).filter(value=>value&&value!==id);
    if(remaining.length)control.setAttribute('aria-describedby',remaining.join(' '));else control.removeAttribute('aria-describedby');
    control.removeEventListener('input',clear);control.removeEventListener('change',clear);
  };
  control.addEventListener('input',clear);control.addEventListener('change',clear);
}
function validateClientEvent(event) {
  const reviewing=!$('reviewPanel').classList.contains('is-hidden');
  const fail=(message,manualId,reviewId)=>{
    const control=$(reviewing?reviewId:manualId);
    showFieldError(control,message);throw new Error(message);
  };
  if (!event.title || event.title.length > 120) fail('Escribe un título válido','manualTitle','reviewTitleInput');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(event.date)) fail('Selecciona una fecha válida','manualDate','reviewDateInput');
  if (!event.allDay && !/^([01]\d|2[0-3]):[0-5]\d$/.test(event.time)) fail('Selecciona una hora válida','manualTime','reviewTimeInput');
  const categories = document.querySelectorAll('#categoryOptions [data-event-type-choice="true"] input[name="category"]');
  if (![...categories].some(input => input.value === event.category)) {
    const control=reviewing?$('reviewCategoryInput'):[...categories][0];
    showFieldError(control,'Selecciona una categoría válida');throw new Error('Selecciona una categoría válida');
  }
  return event;
}

function showReview(event) {
  state.pendingEvent = { ...event };
  $('reviewTitleInput').value = event.title || '';
  $('reviewDateInput').value = event.date || '';
  $('reviewTimeInput').value = event.time || '';
  const categorySelect=$('reviewCategoryInput');
  const available=[...categorySelect.options].filter(option=>option.value&&!option.disabled);
  categorySelect.value=available.some(option=>option.value===event.category)?event.category:available.find(option=>option.value==='otro')?.value||available[0]?.value||'';
  setSelectedReminders('review', Array.isArray(event.reminders) ? event.reminders : []);
  mountAdvancedReview($('reviewAdvancedOptions'), state.pendingEvent, $('reviewTimeInput'));
  $('panelManual').classList.add('is-hidden');
  $('panelAi').classList.add('is-hidden');
  $('panelAudio').classList.add('is-hidden');
  $('reviewPanel').classList.remove('is-hidden');
  document.querySelector('.composer-card > .panel-wrap')?.scrollTo({ top: 0, behavior: 'instant' });
  $('reviewTitle').focus?.({ preventScroll: true });
}

function focusReviewControl(targetId) {
  const control = $(targetId);
  if (!control) return;
  control.focus();
  if (typeof control.showPicker === 'function') {
    try { control.showPicker(); } catch { /* El navegador puede exigir interacción específica. */ }
  } else if (typeof control.select === 'function' && control.type === 'text') {
    control.select();
  }
}

let imageVersion = 0;
function clearImage() {
  imageVersion++;
  usePreparedImage(null);
  $('aiForm').removeAttribute('data-optimizing');
  if (state.image?.previewUrl) URL.revokeObjectURL(state.image.previewUrl);
  state.image = null;
  $('imageInput').value = '';
  $('imagePreview').classList.add('is-hidden');
  $('imagePreview').removeAttribute('src');
  $('removeImageButton').classList.add('is-hidden');
  $('dropTitle').textContent = 'Suelta una captura aquí';
  $('dropDescription').textContent = 'JPG, PNG o WebP · máximo 4 MB';
}

async function processImage(file) {
  if (!file || $('aiForm').hasAttribute('aria-busy')) return;
  clearImage();
  const version = imageVersion;
  $('aiForm').setAttribute('data-optimizing', '');
  try {
    $('dropTitle').textContent = 'Optimizando imagen…';
    const image = await readImage(file);
    if (version !== imageVersion) {
      URL.revokeObjectURL(image.previewUrl);
      return;
    }
    state.image = image;
    usePreparedImage(image);
    $('aiForm').removeAttribute('data-optimizing');
    $('imagePreview').src = state.image.previewUrl;
    $('imagePreview').classList.remove('is-hidden');
    $('removeImageButton').classList.remove('is-hidden');
    $('dropTitle').textContent = 'Imagen lista para analizar';
    $('dropDescription').textContent = state.image.description || file.name;
  } catch (error) {
    if (version !== imageVersion) return;
    clearImage();
    showToast(errorMessage(error), 'error');
  }
}

async function runAnalysis(input, button = null) {
  if (!integrationEnabled('gemini')) {
    showToast('Gemini no está configurado en el servidor', 'error');
    return;
  }
  if (!state.session.authenticated) {
    showToast('Inicia sesión con Google para usar Gemini', 'error');
    return;
  }

  if (button) button.setAttribute('aria-busy', 'true');
  if (button) setButtonBusy(button, true, 'Analizando…');
  try {
    const result = await analyzeEvent(input);
    showReview(input.text ? assistant.apply(result.event,input.text) : result.event);
  } catch (error) {
    showToast(errorMessage(error), 'error');
  } finally {
    if (button) button.removeAttribute('aria-busy');
    if (button) setButtonBusy(button, false, '');
  }
}

function resetVoiceUI() {
  state.audioCapture = null;
  state.audioProcessing = false;
  $('voiceBack').disabled = false;
  $('recordButton').classList.remove('is-recording');
  $('recordButton').setAttribute('aria-label', 'Comenzar grabación');
  $('voiceWave').classList.remove('is-active');
  $('voiceTitle').textContent = 'Cuéntame qué necesitas agendar';
  $('voiceDescription').textContent = 'Menciona el evento, la fecha y la hora. Pulsa el botón para empezar.';
}

async function beginRecording() {
  if (!integrationEnabled('gemini')) {
    showToast('Gemini no está configurado en el servidor', 'error');
    return;
  }
  if (!state.session.authenticated) {
    showToast('Inicia sesión con Google para analizar voz', 'error');
    return;
  }

  if ($('voiceBack').disabled) return;
  $('voiceBack').disabled = true;
  const recording = new AbortController();
  let cancelled = false;
  function cancel() {
    if (state.audioProcessing) return;
    cancelled = true;
    recording.abort();
    state.audioCapture?.stop();
  }
  const onHide = () => { if (document.hidden) cancel(); };
  const watch = new MutationObserver(() => {
    if ($('mobileComposer').hidden || state.activeTab !== 'audio' || document.body.classList.contains('is-categories-view')) cancel();
  });
  watch.observe($('mobileComposer'), { attributes: true, attributeFilter: ['hidden'] });
  watch.observe(document.body, { attributes: true, attributeFilter: ['class'] });
  watch.observe($('panelAudio'), { attributes: true, attributeFilter: ['class'] });
  document.addEventListener('visibilitychange', onHide);
  window.addEventListener('pagehide', cancel);
  function cleanup() {
    watch.disconnect();
    document.removeEventListener('visibilitychange', onHide);
    window.removeEventListener('pagehide', cancel);
    resetVoiceUI();
    if (cancelled) showToast('Se canceló la grabación al salir. No se envió el audio.');
  }
  try {
    state.audioCapture = await startAudioCapture(recording.signal);
    $('recordButton').classList.add('is-recording');
    $('recordButton').setAttribute('aria-label', 'Detener grabación');
    $('voiceWave').classList.add('is-active');
    $('voiceTitle').textContent = 'Te estoy escuchando';
    $('voiceDescription').textContent = 'Pulsa de nuevo para terminar. La grabación se detiene automáticamente al minuto.';

    const capture = state.audioCapture;
    capture.result
      .then(async (audio) => {
        if (cancelled || state.audioProcessing) return;
        state.audioProcessing = true;
        $('voiceTitle').textContent = 'Interpretando tu evento…';
        $('voiceDescription').textContent = 'Gemini está extrayendo fecha, hora y categoría.';
        $('voiceWave').classList.remove('is-active');
        await runAnalysis({ audio });
      })
      .catch((error) => { if (!cancelled) showToast(errorMessage(error), 'error'); })
      .finally(cleanup);
    if (cancelled || document.hidden) cancel();
  } catch (error) {
    cleanup();
    if (cancelled) return;
    showToast(['NotAllowedError','PermissionDeniedError','SecurityError'].includes(error?.name) ? 'Permite el micrófono en los ajustes del navegador y vuelve a intentarlo.' : errorMessage(error), 'error');
  }
}

function bindComposer() {
  const targets = { manual: 'manualTitle', audio: 'recordButton', ai: 'aiText' };
  document.querySelectorAll('[data-tab]').forEach(button => {
    button.addEventListener('click', () => {
      const tab = button.dataset.tab;
      setActiveTab(tab);
      $(targets[tab]).focus({ preventScroll: true });
    });
  });
  document.querySelectorAll('[data-example]').forEach(button => {
    button.addEventListener('click', () => {
      const input = $('aiText');
      input.value = button.textContent.trim();
      input.dispatchEvent(new Event('input'));
      input.focus();
    });
  });
}

let assistant;
function bindEvents() {
  window.addEventListener('calendaria:event-edited', () => {
    void refreshGoogleEvents({ silent: true });
    showToast('Evento actualizado en Google Calendar', 'success');
  });
  bindManualEventOptions({ selectedReminders, setSelectedReminders });
  $('connectAccount').addEventListener('click', () => {
    if (!state.session.authenticated) $('authButton').click();
  });
  $('authButton').addEventListener('click', async () => {
    if (state.session.sessionError) {
      $('authButton').disabled = true;
      try {
        state.session = await loadSession();
        window.dispatchEvent(new CustomEvent('calendaria:session-updated', { detail: state.session }));
        if (state.session.authenticated) await refreshGoogleEvents({ silent: true });
        else showToast('Conexión restablecida. Puedes conectar tu cuenta de Google.', 'success');
      } catch (error) {
        state.session.sessionError = true;
        showToast(errorMessage(error), 'error');
      } finally {
        updateAuthUI();
      }
      return;
    }
    if (!state.session.authenticated) {
      if (!integrationEnabled('google')) {
        showToast('Google OAuth no está configurado en el servidor', 'error');
        return;
      }
      startGoogleAuth();
      return;
    }

    try {
      $('authButton').disabled = true;
      await logout();
      // Discard the account's in-memory drafts, reviews and attachments together.
      document.documentElement.setAttribute('data-app-loading', '');
      window.addEventListener('pageshow', event => {
        if (event.persisted) window.location.reload();
      }, { once: true });
      window.location.replace('/?logout=1');
    } catch (error) {
      updateAuthUI();
      showToast(errorMessage(error), 'error');
    }
  });

  $('refreshEventsButton').addEventListener('click', () => refreshGoogleEvents());

  $('manualForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = $('manualSubmitButton');
    if (button.disabled) return;
    setButtonBusy(button, true, 'Guardando…');
    try {
      const manualEvent = validateClientEvent(eventFromManualForm());
      await saveEvent(manualEvent);
      $('manualTitle').value = '';
      resetManualEventOptions();
    } catch (error) {
      showToast(errorMessage(error), 'error');
    } finally {
      setButtonBusy(button, false, '');
    }
  });

  $('aiText').addEventListener('input', () => {
    $('aiCharacterCount').textContent = `${$('aiText').value.length}/3000`;
  });

  $('imageInput').addEventListener('change', (event) => processImage(event.target.files?.[0]));
  $('removeImageButton').addEventListener('click', clearImage);

  for (const eventName of ['dragenter', 'dragover']) {
    $('dropZone').addEventListener(eventName, (event) => {
      event.preventDefault();
      $('dropZone').classList.add('is-dragging');
    });
  }
  for (const eventName of ['dragleave', 'drop']) {
    $('dropZone').addEventListener(eventName, (event) => {
      event.preventDefault();
      $('dropZone').classList.remove('is-dragging');
    });
  }
  $('dropZone').addEventListener('drop', (event) => processImage(event.dataTransfer?.files?.[0]));

  const form = $('aiForm');
  $('aiText').addEventListener('paste', event => {
    const file = Array.from(event.clipboardData?.files || []).find(item => item.type.startsWith('image/'));
    if (file && state.session.authenticated) {
      event.preventDefault();
      void processImage(file);
    }
  });
  $('aiText').addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.isComposing && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      if (!$('analyzeButton').disabled) form.requestSubmit();
    }
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (form.hasAttribute('aria-busy') || $('analyzeButton').disabled) return;
    if (form.hasAttribute('data-optimizing')) {
      showToast('Espera a que termine de prepararse la imagen.');
      return;
    }
    const text = $('aiText').value.trim();
    if (!text && !state.image) {
      showToast('Escribe un evento o agrega una imagen', 'error');
      return;
    }
    form.setAttribute('aria-busy', 'true');
    try {
      if (!state.image && await assistant.answer(text)) return;
      await runAnalysis({
        text,
        image: state.image ? { mimeType: state.image.mimeType, data: state.image.data } : undefined,
      }, $('analyzeButton'));
    } finally {
      form.removeAttribute('aria-busy');
      updateAuthUI();
    }
  });

  $('recordButton').addEventListener('click', () => {
    if (state.audioCapture) state.audioCapture.stop();
    else beginRecording();
  });

  document.querySelectorAll('[data-review-target]').forEach((button) => {
    button.addEventListener('click', () => focusReviewControl(button.dataset.reviewTarget));
  });

  $('cancelReviewButton').addEventListener('click', () => {
    state.pendingEvent = null;
    setActiveTab(state.activeTab);
  });

  $('confirmReviewButton').addEventListener('click', async () => {
    if (!state.pendingEvent) return;
    const button = $('confirmReviewButton');
    if (button.disabled) return;
    setButtonBusy(button, true, 'Guardando…');
    try {
      const reviewed = validateClientEvent(eventFromReviewForm());
      await saveEvent(reviewed);
      state.pendingEvent = null;
      $('aiText').value = '';
      $('aiText').dispatchEvent(new Event('input'));
      clearImage();
      setActiveTab(state.activeTab);
    } catch (error) {
      showToast(errorMessage(error), 'error');
    } finally {
      setButtonBusy(button, false, '');
    }
  });
}

async function initialize() {
  purgeLegacyLocalEvents();
  clearDefaultSelections();
  $('manualDate').value = localDateValue();
  bindComposer();
  registerAgendaCards(appendAgendaCards);
  initHome();
  initExperience(setActiveTab);
  assistant = initAssistant(() => state.session, agendaItems);
  window.addEventListener('calendaria:preferences', renderEvents);
  bindEvents();
  window.addEventListener('calendaria:event-created',event=>{if(state.session.authenticated)trackCreated(event.detail);});
  window.addEventListener('calendaria:session-expired', () => {
    state.session = { authenticated: false, integrations: state.session.integrations };
    window.dispatchEvent(new CustomEvent('calendaria:session-updated', { detail: state.session }));
    state.calendarEvents = [];
    state.calendarEventsLoaded = false;
    updateAuthUI();
    renderEvents();
    showToast('Tu sesión de Google expiró. Vuelve a conectarte.', 'error');
  });
  renderEvents();
  updateAuthUI();
  // Local UI is initialized independently of Google, Redis and Supabase.
  document.documentElement.dataset.appInitialized = 'true';

  try {
    state.session = await loadSession();
    window.dispatchEvent(new CustomEvent('calendaria:session-updated', { detail: state.session }));
    if (state.session.authExpired) showToast('Tu sesión de Google expiró. Vuelve a conectarte.', 'error');
  } catch (error) {
    state.session = { authenticated: false, integrations: null, sessionError: true };
    showToast(errorMessage(error), 'error');
  }
  updateAuthUI();

  if (state.session.authenticated && integrationEnabled('google')) {
    await refreshGoogleEvents({ silent: true });
  }

  const params = new URLSearchParams(window.location.search);
  const authResult = params.get('auth');
  if (params.get('logout') === '1' && !state.session.authenticated && !state.session.sessionError) {
    window.history.replaceState(null, '', window.location.pathname);
    showToast('Sesión de Google cerrada', 'success');
  } else if (authResult) {
    window.history.replaceState(null, '', window.location.pathname);
    showToast(
      authResult === 'success' ? 'Google conectado correctamente' : 'No se pudo conectar Google',
      authResult === 'success' ? 'success' : 'error',
    );
  }
}

void initialize().catch(error => console.error('app_initialization_failed', error));