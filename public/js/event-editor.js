import { getGoogleEvent, updateGoogleEvent, listEventTypes } from './api.js';

let dialog;
let active = null;
let generation = 0;
const $ = (id) => dialog.querySelector('#' + id);
const pad = (n) => String(n).padStart(2,'0');
function shiftDate(date, days) {
  const d = new Date(date + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.getUTCFullYear() + '-' + pad(d.getUTCMonth()+1) + '-' + pad(d.getUTCDate());
}
function status(message) { $('editStatus').textContent = message; }
function close() { if (!active?.saving) dialog.close(); }
function syncReminderVisibility() {
  const visible = $('editReminderMode').value === 'custom';
  $('editCustomReminders').hidden = !visible;
  $('editCustomReminders').querySelectorAll('input, select').forEach(control => { control.disabled = !visible; });
}

function init() {
  if (dialog) return;
  dialog = document.createElement('dialog');
  dialog.className = 'nav-overlay event-edit-dialog';
  dialog.setAttribute('aria-labelledby','editHeading');
  dialog.innerHTML = '<form class="nav-modal" id="editForm">' +
    '<header class="nav-modal-top"><div><p class="nav-modal-eyebrow">Google Calendar</p><h2 id="editHeading">Editar evento</h2></div><button type="button" class="nav-close" id="editClose" aria-label="Cerrar"><svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></button></header>' +
    '<p class="nav-modal-description" id="editScope"></p><p id="editStatus" role="status" aria-live="polite"></p>' +
    '<fieldset id="editFields" disabled><div class="edit-field"><label for="editTitle">Título</label><input id="editTitle" required maxlength="120"></div>' +
    '<div class="edit-grid"><div class="edit-field"><label for="editStart">Inicio</label><input id="editStart" required></div><div class="edit-field"><label for="editEnd" id="editEndLabel">Fin</label><input id="editEnd" required></div></div>' +
    '<p class="edit-help" id="editZone"></p><div class="edit-field"><label for="editCategory">Categoría y color</label><select id="editCategory"><option value="">Conservar categoría y color actuales</option></select></div>' +
    '<div class="edit-field"><label for="editLocation">Ubicación</label><input id="editLocation" maxlength="300"></div><div class="edit-field"><label for="editDescription">Descripción</label><textarea id="editDescription" maxlength="2000" rows="3"></textarea><small class="edit-help">Si la modificas, se guardará como texto simple.</small></div>' +
    '<div class="edit-field"><label for="editReminderMode">Avisos</label><select id="editReminderMode"><option value="keep">Conservar avisos actuales</option><option value="default">Usar avisos de Google</option><option value="custom">Personalizados</option></select><p class="edit-help" id="editReminderSummary"></p></div>' +
    '<div id="editCustomReminders" hidden><div id="editReminderRows"></div><button type="button" class="nav-action" id="editAddReminder">+ Añadir aviso</button><p class="edit-help">Hasta 5 avisos, de 0 a 40320 minutos antes.</p></div></fieldset>' +
    '<div class="nav-modal-actions"><button type="button" class="nav-action" id="editCancel">Cancelar</button><button type="submit" class="nav-action nav-action-primary" id="editSave" disabled>Guardar cambios</button></div></form>';
  document.body.appendChild(dialog);
  $('editClose').addEventListener('click',close);
  $('editCancel').addEventListener('click',close);
  dialog.addEventListener('cancel',e=>{if(active?.saving)e.preventDefault();});
  dialog.addEventListener('close',()=>{const trigger=active?.trigger; active=null; generation++; if(trigger?.isConnected)trigger.focus();});
  $('editReminderMode').addEventListener('change',syncReminderVisibility);
  $('editAddReminder').addEventListener('click',()=>addReminder({method:'popup',minutes:10}));
  $('editForm').addEventListener('submit',save);
  window.addEventListener('calendaria:session-expired',()=>{if(dialog.open)dialog.close();});
  window.addEventListener('calendaria:session-updated',e=>{if(!e.detail?.authenticated && dialog.open)dialog.close();});
}
function addReminder(value) {
  const rows=$('editReminderRows');
  if(rows.children.length>=5)return;
  const row=document.createElement('div'); row.className='edit-reminder-row';
  row.innerHTML='<select aria-label="Tipo de aviso"><option value="popup">Notificación</option><option value="email">Correo</option></select><input aria-label="Minutos antes" type="number" min="0" max="40320" step="1" required><button type="button" class="nav-action" aria-label="Quitar aviso">Quitar</button>';
  row.querySelector('select').value=value.method;
  row.querySelector('input').value=String(value.minutes);
  row.querySelector('button').addEventListener('click',()=>{row.remove();$('editAddReminder').disabled=false;});
  rows.appendChild(row);
  syncReminderVisibility();
  $('editAddReminder').disabled=rows.children.length>=5;
}
function populate(event) {
  $('editTitle').value=event.title;
  for(const id of ['editStart','editEnd']) $(id).type=event.allDay?'date':'datetime-local';
  $('editStart').value=event.start;
  $('editEnd').value=event.allDay?shiftDate(event.end,-1):event.end;
  $('editEndLabel').textContent=event.allDay?'Último día (incluido)':'Fin';
  $('editZone').textContent=event.allDay?'Evento de todo el día':'Zona horaria: '+event.timeZone;
  $('editLocation').value=event.location;
  $('editDescription').value=event.description;
  $('editCategory').replaceChildren(new Option('Conservar categoría y color actuales',''));
  $('editCategory').disabled=true;
  $('editReminderMode').value='keep';
  $('editCustomReminders').hidden=true;
  $('editReminderRows').replaceChildren();
  $('editAddReminder').disabled=false;
  for(const reminder of event.reminders.slice(0,5)) addReminder(reminder);
  syncReminderVisibility();
  $('editReminderSummary').textContent=event.useDefaultReminders?'Avisos predeterminados de Google':event.reminders.length?event.reminders.map(r=>(r.method==='email'?'Correo':'Notificación')+' · '+r.minutes+' min antes').join(' · '):'Sin avisos';
  $('editScope').textContent=(event.recurring?'Solo se modificará esta ocurrencia, no toda la serie. ':'Los cambios se guardarán directamente en Google Calendar. ')+(event.hasGuests?'Google puede enviar notificaciones a los invitados.':'');
}
export async function openEventEditor(id,trigger,suggestion=null) {
  if(!id)return;
  init();
  if(dialog.open)return;
  const token=++generation;
  active={trigger,saving:false};
  $('editFields').disabled=true;
  $('editSave').disabled=true;
  $('editForm').reset();
  $('editReminderRows').replaceChildren();
  $('editCustomReminders').hidden=true;
  $('editCategory').replaceChildren(new Option('Conservar categoría y color actuales',''));
  $('editReminderSummary').textContent='';
  $('editZone').textContent='';
  $('editScope').textContent='';
  $('editCancel').disabled=false; $('editClose').disabled=false;
  status('Cargando información del evento…');
  dialog.showModal();
  try {
    const result=await getGoogleEvent(id);
    if(token!==generation)return;
    active.event=result.event;
    populate(result.event);
    if (suggestion) {
      const {start,end,allDay}=result.event;
      const target=(suggestion.date || start.slice(0,10))+(allDay?'':'T'+(suggestion.time||start.slice(11,16)));
      const stamp=v=>Date.parse(v+(allDay?'T00:00Z':'Z'));
      $('editStart').value=target;
      const nextEnd=new Date(stamp(target)+stamp(end)-stamp(start)).toISOString();
      $('editEnd').value=allDay?shiftDate(nextEnd.slice(0,10),-1):nextEnd.slice(0,16);
    }
    $('editFields').disabled=false;
    $('editSave').disabled=false;
    status('');
    $('editTitle').focus();
    // Editing unrelated fields must work even if categories are unavailable.
    try {
      const prefs=await listEventTypes();
      if(token!==generation)return;
      for(const category of prefs.eventTypes || []) $('editCategory').append(new Option(category.name,category.key));
      $('editCategory').disabled=!(prefs.eventTypes || []).length;
    } catch { if(token===generation) $('editCategory').disabled=true; }
  } catch(error) {if(token===generation)status(error.message||'No se pudo abrir el evento');}
}
async function save(event) {
  event.preventDefault();
  if(!active?.event||active.saving)return;
  const original=active.event;
  const payload={etag:original.etag};
  for(const [key,id] of [['title','editTitle'],['location','editLocation'],['description','editDescription'],['start','editStart'],['end','editEnd']]){
    let value=$(id).value;
    if(key==='end'&&original.allDay)value=shiftDate(value,1);
    if(value!==original[key])payload[key]=value;
  }
  if($('editCategory').value)payload.category=$('editCategory').value;
  const mode=$('editReminderMode').value;
  if(mode!=='keep'){
    payload.useDefaultReminders=mode==='default';
    payload.reminders=mode==='custom'?[...$('editReminderRows').children].map(row=>({method:row.querySelector('select').value,minutes:Number(row.querySelector('input').value)})):[];
  }
  if(Object.keys(payload).length===1){dialog.close();return;}
  active.saving=true;
  const token=generation;
  $('editFields').disabled=true; $('editSave').disabled=true; $('editCancel').disabled=true; $('editClose').disabled=true;
  status('Guardando cambios…');
  try {
    if(payload.start || payload.end){
      const {confirmAvailability}=await import('./availability.js');
      const start=payload.start||original.start, end=payload.end||original.end;
      const stamp=v=>Date.parse(v+(original.allDay?'T00:00Z':'Z'));
      const durationMinutes=(stamp(end)-stamp(start))/60000;
      if(!(durationMinutes>0))throw Error('El fin debe ser posterior al inicio.');
      const check={title:payload.title||original.title,date:start.slice(0,10),time:start.slice(11,16),allDay:original.allDay,durationMinutes,timeZone:original.timeZone};
      const approved=await confirmAvailability({...check},original.id);
      if(!approved)throw Error('Ajusta el horario antes de guardar.');
      if(!original.allDay && (approved.time!==check.time || approved.date!==check.date)){
        payload.start=approved.date+'T'+approved.time;
        payload.end=new Date(stamp(payload.start)+durationMinutes*60000).toISOString().slice(0,16);
      }
    }
    if(token!==generation)return;
    await updateGoogleEvent(original.id,payload);
    if(token!==generation)return;
    active.saving=false;
    dialog.close();
    window.dispatchEvent(new CustomEvent('calendaria:event-edited'));
  } catch(error) {
    if(token!==generation)return;
    status(error.message||'No se pudo guardar el evento');
    active.saving=false;
    $('editFields').disabled=false;
    $('editSave').disabled=error.code==='EVENT_CONFLICT';
  } finally {
    $('editCancel').disabled=false; $('editClose').disabled=false;
  }
}
