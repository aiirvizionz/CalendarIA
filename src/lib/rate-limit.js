'use strict';
const crypto=require('crypto');
const config=require('../config');
const {distributedWindow}=require('./redis-rest');

function createRateLimiter({ windowMs, max, keyFn, code = 'RATE_LIMITED' }) {
  const buckets = new Map();

  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [key, bucket] of buckets.entries()) {
      if (bucket.resetAt <= now) buckets.delete(key);
    }
  }, Math.min(windowMs, 60_000));
  cleanup.unref();

  return async function rateLimit(req, res, next) {
    const key = String(keyFn(req) || 'anonymous');
    const now = Date.now();
    if(config.features.distributedRateLimit){
      try{
        const digest=crypto.createHmac('sha256',config.sessionKey).update(key).digest('hex');
        const result=await distributedWindow('calendaria:v1:rate:'+code+':'+windowMs+':'+digest,windowMs);
        const retry=Math.max(1,Math.ceil(result.remainingMs/1000));
        res.setHeader('RateLimit-Limit',String(max));
        res.setHeader('RateLimit-Remaining',String(Math.max(0,max-result.count)));
        res.setHeader('RateLimit-Reset',String(Math.ceil((Date.now()+result.remainingMs)/1000)));
        if(result.count>max){res.setHeader('Retry-After',String(retry));return res.status(429).json({error:{code,message:'Has realizado demasiadas solicitudes. Intenta nuevamente más tarde.'}});}
        return next();
      }catch(error){return next(error);}
    }
    let bucket = buckets.get(key);

    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
      buckets.set(key, bucket);
    }

    bucket.count += 1;
    const remaining = Math.max(0, max - bucket.count);
    const retryAfter = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));

    res.setHeader('RateLimit-Limit', String(max));
    res.setHeader('RateLimit-Remaining', String(remaining));
    res.setHeader('RateLimit-Reset', String(Math.ceil(bucket.resetAt / 1000)));

    if (bucket.count > max) {
      res.setHeader('Retry-After', String(retryAfter));
      return res.status(429).json({
        error: {
          code,
          message: 'Has realizado demasiadas solicitudes. Intenta nuevamente más tarde.',
        },
      });
    }

    return next();
  };
}

module.exports = { createRateLimiter };
