'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync('public/js/events-view-ui.js', 'utf8')
  .replace(/^import .*$/gm, '')
  .replace(/^export /gm, '');

function fixture() {
  const nodes = new Map();
  function node() {
    return {
      dataset: {}, classList: {add() {}}, children: [], style: {},
      setAttribute() {}, append(...items) { this.children.push(...items); },
      replaceChildren(...items) { this.children = items; },
      get childElementCount() { return this.children.length; },
    };
  }
  const document = {
    readyState: 'loading', addEventListener() {}, createElement: node,
    getElementById(id) {
      if (!nodes.has(id)) nodes.set(id, node());
      return nodes.get(id);
    },
  };
  const context = vm.createContext({ document, Date, Intl, prefs: {weekStart:1, hour12:false}, GOOGLE_EVENT_COLORS: {} });
  const run = code => vm.runInContext(code, context);
  run(source);
  return { run, nodes, context };
}

test('weeks start on Monday, including Sundays, leap days and year boundaries', () => {
  const {run} = fixture();
  assert.equal(run('ymd(firstDayOfWeek(new Date(2027,0,3)))'), '2026-12-28');
  assert.equal(run('ymd(offsetDay(firstDayOfWeek(new Date(2027,0,3)),7))'), '2027-01-04');
  assert.equal(run('ymd(offsetDay(new Date(2024,2,1),-1))'), '2024-02-29');
});

test('boundary events appear once and day filtering uses local calendar dates', async () => {
  const {run, nodes, context} = fixture();
  context.ids = [];
  await run(`
    registerAgendaCards((_,items) => ids.push(items[0].id));
    state.accountKey = 'demo';
    state.mode = 'week';
    weekStart = firstDayOfWeek(new Date(2026,11,30));
    const items = [{id:'a',startDate:'2026-12-31'}, {id:'b',startDate:'2027-01-01'},
      {id:'c',startDate:'2027-01-04'}];
    state.monthCache.set('2026-12',items);
    state.monthCache.set('2027-01',items);
    renderWeek();
  `);
  assert.deepEqual(context.ids, ['a','b']);
  assert.equal(nodes.get('weekDays').children.length, 7);
  await run("ids.length=0; selectedDay='2027-01-01'; renderWeek()");
  assert.deepEqual(context.ids, ['b']);
});

test('a slow response cannot replace the newly selected week', async () => {
  const {run,context} = fixture();
  context.ids = [];
  const first=run(`
    registerAgendaCards((_,items) => ids.push(items[0].id));
    state.accountKey='demo';
    state.mode='week';
    weekStart = firstDayOfWeek(new Date(2026,11,7));
    let finish;
    state.monthRequests.set('2026-12',new Promise(resolve => finish=resolve));
    renderWeek()
  `);
  await run(`
    weekStart=firstDayOfWeek(new Date(2027,0,11));
    state.monthCache.set('2027-01',[{id:'new',startDate:'2027-01-12'}]);
    renderWeek()
  `);
  run("state.monthCache.set('2026-12',[{id:'old',startDate:'2026-12-08'}]); finish()");
  await first;
  assert.deepEqual(context.ids,['new']);
});

test('the selected first weekday applies across year boundaries', () => {
  const {run} = fixture();
  assert.equal(run('prefs.weekStart=0; ymd(firstDayOfWeek(new Date(2027,0,1)))'), '2026-12-27');
  assert.equal(run('ymd(firstDayOfWeek(new Date(2027,0,3)))'), '2027-01-03');
});

test('all-day and timed events spanning days respect exclusive end dates', () => {
  const {run} = fixture();
  run(`const allDay = { startDate:'2026-12-31',endDate:'2027-01-03' };
       const timed = { startDateTime:'2026-12-31T23:00:00', endDateTime:'2027-01-01T00:00:00' };`);
  assert.equal(run("intersectsDay(allDay, '2027-01-01')"), true);
  assert.equal(run("intersectsDay(allDay, '2027-01-03')"), false);
  assert.equal(run("intersectsDay(timed, '2027-01-01')"), false);
  assert.equal(run("timed.endDateTime='2027-01-01T00:15:00'; intersectsDay(timed, '2027-01-01')"), true);
});

test('summary counts overlapping appointments once and clips at midnight', () => {
  const {run} = fixture();
  run(fs.readFileSync('public/js/agenda-insights.js','utf8').replace(/^export /gm,''));
  assert.equal(run(`occupiedMinutes([
    {startDateTime:'2026-12-31T21:00',endDateTime:'2026-12-31T23:00'},
    {startDateTime:'2026-12-31T22:30',endDateTime:'2027-01-01T01:00'},
    {startDateTime:'2026-12-31T12:00',endDateTime:'2026-12-31T14:00',transparency:'transparent'},
    {startDate:'2026-12-31',endDate:'2027-01-01'}
  ], new Date(2026,11,31))`), 180);
});
