'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync('public/js/app-bootstrap.js','utf8');
const html=fs.readFileSync('public/index.html','utf8');
function simulate({saved='dark',missingStyle=false,initialized=true,missingNode=null,loadError=false}={}){
  const root={dataset:{appInitialized:String(initialized)},loading:true,removeAttribute(name){assert.equal(name,'data-app-loading');this.loading=false;}};
  const handlers={};
  const retry={hidden:true},message={textContent:''};
  const styles=[{sheet:{},matches:()=>true},{sheet:missingStyle?null:{},matches:()=>true}];
  const document={documentElement:root,addEventListener(name,fn){handlers[name]=fn;},querySelectorAll:()=>styles,getElementById(id){if(id==='appStartupMessage')return message;if(id==='appStartupRetry')return retry;return id===missingNode?null:{};}};
  vm.runInNewContext(source,{document,localStorage:{getItem:()=>saved},matchMedia:()=>({matches:false}),location:{pathname:'/categorias',search:''}});
  if(loadError)handlers.error({target:styles[0]});
  handlers.DOMContentLoaded();
  return {root,retry,message};
}
test('first paint uses persisted theme and reveals only the complete UI',()=>{
  for(const saved of ['light','dark']){
    const {root,retry}=simulate({saved});
    assert.equal(root.dataset.calendarTheme,saved);
    assert.equal(root.loading,false);
    assert.equal(retry.hidden,true);
  }
});
test('CSS or module failure never reveals unstyled markup, and retry stays on the same route',()=>{
  for(const state of [{missingStyle:true},{initialized:false},...['appMenu','mainDock','menuTrigger','eventsViewSwitch'].map(missingNode=>({missingNode})),{loadError:true}]){
    const {root,retry,message}=simulate(state);
    assert.equal(root.loading,true);
    assert.equal(retry.hidden,false);
    assert.equal(retry.href,'/categorias');
    assert.match(message.textContent,/No se pudo cargar/);
  }
});
test('all current styles are declared in head and prototype markup is absent',()=>{
  const head=html.split('</head>')[0];
  for(const name of ['app-base.css','mobile-layout-v3.css','category-state.css','dark-theme.css','navigation.css','multi-event.css','ux-polish.css','unified-footer.css','event-categories.css','events-view.css','desktop-color-palette.css','category-gestures.css']){
    assert.ok(head.includes('data-app-style href="/'+name+'"'),name);
    assert.ok(fs.existsSync('public/'+name),name);
  }
  assert.match(html,/<html[^>]+data-app-loading/);
  assert.match(html,/<img width="38" height="38" class="brand-logo"/);
  assert.doesNotMatch(html,/class="ambient |class="footer-panel"|href="\/styles\.css"/);
  for(const file of ['event-categories-ui.js','multi-event-ui.js','events-view-ui.js','category-gestures-ui.js']){
    assert.doesNotMatch(fs.readFileSync('public/js/'+file,'utf8'),/createElement\('link'\)/);
  }
});
