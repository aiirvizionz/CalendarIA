const readers=new WeakMap();
function field(label,type,value,options={}){
  const wrapper=document.createElement('label');wrapper.className='advanced-review-field';
  const text=document.createElement('span');text.textContent=label;
  const input=document.createElement(type==='textarea'?'textarea':type==='select'?'select':'input');
  if(type!=='textarea'&&type!=='select')input.type=type;
  if(type==='select')for(const [v,name] of options.choices)input.append(new Option(name,v));
  if(options.maxLength)input.maxLength=options.maxLength;
  if(type==='number'){input.min=String(options.min);input.max=String(options.max);input.step='1';}
  if(type==='checkbox')input.checked=Boolean(value);else input.value=String(value??'');
  wrapper.append(text,input);return {wrapper,input};
}
export function mountAdvancedReview(root,event,timeInput,{includeReminders=false,disabled=false}={}){
  root.replaceChildren();
  const details=document.createElement('details');details.className='manual-event-options advanced-review';
  details.open=Boolean(event.allDay||event.recurrence||event.location||event.description||(event.durationMinutes&&event.durationMinutes!==60)||includeReminders&&event.reminders?.length);
  const summary=document.createElement('summary');summary.textContent='Detalles del evento';details.append(summary);
  const body=document.createElement('div');body.className='manual-event-options-body';
  const allDay=field('Todo el día','checkbox',event.allDay);
  const duration=field('Duración (minutos)','number',event.durationMinutes??60,{min:1,max:1440});
  const frequency=field('Repetir','select',event.recurrence?.frequency||'',{choices:[['','No se repite'],['daily','Diariamente'],['weekly','Semanalmente'],['monthly','Mensualmente'],['yearly','Anualmente']]});
  const interval=field('Intervalo','number',event.recurrence?.interval??1,{min:1,max:99});
  const count=field('Ocurrencias (opcional)','number',event.recurrence?.count??'',{min:2,max:365});
  const location=field('Ubicación','text',event.location,{maxLength:300});
  const description=field('Descripción','textarea',event.description,{maxLength:2000});
  const reminders=includeReminders?field('Avisos en minutos, separados por comas','text',(event.reminders||[]).join(', ')):null;
  [allDay,duration,frequency,interval,count,location,description,...(reminders?[reminders]:[])].forEach(x=>{x.input.disabled=disabled;body.append(x.wrapper);});
  details.append(body);root.append(details);
  const update=()=>{
    timeInput.disabled=disabled||allDay.input.checked;
    duration.wrapper.hidden=allDay.input.checked;
    interval.wrapper.hidden=count.wrapper.hidden=!frequency.input.value;
  };
  allDay.input.addEventListener('change',update);frequency.input.addEventListener('change',update);update();
  function read(){
    const number=(input,min,max)=>{const n=Number(input.value);if(!input.value||!Number.isInteger(n)||n<min||n>max)throw Error('Revisa la duración o repetición del evento');return n;};
    let result={allDay:allDay.input.checked,...(allDay.input.checked?{time:''}:{durationMinutes:number(duration.input,1,1440)}),location:location.input.value.trim(),description:description.input.value.trim(),
      recurrence:frequency.input.value?{frequency:frequency.input.value,interval:number(interval.input,1,99),...(count.input.value?{count:number(count.input,2,365)}:{})}:null};
    if(reminders){
      const raw=reminders.input.value.trim();
      const values=raw?raw.split(',').map(v=>{if(!/^\d+$/.test(v.trim()))throw Error('Revisa los minutos de aviso');return Number(v);}):[];
      if(values.length>5||values.some(v=>v>40320))throw Error('Configura hasta cinco avisos de 0 a 40320 minutos');
      result.reminders=[...new Set(values)];
    }
    return result;
  }
  readers.set(root,read);
  body.addEventListener('input',()=>{try{const {time,...options}=read();Object.assign(event,options);}catch{}});
  body.addEventListener('change',()=>{try{const {time,...options}=read();Object.assign(event,options);}catch{}});
  return read;
}
export function reviewAdvancedOptions(){return readers.get(document.getElementById('reviewAdvancedOptions'))?.()||{};}
