'use strict';
process.env.ENABLE_INCREMENTAL_SYNC='true';
process.env.ENABLE_CALENDAR_WEBHOOKS='true';
process.env.APP_BASE_URL='https://calendaria.dev';
const test=require('node:test');
const assert=require('node:assert/strict');
const {syncCalendar,acceptNotification,releaseSync}=require('../src/services/calendar-sync');
test('watch binds the channel to its resource and token and detects changes without storing events',async t=>{
  const prev=global.fetch;t.after(()=>{global.fetch=prev;});
  const session={user:{sub:'test-account'},csrfToken:'test-csrf',accessToken:'token'};
  let channel,queries=0,stops=0;
  global.fetch=async(url,options)=>{
    if(url.endsWith('/watch')){channel=JSON.parse(options.body);return {ok:true,json:async()=>({id:channel.id,resourceId:'resource',expiration:Date.now()+3600000})};}
    if(url.endsWith('/channels/stop')){stops++;return {ok:true};}
    queries++;return {ok:true,json:async()=>({items:[],nextSyncToken:'cursor-'+queries})};
  };
  assert.deepEqual(await syncCalendar(session,'token'),{enabled:true,changed:true,webhook:true});
  const headers={'x-goog-channel-id':channel.id,'x-goog-channel-token':channel.token,'x-goog-resource-id':'resource','x-goog-resource-state':'exists'};
  assert.equal(acceptNotification({...headers,'x-goog-channel-token':'f'.repeat(64)}),false);
  assert.equal(acceptNotification({...headers,'x-goog-resource-id':'wrong'}),false);
  assert.equal(acceptNotification(headers),true);
  assert.deepEqual(await syncCalendar(session,'token'),{enabled:true,changed:true,webhook:true});
  await releaseSync(session);
  assert.equal(stops,1);
  assert.equal(acceptNotification(headers),false);
});
