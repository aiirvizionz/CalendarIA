'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');

const nav = fs.readFileSync('public/js/navigation.js', 'utf8');
const css = fs.readFileSync('public/event-categories.css', 'utf8');

function setup(saved, systemDark = false) {
  const storage = new Map(saved ? [['calendaria:theme', saved]] : []);
  const button = { innerHTML: '', title: '', attrs: {}, setAttribute(k,v) { this.attrs[k] = v; } };
  const sheet = { disabled: false };
  const html = { dataset: {}, style: {} };
  const media = { matches: systemDark, addEventListener() {} };
  const document = {
    documentElement: html,
    readyState: 'loading',
    querySelector(selector) {
      if (selector.includes('dark-theme.css')) return sheet;
      if (selector.includes('data-nav="theme"')) return button;
      return null;
    },
    getElementById() { throw Error('Theme toggle must not open a dialog'); }
  };
  const window = {
    localStorage: { getItem: k => storage.get(k), setItem: (k,v) => storage.set(k,v) },
    matchMedia: () => media,
    addEventListener() {}
  };
  const ctx = vm.createContext({ window, document });
  vm.runInContext(nav, ctx);
  return { storage, button, sheet, html, click: () => vm.runInContext("navigate('theme')",ctx) };
}
test('theme action toggles immediately, updates the opposite icon and persists without a modal', () => {
  const {storage,button,sheet,html,click}=setup('dark');
  assert.equal(html.dataset.calendarTheme,'dark');
  assert.match(button.innerHTML, /<circle cx="12"/);
  assert.equal(button.attrs['aria-label'],'Cambiar a tema claro');
  click();
  assert.equal(html.dataset.calendarTheme,'light');
  assert.equal(sheet.disabled,false);
  assert.equal(storage.get('calendaria:theme'),'light');
  assert.match(button.innerHTML,/M20\.9 13\.2/);
  assert.equal(button.attrs['aria-label'],'Cambiar a tema oscuro');
  click();
  assert.equal(html.dataset.calendarTheme,'dark');
  assert.equal(sheet.disabled,false);
  assert.equal(storage.get('calendaria:theme'),'dark');
  assert.equal(setup(storage.get('calendaria:theme')).html.dataset.calendarTheme,'dark');
  assert.doesNotMatch(nav,/darkSheet\.disabled/);
  assert.match(fs.readFileSync('public/dark-theme.css','utf8'),/:root:where\(\[data-calendar-theme="dark"\]\)/);
});
test('existing system preference resolves correctly and first click chooses the opposite explicit theme', () => {
  for(const systemDark of [false,true]){
    const {html,storage,click}=setup('system',systemDark);
    assert.equal(html.dataset.calendarTheme,systemDark?'dark':'light');
    click();
    assert.equal(storage.get('calendaria:theme'),systemDark?'light':'dark');
  }
  assert.ok(!nav.includes('name="nav-theme"'));
});
function luminance(hex) {
  const rgb=hex.match(/[\da-f]{2}/gi).map(x=>parseInt(x,16)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);
  return rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722;
}
test('category text colors stay readable on light and warm dark-theme card surfaces', () => {
  const block=css.match(/\.event-categories-card\s*\{[^}]+\}/)[0];
  assert.match(block,/color:\s*var\(--text\)/);
  for(const key of ['text','muted','subtle','success','danger','warning']){
    const hex=block.match(new RegExp('--'+key+':\\s*(#[0-9a-f]{6})'))[1];
    for(const bg of ['#f2eee9','#f8f5f1','#fffcfa','#ffffff','#e9e4de']){
      const values=[luminance(hex),luminance(bg)].sort((a,b)=>b-a);
      assert.ok((values[0]+.05)/(values[1]+.05)>=4.5,key+' on '+bg);
    }
  }
  for(const selector of ['.event-categories-list-heading h3','.event-category-detail-heading']){
    assert.ok(css.includes(selector+' { color: var(--text);'),selector);
  }
});
