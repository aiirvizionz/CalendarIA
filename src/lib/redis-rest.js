'use strict';
const config = require('../config');
function unavailable() {
  return Object.assign(new Error('El almacenamiento compartido no está disponible temporalmente'), {statusCode:503,code:'REDIS_UNAVAILABLE'});
}
// One recovery probe per cooldown; never automatically repeat a mutation.
function createRedisClient({url,token,now=Date.now,cooldownMs=15000,timeoutMs=1500,transport=(...args)=>fetch(...args),report=()=>{}}) {
  let state='unknown', retryAt=0, probing=false, generation=0;
  function transition(next,reason) {
    if(state!==next) report({event:'redis_connection',state:next,...(reason?{reason}:{})});
    state=next;
  }
  async function command(args) {
    const probe=state==='unavailable';
    if(probe&&(now()<retryAt||probing))throw unavailable();
    if(probe)probing=true;
    const ticket=generation;
    let reason='network_or_timeout';
    try {
      if(!url||!token){reason='missing_configuration';throw unavailable();}
      let endpoint;
      try{endpoint=new URL(url);}catch{reason='invalid_url';throw unavailable();}
      if(endpoint.protocol!=='https:'||endpoint.username||endpoint.password){reason='invalid_url';throw unavailable();}
      const response=await transport(endpoint.toString(),{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(args),signal:AbortSignal.timeout(timeoutMs),redirect:'error'});
      if(!response.ok){
        reason=response.status===401||response.status===403?'authentication_or_permission':response.status===429?'quota_or_rate_limit':'http_error';
        throw unavailable();
      }
      reason='invalid_provider_response';
      const data=await response.json();
      if(!data||data.error||!Object.hasOwn(data,'result'))throw unavailable();
      if(ticket===generation){retryAt=0;transition('available');}
      return data.result;
    }catch{
      if(ticket===generation){generation++;retryAt=now()+cooldownMs;transition('unavailable',reason);}
      throw unavailable();
    }finally{if(probe)probing=false;}
  }
  return {command,status:()=>state};
}
const client=createRedisClient({...config.redis,report:event=>console.info(JSON.stringify(event))});
const redisCommand=client.command;
function redisStatus(){return config.features.redisSessions||config.features.distributedRateLimit?client.status():'disabled';}
const WINDOW_SCRIPT="local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('PEXPIRE',KEYS[1],ARGV[1]) end; return {n,redis.call('PTTL',KEYS[1])}";
async function distributedWindow(key,windowMs,command=redisCommand){
  const result=await command(['EVAL',WINDOW_SCRIPT,1,key,String(windowMs)]);
  if(!Array.isArray(result)||!Number.isInteger(Number(result[0]))||Number(result[0])<1||!Number.isFinite(Number(result[1]))||Number(result[1])<0)throw unavailable();
  return {count:Number(result[0]),remainingMs:Number(result[1])};
}
module.exports={redisCommand,redisStatus,createRedisClient,distributedWindow,unavailable};
