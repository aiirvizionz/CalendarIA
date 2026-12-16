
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
  for(const item of ['home','profile','categories','theme','settings','help','logout']){
    assert.ok(nav.includes("navButton('"+item+"'"),"Missing navigation item "+item);
  }
  assert.match(nav,/window\.history\.pushState/);
  assert.match(nav,/window\.location\.pathname==='\/categorias'/);
  assert.match(nav,/dialog\.showModal\(\)/);
  assert.match(styles,/body:not\(\.is-categories-view\) #eventCategoriesSection/);
  assert.match(styles,/@media \(max-width: 767px\)/);
  assert.match(styles,/\.mobile-nav-toggle/);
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
  assert.match(styles,/\.workspace\s*\{[\s\S]*grid-template-columns:\s*minmax\(0, 1\.55fr\) minmax\(300px, \.75fr\)/);
  assert.match(styles,/\.tab-icon\s*\{[\s\S]*width:\s*18px;[\s\S]*height:\s*18px/);
  assert.match(styles,/\.brand-logo\s*\{[^}]*width:\s*38px/);
  assert.match(read('public/unified-footer.css'),/\.calendar-footer-brand img\s*\{[^}]*width:\s*30px/);
  assert.match(styles,/html\[data-calendar-theme="light"\] \.composer-card/);
});
test('menú móvil usa hamburger sin borde y una X animada dentro del drawer',()=>{
  const nav=read('public/js/navigation.js');
  const styles=read('public/navigation.css');
  assert.match(nav,/mobileDrawerClose/);
  assert.match(nav,/M5 5l14 14M19 5 5 19/);
  assert.match(styles,/\.mobile-nav-toggle\s*\{[\s\S]*border:\s*0\s*!important/);
  assert.match(styles,/\.site-header > \.brand\s*\{\s*display:\s*none\s*!important/);
  assert.match(styles,/\.mobile-drawer-close\s*\{[\s\S]*right:\s*18px/);
});
test('los contenedores tienen altura natural y scroll solo al superar el límite responsive',()=>{
  const styles=read('public/navigation.css');
  assert.match(styles,/--workspace-card-height:\s*100%;/);
  assert.match(styles,/html:has\(body > \.app-shell > \.workspace\)\s*\{[^}]*overflow:\s*hidden/);
  assert.match(styles,/body:has\(> \.app-shell > \.workspace\)\s*\{[^}]*height:\s*100dvh;[^}]*min-height:\s*0;[^}]*overflow:\s*hidden/);
  assert.match(styles,/body:has\(> \.app-shell > \.workspace\) > \.app-shell\s*\{[^}]*flex:\s*1 1 0;[^}]*min-height:\s*0/);
  assert.match(styles,/body:not\(\.is-categories-view\) > \.app-shell > \.workspace\s*\{[^}]*height:\s*100%;[^}]*grid-template-rows:\s*minmax\(0, 1fr\)/);
  assert.match(styles,/body:has\(> \.app-shell > \.workspace\) > \.calendar-footer,\s*body:has\(> \.app-shell > \.workspace\) > \.site-footer\s*\{[^}]*flex:\s*0 0 auto/);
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
test('el correo de perfil usa su ancho de contenido en escritorio y se adapta en móvil',()=>{
  const styles=read('public/navigation.css');
  assert.match(styles,/\.app-sidebar \[data-nav="profile"\] \.nav-caption\s*\{[^}]*width:\s*max-content;[^}]*max-width:\s*min\(400px, calc\(100vw - 110px\)\)/);
  assert.match(styles,/\.app-sidebar \[data-nav="profile"\] \.nav-caption\s*\{[^}]*flex:\s*1 1 auto;[^}]*white-space:\s*normal/);
  assert.doesNotMatch(styles,/max-width:\s*min\(340px, 65vw\)/);
});
test('perfil informa la cuenta sin modal y los iconos tienen geometría común',()=>{
  const nav=read('public/js/navigation.js');
  const styles=read('public/navigation.css');
  assert.doesNotMatch(nav,/if\(type==='profile'\)/);
  assert.ok(nav.includes("const profileLabel='Perfil: '"));
  assert.ok(nav.includes("if(action==='profile')"));
  assert.ok(nav.includes("user.email||'Correo no disponible'"));
  assert.match(styles,/\.app-sidebar \.nav-item > svg \{ width: 23px; height: 23px/);
});
