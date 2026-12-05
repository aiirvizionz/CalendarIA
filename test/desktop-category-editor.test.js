'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ui = fs.readFileSync('public/js/event-categories-ui.js', 'utf8');
const css = fs.readFileSync('public/event-categories.css', 'utf8');
const gestures = fs.readFileSync('public/js/category-gestures-ui.js', 'utf8');
const save = fs.readFileSync('public/js/event-categories-save.js', 'utf8');

test('desktop master/detail has an independent responsive layout and preserves mobile gestures', () => {
  assert.ok(ui.includes("window.matchMedia('(min-width: 901px)')"));
  assert.ok(ui.includes("desktopMedia.addEventListener('change'"));
  assert.ok(ui.includes('eventCategoriesWorkspace'));
  assert.ok(css.includes('grid-template-columns: minmax(220px, 39fr) minmax(0, 61fr)'));
  assert.ok(gestures.includes("row.classList.contains('event-category-desktop-row')"));
  assert.ok(css.includes('.event-categories-desktop { display: none; }'));
});

test('desktop editor preserves the single canonical row save contract and the full supported color palette', () => {
  assert.ok(ui.includes("rowName.dispatchEvent(new Event('input', { bubbles: true }))"));
  assert.ok(ui.includes('category.googleColorId = color.id'));
  assert.ok(ui.includes('rowColorName.textContent = color.label'));
  assert.ok(ui.includes('for (const color of GOOGLE_EVENT_COLORS)'));
  assert.equal((ui.match(/\{ id: \d+, label:/g) || []).length, 11);
  assert.ok(save.includes("row.querySelector('.event-category-name')"));
  assert.ok(save.includes("row.querySelector('.event-category-color-name')"));
  assert.ok(ui.includes("deleteButton.addEventListener('click', () => row.querySelector('.event-category-delete')?.click())"));
});
