'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const publicRoot = path.join(__dirname, '..', 'public');
const read = name => fs.readFileSync(path.join(publicRoot,name),'utf8');

test('el footer definitivo está presente en HTML sin reemplazo tardío ni prototipo', () => {
  const html = read('index.html');
  assert.match(html, /href="\/unified-footer\.css"/);
  assert.match(html, /class="calendar-footer"/);
  assert.match(html, /class="calendar-footer-inner"/);
  assert.match(html, /class="calendar-footer-brand"/);
  assert.match(html, /href="\/privacy\.html"/);
  assert.match(html, /David Alejandro Lopez Huerta/);
  assert.doesNotMatch(html, /class="(?:site-footer|footer-panel|footer-identity)"|href="\/footer\.css"/);
  assert.equal(fs.existsSync(path.join(publicRoot,'footer.css')),false);
  assert.equal(fs.existsSync(path.join(publicRoot,'js/shared-footer.js')),false);
});
test('el footer definitivo conserva layout, hover y adaptación móvil',()=>{
  const css=read('unified-footer.css');
  assert.match(css,/\.calendar-footer\s*\{/);
  assert.match(css,/\.calendar-footer-inner\s*\{/);
  assert.match(css,/grid-template-columns:\s*1fr auto 1fr/);
  assert.match(css,/\.calendar-footer-link:hover\s*\{/);
  assert.match(css,/@media \(max-width: 760px\)/);
  assert.match(css,/@media \(max-width: 390px\)/);
});
