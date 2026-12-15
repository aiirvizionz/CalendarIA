'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createAiBudget}=require('../src/lib/ai-budget');
test('budget enforces concurrency, per-account and shared local daily limits',async()=>{
 let clock=Date.UTC(2026,11,15);
 const reserve=createAiBudget({now:()=>clock,perUser:2,globalLimit:3});
 const first=await reserve('one');
 await assert.rejects(reserve('one'),{code:'AI_BUSY'});
 first();(await reserve('one'))();
 await assert.rejects(reserve('one'),{code:'AI_DAILY_LIMIT'});
 (await reserve('two'))();
 await assert.rejects(reserve('three'),{code:'AI_GLOBAL_LIMIT'});
 clock+=86400000;(await reserve('one'))();
});
test('strict shared quota fails closed when Redis is unavailable and releases slot',async()=>{
 let available=false;
 const reserve=createAiBudget({shared:true,strict:true,command:async args=>{assert.equal(args[0],'EVAL');if(!available)throw Error('offline');return 0;}});
 await assert.rejects(reserve('one'),{code:'AI_BUDGET_UNAVAILABLE'});
 available=true;(await reserve('one'))();
});
