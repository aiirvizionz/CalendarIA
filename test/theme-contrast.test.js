'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const nav = fs.readFileSync('public/navigation.css','utf8');
const footer = fs.readFileSync('public/unified-footer.css','utf8');
const base = fs.readFileSync('public/app-base.css','utf8');
const dark = fs.readFileSync('public/dark-theme.css','utf8');
const events = fs.readFileSync('public/events-view.css','utf8');

function luminance(hex) {
  const rgb = hex.match(/[a-f0-9]{2}/gi).map(n => parseInt(n, 16) / 255);
  const [r,g,b] = rgb.map(n => n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4);
  return 0.2126*r + 0.7152*g + 0.0722*b;
}
function ratio(a,b) {
  const x=luminance(a), y=luminance(b);
  return (Math.max(x,y)+0.05)/(Math.min(x,y)+0.05);
}

test('page-level introduction colors are separate from light card tokens', () => {
  assert.match(nav, /html\[data-calendar-theme="dark"\] \.home-intro \{ color:#f3f1ee; \}/);
  assert.match(nav, /html\[data-calendar-theme="dark"\] \.home-intro p \{ color:#bdbbb7; \}/);
  assert.doesNotMatch(nav, /\.home-intro \{[^\n]*color:var\(--text\)/);
});

test('shared footer uses theme-specific foreground, background and interaction tokens', () => {
  for (const token of ['footer-text','footer-strong','footer-border','footer-current-ink','footer-current-bg']) {
    assert.match(footer,new RegExp('--'+token+':'));
  }
  assert.match(footer,/html\[data-calendar-theme="dark"\] \.calendar-footer/);
  assert.match(footer,/\.calendar-footer-link\[aria-current="page"\]/);
  assert.match(footer,/color: var\(--footer-text\)/);
});

test('text, placeholders and page-level links have accessible contrast in both themes', () => {
  const pairs=[
    ['light intro','#181a1c','#f5f4f1'],
    ['light intro description','#4c5057','#f5f4f1'],
    ['dark intro','#f3f1ee','#0c0d10'],
    ['dark intro description','#bdbbb7','#0c0d10'],
    ['light footer','#50565e','#f5f4f1'],
    ['light footer brand','#24272d','#f5f4f1'],
    ['light footer active','#f8f6f2','#212328'],
    ['dark footer','#b2b1ae','#08090b'],
    ['dark footer active','#f3f1ee','#292b30'],
    ['placeholder','#62666d','#f3efeb'],
    ['events meta','#5d626a','#f5f2ed'],
    ['events explanatory copy','#565b63','#f5f2ed'],
  ];
  for(const [label,foreground,background] of pairs)
    assert.ok(ratio(foreground,background)>=4.5,label+' ratio '+ratio(foreground,background).toFixed(2));
  assert.match(base,/::placeholder \{ color: #62666d/);
  assert.match(dark,/::placeholder \{ color: #62666d/);
  assert.match(events,/\.events-card \.event-meta span \{ color: #5d626a !important;/);
});
