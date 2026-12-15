import test from 'node:test';
import assert from 'node:assert/strict';
import {validateTokenClaims,readLimitedJson} from '../supabase/functions/event-types/token-claims.mjs';
test('Google token audience, presenter, scope and expiry must match',()=>{
 const client='example.apps.googleusercontent.com';
 const valid={aud:client,azp:client,scope:'openid https://www.googleapis.com/auth/calendar.events',expires_in:'100'};
 assert.equal(validateTokenClaims(valid,client),true);
 for(const claims of [{...valid,aud:'other'},{...valid,azp:'other'},{...valid,scope:'openid'},{...valid,expires_in:0}])assert.equal(validateTokenClaims(claims,client),false);
 assert.equal(validateTokenClaims(valid,''),false);
});
test('edge body limit works with and without declared length',async()=>{
 assert.deepEqual(await readLimitedJson(new Request('https://example.test',{method:'PUT',body:'{"a":1}'})),{a:1});
 await assert.rejects(readLimitedJson(new Request('https://example.test',{method:'PUT',body:'x'.repeat(200)}),100),{status:413});
});
