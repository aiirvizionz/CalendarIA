
'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const read=p=>fs.readFileSync(p,'utf8');

test('la app expone navegación responsiva y categorías en una vista independiente',()=>{
  const index=read('public/index.html');
  const app=read('public/js/app.js');
  const nav=read('public/js/navigation.js');
  const styles=read('public/navigation.css');
  assert.match(index,/href="\/navigation\.css/);
  assert.match(app,/import '\.\/navigation\.js';/);
  for(const item of ['categories','theme','settings','help','logout']){
    assert.ok(nav.includes("navButton('"+item+"'"),"Missing navigation item "+item);
  }
  assert.match(nav,/window\.history\.pushState/);
  assert.match(nav,/window\.location\.pathname==='\/categorias'/);
  assert.match(nav,/dialog\.showModal\(\)/);
  assert.match(styles,/body:not\(\.is-categories-view\) #eventCategoriesSection/);
  assert.match(styles,/@media \(max-width: 767px\)/);
  assert.match(index,/<dialog id="appMenu"[^>]*aria-labelledby="appMenuTitle"/);
  assert.doesNotMatch(index,/appSidebar|mobile-nav-toggle/);
  assert.match(nav,/menu\.showModal\(\)/);
});
test('la app mantiene acceso a Google mientras vence el token y ofrece una salida de sesión caducada',()=>{
  const server=read('server.js');
  const api=read('public/js/http-client.js');
  const nav=read('public/js/navigation.js');
  assert.match(server,/await ensureAccessToken\(session\)/);
  assert.match(server,/authExpired: true/);
  assert.match(api,/calendaria:session-expired/);
  assert.match(nav,/data-nav-disconnect/);
});

test('tema claro conserva la misma geometría e iconos compactos que el tema oscuro',()=>{
  const styles=read('public/navigation.css');
  assert.match(styles,/\.workspace\s*\{[\s\S]*grid-template-columns:\s*minmax\(0, 1fr\)/);
  assert.match(styles,/\.tab-icon\s*\{[\s\S]*width:\s*18px;[\s\S]*height:\s*18px/);
  assert.match(styles,/\.brand-logo\s*\{[^}]*width:\s*38px/);
  assert.match(read('public/unified-footer.css'),/\.calendar-footer-brand img\s*\{[^}]*width:\s*30px/);
  assert.match(styles,/html\[data-calendar-theme="light"\] \.composer-card/);
});
test('el menú admite cierre explícito, toque fuera y deslizamiento hacia abajo',()=>{
  const nav=read('public/js/navigation.js');
  const styles=read('public/navigation.css');
  assert.match(read('public/index.html'),/data-menu-close aria-label="Cerrar menú"/);
  assert.match(nav,/menu\.getBoundingClientRect\(\)/);
  assert.match(nav,/touchend/);
  assert.match(nav,/trigger\.focus\(/);
  assert.match(styles,/\.app-menu\s*\{[^}]*max-height:[^}]*var\(--dock-clearance\)[^}]*overflow-y:auto/);
  assert.match(styles,/\.menu-header \.nav-close\s*\{[^}]*width:44px; height:44px/);
});
test('los contenedores tienen altura natural y scroll solo al superar el límite responsive',()=>{
  const styles=read('public/navigation.css');
  assert.match(styles,/--workspace-card-height:\s*100%;/);
  assert.match(styles,/html:has\(body > \.app-shell > \.workspace\)\s*\{[^}]*overflow:\s*hidden/);
  assert.match(styles,/body:has\(> \.app-shell > \.workspace\)\s*\{[^}]*height:\s*100dvh;[^}]*min-height:\s*0;[^}]*overflow:\s*hidden/);
  assert.match(styles,/body:has\(> \.app-shell > \.workspace\) > \.app-shell\s*\{[^}]*flex:\s*1 1 0;[^}]*min-height:\s*0/);
  assert.match(styles,/body:not\(\.is-categories-view\) > \.app-shell > \.workspace\s*\{[^}]*height:\s*100%;[^}]*grid-template-rows:\s*minmax\(0, 1fr\)/);
  assert.match(read('public/experience.css'),/body:has\(#mainDock\) \{ padding-bottom: var\(--dock-clearance\)/);
  assert.match(styles,/--workspace-card-height:\s*max\(280px, 82dvh\)/);
  assert.match(styles,/\.workspace > \.composer-card,\s*\.workspace > \.events-card\s*\{[^}]*height:\s*auto\s*!important;[^}]*max-height:\s*var\(--workspace-card-height, 78vh\)\s*!important;[^}]*align-self:\s*start/);
  assert.match(styles,/\.composer-card > \.panel-wrap\s*\{[^}]*flex:\s*0 1 auto;[^}]*overflow-y:\s*auto/);
  assert.match(styles,/\.events-card > \.events-list,\s*\.events-card > \.events-calendar-view\s*\{[^}]*flex:\s*0 1 auto;[^}]*overflow-y:\s*auto\s*!important/);
  assert.doesNotMatch(styles,/height:\s*var\(--workspace-card-height\)\s*!important/);
});
test('las transiciones de pantallas y desplegables respetan movimiento reducido',()=>{
  const styles=read('public/navigation.css');
  assert.match(styles,/@media \(prefers-reduced-motion: no-preference\)/);
  assert.match(styles,/\.composer-card \.panel:not\(\.is-hidden\)/);
  assert.match(styles,/body\.is-categories-view #eventCategoriesSection,[\s\S]*animation: calendaria-view-enter 220ms/);
  assert.match(styles,/\.manual-event-options\[open\]::details-content,[\s\S]*block-size: auto/);
  assert.match(styles,/@media \(prefers-reduced-motion: reduce\)[\s\S]*animation: none !important/);
});
test('perfil y correo se adaptan al ancho del menú y se limpian sin sesión',()=>{
  const styles=read('public/navigation.css');
  const source=read('public/js/navigation.js');
  assert.match(styles,/#appMenu #userName\s*\{[^}]*overflow-wrap:anywhere/);
  assert.match(styles,/#menuEmail\s*\{[^}]*overflow-wrap:anywhere/);
  const email={};
  const document={documentElement:{dataset:{},style:{}},getElementById:id=>id==='menuEmail'?email:null,querySelector:()=>null};
  const vm=require('node:vm');
  const ctx=vm.createContext({document,window:{addEventListener(){}}});
  vm.runInContext(source,ctx);
  const user={name:'David',email:'prueba@example.org'};
  ctx.updateSession({authenticated:true,user});
  assert.equal(email.textContent,user.email);
  ctx.updateSession({authenticated:false,user});
  assert.equal(email.textContent,'');
});
test('perfil integrado en el menú y geometría común de iconos',()=>{
  const html=read('public/index.html');
  const styles=read('public/experience.css');
  assert.match(html,/<dialog id="appMenu"[\s\S]*id="userChip"[\s\S]*id="menuEmail"[\s\S]*<\/dialog>/);
  assert.doesNotMatch(read('public/js/navigation.js'),/navButton\('profile'/);
  assert.match(styles,/\.cal-dock svg, \.app-menu \.nav-item svg\s*\{[^}]*stroke:currentColor/);
});

test('Atrás conserva el control para detener una grabación antes de navegar a Categorías',()=>{
  let focused = false;
  const nodes = { voiceBack: {disabled:true}, recordButton: {focus(){focused=true;}} };
  const document = {
    documentElement:{dataset:{},style:{}}, getElementById:id=>nodes[id], querySelector:()=>null,
  };
  const location = {pathname:'/categorias',search:''};
  const window = {
    addEventListener(){}, location,
    history:{replaceState(state, title, url){location.pathname=url;}},
  };
  const vm = require('node:vm');
  const ctx = vm.createContext({document,window});
  vm.runInContext(read('public/js/navigation.js'),ctx);
  ctx.onHistoryChange();
  assert.equal(location.pathname,'/');
  assert.equal(focused,true);
});
