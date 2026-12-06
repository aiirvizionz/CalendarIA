'use strict';
process.env.ENABLE_REDIS_SESSIONS='true';
process.env.UPSTASH_REDIS_REST_URL='https://redis.example.test';
process.env.UPSTASH_REDIS_REST_TOKEN='mock-test-token';
const test=require('node:test');
const assert=require('node:assert/strict');
const {setSession,readSession,clearSession,setGoogleGrant,readGoogleGrant,clearGoogleGrant}=require('../src/lib/session');
test('remote session stores encrypted payload and revokes stale reference',async t=>{
  const previous=global.fetch; t.after(()=>{global.fetch=previous;});
  const data=new Map(),commands=[];
  global.fetch=async(url,options)=>{
    const cmd=JSON.parse(options.body);commands.push(cmd);
    let result=null;
    if(cmd[0]==='SET'){if(!cmd.includes('XX')||data.has(cmd[1])){data.set(cmd[1],cmd[2]);result='OK';}}
    if(cmd[0]==='GET')result=data.get(cmd[1])||null;
    if(cmd[0]==='DEL')result=Number(data.delete(cmd[1]));
    return {ok:true,json:async()=>({result})};
  };
  const res={headers:[],append(_name,value){this.headers.push(value);}};
  const session=await setSession(res,{user:{sub:'account'},csrfToken:'csrf',accessToken:'secret-access',refreshToken:'secret-refresh'});
  const req={headers:{cookie:res.headers[0].split(';')[0]}};
  assert.equal((await readSession(req)).accessToken,'secret-access');
  assert.ok(commands[0].includes('2592000'));
  assert.doesNotMatch([...data.values()][0],/secret-access|secret-refresh/);
  const grantRes={headers:[],append(_name,value){this.headers.push(value);}};
  await setGoogleGrant(grantRes,{sub:'account',refreshToken:'secret-refresh'});
  const grantReq={headers:{cookie:grantRes.headers[0].split(';')[0]}};
  assert.equal((await readGoogleGrant(grantReq)).refreshToken,'secret-refresh');
  await clearSession(req,res);assert.equal(await readSession(req),null);
  await assert.rejects(setSession(res,session),{code:'AUTH_REQUIRED'});
  await clearGoogleGrant(grantRes,grantReq);assert.equal(await readGoogleGrant(grantReq),null);
});
