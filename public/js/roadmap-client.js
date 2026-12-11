import { checkCalendarSync } from './api.js';
let session, timer, busy=false, generation=0;
const $=id=>document.getElementById(id);
async function poll(){
  if(busy||document.hidden||!session?.authenticated||!session.features?.incrementalSync)return;
  const token=generation;busy=true;
  try{const result=await checkCalendarSync();if(token===generation&&result.changed){$('refreshEventsButton')?.click();window.dispatchEvent(new CustomEvent('calendaria:calendar-changed'));}}catch{/* Manual refresh remains available. */}finally{busy=false;}
}
window.addEventListener('calendaria:session-updated',e=>{
  session=e.detail;generation++;window.clearInterval(timer);
  if(session?.authenticated&&session.features?.incrementalSync){timer=window.setInterval(poll,90000);void poll();}
});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)void poll();});
