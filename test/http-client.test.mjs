
import test from 'node:test';
import assert from 'node:assert/strict';
import { request } from '../public/js/http-client.js';

test('shared HTTP client attaches CSRF only to writes and retains same-origin credentials', async t => {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    return new Response(JSON.stringify({ ok: true }));
  };
  await request('/api/session', {}, 'test-token');
  await request('/api/preferences/event-types', { method: 'put', body: '{}' }, 'test-token');
  assert.equal(calls[0].options.headers.get('X-CSRF-Token'), null);
  assert.equal(calls[1].options.headers.get('X-CSRF-Token'), 'test-token');
  assert.equal(calls[1].options.headers.get('Content-Type'), 'application/json');
  assert.equal(calls[1].options.credentials, 'same-origin');
  assert.equal(calls[1].options.method, 'PUT');
});
test('shared HTTP client retains server errors and dispatches auth-expired notification', async t => {
  const original = globalThis.fetch, oldWindow = globalThis.window;
  t.after(() => { globalThis.fetch = original; if (oldWindow === undefined) delete globalThis.window; else globalThis.window = oldWindow; });
  const events = [];
  globalThis.window = { dispatchEvent: event => events.push(event.type) };
  globalThis.fetch = async () => new Response(JSON.stringify({ error: { code:'AUTH_REQUIRED', message:'Expired', requestId:'test-id' } }), { status:401 });
  await assert.rejects(request('/api/session'), { code:'AUTH_REQUIRED', requestId:'test-id', status:401 });
  assert.deepEqual(events, ['calendaria:session-expired']);
});
