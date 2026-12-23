import { activatePanel } from './mobile-home.js';
import { showAgenda } from './events-view-ui.js';
import { showToast } from './ui-feedback.js';

const $ = id => document.getElementById(id);
const paths = {
  home:'M3 10 12 3l9 7v10h-6v-7H9v7H3Z',
  agenda:'M4 5h16v16H4ZM8 3v4m8-4v4M4 10h16m-12 4h1m5 0h1m-7 3h1',
  create:'M12 4v16M4 12h16',
  summary:'M5 20v-7m7 7V4m7 16V9',
  menu:'M4 6h16M4 12h16M4 18h16',
};
export function openSheet(title, build) {
  const dialog=document.createElement('dialog');
  dialog.className='cal-sheet';
  dialog.setAttribute('aria-label',title);
  const header=document.createElement('header');
  const heading=document.createElement('h2');
  heading.textContent=title;
  const close=document.createElement('button');
  close.type='button';
  close.setAttribute('aria-label','Cerrar');
  close.textContent='×';
  close.onclick=()=>dialog.close();
  header.append(heading,close);
  dialog.append(header);
  build(dialog);
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  dialog.addEventListener('click',event=>{
    if (event.target !== dialog) return;
    const box = dialog.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX > box.right ||
        event.clientY < box.top || event.clientY > box.bottom) dialog.close();
  });
  let start;
  header.ontouchstart=e=>{start=e.touches[0].clientY;};
  header.ontouchend=e=>{if(e.changedTouches[0].clientY-start>65)dialog.close();};
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}

export function initExperience(setActiveTab) {
  // A small-screen picker mirrors the existing form, so cancel never mutates the draft.
  for(const group of document.querySelectorAll('[data-reminder-group]')){
    const label=group.parentElement.querySelector('legend');
    const choose=document.createElement('button');
    choose.className='reminder-sheet-toggle';
    choose.type='button';
    choose.textContent='Elegir avisos';
    choose.onclick=()=>openSheet('Recordatorios',dialog=>{
      const controls=Array.from(group.querySelectorAll('input'));
      const choices=controls.map(control=>{
        const row=document.createElement('label');
        const copy=document.createElement('input');
        copy.type='checkbox';
        copy.checked=control.checked;
        row.append(copy,control.closest('label').textContent.trim());
        dialog.append(row);
        return copy;
      });
      const apply=document.createElement('button');
      apply.textContent='Aplicar';
      apply.className='sheet-primary';
      apply.onclick=()=>{
        if(choices.filter(input=>input.checked).length>5){
          apply.textContent='Elige hasta cinco avisos';
          return;
        }
        controls.forEach((control,index)=>{
          control.checked=choices[index].checked;
          control.dispatchEvent(new Event('change',{bubbles:true}));
        });
        dialog.close();
      };
      dialog.append(apply);
    });
    label.append(choose);
  }
  const nav=document.createElement('nav');
  nav.className='cal-dock';
  nav.id='mainDock';
  nav.setAttribute('aria-label','Navegación principal');
  for(const [key,label] of Object.entries({home:'Inicio',agenda:'Agenda',create:'Crear',summary:'Resumen',menu:'Menú'})){
    const btn=document.createElement('button');
    btn.type='button';
    btn.dataset.dock=key;
    if (key==='menu') {
      btn.id='menuTrigger';
      btn.setAttribute('aria-controls','appMenu');
      btn.setAttribute('aria-expanded','false');
    } else if (key!=='create') {
      btn.setAttribute('aria-controls',key==='home'?'mobileComposer':'mobileEvents');
    }
    if (key==='menu'||key==='create') btn.setAttribute('aria-haspopup','dialog');
    btn.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+paths[key]+'"/></svg>';
    btn.append(label);
    nav.append(btn);
  }
  document.body.append(nav);
  window.dispatchEvent(new Event("calendaria:dock-ready"));
  activatePanel('create');
  let agendaMode='week';
  let lastAgenda='week';
  function sync(){
    const key=document.body.classList.contains('is-categories-view')?'menu':
      document.body.dataset.pane==='events'?(agendaMode==='summary'?'summary':'agenda'):'home';
    for(const btn of nav.children){
      if(btn.dataset.dock===key)btn.setAttribute('aria-current','page');
      else btn.removeAttribute('aria-current');
    }

  }
  new MutationObserver(sync).observe(document.body,{attributes:true,attributeFilter:['class','data-pane']});
  sync();
  function pane(key){
    window.dispatchEvent(new Event('calendaria:workspace'));
    activatePanel(key);
    sync();
    window.scrollTo({top:0,behavior:'instant'});
  }
  function recording() {
    if (!$('voiceBack').disabled) return false;
    showToast('Termina la grabación antes de cambiar de sección.');
    $('recordButton').focus();
    return true;
  }
  function agenda(mode){
    if (recording()) return;
    pane('events');
    showAgenda(mode);
  }
  function compose(action,date){
    pane('create');
    if(!$('reviewPanel').classList.contains('is-hidden') || $('multiReviewPanel')?.matches(':not(.is-hidden)')){
      showToast('Termina la revisión actual antes de crear otro evento.');
      return;
    }
    if($('voiceBack').disabled){showToast('Termina la grabación antes de cambiar de modo.');return;}
    setActiveTab(action==='image'?'ai':action);
    if(date)$('manualDate').value=date;
    if(action==='image')$('imageInput').click();
    else $(action==='manual'?'manualTitle':action==='audio'?'recordButton':'aiText').focus();
  }
  window.addEventListener('calendaria:agenda-mode',e=>{
    agendaMode=e.detail;
    if(agendaMode!=='summary') lastAgenda=agendaMode;
    sync();
  });
  window.addEventListener('calendaria:open-agenda',e=>agenda(e.detail));
  window.addEventListener('calendaria:create-date',e=>compose('manual',e.detail));
  window.addEventListener('calendaria:compose',e=>compose(e.detail));
  document.querySelector('.site-header .brand').addEventListener('click',event=>{
    if(event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
    event.preventDefault();
    nav.querySelector('[data-dock="home"]').click();
  });
  nav.addEventListener('click',event=>{
    if (recording()) event.stopImmediatePropagation();
  },true);
  nav.onclick=e=>{
    const key=e.target.closest('button')?.dataset.dock;
    if(key==='home'){
      pane('create');
      if(!$('panelManual').classList.contains('is-hidden')||!$('panelAudio').classList.contains('is-hidden'))setActiveTab('ai');
      $('mobileComposer').querySelector('.panel-wrap').scrollTop=0;
    }
    if(key==='agenda'||key==='summary')agenda(key==='agenda'?lastAgenda:'summary');
    if(key==='create')openSheet('Crear evento',sheet=>{
      for(const [mode,label] of Object.entries({ai:'Escribir con IA',image:'Adjuntar imagen',audio:'Dictar por voz',manual:'Crear manualmente'})){
        const item=document.createElement('button');
        item.textContent=label;
        item.onclick=()=>{sheet.close();compose(mode);};
        sheet.append(item);
      }
    });
  };
}
