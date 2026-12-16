'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const read = (file) => fs.readFileSync(file, 'utf8');

test('mobile home has an explicit accessible switch but preserves desktop workspace', () => {
  const html = read('public/index.html');
  const js = read('public/js/mobile-home.js');
  const css = read('public/mobile-experience.css');
  assert.match(html, /aria-controls="mobileComposer"/);
  assert.match(html, /aria-controls="mobileEvents"/);
  assert.match(js, /setMobilePane/);
  assert.match(js, /aria-pressed/);
  assert.match(js, /inert = mobile/);
  assert.match(css, /@media \(max-width: 900px\)/);
  assert.match(css, /body\.is-categories-view \.mobile-home-nav/);
});

test('mobile categories are edited with a labelled accordion and confirmation before removal', () => {
  const ui = read('public/js/category-gestures-ui.js');
  const css = read('public/category-gestures.css');
  assert.match(ui, /aria-controls/);
  assert.match(ui, /aria-expanded/);
  assert.match(ui, /category-mobile-details/);
  assert.match(ui, /nativeDelete\.click\(\)/);
  assert.match(ui, /Confirmar eliminación/);
  assert.match(ui, /const wasEditing = row\.contains\(document\.activeElement\)/);
  assert.match(read('public/js/event-categories-ui.js'), /eventCategoriesBackButton/);
  assert.match(css, /category-mobile-confirm\[hidden\]/);
  assert.match(css, /min-height: 44px/);
});

test('mobile save actions are contextual and do not change the Google Calendar save contract', () => {
  const core = read('public/js/event-categories-ui.js');
  const css = read('public/category-gestures.css');
  assert.match(core, /has-unsaved-categories/);
  assert.match(core, /buildCategoryPayload\(state\.draft\)/);
  assert.match(core, /method: 'PUT'/);
  assert.match(css, /has-unsaved-categories \.event-categories-actions/);
});
