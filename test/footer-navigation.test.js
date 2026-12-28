'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.join(__dirname, '..');
const welcome = fs.readFileSync(path.join(root, 'public', 'welcome.html'), 'utf8');
const privacy = fs.readFileSync(path.join(root, 'public', 'privacy.html'), 'utf8');
const terms = fs.readFileSync(path.join(root, 'public', 'terms.html'), 'utf8');
const app = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');

const requiredRoutes = [
  'href="/"',
  'href="/welcome"',
  'href="/privacy.html"',
  'href="/terms.html"',
  'github.com/aiirvizionz/CalendarIA',
];

test('welcome, privacy and terms expose the same footer destinations', () => {
  for (const route of requiredRoutes) {
    assert.ok(welcome.includes(route));
    assert.ok(privacy.includes(route));
    assert.ok(terms.includes(route));
  }
});

test('terms page reflects the current CalendarIA product and legal context', () => {
  assert.match(terms, /Términos de servicio/);
  assert.match(terms, /Última actualización: 19 de septiembre de 2026/);
  assert.match(terms, /Google Calendar es la fuente de verdad/);
  assert.match(terms, /la IA propone y el usuario decide/i);
  assert.match(terms, /Google Gemini API/);
  assert.match(terms, /Supabase/);
  assert.match(terms, /Sentry/);
  assert.match(terms, /https:\/\/calendaria\.dev\/terms\.html/);
  assert.match(terms, /href="\/privacy\.html"/);
});

test('main application contains the final footer directly in HTML', () => {
  const footer=app.match(/<footer class="calendar-footer">[\s\S]*?<\/footer>/)[0];
  for (const route of requiredRoutes) assert.ok(footer.includes(route));
});

test('legal pages share the CalendarIA theme palette and saved preference', () => {
  const style = fs.readFileSync(path.join(root, 'public', 'privacy-dark.css'), 'utf8');
  const themeScript = fs.readFileSync(path.join(root, 'public', 'js', 'legal-theme.js'), 'utf8');
  for (const page of [privacy, terms]) {
    assert.match(page, /<html[^>]*data-calendar-theme="dark"/);
    assert.match(page, /<script src="\/js\/legal-theme\.js"><\/script>/);
    assert.match(page, /href="\/privacy-dark\.css\?v=3"/);
    assert.doesNotMatch(page, /class="ambient /);
  }
  const shared = fs.readFileSync(path.join(root, 'public', 'visual.css'), 'utf8');
  assert.ok(shared.includes('html[data-calendar-theme="dark"]'));
  assert.ok(shared.includes('--paper: #161d2c'));
  assert.ok(shared.includes('--paper: #fff'));
  assert.ok(style.includes('background: var(--paper)'));
  for (const page of [privacy, terms]) {
    assert.ok(page.includes('href="/visual.css"'));
    const links = [...page.matchAll(/href="#(seccion-\d+)"/g)];
    assert.equal(links.length, page.match(/<h2>/g).length);
    for (const [, id] of links) assert.ok(page.includes('id="' + id + '"'));
  }
  assert.match(style, /\.policy-card/);
  assert.match(themeScript, /calendaria:theme/);
  assert.match(themeScript, /prefers-color-scheme: dark/);
  assert.match(themeScript, /addEventListener\('storage'/);
});
