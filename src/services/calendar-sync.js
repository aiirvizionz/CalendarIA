'use strict';
const crypto=require('crypto');
const config=require('../config');
const BASE='https://www.googleapis.com/calendar/v3/calendars/primary/events';
const states=new Map();
const TTL=60*60*1000;
function identity(session){return crypto.createHmac('sha256',config.sessionKey).update(session.user.sub+':'+session.csrfToken).digest('hex');}
function sweep(now=Date.now()){
  for(const [key,value] of states)if(value.lastSeen+TTL*2<now&&!value.pending)states.delete(key);
  if(states.size>=500){for(const [key,value] of states){if(!value.pending){states.delete(key);break;}}}
}
async function google(url,accessToken,options={}){
  return fetch(url,{...options,headers:{Authorization:'Bearer '+accessToken,...options.headers},signal:AbortSignal.timeout(10000)});
}
async function readDelta(accessToken,syncToken,fetchPage=google){
  let pageToken='',changed=false;
  for(let page=0;page<12;page++){
    const query=new URLSearchParams({singleEvents:'false',showDeleted:'true',maxResults:'2500',fields:'nextPageToken,nextSyncToken,items(id,status)'});
    if(syncToken)query.set('syncToken',syncToken);
    if(pageToken)query.set('pageToken',pageToken);
    const response=await fetchPage(BASE+'?'+query,accessToken);
    if(response.status===410&&syncToken)return {expired:true};
    if(!response.ok)throw Object.assign(new Error('No se pudo sincronizar el calendario'),{statusCode:response.status===401?401:502,code:response.status===401?'GOOGLE_AUTH_EXPIRED':'CALENDAR_SYNC_FAILED'});
    const data=await response.json();
    changed=changed||Boolean(data.items?.length);
    pageToken=data.nextPageToken||'';
    if(!pageToken){if(!data.nextSyncToken)throw Error('Google no devolvió un cursor de sincronización');return {syncToken:data.nextSyncToken,changed};}
  }
  throw Object.assign(new Error('El calendario supera el límite de sincronización incremental'),{statusCode:503,code:'CALENDAR_SYNC_LIMIT'});
}
async function watch(state,accessToken){
  if(!config.features.calendarWebhooks || !config.appBaseUrl.startsWith('https://'))return;
  if(state.channel?.expiration>Date.now()+60000)return;
  const id=crypto.randomUUID(),token=crypto.randomBytes(32).toString('hex');
  const channel={id,token,resourceId:'',expiration:Date.now()+TTL};
  const previous=state.channel;
  state.channel=channel;
  try{
    const res=await google(BASE+'/watch',accessToken,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id,type:'web_hook',address:config.appBaseUrl+'/api/calendar/webhook',token,params:{ttl:'3600'}})});
    if(!res.ok)throw Error('Watch not available');
    const data=await res.json();
    if(!data.resourceId || data.id!==id)throw Error('Invalid channel');
    channel.resourceId=data.resourceId;
    channel.expiration=Number(data.expiration)||channel.expiration;
    if(previous?.resourceId)await stopChannel(previous,accessToken);
  }catch{state.channel=previous; state.nextWatchAttempt=Date.now()+15*60*1000;}
}
async function stopChannel(channel,accessToken){
  if(!channel?.resourceId||!accessToken)return;
  try{await google('https://www.googleapis.com/calendar/v3/channels/stop',accessToken,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:channel.id,resourceId:channel.resourceId})});}catch{/* It expires automatically. */}
}
function acceptNotification(headers){
  const id=headers['x-goog-channel-id'],token=headers['x-goog-channel-token'],resource=headers['x-goog-resource-id'];
  if(typeof id!=='string'||typeof token!=='string'||typeof resource!=='string'||!/^[a-f0-9]{64}$/.test(token))return false;
  for(const state of states.values()){
    const c=state.channel;
    if(c?.id===id && c.resourceId===resource && c.expiration>Date.now() && crypto.timingSafeEqual(Buffer.from(c.token),Buffer.from(token))){
      if(headers['x-goog-resource-state']!=='sync')state.dirty=true;
      return true;
    }
  }
  return false;
}
async function syncCalendar(session,accessToken){
  if(!config.features.incrementalSync)return {enabled:false,changed:false};
  const key=identity(session);
  let state=states.get(key);
  if(!state){sweep(); if(states.size>=500)return {enabled:true,changed:true,webhook:false};state={lastSeen:Date.now(),dirty:false,token:'',pending:null};states.set(key,state);}
  state.lastSeen=Date.now();
  if(state.pending)return state.pending;
  state.pending=(async()=>{
    let full=!state.token;
    let result=await readDelta(accessToken,state.token);
    if(result.expired){state.token='';full=true;result=await readDelta(accessToken,'');}
    const changed=full||result.changed||state.dirty;
    state.token=result.syncToken;state.dirty=false;
    if(!state.nextWatchAttempt||state.nextWatchAttempt<Date.now())await watch(state,accessToken);
    return {enabled:true,changed,webhook:Boolean(state.channel?.resourceId && state.channel.expiration>Date.now())};
  })();
  try{return await state.pending;}finally{state.pending=null;}
}
async function releaseSync(session){
  if(!config.features.incrementalSync)return;
  const state=states.get(identity(session));
  states.delete(identity(session));
  if(state?.pending)try{await state.pending;}catch{}
  if(state?.channel)await stopChannel(state.channel,session.accessToken);
}
module.exports={readDelta,syncCalendar,acceptNotification,releaseSync};
