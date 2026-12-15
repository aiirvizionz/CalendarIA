'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {deleteCalendarEvent,revokeToken}=require('../src/services/google');
test('DELETE refuses events that are not owned by the authenticated user',async t=>{
 const old=global.fetch;t.after(()=>{global.fetch=old;});
 let count=0;
 global.fetch=async()=>{count++;return new Response(JSON.stringify({id:'event',creator:{self:false},organizer:{self:false}}));};
 await assert.rejects(deleteCalendarEvent('token','event'),{code:'EVENT_NOT_EDITABLE'});
 assert.equal(count,1);
});
test('Google revocation must actually succeed',async t=>{
 const old=global.fetch;t.after(()=>{global.fetch=old;});
 global.fetch=async()=>new Response('{}',{status:503});
 await assert.rejects(revokeToken('token'),{code:'GOOGLE_REVOKE_UNAVAILABLE'});
 global.fetch=async()=>new Response('',{status:200});
 await revokeToken('token');
});
