'use strict';
// Run the real module graph in a disposable Chrome profile. No OAuth or AI credentials.
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');
const { setTimeout: delay } = require('node:timers/promises');
const express = require('express');
const chrome = ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(p => fs.existsSync(p));

async function browser(t) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'calendaria-'));
  const child = spawn(chrome, ['--headless', '--no-first-run', '--disable-background-networking',
    '--disable-extensions', '--remote-debugging-pipe', '--user-data-dir=' + profile, 'about:blank'],
  { stdio: ['ignore','ignore','ignore','pipe','pipe'] });
  let next = 0;
  const pending = new Map();
  let buffer = '';
  child.stdio[4].setEncoding('utf8');
  child.stdio[4].on('data', chunk => {
    const frames = (buffer + chunk).split('\0');
    buffer = frames.pop();
    for (const frame of frames) {
      const msg = JSON.parse(frame);
      if (pending.has(msg.id)) pending.get(msg.id)(msg);
    }
  });
  function send(method, params = {}, sessionId) {
    return new Promise((resolve, reject) => {
      const id = ++next;
      const timer = setTimeout(() => { pending.delete(id); reject(Error('Timeout: ' + method)); }, 10000);
      pending.set(id, msg => {
        clearTimeout(timer);
        pending.delete(id);
        if (msg.error) reject(Error(msg.error.message));
        else resolve(msg.result);
      });
      child.stdio[3].write(JSON.stringify({id, method, params, sessionId}) + '\0');
    });
  }
  t.after(async () => {
    if (child.exitCode === null && !child.signalCode) {
      const closed = once(child, 'close');
      child.kill();
      await closed;
    }
    fs.rmSync(profile, {recursive: true, force: true, maxRetries: 3});
  });
  const {targetId} = await send('Target.createTarget', { url: 'about:blank' });
  const {sessionId} = await send('Target.attachToTarget', { targetId, flatten: true });
  const command = (method, params) => send(method, params, sessionId);
  const evaluate = async expression => {
    const reply = await command('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (reply.exceptionDetails) throw Error(reply.exceptionDetails.exception?.description || expression);
    return reply.result.value;
  };
  const wait = async expression => {
    for (let i=0; i<100; i++) {
      if (await evaluate(expression)) return;
      await delay(50);
    }
    assert.fail('Timed out waiting for ' + expression);
  };
  return { command, evaluate, wait };
}

test('mobile and desktop UI: connect, prepare, review, agenda, menu and public routes',
  { skip: !chrome && 'Chrome unavailable', timeout: 65000 }, async t => {
    const app = express();
    let authenticated = false, analyses = 0, writes = 0;
    app.use((req, res, next) => {
      res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:");
      next();
    });
    app.get('/api/session', (req,res) => res.json({authenticated, user:authenticated ? {name:'María López'} : null,
      csrfToken:'test', integrations:{google:true, gemini:true}}));
    app.get('/api/preferences/event-types', (req,res) => res.json({eventTypes:[
      {key:'otro',name:'Otro',position:0,googleColorId:1},
      {key:'trabajo',name:'Trabajo',position:1,googleColorId:2},
    ]}));
    app.get('/api/calendar/events', (req,res) => {
      const month = req.query.month;
      res.json({events: month ? [
        { id: 'demo', title: 'Taller intensivo', startDate: month + '-10', endDate: month + '-13' }
      ] : []});
    });
    app.post('/api/ai/analyze', (req,res) => {
      analyses++;
      res.json({event:{title:'Cena', date:'2028-06-04', time:'20:00', category:'otro', reminders:[], durationMinutes:60}});
    });
    app.use('/api', (req,res) => {
      if (req.method !== 'GET' && req.path === '/calendar/events') writes++;
      res.json({});
    });
    app.use(express.static('public'));
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => { server.close(); server.closeAllConnections(); });
    const origin = 'http://127.0.0.1:' + server.address().port;
    const {command, evaluate, wait} = await browser(t);
    const visit = async route => {
      await command('Page.navigate', {url: origin + route});
      await wait('location.href === ' + JSON.stringify(origin + route) + ' && document.readyState === "complete"');
    };
    const size = async (width,height) => {
      await command('Emulation.setDeviceMetricsOverride', {width,height,deviceScaleFactor:1,mobile:false});
      await delay(120);
      assert.equal(await evaluate('innerWidth'), width);
    };
    const fit = async selector => {
      const bad = await evaluate('Array.from(document.querySelectorAll(' + JSON.stringify(selector) + '), el => {' +
        'const r = el.getBoundingClientRect(); return r.width && (r.left < -1 || r.right > innerWidth+1) ? el.id || el.className : null' +
        '}).filter(Boolean)');
      assert.deepEqual(bad, [], selector);
      assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), true, selector);
    };
    const click = selector => evaluate('document.querySelector(' + JSON.stringify(selector) + ').click()');
    await command('Emulation.setEmulatedMedia', {features:[{name:'prefers-reduced-motion',value:'reduce'}]});
    await size(320,640);
    await visit('/');
    await wait('document.getElementById("connectAccount")?.offsetWidth > 0');
    await fit('#connectAccount, #mainDock, .home-intro');
    authenticated = true;
    await visit('/?demo=1');
    await wait('document.body.classList.contains("is-authenticated") && !document.documentElement.hasAttribute("data-app-loading")');
    await evaluate('const draft = document.getElementById("aiText"); draft.value = "Cena el 4 de junio de 2028 a las 8 pm"; draft.dispatchEvent(new Event("input")); draft.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",ctrlKey:true}));');
    await wait('document.getElementById("reviewPanel").offsetWidth > 0');
    assert.equal(analyses, 1);
    assert.equal(writes, 0);
    assert.equal(await evaluate('document.getElementById("reviewTitleInput").value'), 'Cena');
    await click('#cancelReviewButton');
    await evaluate(`(async () => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 24;
      const png = await new Promise(resolve => canvas.toBlob(resolve));
      const clipboard = new DataTransfer();
      clipboard.items.add(new File([png], 'demo.png', {type:'image/png'}));
      draft.dispatchEvent(new ClipboardEvent('paste', {clipboardData: clipboard}));
    })()`);
    await wait('document.getElementById("imagePreview").offsetWidth > 0');
    await click('#multipleImageEventsButton');
    await fit('#imagePreview, #analyzeButton, #imageAnalysisMode, #multipleImageEventsButton');
    await click('#removeImageButton');
    assert.equal(await evaluate('document.getElementById("imageAnalysisMode").offsetWidth'), 0);
    assert.equal(analyses, 1);
    for (const [width,height] of [[320,640],[393,851],[768,1024],[1366,768]]) {
      await size(width,height);
      await click('[data-dock=home]');
      await fit('#aiForm, #analyzeButton, #mainDock, #mainDock button');
      await click('[data-dock=agenda]');
      await wait('document.querySelectorAll("#weekDays button").length === 7');
      const range = await evaluate('document.getElementById("weekRange").textContent');
      await click('#nextWeek');
      assert.notEqual(await evaluate('document.getElementById("weekRange").textContent'), range);
      await click('#previousWeek');
      await fit('#weekDays button, #weekView .week-bar button, #eventsViewSwitch');
      await evaluate('var select = document.getElementById("eventsViewSwitch"); select.value="calendar";select.dispatchEvent(new Event("change"))');
      await wait('document.querySelectorAll("#eventsCalendarGrid button").length === 42');
      await fit('#eventsCalendarGrid button, .events-calendar-nav');
      await wait('document.querySelector(\'#eventsCalendarGrid [data-day$="-11"]:not(.is-outside)\')?.classList.contains("has-events")');
      await click('#eventsCalendarGrid [data-day$="-11"]:not(.is-outside)');
      assert.match(await evaluate('document.getElementById("eventsCalendarDayEvents").textContent'), /Taller intensivo/);
      assert.equal(await evaluate('document.querySelector(\'#eventsCalendarGrid [data-day$="-13"]:not(.is-outside)\').classList.contains("has-events")'), false);
      await evaluate('select.value="week";select.dispatchEvent(new Event("change"))');
      await click('#menuTrigger');
      await wait('document.getElementById("appMenu").open');
      await click('[data-nav=categories]');
      await wait('document.getElementById("eventCategoriesSection").offsetWidth > 0');
      await wait('document.querySelectorAll("#eventCategoriesList .event-category-row").length >= 2');
      await evaluate(`{
        const row = document.getElementById('eventCategoriesList').firstElementChild;
        row.querySelector('.category-mobile-summary[aria-expanded=false]')?.click();
        const handle = row.querySelector('.event-category-drag-handle');
        handle.focus();
        if (document.activeElement !== handle) throw Error('Category reorder handle is not focusable at ' + innerWidth);
        handle.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown'}));
      }`);
      await wait('document.getElementById("eventCategoriesList").children[1].contains(document.activeElement)');
      assert.ok(await evaluate('document.activeElement.classList.contains("event-category-drag-handle")'));
      await wait('document.getElementById("eventCategoriesSaveButton").offsetWidth > 0');
      await fit('#eventCategoriesSection, #eventCategoriesAddButton, #eventCategoriesSaveButton');
      await evaluate('document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowUp"}))');
      await click('#eventCategoriesDiscardButton');
    }
    assert.equal(writes, 0);
    await size(320,640);
    await evaluate('localStorage.setItem("calendaria:theme","light")');
    await visit('/welcome.html');
    await click('.modes button:nth-child(3)');
    assert.match(await evaluate('document.querySelector(".ticket h2").textContent'), /fotografía/);
    await fit('.scene, .modes, .start, .calendar-footer');
    for (const page of ['terms','privacy']) {
      await visit('/' + page + '.html');
      assert.equal(await evaluate('document.documentElement.dataset.calendarTheme'), 'light');
      await click('.contents summary');
      await fit('.contents, .policy-card, .policy-header');
    }
  });
