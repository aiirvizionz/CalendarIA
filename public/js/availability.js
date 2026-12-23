import { request } from './http-client.js';

async function availability(params, timeZone) {
  const headers = timeZone ? { 'X-Time-Zone': timeZone } : {};
  const result = await request('/api/calendar/availability?' + new URLSearchParams(params), { headers });
  if (typeof result?.conflict !== 'boolean' || !Array.isArray(result.slots)) {
    throw new Error('No se pudo comprobar la disponibilidad.');
  }
  return result;
}

export async function freeSlots(date, minutes = 60) {
  return (await availability({ date, minutes })).slots;
}

function suggestions(slots, time) {
  const minutes = hour => Number(hour.slice(0, 2)) * 60 + Number(hour.slice(3));
  const target = minutes(time);
  const ranked = slots.slice().sort((a, b) => Math.abs(minutes(a) - target) - Math.abs(minutes(b) - target));
  const daytime = ranked.filter(hour => hour >= '08:00' && hour <= '20:00');
  return (daytime.length ? daytime : ranked).slice(0, 3).sort();
}

function askBeforeSaving(event, result) {
  const dialog = document.createElement('dialog');
  dialog.className = 'nav-overlay availability-dialog';
  dialog.setAttribute('aria-label', 'Disponibilidad del calendario');
  dialog.innerHTML = `<div class="nav-modal">
    <p class="nav-modal-eyebrow">Calendario principal</p>
    <h2></h2>
    <p class="nav-modal-description"></p>
    <div class="availability-slots" role="group" aria-label="Horarios sugeridos"></div>
    <div class="nav-modal-actions availability-actions">
      <button type="button" class="nav-action" autofocus>Volver</button>
      <button type="button" class="nav-action nav-action-primary"></button>
    </div>
  </div>`;
  dialog.querySelector('h2').textContent = result ? 'Hay un conflicto de horario' : 'Disponibilidad sin verificar';
  const day = new Date(event.date + 'T12:00:00').toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric' });
  const when = day + (event.allDay ? ' · Todo el día' : ' · ' + event.time);
  const description = result
    ? 'Ya tienes otro compromiso en ese horario.'
    : 'No pudimos consultar Google Calendar. Puedes volver a intentarlo o guardar sin comprobar conflictos.';
  const slots = result && !event.allDay ? suggestions(result.slots, event.time) : [];
  dialog.querySelector('.nav-modal-description').textContent = [
    event.title || 'Evento', when + (event.timeZone ? ' · ' + event.timeZone : ''), description,
    event.recurrence ? 'Solo se comprueba la primera fecha de la serie.' : '',
    slots.length ? 'Elige otra hora para conservar la duración.' : '',
  ].filter(Boolean).join('\n');
  const [cancel, save] = dialog.querySelectorAll('button');
  const originalLabel = result ? 'Guardar de todas formas' : 'Guardar sin verificar';
  save.textContent = originalLabel;
  let selected = '';
  const options = dialog.querySelector('.availability-slots');
  for (const time of slots) {
    const option = document.createElement('button');
    option.type = 'button';
    option.className = 'nav-action';
    option.textContent = time;
    option.setAttribute('aria-pressed', 'false');
    option.onclick = () => {
      selected = selected === time ? '' : time;
      for (const button of options.children) button.setAttribute('aria-pressed', String(button.textContent === selected));
      save.textContent = selected ? 'Guardar a las ' + selected : originalLabel;
    };
    options.append(option);
  }
  return new Promise(resolve => {
    cancel.onclick = () => dialog.close();
    save.onclick = () => dialog.close('save');
    const expired = () => dialog.close();
    window.addEventListener('calendaria:session-expired', expired);
    dialog.addEventListener('close', () => {
      window.removeEventListener('calendaria:session-expired', expired);
      dialog.remove();
      resolve(dialog.returnValue === 'save' ? (selected ? { ...event, time: selected } : event) : null);
    }, { once: true });
    document.body.append(dialog);
    dialog.showModal();
  });
}

export async function confirmAvailability(event, excludeId = '') {
  if (event.durationMinutes > 31 * 1440) return askBeforeSaving(event, null);
  let result;
  try {
    result = await availability({
      date: event.date,
      time: event.allDay ? '' : event.time,
      minutes: event.durationMinutes ?? 60,
      allDay: event.allDay === true,
      excludeId,
    }, event.timeZone);
  } catch (error) {
    if (error.status && error.status < 500 && error.status !== 429) throw error;
    return askBeforeSaving(event, null);
  }
  return result.conflict ? askBeforeSaving(event, result) : event;
}
