
/* CalendarIA application navigation. No third-party UI dependencies. */
const NAV_THEME_KEY = 'calendaria:theme';
const NAV_REMINDER_KEY = 'calendaria:default-reminders';
const NAV_ALLOWED_REMINDERS = [10, 60, 360, 1440, 10080];
const NAV_REMINDER_LABELS = {10:'10 minutos',60:'1 hora',360:'6 horas',1440:'1 día',10080:'1 semana'};
const NAV_ICONS = {
  categories: '<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',
  moon: '<path d="M20.9 13.2A9 9 0 0 1 10.8 3.1a9 9 0 1 0 10.1 10.1Z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/>' ,
  settings: '<path d="M10 3h4l.6 2.4 2 .9 2.2-.9 2 3.4-1.7 1.8v2.8l1.7 1.8-2 3.4-2.2-.9-2 .9L14 21h-4l-.6-2.4-2-.9-2.2.9-2-3.4 1.7-1.8v-2.8L3.2 8.8l2-3.4 2.2.9 2-.9L10 3z"/><circle cx="12" cy="12" r="3"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 2.4-3 4M12 17h.01"/>',
  logout: '<path d="M10 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5M9 12h12m-5-5 5 5-5 5"/>',
  login: '<path d="M14 4h5a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-5M3 12h12m-5-5 5 5-5 5"/>',
};
const navState = { session: {authenticated:false,integrations:null}, view:'home', theme:'dark', media: null, returnFocus:null };
function navSvg(name) {
  return '<svg width="23" height="23" viewBox="0 0 24 24" aria-hidden="true">' + (NAV_ICONS[name] || '') + '</svg>';
}
function safeLocalGet(key) { try { return window.localStorage.getItem(key); } catch { return null; } }
function safeLocalSet(key, value) { try { window.localStorage.setItem(key,value); } catch { /* Preferences remain usable for this tab. */ } }
function notify(message, kind) {
  const region=document.getElementById('toastRegion');
  if(!region)return;
  const item=document.createElement('div');
  item.className='toast' + (kind==='error'?' is-error':kind==='success'?' is-success':'');
  item.textContent=message;
  region.append(item);
  window.setTimeout(()=>item.remove(),5200);
}
function effectiveDarkTheme() {
  return navState.theme==='oled' || navState.theme==='dark' || (navState.theme==='system' && Boolean(navState.media?.matches));
}
function updateThemeButton(isDark) {
  const button=document.querySelector('#appMenu [data-nav="theme"]');
  if(!button)return;
  const target=isDark?'Claro':'Oscuro';
  const label='Cambiar a tema '+target.toLowerCase();
  button.setAttribute('aria-label',label);
  button.title=label;
  button.innerHTML=navSvg(isDark?'sun':'moon')+'<span class="nav-caption" aria-hidden="true">'+label+'</span>';
}
function applyTheme() {
  const isDark=effectiveDarkTheme();
  document.documentElement.dataset.calendarTheme=isDark?'dark':'light';
  document.documentElement.style.colorScheme=isDark?'dark':'light';
  document.documentElement.dataset.oled=String(navState.theme==='oled');
  updateThemeButton(isDark);
}
function toggleTheme() {
  navState.theme=effectiveDarkTheme()?'light':'dark';
  safeLocalSet(NAV_THEME_KEY,navState.theme);
  applyTheme();
}
try {
  const savedTheme=safeLocalGet(NAV_THEME_KEY);
  navState.theme=['light','dark','system','oled'].includes(savedTheme)?savedTheme:'dark';
  navState.media=window.matchMedia('(prefers-color-scheme: dark)');
  navState.media.addEventListener('change',()=>{if(navState.theme==='system')applyTheme();});
} catch { navState.theme='dark'; }
applyTheme();
function navButton(action,label) {
  return '<button type="button" class="nav-item" data-nav="' + action + '" title="' + label + '" aria-label="' + label + '">' + navSvg(action) + '<span class="nav-caption" aria-hidden="true">' + label + '</span></button>';
}
function modalHeader(eyebrow,title) {
  return '<div class="nav-modal-top"><div><p class="nav-modal-eyebrow">' + eyebrow + '</p><h2 id="navModalTitle">' + title + '</h2></div><button class="nav-close" type="button" data-nav-close aria-label="Cerrar"><svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></button></div>';
}
function setModal(content) {
  const panel=document.getElementById('navModalContent');
  if(panel)panel.innerHTML='<div class="nav-modal">' + content + '</div>';
}
function openModal(type) {
  const dialog=document.getElementById('navOverlay');
  if(!dialog)return;
  navState.returnFocus=document.getElementById('menuTrigger');
  if(type==='settings'){
    const reminders=readReminderDefaults();
    setModal(modalHeader('Personaliza tu experiencia','Configuración')+
      '<div class="nav-settings-group"><h3>Conexión de Google</h3><p id="navSettingsAccount"></p><span id="navSettingsBadge" class="nav-badge">● Conectado</span></div>'+
      '<div class="nav-settings-group"><h3>Avisos predeterminados</h3><p>Estos intervalos se seleccionarán al abrir el formulario manual. Puedes cambiarlos al crear cada evento.</p>'+
      '<div class="nav-notifications">'+NAV_ALLOWED_REMINDERS.map(n=>'<label><input type="checkbox" data-nav-reminder value="'+n+'" '+(reminders.includes(n)?'checked':'')+'>'+NAV_REMINDER_LABELS[n]+'</label>').join('')+'</div></div>'+
      '<div class="nav-settings-group"><h3>Privacidad y control</h3><p>Tus eventos se guardan en Google Calendar después de que confirmas su creación. Cerrar sesión conserva el permiso de Google para no pedirlo otra vez; Desconectar Google revoca el acceso y elimina las categorías guardadas.</p>'+
      '<a href="/privacy.html" class="nav-action nav-action-link">Política de privacidad ↗</a></div>'+
      '<div class="nav-modal-actions"><button type="button" class="nav-action nav-action-primary" data-nav-save>Guardar preferencias</button>'+
      (navState.session.authenticated?'<button type="button" class="nav-action nav-action-danger" data-nav-disconnect>Desconectar Google</button>':'<button type="button" class="nav-action" data-nav-connect>Conectar Google</button>')+'</div>');
    window.dispatchEvent(new CustomEvent('calendaria:settings-open',{detail:navState.theme}));
    document.getElementById('navSettingsAccount').textContent=navState.session.authenticated?(navState.session.user?.email||'Cuenta conectada'):'No hay una sesión activa. Conecta Google para sincronizar.';
    if(!navState.session.authenticated){const badge=document.getElementById('navSettingsBadge');badge.textContent='○ Desconectado';badge.style.background='transparent';badge.style.color='inherit';badge.style.border='1px solid var(--nav-dialog-border)';}
  }else if(type==='help'){
    setModal(modalHeader('Guía rápida','Centro de ayuda')+
      '<p class="nav-modal-description">Aquí tienes las funciones principales para organizar tu agenda en unos pocos pasos.</p>'+
      '<div class="nav-help-list">'+
      '<details><summary>Consultar la agenda y encontrar horarios</summary><p>Escribe “¿Qué tengo mañana?”, “Busca 90 minutos libres esta semana” o “Mueve mi reunión al viernes”. Elige un resultado y revisa los cambios antes de guardar. El asistente reconoce frases habituales en español.</p></details>'+
      '<details><summary>Gestos de agenda</summary><p>Desliza la semana para cambiar de fecha. Toca dos veces un día para crear un evento. Desliza una cita hacia la derecha para editar o a la izquierda para eliminar. También puedes tocar el evento para ver las acciones. Desliza hacia abajo desde el inicio de la lista para actualizar.</p></details>'+
      '<details open><summary>1. Crear con texto o imagen</summary><p>Escribe «Cena mañana a las ocho de la noche» o pega una captura. Pulsa Preparar o usa Ctrl o ⌘ y Enter. Revisa la fecha, la hora y los avisos antes de confirmar. También puedes preguntar «¿Qué tengo mañana?».</p><button type="button" class="nav-action" data-nav-help-tab="ai">Abrir texto o imagen</button></details>'+
      '<details><summary>2. Crear con la voz</summary><p>Pulsa el micrófono y menciona el evento, fecha y hora. Si sales de la aplicación mientras grabas, se descarta el audio. Termina la grabación y revisa los datos que propone la IA.</p><button type="button" class="nav-action" data-nav-help-tab="audio">Abrir voz</button></details>'+
      '<details><summary>3. Agregar un evento manualmente</summary><p>Escribe el título, selecciona fecha y hora, elige una categoría y configura los avisos. Pulsa Guardar evento para enviarlo a Google Calendar.</p><button type="button" class="nav-action" data-nav-help-tab="manual">Abrir formulario manual</button></details>'+
      '<details><summary>4. Consultar y actualizar tu agenda</summary><p>Pulsa Agenda en la barra inferior. El selector permite alternar entre semana, cronología, lista y mes. Pulsa Resumen para ver tu actividad semanal.</p></details>'+
      '<details><summary>5. Organizar con categorías</summary><p>Pulsa Menú en la barra inferior y elige Categorías para cambiar nombres y colores. Guarda los cambios para aplicarlos a nuevos eventos.</p><button type="button" class="nav-action" data-nav-open-categories>Ir a Categorías</button></details>'+
      '<details><summary>6. Solucionar una sesión caducada</summary><p>Si Google revoca la autorización, CalendarIA cerrará la conexión caducada. Vuelve a conectar Google desde el botón de inicio de sesión.</p></details>'+
      '</div>');
  }
  if(!dialog.open)dialog.showModal();
  document.getElementById('navOverlay').querySelector('.nav-close')?.focus();
}
function closeModal() {
  const dialog = document.getElementById('navOverlay');
  if (dialog?.open) dialog.close();
}
function closeMenu() {
  const menu = document.getElementById('appMenu');
  if (menu.open) menu.close();
}
function goView(view, syncHistory = true) {
  navState.view=view;
  document.body.classList.toggle('is-categories-view',view==='categories');
  if(syncHistory){
    const path=view==='categories'?'/categorias':'/';
    if(window.location.pathname!==path)window.history.pushState({calendariaView:view},'',path+window.location.search);
  }
  closeMenu();
  window.scrollTo({top:0,behavior:'auto'});
}
function readReminderDefaults(){
  const saved=safeLocalGet(NAV_REMINDER_KEY);
  if(saved===null)return [10];
  try { const parsed=JSON.parse(saved);return Array.isArray(parsed)?parsed.map(Number).filter(n=>NAV_ALLOWED_REMINDERS.includes(n)): [10];}
  catch{return [10];}
}
function applyReminderDefaults(){
  const saved=new Set(readReminderDefaults());
  document.querySelectorAll('[data-reminder-group="manual"] input[type="checkbox"]').forEach(input=>{
    if(!input.closest('[data-dynamic-reminder]'))input.checked=saved.has(Number(input.value));
  });
}
async function disconnectGoogle(){
  if(!window.confirm('¿Desconectar Google de CalendarIA? Esto elimina tus categorías personalizadas de CalendarIA y revoca el acceso de Google. Tus eventos de Google Calendar no se borran.'))return;
  const csrf=navState.session.csrfToken;
  if(!csrf){notify('Recarga la página para comprobar tu sesión antes de desconectar.', 'error');return;}
  try{
    const response=await fetch('/api/auth/google/disconnect',{method:'POST',credentials:'same-origin',headers:{'X-CSRF-Token':csrf,'X-Time-Zone':Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC'}});
    if(!response.ok)throw new Error('No fue posible desconectar Google. Intenta de nuevo.');
    closeModal();window.location.assign('/?disconnected=1');
  }catch(err){notify(err.message,'error');}
}
function navigate(action) {
  if (action==='theme') { toggleTheme(); return; }
  closeMenu();
  if (action==='categories') {
    goView('categories');
    const back = document.getElementById('eventCategoriesBackButton');
    const target = back?.getClientRects().length ? back : document.getElementById('eventCategoriesTitle');
    target?.focus({preventScroll:true});
  } else if (action==='logout') {
    document.getElementById('authButton').click();
  } else if (action==='settings' || action==='help') {
    openModal(action);
  }
}

function updateSession(session) {
  navState.session = session || {authenticated:false,integrations:null};
  const {authenticated,user} = navState.session;
  const email = document.getElementById('menuEmail');
  if (email) email.textContent = authenticated && user?.name ? user.email || '' : '';
  const button = document.querySelector('#appMenu [data-nav="logout"]');
  if (button) {
    const label = authenticated ? 'Cerrar sesión' : 'Conectar Google';
    button.setAttribute('aria-label',label);
    button.title = label;
    button.innerHTML = navSvg(authenticated ? 'logout' : 'login') + '<span>' + label + '</span>';
    button.classList.toggle('sign-out', Boolean(authenticated));
  }
}

function onHistoryChange() {
  closeModal();
  if (window.location.pathname === '/categorias' && document.getElementById('voiceBack')?.disabled) {
    // Keep Stop reachable when the browser navigates inside the app during dictation.
    window.history.replaceState({calendariaView:'home'}, '', '/' + window.location.search);
    document.getElementById('recordButton')?.focus();
    notify('Termina la grabación antes de cambiar de sección.');
    return;
  }
  goView(window.location.pathname==='/categorias'?'categories':'home',false);
}

function initNavigation(){
  const menu = document.getElementById('appMenu');
  const trigger = document.getElementById('menuTrigger');
  document.getElementById('menuActions').innerHTML =
    navButton('categories','Categorías') + navButton('settings','Configuración') +
    navButton('theme','Tema') + navButton('help','Centro de ayuda') +
    navButton('logout','Cerrar sesión');
  updateThemeButton(effectiveDarkTheme());
  trigger.addEventListener('click', () => {
    if (menu.open) return closeMenu();
    menu.querySelector('details').open = false;
    menu.showModal();
    menu.scrollTop = 0;
    trigger.setAttribute('aria-expanded','true');
    menu.querySelector('[data-menu-close]').focus({preventScroll:true});
  });
  menu.addEventListener('close', () => {
    trigger.setAttribute('aria-expanded','false');
    if (document.activeElement === document.body) trigger.focus({preventScroll:true});
  });
  menu.addEventListener('click', event => {
    if (event.target === menu) {
      const box = menu.getBoundingClientRect();
      if (event.clientX < box.left || event.clientX > box.right ||
          event.clientY < box.top || event.clientY > box.bottom) closeMenu();
      return;
    }
    if (event.target.closest('[data-menu-close]')) return closeMenu();
    const item = event.target.closest('[data-nav]');
    if (item) navigate(item.dataset.nav);
  });
  let startY;
  const handle = menu.querySelector('.menu-header');
  handle.addEventListener('touchstart', e => { startY = e.touches[0].clientY; }, {passive:true});
  handle.addEventListener('touchend', e => {
    if (e.changedTouches[0].clientY - startY > 60) closeMenu();
  }, {passive:true});
  window.addEventListener('calendaria:workspace', () => {
    if (navState.view === 'categories') goView('home');
  });
  const dialog=document.getElementById('navOverlay');
  dialog.addEventListener('close',()=>{
    if (document.activeElement === document.body) navState.returnFocus?.focus({preventScroll:true});
    navState.returnFocus=null;
  });
  dialog.addEventListener('click',(event)=>{
    if(event.target===dialog){closeModal();return;}
    const btn=event.target.closest('button');if(!btn)return;
    if(btn.hasAttribute('data-nav-close')){closeModal();return;}
    if(btn.hasAttribute('data-nav-connect')){closeModal();document.getElementById('authButton')?.click();return;}
    if(btn.hasAttribute('data-nav-save')){
      const theme=dialog.querySelector('.appearance [name=theme]')?.value;
      if(theme){navState.theme=theme;safeLocalSet(NAV_THEME_KEY,theme);applyTheme();}
      window.dispatchEvent(new Event('calendaria:settings-save'));
      const values=[...dialog.querySelectorAll('[data-nav-reminder]:checked')].map(input=>Number(input.value));
      safeLocalSet(NAV_REMINDER_KEY,JSON.stringify(values));applyReminderDefaults();closeModal();notify('Preferencias guardadas','success');return;
    }
    if(btn.hasAttribute('data-nav-disconnect')){disconnectGoogle();return;}
    if(btn.hasAttribute('data-nav-open-categories')){closeModal();navigate('categories');return;}
    const tab=btn.getAttribute('data-nav-help-tab');
    if(tab){closeModal();window.dispatchEvent(new CustomEvent('calendaria:compose',{detail:tab}));}
  });
  window.addEventListener('popstate', onHistoryChange);
  updateSession(navState.session);
  applyReminderDefaults();
  goView(window.location.pathname==='/categorias'?'categories':'home',false);
}
window.addEventListener('calendaria:session-updated',event=>{
  updateSession(event.detail);
});
window.addEventListener('calendaria:session-expired',()=>{
  updateSession({authenticated:false,integrations:navState.session.integrations});
});
window.addEventListener('calendaria:dock-ready', initNavigation, {once:true});
