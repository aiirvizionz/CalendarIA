'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const read = (file) => fs.readFileSync(file, 'utf8');

const vm = require('node:vm');

test('switching the single workspace hides the inactive pane and preserves drafts at every width', () => {
  const panels = { mobileComposer: { draft: 'Examen' }, mobileEvents: {} };
  const body = { dataset: {} };
  const context = vm.createContext({ document: { body, getElementById: id => panels[id] } });
  const source = read('public/js/mobile-home.js').replace('export function', 'function');
  vm.runInContext(source, context);
  for (const mode of ['create', 'events', 'create']) {
    context.activatePanel(mode);
    assert.equal(body.dataset.pane, mode);
    for (const prop of ['hidden', 'inert']) {
      assert.equal(panels.mobileComposer[prop], mode === 'events');
      assert.equal(panels.mobileEvents[prop], mode === 'create');
    }
  }
  assert.equal(panels.mobileComposer.draft, 'Examen');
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

test('one fixed bottom navigation serves mobile and desktop', () => {
  const html = read('public/index.html');
  const js = read('public/js/experience.js');
  const css = read('public/experience.css');
  assert.doesNotMatch(html, /mobile-home-nav|mobileNavToggle|appSidebar/);
  assert.equal((js.match(/nav\.id='mainDock'/g) || []).length, 1);
  for (const label of ['Inicio', 'Agenda', 'Crear', 'Resumen', 'Menú']) {
    assert.ok(js.includes("'" + label + "'"));
  }
  assert.match(js, /aria-current/);
  assert.match(js, /'aria-controls','appMenu'/);
  assert.match(css, /\.cal-dock\s*\{[^}]*position:\s*fixed;[^}]*grid-template-columns:\s*repeat\(5,/);
  assert.match(css, /\.cal-dock button\s*\{[^}]*min-height:\s*52px/);
  assert.match(css, /env\(safe-area-inset-bottom/);
});
