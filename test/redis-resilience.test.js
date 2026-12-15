
'use strict';
process.env.ENABLE_REDIS_SESSIONS='true';
process.env.UPSTASH_REDIS_REST_URL='https://redis.example.test';
process.env.UPSTASH_REDIS_REST_TOKEN='mock-token';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createRedisClient,unavailable}=require('../src/lib/redis-rest');
const {createRateLimiter}=require('../src/lib/rate-limit');
const {setSession,readSession,clearSession,setGoogleGrant,readGoogleGrant,clearGoogleGrant}=require('../src/lib/session');
test('circuit opens, suppresses repeated requests and recovers with one probe',async()=>{
  let clock=0,calls=0,healthy=false;
  const events=[];
  const client=createRedisClient({url:'https://redis.example.test',token:'secret',now:()=>clock,cooldownMs:100,report:e=>events.push(e),transport:async()=>{
    calls++;return healthy?{ok:true,json:async()=>({result:'PONG'})}:{ok:false,status:401};
  }});
  await assert.rejects(client.command(['PING']),{code:'REDIS_UNAVAILABLE'});
  await assert.rejects(client.command(['PING']),{code:'REDIS_UNAVAILABLE'});
  assert.equal(calls,1);assert.equal(client.status(),'unavailable');
  clock=100;healthy=true;
  const probe=client.command(['PING']);
  await assert.rejects(client.command(['PING']),{code:'REDIS_UNAVAILABLE'});
  assert.equal(await probe,'PONG');assert.equal(client.status(),'available');
  assert.equal(calls,2);assert.equal(events[0].reason,'authentication_or_permission');
  assert.doesNotMatch(JSON.stringify(events),/secret|redis.example/);
});
test('local limits remain enforced during outage and recovery',async()=>{
  let clock=0,healthy=true,calls=0;
  const limit=createRateLimiter({windowMs:1000,max:2,keyFn:req=>req.ip,distributed:true,now:()=>clock,sharedWindow:async()=>{
    calls++;if(!healthy)throw unavailable();return {count:1,remainingMs:1000};
  }});
  async function hit(ip='one'){
    const res={headers:{},statusCode:200,setHeader(k,v){this.headers[k]=v;},status(v){this.statusCode=v;return this;},json(){}};
    await limit({ip},res,error=>{if(error)throw error;});return res;
  }
  assert.equal((await hit()).statusCode,200);
  healthy=false;assert.equal((await hit()).statusCode,200);
  healthy=true;assert.equal((await hit()).statusCode,429);
  assert.equal(calls,2);assert.equal((await hit('two')).statusCode,200);
  clock=1001;assert.equal((await hit()).statusCode,200);
});
test('remote outage never authorizes stale session; fresh sessions are temporary and revocable',async t=>{
  const original=global.fetch;t.after(()=>{global.fetch=original;});
  const records=new Map();let healthy=true;
  global.fetch=async(_url,options)=>{
    if(!healthy)throw new Error('network');
    const [op,key,value]=JSON.parse(options.body);let result=null;
    if(op==='SET'){records.set(key,value);result='OK';}
    if(op==='GET')result=records.get(key)||null;
    if(op==='DEL')result=Number(records.delete(key));
    return {ok:true,json:async()=>({result})};
  };
  const response=()=>({headers:[],append(_k,v){this.headers.push(v);}});
  const req=res=>({headers:{cookie:res.headers[0].split(';')[0]}});
  const data={user:{sub:'user'},csrfToken:'csrf',accessToken:'access',refreshToken:'refresh'};
  const remote=response();const stored=await setSession(remote,data);
  assert.ok(stored._redisId);
  healthy=false;
  await assert.rejects(readSession(req(remote)),{code:'REDIS_UNAVAILABLE'});
  await assert.rejects(setSession(response(),stored),{code:'REDIS_UNAVAILABLE'});
  const fresh=response();const temp=await setSession(fresh,data);
  assert.ok(temp._localId);assert.ok(temp.expiresAt<=Date.now()+3600000);
  assert.equal((await readSession(req(fresh))).accessToken,'access');
  const grant=response();await setGoogleGrant(grant,{sub:'user',refreshToken:'refresh'});
  const persistentGrant=await readGoogleGrant(req(grant));
  assert.equal(persistentGrant.sub,'user');
  assert.equal(persistentGrant.storage,'browser-grant');
  assert.match(grant.headers[0],/Max-Age=15552000/);
  assert.match(grant.headers[0],/HttpOnly/);
  assert.doesNotMatch(grant.headers[0],/refresh/);
  const modulePath=require.resolve('../src/lib/session');
  delete require.cache[modulePath];
  const restarted=require(modulePath);
  assert.equal((await restarted.readGoogleGrant(req(grant))).refreshToken,'refresh');
  assert.equal(await restarted.readSession(req(fresh)),null);
  await clearSession(req(fresh),response());
  assert.equal(await readSession(req(fresh)),null);
  await assert.rejects(setSession(response(),temp),{code:'AUTH_REQUIRED'});
  await clearGoogleGrant(response(),req(grant));
  // Clearing a browser grant removes the cookie, as in the default storage mode.
  const cleared=response();
  await clearGoogleGrant(cleared,req(grant));
  assert.match(cleared.headers[0],/Max-Age=0/);
  assert.equal(await readGoogleGrant(req(cleared)),null);
  const rejected=response();
  await assert.rejects(clearSession(req(remote),rejected),{code:'REDIS_UNAVAILABLE'});
  assert.equal(rejected.headers.length,0);
});
