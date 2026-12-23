const key = 'calendaria:appearance-v1';
const accents = { tinta:'#191a1d', bosque:'#19614f', azul:'#2353a1', ciruela:'#754185', terracota:'#9b452e' };
export const prefs = { density:'normal', hour12:true, weekStart:1, motion:'on', accent:'tinta' };
try {
  const saved = JSON.parse(localStorage.getItem(key) || '{}');
  for (const name of Object.keys(prefs)) {
    if (typeof saved[name] === typeof prefs[name]) prefs[name] = saved[name];
  }
} catch { /* A private window can still use the defaults. */ }
function apply() {
  const root = document.documentElement;
  root.dataset.density = prefs.density;
  root.dataset.motion = prefs.motion;
  root.style.setProperty('--cal-accent', Object.hasOwn(accents,prefs.accent) ? accents[prefs.accent] : accents.tinta);
}
apply();
window.addEventListener('calendaria:settings-open', ({detail:theme}) => {
  const group = document.createElement('section');
  group.className = 'nav-settings-group appearance';
  group.innerHTML = '<h3>Apariencia y agenda</h3><p>Estas preferencias se guardan en este dispositivo.</p>';
  function field(name,label,value,values) {
    const row = document.createElement('label');
    const select = document.createElement('select');
    select.name = name;
    for (const [k,v] of Object.entries(values)) select.add(new Option(v,k));
    select.value = String(value);
    row.append(label,select);
    group.append(row);
  }
  field('theme','Tema',theme,{light:'Claro',dark:'Oscuro',system:'Automático',oled:'Negro OLED'});
  field('accent','Acento',prefs.accent,{tinta:'Tinta',bosque:'Bosque',azul:'Azul',ciruela:'Ciruela',terracota:'Terracota'});
  field('density','Espaciado',prefs.density,{normal:'Cómodo',compact:'Compacto'});
  field('hour12','Hora',prefs.hour12,{true:'12 horas',false:'24 horas'});
  field('weekStart','Semana desde',prefs.weekStart,{1:'Lunes',0:'Domingo'});
  field('motion','Animaciones',prefs.motion,{on:'Según sistema',off:'Desactivadas'});
  document.querySelector('#navOverlay .nav-settings-group').after(group);
});
window.addEventListener('calendaria:settings-save', () => {
  for (const select of document.querySelectorAll('#navOverlay .appearance select')) {
    const {name,value} = select;
    if (Object.hasOwn(prefs,name)) prefs[name] = name==='hour12' ? value==='true' : name==='weekStart' ? Number(value) : value;
  }
  try { localStorage.setItem(key,JSON.stringify(prefs)); } catch { /* Session only. */ }
  apply();
  window.dispatchEvent(new Event('calendaria:preferences'));
});
