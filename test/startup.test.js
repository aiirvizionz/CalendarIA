'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

function startServer(env) {
  const child = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', (chunk) => { stdout += chunk; });
  child.stderr.on('data', (chunk) => { stderr += chunk; });

  return { child, output: () => ({ stdout, stderr }) };
}

async function waitForServer(processState, timeoutMs = 8000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    const { child, output } = processState;
    if (child.exitCode !== null) {
      const logs = output();
      throw new Error(`El servidor terminó antes de iniciar.\n${logs.stdout}\n${logs.stderr}`);
    }
    if (output().stdout.includes('"event":"server_started"')) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error('El servidor no inició dentro del tiempo esperado');
}

test('producción inicia sin proveedores externos y reporta estado degradado', async (t) => {
  const port = 41000 + Math.floor(Math.random() * 10000);
  const env = {
    ...process.env,
      GEMINI_API_KEY: '',
      GOOGLE_API_KEY: '',
      API_KEY_GEMINI: '',
      GOOGLE_OAUTH_CLIENT_ID: '',
      GOOGLE_AUTH_API_KEY: '',
      GOOGLE_OAUTH_CLIENT_SECRET: '',
    NODE_ENV: 'production',
    PORT: String(port),
    APP_BASE_URL: `http://127.0.0.1:${port}`,
    SESSION_SECRET: 'test-session-secret-with-more-than-32-bytes-123456',
  };

  delete env.GEMINI_API_KEY;
  delete env.GOOGLE_API_KEY;
  delete env.API_KEY_GEMINI;
  delete env.GOOGLE_OAUTH_CLIENT_ID;
  delete env.GOOGLE_AUTH_API_KEY;
  delete env.GOOGLE_OAUTH_CLIENT_SECRET;

  const processState = startServer(env);
  t.after(() => {
    if (processState.child.exitCode === null) processState.child.kill('SIGTERM');
  });

  await waitForServer(processState);

  const response = await fetch(`http://127.0.0.1:${port}/health`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    ok: true,
    service: 'calendaria',
    integrations: {
      gemini: false,
      google: false,
    },
  });
});

test('sirve el sitemap, las URLs canónicas y las directivas de indexación', async (t) => {
  const port = 41000 + Math.floor(Math.random() * 10000);
  const localOrigin = `http://127.0.0.1:${port}`;
  const processState = startServer({
    ...process.env,
    NODE_ENV: 'test',
    PORT: String(port),
    APP_BASE_URL: localOrigin,
  });
  t.after(() => processState.child.kill('SIGTERM'));
  await waitForServer(processState);

  const origin = 'https://calendaria.dev';
  const publicPages = ['/', '/welcome', '/privacy.html', '/terms.html'];
  const sitemap = await fetch(`${localOrigin}/sitemap.xml`);
  assert.equal(sitemap.status, 200);
  assert.match(sitemap.headers.get('content-type'), /(?:application|text)\/xml/);
  const locations = [...(await sitemap.text()).matchAll(/<loc>([^<]+)<\/loc>/g)];
  assert.deepEqual(locations.map((match) => match[1]), publicPages.map((page) => origin + page));

  const robots = await fetch(`${localOrigin}/robots.txt`);
  assert.equal(robots.status, 200);
  assert.match(robots.headers.get('content-type'), /text\/plain/);
  assert.ok((await robots.text()).includes(`Sitemap: ${origin}/sitemap.xml`));

  for (const page of publicPages) {
    const response = await fetch(localOrigin + page, { redirect: 'manual' });
    assert.equal(response.status, 200, page);
    assert.equal(response.headers.get('x-robots-tag'), null, page);
    const html = await response.text();
    assert.ok(html.includes(`rel="canonical" href="${origin}${page}"`), page);
    assert.ok(html.includes(`property="og:url" content="${origin}${page}"`), page);
    assert.ok(html.includes('property="og:image:type" content="image/png"'), page);
  }

  const home = await (await fetch(localOrigin)).text();
  const jsonLd = JSON.parse(home.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  assert.deepEqual(jsonLd['@graph'].map((entry) => entry['@type']), ['WebSite', 'WebApplication']);

  for (const [alias, target] of [
    ['/index.html', '/'],
    ['/welcome.html?ref=footer', '/welcome?ref=footer'],
    ['/privacy', '/privacy.html'],
    ['/terms', '/terms.html'],
  ]) {
    const response = await fetch(localOrigin + alias, { redirect: 'manual' });
    assert.equal(response.status, 301, alias);
    assert.equal(response.headers.get('location'), target, alias);
  }

  for (const route of ['/categorias', '/offline.html', '/?auth=success', '/api/session', '/health']) {
    const response = await fetch(localOrigin + route);
    assert.equal(response.status, 200, route);
    assert.equal(response.headers.get('x-robots-tag'), 'noindex', route);
  }

  const unknownPage = await fetch(`${localOrigin}/pagina-inexistente`, { headers: { Accept: 'text/html' } });
  assert.equal(unknownPage.status, 404);
});

test('acepta temporalmente los nombres históricos de Gemini y Google Client ID', () => {
  const code = `
    const config = require('./src/config');
    process.stdout.write(JSON.stringify({
      geminiApiKey: config.geminiApiKey,
      googleClientId: config.googleClientId,
      integrations: config.integrations,
    }));
  `;

  const child = spawn(process.execPath, ['-e', code], {
    cwd: ROOT,
    env: {
      ...process.env,
      GEMINI_API_KEY: '',
      GOOGLE_API_KEY: '',
      API_KEY_GEMINI: '',
      GOOGLE_OAUTH_CLIENT_ID: '',
      GOOGLE_AUTH_API_KEY: '',
      GOOGLE_OAUTH_CLIENT_SECRET: '',
      NODE_ENV: 'production',
      SESSION_SECRET: 'test-session-secret-with-more-than-32-bytes-123456',
      API_KEY_GEMINI: 'legacy-gemini-key',
      GOOGLE_AUTH_API_KEY: 'legacy-google-client-id',
      GOOGLE_OAUTH_CLIENT_SECRET: 'google-client-secret',
      GEMINI_API_KEY: '',
      GOOGLE_API_KEY: '',
      GOOGLE_OAUTH_CLIENT_ID: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', (chunk) => { stdout += chunk; });
  child.stderr.on('data', (chunk) => { stderr += chunk; });

  return new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (codeValue) => {
      try {
        assert.equal(codeValue, 0, stderr);
        assert.deepEqual(JSON.parse(stdout), {
          geminiApiKey: 'legacy-gemini-key',
          googleClientId: 'legacy-google-client-id',
          integrations: {
            gemini: true,
            google: true,
          },
        });
        resolve();
      } catch (error) {
        reject(error);
      }
    });
  });
});

test('acepta GOOGLE_API_KEY como alias oficial de Gemini', () => {
  const code = `
    const config = require('./src/config');
    process.stdout.write(config.geminiApiKey);
  `;

  const child = spawn(process.execPath, ['-e', code], {
    cwd: ROOT,
    env: {
      ...process.env,
      GEMINI_API_KEY: '',
      GOOGLE_API_KEY: '',
      API_KEY_GEMINI: '',
      GOOGLE_OAUTH_CLIENT_ID: '',
      GOOGLE_AUTH_API_KEY: '',
      GOOGLE_OAUTH_CLIENT_SECRET: '',
      NODE_ENV: 'production',
      SESSION_SECRET: 'test-session-secret-with-more-than-32-bytes-123456',
      GEMINI_API_KEY: '',
      GOOGLE_API_KEY: 'official-google-api-key-alias',
      API_KEY_GEMINI: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', (chunk) => { stdout += chunk; });
  child.stderr.on('data', (chunk) => { stderr += chunk; });

  return new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (codeValue) => {
      try {
        assert.equal(codeValue, 0, stderr);
        assert.equal(stdout, 'official-google-api-key-alias');
        resolve();
      } catch (error) {
        reject(error);
      }
    });
  });
});

test('Redis caído no bloquea health ni páginas públicas ni una sesión anónima', async t=>{
  const port=41000+Math.floor(Math.random()*10000), origin='http://127.0.0.1:'+port;
  const state=startServer({...process.env,NODE_ENV:'test',PORT:String(port),APP_BASE_URL:origin,ENABLE_REDIS_SESSIONS:'true',ENABLE_DISTRIBUTED_RATE_LIMIT:'true',UPSTASH_REDIS_REST_URL:'http://invalid.example',UPSTASH_REDIS_REST_TOKEN:'test-only'});
  t.after(()=>state.child.kill('SIGTERM'));
  await waitForServer(state);
  const first=await fetch(origin+'/health');
  assert.equal(first.status,200);
  assert.equal((await first.json()).redis,'unknown');
  assert.equal((await fetch(origin)).status,200);
  const anonymous=await fetch(origin+'/api/session');
  assert.equal(anonymous.status,200);
  assert.equal((await anonymous.json()).authenticated,false);
  const health=await fetch(origin+'/health');
  assert.equal(health.status,200);
  assert.equal((await health.json()).redis,'unavailable');
});
