import { prefs } from './preferences.js';
import { interpret, fold, dayKey, offset, intent } from './interpret.mjs';
import { openSheet } from './experience.js';
import { openEventEditor } from './event-editor.js';
import { freeSlots } from './availability.js';
import { agendaForDay } from './events-view-ui.js';

const $=id=>document.getElementById(id);
const shortDate=key=>new Date(key+'T12:00').toLocaleDateString('es-MX',{weekday:'short',day:'numeric',month:'short'});
const clock=value=>value.toLocaleTimeString('es-MX',{hour:'2-digit',minute:'2-digit',hour12:prefs.hour12});
const formatTime=value=>clock(new Date('2000-01-01T'+value));
const categories=()=>Array.from($('categoryOptions').querySelectorAll('input'),el=>[el.value,el.parentElement.textContent.trim()]);
const categoryName=key=>categories().find(([id])=>id===key)?.[1];
const label={date:'Fecha',time:'Hora',category:'Categoría',reminders:'Aviso'};
function button(parent,text,action){
  const btn=document.createElement('button');
  btn.type='button';
  btn.textContent=text;
  btn.onclick=action;
  parent.append(btn);
  return btn;
}
function pick(field,value,save){
  openSheet(label[field],dialog=>{
    if(field==='category'){
      for(const [key,name] of categories())button(dialog,name,()=>{save(key);dialog.close();});
      return;
    }
    const input=document.createElement('input');
    input.setAttribute('aria-label',label[field]);
    if(field==='reminders'){
      input.type='number';input.min=0;input.max=40320;input.value=value?.[0]??15;
      dialog.append('Minutos antes del evento');
    }else{
      input.type=field;
      input.value=value||(field==='date'?dayKey(new Date()):'10:00');
    }
    input.required=true;
    dialog.append(input);
    button(dialog,'Aplicar',()=>{
      if(!input.reportValidity())return;
      save(field==='reminders'?[Number(input.value)]:input.value);
      dialog.close();
    }).className='sheet-primary';
  });
}

function installExamples(ask) {
  const examples = document.querySelector('.composer-examples');
  const manual = $('tabManual');
  const tools = document.createElement('div');
  tools.className = 'composer-shortcuts';
  manual.before(tools);
  tools.append(manual);
  // Use the existing example handlers so they fill the draft without submitting it.
  const samples = [...examples.querySelectorAll('[data-example]')];
  const prompts = ['¿Qué tengo mañana?', 'Busca una hora libre esta semana'];
  examples.hidden = true;
  const trigger = button(tools,'Ejemplos', () => {
    openSheet('Ejemplos', dialog => {
      for (const sample of samples) {
        button(dialog, sample.textContent.trim(), () => {
          dialog.close();
          sample.click();
        });
      }
      for (const prompt of prompts) {
        button(dialog, prompt, () => {
          dialog.close();
          ask(prompt);
        });
      }
    });
  });
  trigger.className = 'example-trigger';
  trigger.setAttribute('aria-haspopup','dialog');
  const icon = examples.querySelector('svg');
  if (icon) trigger.prepend(icon.cloneNode(true));
}

export function initAssistant(getSession,upcoming) {
  const input=$('aiText');
  const chips=document.createElement('div');
  chips.id='liveFields';
  input.after(chips);
  const result=document.createElement('section');
  result.id='agendaAnswer';
  result.tabIndex=-1;
  result.setAttribute('aria-live','polite');
  $('panelAi').querySelector('.composer-box').after(result);
  installExamples(ask);
  const overrides={};
  let version=0;
  function ask(text){
    reset();input.value=text;input.dispatchEvent(new Event('input'));
    void answer(text);
    result.focus({preventScroll:true});
  }
  function update(){
    const text=input.value.trim();
    chips.replaceChildren();
    $('aiCharacterCount').hidden=input.value.length<input.maxLength-300;
    const session=getSession();
    if(!$('analyzeButton').hasAttribute('aria-busy') && !session.integrations?.gemini){
      $('analyzeButton').disabled=!(session.authenticated && intent(text)!=='create');
    }
    if(!text || intent(text)!=='create')return;
    const fields=interpret(text);
    const named=categories().find(([,name])=>{
      const word=fold(name);
      return word.length>2 && (fold(text).includes(word)||word==='examenes'&&/\bexamen\b/.test(fold(text)));
    });
    if(named)fields.category=named[0];
    Object.assign(fields,overrides);
    function edit(key){
      pick(key,fields[key],value=>{
        overrides[key]=value;
        update();
        chips.querySelector('[data-field="'+key+'"]')?.focus({preventScroll:true});
      });
    }
    const missing=[];
    for(const key of Object.keys(label)){
      const value=fields[key];
      if(!value){
        if(key!=='category' || categories().length)missing.push(key);
        continue;
      }
      const name=key==='date'?shortDate(value):key==='time'?formatTime(value):key==='category'?categoryName(value):value[0]+' min antes';
      const btn=button(chips,name||label[key],()=>edit(key));
      btn.dataset.field=key;
      btn.classList.add('recognized');
      btn.setAttribute('aria-haspopup','dialog');
      btn.setAttribute('aria-label',label[key]+' · '+btn.textContent);
      if(key==='category'&&!categories().length)btn.disabled=true;
    }
    if(missing.length){
      const more=button(chips, missing.length===1?'+ '+label[missing[0]]:'+ Detalles',()=>{
        if(missing.length===1)return edit(missing[0]);
        openSheet('Añadir detalles',dialog=>{
          for(const key of missing)button(dialog,label[key],()=>{
            dialog.close();
            edit(key);
          });
        });
      });
      more.setAttribute('aria-haspopup','dialog');
    }
  }
  function reset(){
    version++;
    result.replaceChildren();
    for(const key of Object.keys(overrides))delete overrides[key];
    update();
  }
  input.addEventListener('input',()=>{
    if(!input.value.trim() || intent(input.value)!=='create')reset();
    else {version++;result.replaceChildren();update();}
  });
  // The edit affordances use the same native bottom sheet as the live fields.
  for(const [key,id] of [['date','reviewDateInput'],['time','reviewTimeInput'],['category','reviewCategoryInput']]){
    document.querySelector('[data-review-target="'+id+'"]').addEventListener('click',e=>{
      if(!matchMedia('(max-width: 767px)').matches || $(id).disabled)return;
      e.stopImmediatePropagation();
      pick(key,$(id).value,value=>{
        $(id).value=value;
        $(id).dispatchEvent(new Event('change',{bubbles:true}));
      });
    },true);
  }
  new MutationObserver(update).observe($('categoryOptions'),{childList:true});
  window.addEventListener('calendaria:preferences',update);
  window.addEventListener('calendaria:session-updated',reset);
  window.addEventListener('calendaria:event-edited',reset);
  window.addEventListener('calendaria:event-created',()=>{result.replaceChildren();version++;});
  function say(text){
    result.replaceChildren();
    const title=document.createElement('strong');
    title.textContent=text;
    result.append(title);
  }
  async function answer(text){
    const kind=intent(text);
    if(kind==='create')return false;
    const session=getSession();
    if(!session.authenticated){say('Conecta Google para consultar tu agenda.');return true;}
    const ticket=++version;
    const stale=()=>ticket!==version||session!==getSession();
    const query=fold(text);
    const data=interpret(text);
    const now=new Date();
    const week=/semana/.test(query);
    const base=week?offset(now,-((now.getDay()-prefs.weekStart+7)%7)+(/proxima|siguiente/.test(query)?7:0)):now;
    const dates=data.date?[new Date(data.date+'T12:00')]:week?Array.from({length:7},(_,i)=>offset(base,i)):[now];
    say('Consultando tu calendario…');
    try {
      if(kind==='free'){
        const duration=query.match(/(\d+)\s*(horas?|minutos?|min)\b/);
        const minutes=duration?Number(duration[1])*(duration[2][0]==='h'?60:1):60;
        if(minutes<1||minutes>1440){say('Elige una duración de 1 a 1440 minutos.');return true;}
        const options=[];
        for(const day of dates){
          if(dayKey(day)<dayKey(now))continue;
          const slots=await freeSlots(dayKey(day),minutes);
          if(stale())return true;
          const office=slots.filter(time=>time>='08:00'&&time<='20:00');
          const choices=office.length?office:slots;
          for(const time of choices.filter((_,i)=>i%Math.max(1,Math.ceil(choices.length/3))===0).slice(0,week?1:3)){
            options.push({date:dayKey(day),time});
          }
          if(options.length>=4)break;
        }
        say(options.length?'Espacios libres de '+minutes+' min · Toca para preparar un evento':'No encontré espacios de esa duración en el periodo consultado.');
        for(const slot of options)button(result,shortDate(slot.date)+' · '+formatTime(slot.time),()=>{
          window.dispatchEvent(new CustomEvent('calendaria:create-date',{detail:slot.date}));
          if($('panelManual').classList.contains('is-hidden'))return;
          $('manualAllDay').checked=false;
          $('manualAllDay').dispatchEvent(new Event('change'));
          $('manualTime').value=slot.time;
          $('manualDuration').value=minutes;
        });
        return true;
      }
      const change=kind==='move'||kind==='remove';
      const future=change||(!data.date&&!week&&/proxim|cuando|examen|reunion|cita|a que hora/.test(query));
      let rows=future?upcoming():(await Promise.all(dates.map(d=>agendaForDay(d)))).flat();
      if(stale())return true;
      rows=[...new Map(rows.map(event=>[event.id,event])).values()];
      const term=query.match(/examen|reunion|tarea|proyecto|cita/);
      if(term)rows=rows.filter(e=>fold([e.title,e.category,categoryName(e.category)].join(' ')).includes(term[0]));
      const period=future?'Próximos eventos':dates.length>1?shortDate(dayKey(dates[0]))+' – '+shortDate(dayKey(dates[6])):shortDate(dayKey(dates[0]));
      say(rows.length?(kind==='remove'?'Selecciona qué evento quieres eliminar y confirma la eliminación':change?'Selecciona el evento y confirma los cambios en el editor':period):'Sin coincidencias · '+period);
      for(const event of rows.slice(0,25)){
        const d=new Date(event.startDateTime||event.startDate+'T12:00');
        const btn=button(result,shortDate(dayKey(d))+' · '+(event.startDateTime?clock(d):'Todo el día')+' · '+event.title,()=>{
          if(kind==='remove'){
            window.dispatchEvent(new CustomEvent('calendaria:open-agenda',{detail:'list'}));
            const card=Array.from($('eventsList').children).find(el=>el.dataset.eventId===event.id);
            card?.querySelector('.delete-event:not([hidden])')?.click();
          }else openEventEditor(event.id,btn,kind==='move'?data:null);
        });
        btn.disabled=!event.creatorSelf||!event.organizerSelf;
      }
      if(rows.length>25)result.append('Se muestran los primeros 25 resultados.');
    } catch(error){ if(!stale())say(error.message||'No se pudo consultar la agenda.'); }
    return true;
  }
  return {answer,apply(event,text){
    if(text!==input.value.trim())return event;
    const adjusted={...event,...overrides};
    if(overrides.time)adjusted.allDay=false;
    return adjusted;
  }};
}
