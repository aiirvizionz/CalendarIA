'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const read=p=>fs.readFileSync(p,'utf8');
test('navigation uses only pathname and a native modal opened on demand',()=>{
 const nav=read('public/js/navigation.js');
 assert.doesNotMatch(nav,/NAV_VIEW_KEY|sessionStorage|remembered/);
 assert.match(nav,/goView\(window\.location\.pathname==='\/categorias'\?'categories':'home',false\)/);
 assert.doesNotMatch(nav,/appSidebar|mobileNavToggle/);
 assert.match(nav,/menu\.showModal\(\)/);
 assert.match(nav,/trigger\.setAttribute\('aria-expanded','true'\)/);
 assert.match(nav,/trigger\.setAttribute\('aria-expanded','false'\)/);
});
test('creation returns an event and shared API emits it before delayed reconciliation',()=>{
 assert.match(read('server.js'),/event: normalizeCalendarEvent\(result\.event/);
 assert.match(read('public/js/api.js'),/calendaria:event-created/);
 const app=read('public/js/app.js');assert.match(app,/const delays=\[1000,3000,8000\]/);assert.match(app,/remote\.push\(pending\.event\)/);
});
