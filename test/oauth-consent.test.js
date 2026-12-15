'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createAuthorizationRequest, resolveLoginRefreshToken } = require('../src/services/google');

test('normal OAuth leaves consent to Google; recovery forces it with new state and PKCE', () => {
  const normal = createAuthorizationRequest();
  const retry = createAuthorizationRequest({ forceConsent: true });
  const url = new URL(normal.url);
  assert.equal(url.searchParams.has('prompt'), false);
  assert.equal(url.searchParams.get('access_type'), 'offline');
  assert.equal(url.searchParams.get('include_granted_scopes'), 'true');
  assert.equal(new URL(retry.url).searchParams.get('prompt'), 'consent');
  assert.notEqual(normal.state, retry.state);
  assert.notEqual(normal.verifier, retry.verifier);
});

test('reuse only a verified matching grant; invalid token triggers recovery; temporary failure does not', async t => {
  const original = global.fetch;
  t.after(() => { global.fetch = original; });
  let status = 200, calls = 0;
  global.fetch = async () => {
    calls++;
    return new Response(JSON.stringify(status === 200 ? {access_token:'renewed'} : {error:status===400?'invalid_grant':'server_error'}), {status});
  };
  const grant = {sub:'one', refreshToken:'saved'};
  assert.equal(await resolveLoginRefreshToken({refresh_token:'new'}, {sub:'one'}, grant), 'new');
  assert.equal(await resolveLoginRefreshToken({}, {sub:'two'}, grant), '');
  assert.equal(calls,0);
  assert.equal(await resolveLoginRefreshToken({}, {sub:'one'}, grant), 'saved');
  status=400;
  assert.equal(await resolveLoginRefreshToken({}, {sub:'one'}, grant), '');
  status=503;
  await assert.rejects(resolveLoginRefreshToken({}, {sub:'one'}, grant), {code:'GOOGLE_REFRESH_UNAVAILABLE'});
});
