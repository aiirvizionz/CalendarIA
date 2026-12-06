'use strict';
const config = require('../config');
function unavailable() {
  return Object.assign(new Error('El almacenamiento compartido no está disponible temporalmente'),{statusCode:503,code:'REDIS_UNAVAILABLE'});
}
async function redisCommand(command) {
  const {url,token}=config.redis;
  if (!url || !token) throw unavailable();
  try {
    const endpoint=new URL(url);
    if(endpoint.protocol!=='https:' || endpoint.username || endpoint.password) throw unavailable();
    const response=await fetch(endpoint.toString(),{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(command),signal:AbortSignal.timeout(5000),redirect:'error'});
    if(!response.ok)throw unavailable();
    const data=await response.json();
    if(data.error || !Object.hasOwn(data,'result'))throw unavailable();
    return data.result;
  } catch {throw unavailable();}
}
const WINDOW_SCRIPT="local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('PEXPIRE',KEYS[1],ARGV[1]) end; return {n,redis.call('PTTL',KEYS[1])}";
async function distributedWindow(key,windowMs,command=redisCommand){
  const result=await command(['EVAL',WINDOW_SCRIPT,1,key,String(windowMs)]);
  if(!Array.isArray(result)||!Number.isInteger(Number(result[0]))||Number(result[0])<1||!Number.isFinite(Number(result[1]))||Number(result[1])<0)throw unavailable();
  return {count:Number(result[0]),remainingMs:Number(result[1])};
}
module.exports={redisCommand,distributedWindow,unavailable};
