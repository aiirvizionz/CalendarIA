'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {buildCalendarEditPatch,eventEditDetails,updateCalendarEvent}=require('../src/services/google');
const zone='America/Monterrey';
const original={id:'instance-1',etag:'"version1"',summary:'Clase',creator:{self:true},organizer:{self:true},recurringEventId:'series',start:{dateTime:'2027-01-07T09:00:00-06:00',timeZone:zone},end:{dateTime:'2027-01-07T10:30:00-06:00',timeZone:zone},description:'<b>Original</b>',location:'Aula',colorId:'7',reminders:{useDefault:false,overrides:[{method:'email',minutes:60}]},attendees:[{email:'guest@example.com'}]};
test('editing title preserves description, recurrence, color, reminders and guests',()=>{
  assert.deepEqual(buildCalendarEditPatch(original,{etag:original.etag,title:'Nueva clase'},zone),{summary:'Nueva clase'});
  assert.equal(eventEditDetails(original,zone).recurring,true);
});
test('category uses current saved color and preserves description',()=>{
  const patch=buildCalendarEditPatch(original,{etag:original.etag,category:'tarea-2'},zone,[{key:'tarea-2',googleColorId:10}]);
  assert.equal(patch.colorId,'10');
  assert.match(patch.description,/<b>Original<\/b>/);
  assert.throws(()=>buildCalendarEditPatch(original,{etag:original.etag,category:'missing'},zone,[]));
});
test('all-day editing uses exclusive end and accepts multi-day events',()=>{
  const e={...original,start:{date:'2027-01-07'},end:{date:'2027-01-08'}};
  assert.deepEqual(buildCalendarEditPatch(e,{etag:e.etag,end:'2027-01-10'},zone),{end:{date:'2027-01-10'}});
});
test('invalid edits, stale versions and series masters are rejected',()=>{
  for(const input of [{etag:'"old"',title:'new'},{etag:original.etag,recurrence:[]},{etag:original.etag,end:'2027-01-07T08:00'},{etag:original.etag,reminders:[{method:'popup',minutes:40321}],useDefaultReminders:false}]){
    assert.throws(()=>buildCalendarEditPatch(original,input,zone));
  }
  assert.throws(()=>eventEditDetails({...original,organizer:{self:false}},zone));
  assert.throws(()=>eventEditDetails({...original,recurrence:['RRULE:FREQ=WEEKLY']},zone));
});
test('PATCH targets only the chosen occurrence and sends If-Match',async(t)=>{
  const previous=global.fetch; t.after(()=>{global.fetch=previous;});
  const calls=[];
  global.fetch=async(url,options)=>{calls.push({url,options});return {ok:true,status:200,text:async()=>JSON.stringify(original)};};
  await updateCalendarEvent('token','instance-1',{etag:original.etag,title:'Nueva clase'},zone,()=>{throw Error('No category lookup expected');});
  assert.equal(calls.length,2);
  assert.match(calls[1].url,/\/instance-1\?sendUpdates=none$/);
  assert.equal(calls[1].options.headers['If-Match'],original.etag);
  assert.deepEqual(JSON.parse(calls[1].options.body),{summary:'Nueva clase'});
});
test('a concurrent edit is surfaced rather than silently overwritten',async(t)=>{
  const previous=global.fetch; t.after(()=>{global.fetch=previous;});
  let calls=0;
  global.fetch=async()=> ++calls===1?{ok:true,status:200,text:async()=>JSON.stringify(original)}:{ok:false,status:412};
  await assert.rejects(updateCalendarEvent('token','instance-1',{etag:original.etag,title:'Nueva'},zone,()=>[]),{code:'EVENT_CONFLICT'});
});
