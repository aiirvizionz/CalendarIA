'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');

function read(path) {
  return fs.readFileSync(path, 'utf8');
}

test('la interfaz definitiva y sus hojas de estilo se cargan antes de revelar la aplicación', () => {
  const api = read('public/js/api.js');
  const html = read('public/index.html');
  assert.match(api, /import '\.\/events-view-ui\.js';/);
  assert.match(api, /import '\.\/category-gestures-ui\.js';/);
  assert.doesNotMatch(api, /void import\(/);
  for(const file of ['events-view.css','desktop-color-palette.css','category-gestures.css']){
    assert.ok(html.includes('data-app-style href="/'+file+'"'));
  }
});

test('la vista de eventos agrupa los modos en un selector nativo y precarga meses', () => {
  const ui = read('public/js/events-view-ui.js');
  const css = read('public/events-view.css');
  assert.match(ui, /switcher = document\.createElement\('select'\)/);
  assert.match(ui, /'aria-label', 'Vista de agenda'/);
  assert.match(ui, /week: 'Semana', timeline: 'Cronología', list: 'Lista', calendar: 'Mes'/);
  assert.match(ui, /showAgenda\(switcher\.value\)/);
  assert.match(ui, /monthCache:\s*new Map\(\)/);
  assert.match(ui, /function preloadCalendar\(\)/);
  assert.match(ui, /view=calendar&month=/);
  assert.match(ui, /state\.monthCache\.has\(key\)/);
  assert.match(ui, /eventsCalendarPrev/);
  assert.match(ui, /eventsCalendarNext/);
  assert.match(css, /\.events-view-switch\s*\{[^}]*min-height:\s*44px/);
  assert.doesNotMatch(css, /\.events-view-button\s*\{[\s\S]{0,160}width:\s*38px/);
});

test('el panel de eventos se vuelve claro y la paleta visual solo se aplica en escritorio', () => {
  const eventsCss = read('public/events-view.css');
  const paletteCss = read('public/desktop-color-palette.css');
  assert.match(eventsCss, /\.events-card\s*\{/);
  assert.match(eventsCss, /background:\s*#f5f2ed\s*!important/);
  assert.match(eventsCss, /events-view-switch/);
  assert.match(paletteCss, /@media \(min-width: 901px\)/);
  assert.match(paletteCss, /grid-template-columns:\s*repeat\(6, 1fr\)/);
});

test('el endpoint mensual se mantiene separado de la lista normal', () => {
  const server = read('server.js');
  assert.match(server, /listCalendarMonthEvents/);
  assert.match(server, /req\.query\.view/);
  assert.match(server, /req\.query\.month/);
  assert.match(server, /listCalendarEvents\(accessToken, timeZone\)/);
});

test('el editor móvil de categorías usa secciones expandibles y acciones explícitas', () => {
  const ui = read('public/js/category-gestures-ui.js');
  const css = read('public/category-gestures.css');
  const baseUi = read('public/js/event-categories-ui.js');
  assert.match(ui, /category-mobile-summary/);
  assert.match(ui, /category-mobile-details/);
  assert.match(ui, /category-mobile-confirm/);
  assert.match(ui, /Confirmar eliminación/);
  assert.match(ui, /Arrastra para reordenar la categoría/);
  assert.match(ui, /row.classList.contains\('event-category-desktop-row'\)/);
  assert.match(baseUi, /has-unsaved-categories/);
  assert.match(css, /\.category-mobile-details\[hidden\]/);
  assert.match(css, /\.category-mobile-summary/);
  assert.doesNotMatch(ui, /SWIPE_DELETE_MIN/);
});

test('el menú inicia con la barra lista y Categorías regresa por el botón de Inicio', () => {
  const nav = read('public/js/navigation.js');
  const dock = read('public/js/experience.js');
  const categories = read('public/js/event-categories-ui.js');
  assert.match(nav, /'calendaria:dock-ready', initNavigation, \{once:true\}/);
  assert.match(dock, /document\.body\.append\(nav\);[\s\S]*calendaria:dock-ready/);
  assert.match(dock, /if \(recording\(\)\) event\.stopImmediatePropagation\(\)/);
  assert.match(categories, /eventCategoriesBackButton.*\[data-dock="home"\]/);
  assert.match(categories, /id="eventCategoriesTitle" tabindex="-1"/);
  assert.match(nav, /back\?\.getClientRects\(\)\.length/);
});
