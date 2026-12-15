'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const serverSource = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

test('el inicio normal no fuerza consentimiento y la recuperación solo se intenta una vez', () => {
  const start = serverSource.match(/app\.get\('\/api\/auth\/google\/start'[\s\S]*?\n\}\);/)[0];
  assert.match(start, /beginGoogleAuthorization\(res\)/);
  assert.doesNotMatch(start, /readGrantForLogin|prompt|consent/);
  assert.match(serverSource, /if \(!oauthState\.consentRetried\) return beginGoogleAuthorization\(res, true\)/);
  assert.match(serverSource, /consentRetried: forceConsent/);
});

test('cerrar sesión no revoca Google y desconectar sí lo hace', () => {
  const logoutRoute = serverSource.match(/app\.post\('\/api\/auth\/logout'[\s\S]*?\n\}\);/);
  const disconnectRoute = serverSource.match(/app\.post\('\/api\/auth\/google\/disconnect'[\s\S]*?\n\}\);/);

  assert.ok(logoutRoute);
  assert.doesNotMatch(logoutRoute[0], /revokeToken/);
  assert.ok(disconnectRoute);
  assert.match(disconnectRoute[0], /clearGoogleGrant\(res, req\)/);
  assert.match(disconnectRoute[0], /await deleteEventTypes\(accessToken\)/);
  assert.match(disconnectRoute[0], /await revokeToken\(req\.session\.refreshToken \|\| accessToken\)/);
});
