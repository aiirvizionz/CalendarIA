'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ui = fs.readFileSync('public/js/event-categories-ui.js', 'utf8');
const css = fs.readFileSync('public/event-categories.css', 'utf8');
const gestures = fs.readFileSync('public/js/category-gestures-ui.js', 'utf8');
const palette = fs.readFileSync('public/js/google-colors.mjs', 'utf8');

test('desktop master/detail has an independent responsive layout and preserves mobile gestures', () => {
  assert.ok(ui.includes("window.matchMedia('(min-width: 901px)')"));
  assert.ok(ui.includes("desktopMedia.addEventListener('change'"));
  assert.ok(ui.includes('eventCategoriesWorkspace'));
  assert.ok(css.includes('grid-template-columns: minmax(220px, 39fr) minmax(0, 61fr)'));
  assert.ok(gestures.includes("row.classList.contains('event-category-desktop-row')"));
  assert.ok(css.includes('.event-categories-desktop { display: none; }'));
});

test('desktop editor updates a single category draft and uses the full supported color palette', () => {
  assert.ok(ui.includes("rowName.dispatchEvent(new Event('input', { bubbles: true }))"));
  assert.ok(ui.includes('category.googleColorId = color.id'));
  assert.ok(ui.includes('rowColorName.textContent = color.label'));
  assert.ok(ui.includes('for (const color of GOOGLE_EVENT_COLORS)'));
  assert.equal((palette.match(/\{ id: \d+, label:/g) || []).length, 11);
  assert.ok(ui.includes('buildCategoryPayload(state.draft)'));
  assert.doesNotMatch(ui, /window\.location\.reload/);
  assert.match(ui, /event-categories-add[\s\S]*eventCategoriesAddButton[\s\S]*event-categories-actions[\s\S]*eventCategoriesSaveButton/);
  assert.ok(ui.includes("deleteButton.addEventListener('click', () => row.querySelector('.event-category-delete')?.click())"));
});

test('categories fits the same desktop viewport and scrolls only its content', () => {
  const nav = fs.readFileSync('public/navigation.css', 'utf8');
  assert.match(nav, /body\.is-categories-view > \.app-shell > #eventCategoriesSection\s*\{[^}]*display:\s*flex\s*!important;[^}]*height:\s*auto;[^}]*max-height:\s*100%;[^}]*overflow-y:\s*auto/);
  assert.match(nav, /#eventCategoriesSection > \.event-categories-editor\s*\{[^}]*flex:\s*0 1 auto;[^}]*min-height:\s*0/);
  assert.match(nav, /#eventCategoriesSection \.event-categories-workspace\.is-desktop-editor\s*\{[^}]*grid-template-rows:\s*minmax\(0, 1fr\);[^}]*align-items:\s*start/);
  assert.match(nav, /#eventCategoriesSection \.is-desktop-editor > \.event-categories-list-panel,\s*#eventCategoriesSection \.is-desktop-editor > \.event-category-desktop-detail\s*\{[^}]*max-height:\s*100%;[^}]*overflow-y:\s*auto/);
  assert.match(nav, /#eventCategoriesSection \.event-categories-actions,[\s\S]*?#eventCategoriesSection #eventCategoriesRetryButton\s*\{\s*flex:\s*0 0 auto/);
  assert.match(nav, /@media \(min-width: 901px\) and \(max-height: 550px\)/);
  assert.match(ui, /const scrollable = desktopMedia\.matches/);
  assert.match(ui, /\(scrollable \|\| window\)\.scrollBy/);
  assert.match(ui, /lastElementChild\?\.scrollIntoView/);
});
