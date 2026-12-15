
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCategoryStore } from '../supabase/functions/event-types/category-store.mjs';
const row = {id:'fixed-id',name:'Examen',name_key:'examen',google_color_id:11,position:0};
function mock({existing=[row], failAt='', failFirst=false}={}) {
  const calls=[]; let attempts=0, commits=0, rollbacks=0;
  const pool={async begin(fn){
    attempts++;
    const tx=async(strings,...values)=>{
      const q=strings.join('?').replace(/\s+/g,' ').trim();calls.push({q,values,attempt:attempts});
      if(failFirst&&attempts===1)throw Object.assign(new Error('temporary'),{code:'08006'});
      if(failAt&&q.includes(failAt))throw new Error('database failure');
      if(q.startsWith('select id,'))return existing;
      return [];
    };tx.json=value=>value;
    try{const result=await fn(tx);commits++;return result;}catch(e){rollbacks++;throw e;}
  }};
  return {pool,calls,stats:()=>({attempts,commits,rollbacks})};
}
test('replacement preserves IDs and scopes all writes to authenticated subject inside one transaction',async()=>{
  const m=mock(), store=createCategoryStore(m.pool,[]);
  const result=await store.replace('verified-sub',[{name:'Examen',name_key:'examen',google_color_id:11,position:0}]);
  assert.equal(result[0].id,'fixed-id');
  assert.deepEqual(m.stats(),{attempts:1,commits:1,rollbacks:0});
  assert.ok(m.calls[0].q.includes('set local role service_role'));
  assert.ok(m.calls.some(c=>c.q.includes('pg_advisory_xact_lock')));
  const upsert=m.calls.find(c=>c.q.includes('on conflict (google_sub, name_key) do update'));
  const remove=m.calls.find(c=>c.q.startsWith('delete from public.event_types'));
  assert.equal(upsert.values[0],'verified-sub');assert.equal(remove.values[0],'verified-sub');
  assert.deepEqual(remove.values[1],['examen']);
  assert.ok(m.calls.indexOf(upsert)<m.calls.indexOf(remove));
});
test('failed replacement rolls back without automatic retry',async()=>{
  const m=mock({failAt:'delete from public.event_types'});
  await assert.rejects(createCategoryStore(m.pool,[]).replace('verified-sub',[row]));
  assert.deepEqual(m.stats(),{attempts:1,commits:0,rollbacks:1});
});
test('GET retries a transient failure once without replacing saved categories',async()=>{
  const m=mock({failFirst:true}),store=createCategoryStore(m.pool,[],{pause:async()=>{}});
  assert.equal((await store.list('verified-sub'))[0].id,'fixed-id');
  assert.deepEqual(m.stats(),{attempts:2,commits:1,rollbacks:1});
  assert.ok(!m.calls.some(c=>c.q.includes('delete from')));
  assert.ok(!m.calls.some(c=>c.q.includes('insert into public.event_types')));
});
test('health query uses same connection and role without user data',async()=>{
  const m=mock();await createCategoryStore(m.pool,[]).probe();
  assert.ok(m.calls.some(c=>c.q==='select 1 from public.event_types limit 1'));
  assert.ok(m.calls.every(c=>c.values.length===0));
});
