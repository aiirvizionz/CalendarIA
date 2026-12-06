'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {normalizeAiEvent}=require('../src/lib/event');
const {readDelta}=require('../src/services/calendar-sync');
const {distributedWindow}=require('../src/lib/redis-rest');
const base={titulo:'Clase',fecha:'2027-01-07',hora:'09:00',categoria:'tarea',recordatorios:[300,1440]};
test('Gemini advanced fields use existing validation, including all-day',()=>{
  assert.deepEqual(normalizeAiEvent({...base,todo_el_dia:true,hora:'',duracion_minutos:0,ubicacion:'Facultad',repeticion:{frecuencia:'weekly',intervalo:2,ocurrencias:4}}),{title:'Clase',date:'2027-01-07',time:'',category:'tarea',reminders:[300,1440],allDay:true,location:'Facultad',recurrence:{frequency:'weekly',interval:2,count:4}});
  assert.throws(()=>normalizeAiEvent({...base,duracion_minutos:1441}));
});
test('incremental sync follows pages and discards expired cursors',async()=>{
  const calls=[];
  const response=async(url)=>{calls.push(new URL(url));return {ok:true,json:async()=>calls.length===1?{items:[],nextPageToken:'page2'}:{items:[{id:'x',status:'cancelled'}],nextSyncToken:'next'}};};
  assert.deepEqual(await readDelta('token','old',response),{syncToken:'next',changed:true});
  assert.equal(calls[1].searchParams.get('syncToken'),'old');
  assert.equal(calls[1].searchParams.get('pageToken'),'page2');
  assert.equal(calls[0].searchParams.has('timeMin'),false);
  assert.deepEqual(await readDelta('token','old',async()=>({status:410})),{expired:true});
});
test('distributed window uses atomic Redis command',async()=>{
  const result=await distributedWindow('key',1000,async command=>{assert.equal(command[0],'EVAL');assert.match(command[1],/INCR/);assert.match(command[1],/PEXPIRE/);return [4,800];});
  assert.deepEqual(result,{count:4,remainingMs:800});
});
test('PWA contains only offline public assets and never caches API responses',()=>{
  const manifest=JSON.parse(fs.readFileSync('public/manifest.webmanifest','utf8'));
  assert.equal(manifest.display,'standalone');
  const sw=fs.readFileSync('public/service-worker.js','utf8');
  assert.match(sw,/pathname\.startsWith\('\/api\/'\)/);
  assert.doesNotMatch(sw,/cache\.put/);
});
