'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const html=fs.readFileSync('public/index.html','utf8');
const css=fs.readFileSync('public/startup-loader.css','utf8');
const js=fs.readFileSync('public/js/startup-loader.js','utf8');
test('startup loader replaces visible loading text without disturbing app bootstrap',()=>{
 assert.match(html,/<div id="appStartup"[^>]*>[\s\S]*data-calendar-loader/);
 assert.match(html,/data-app-style href="\/startup-loader\.css"/);
 assert.match(html,/<script defer src="\/js\/startup-loader\.js"><\/script>/);
 assert.match(html,/id="appStartupMessage"/);
 assert.match(html,/id="appStartupRetry"[^>]*hidden/);
 assert.match(css,/#appStartupMessage/);
 assert.match(css,/:has\(#appStartupRetry:not\(\[hidden\]\)\)/);
});
test('loader supports saved themes, accessibility and stops when app becomes ready',()=>{
 assert.match(css,/data-calendar-theme="light"/);
 assert.match(css,/data-calendar-theme="dark"/);
 assert.match(js,/prefers-reduced-motion/);
 assert.match(js,/MutationObserver/);
 assert.match(js,/cancelAnimationFrame/);
 assert.match(js,/data-app-loading/);
 assert.doesNotMatch(js,/fetch\(|localStorage|sessionStorage/);
});
