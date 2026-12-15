'use strict';
const crypto = require('node:crypto');
const config = require('../config');
const { redisCommand } = require('./redis-rest');
const SCRIPT = "local a=tonumber(redis.call('GET',KEYS[1]) or '0'); local b=tonumber(redis.call('GET',KEYS[2]) or '0'); if a>=tonumber(ARGV[1]) then return 1 end; if b>=tonumber(ARGV[2]) then return 2 end; redis.call('INCR',KEYS[1]); redis.call('EXPIRE',KEYS[1],172800); redis.call('INCR',KEYS[2]); redis.call('EXPIRE',KEYS[2],172800); return 0";
function limitError(code,statusCode,message){return Object.assign(new Error(message),{code,statusCode});}
function createAiBudget({shared=false,strict=false,command=redisCommand,now=Date.now,perUser=30,globalLimit=300}={}) {
  let date='',total=0;
  const users=new Map(),active=new Set();
  return async function reserve(sub) {
    const day=new Date(now()).toISOString().slice(0,10);
    const key=crypto.createHmac('sha256',config.sessionKey).update(String(sub)).digest('hex');
    if(active.has(key)||active.size>=8)throw limitError('AI_BUSY',429,'Hay un análisis en curso o el servicio está ocupado.');
    active.add(key);
    try {
      if(date!==day){date=day;total=0;users.clear();}
      if((users.get(key)||0)>=perUser)throw limitError('AI_DAILY_LIMIT',429,'Alcanzaste el límite diario de análisis.');
      if(total>=globalLimit)throw limitError('AI_GLOBAL_LIMIT',429,'La IA alcanzó el presupuesto diario de CalendarIA.');
      // Reserve locally before awaiting Redis to avoid concurrent oversubscription.
      users.set(key,(users.get(key)||0)+1);total++;
      if(shared||strict){
        let result;
        try {result=await command(['EVAL',SCRIPT,2,'calendaria:ai:'+day+':'+key,'calendaria:ai:'+day+':total',String(perUser),String(globalLimit)]);}
        catch {if(strict)throw limitError('AI_BUDGET_UNAVAILABLE',503,'No se pudo verificar el presupuesto compartido.');}
        if(result!==undefined && ![0,1,2].includes(Number(result)))throw limitError('AI_BUDGET_UNAVAILABLE',503,'Presupuesto compartido inválido.');
        if(Number(result)===1)throw limitError('AI_DAILY_LIMIT',429,'Alcanzaste el límite diario de análisis.');
        if(Number(result)===2)throw limitError('AI_GLOBAL_LIMIT',429,'La IA alcanzó el presupuesto diario de CalendarIA.');
      }
      let released=false;
      return ()=>{if(!released){released=true;active.delete(key);}};
    } catch(error){active.delete(key);throw error;}
  };
}
const reserveAiBudget=createAiBudget({shared:config.features.distributedRateLimit,strict:process.env.AI_REQUIRE_SHARED_BUDGET==='true'});
module.exports={createAiBudget,reserveAiBudget};
