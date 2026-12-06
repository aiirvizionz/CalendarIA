import { listCalendarDestinations, checkCalendarSync } from './api.js';
let session, timer, busy=false, generation=0;
const $=id=>document.getElementById(id);
async function destinations(current){
  const token=++generation;
  const field=$('calendarDestinationField'),select=$('calendarDestination');
  if(!field||!select)return;
  field.hidden=true;select.replaceChildren(new Option('Calendario principal','primary'));
  if(!current?.authenticated||!current.features?.calendarDestinations)return;
  field.hidden=false;
  $('calendarDestinationStatus').textContent='Cargando calendarios…';
  try{
    const data=await listCalendarDestinations();
    if(token!==generation)return;
    for(const c of data.calendars||[])if(c.id!=='primary')select.append(new Option(c.name,c.id));
    $('calendarDestinationStatus').textContent='La agenda muestra tu calendario principal; los nuevos eventos se guardarán en el destino elegido.';
  }catch(error){if(token===generation)$('calendarDestinationStatus').textContent=error.message;}
}
async function poll(){
  if(busy||document.hidden||!session?.authenticated||!session.features?.incrementalSync)return;
  const token=generation;busy=true;
  try{const result=await checkCalendarSync();if(token===generation&&result.changed){$('refreshEventsButton')?.click();window.dispatchEvent(new CustomEvent('calendaria:calendar-changed'));}}catch{/* Manual refresh remains available. */}finally{busy=false;}
}
window.addEventListener('calendaria:session-updated',e=>{
  session=e.detail;void destinations(session);window.clearInterval(timer);
  if(session?.authenticated&&session.features?.incrementalSync){timer=window.setInterval(poll,90000);void poll();}
});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)void poll();});
