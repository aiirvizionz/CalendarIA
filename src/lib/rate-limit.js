'use strict';
const crypto=require('crypto');
const config=require('../config');
const {distributedWindow}=require('./redis-rest');

function createRateLimiter({windowMs,max,keyFn,code='RATE_LIMITED',distributed=config.features.distributedRateLimit,sharedWindow=distributedWindow,now=Date.now}) {
  const buckets=new Map(), overflowKey=Symbol('overflow');
  const cleanup=setInterval(()=>{
    const time=now();
    for(const [key,bucket] of buckets)if(bucket.resetAt<=time)buckets.delete(key);
  },Math.min(windowMs,60000));
  cleanup.unref();
  function headers(res,count,resetAt){
    res.setHeader('RateLimit-Limit',String(max));
    res.setHeader('RateLimit-Remaining',String(Math.max(0,max-count)));
    res.setHeader('RateLimit-Reset',String(Math.ceil(resetAt/1000)));
  }
  function reject(res,resetAt){
    res.setHeader('Retry-After',String(Math.max(1,Math.ceil((resetAt-now())/1000))));
    return res.status(429).json({error:{code,message:'Has realizado demasiadas solicitudes. Intenta nuevamente más tarde.'}});
  }
  return async function rateLimit(req,res,next){
    const digest=crypto.createHmac('sha256',config.sessionKey).update(String(keyFn(req)||'anonymous')).digest('hex');
    const time=now();
    const key=buckets.has(digest)||buckets.size<20000?digest:overflowKey;
    let bucket=buckets.get(key);
    if(!bucket||bucket.resetAt<=time){bucket={count:0,resetAt:time+windowMs};buckets.set(key,bucket);}
    // Shadow every request: changing storage never resets the local quota.
    bucket.count++;
    headers(res,bucket.count,bucket.resetAt);
    if(bucket.count>max)return reject(res,bucket.resetAt);
    if(distributed){
      try{
        const result=await sharedWindow('calendaria:v1:rate:'+code+':'+windowMs+':'+digest,windowMs);
        const resetAt=now()+result.remainingMs;
        headers(res,Math.max(bucket.count,result.count),Math.max(bucket.resetAt,resetAt));
        if(result.count>max)return reject(res,resetAt);
      }catch(error){
        if(error.code!=='REDIS_UNAVAILABLE')return next(error);
      }
    }
    return next();
  };
}
module.exports={createRateLimiter};
