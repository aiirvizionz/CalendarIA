'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync('public/js/events-view-ui.js', 'utf8')
  .replace(/^import .*$/m, 'const GOOGLE_EVENT_COLORS = {};')
  .replace('export function registerAgendaCards', 'function registerAgendaCards');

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
  const context = vm.createContext({ document, Date, Intl });
  const run = code => vm.runInContext(code, context);
  run(source);
  return { run, nodes, context };
}

test('weeks start on Monday, including Sundays, leap days and year boundaries', () => {
  const {run} = fixture();
  assert.equal(run('ymd(monday(new Date(2027,0,3)))'), '2026-12-28');
  assert.equal(run('ymd(offsetDay(monday(new Date(2027,0,3)),7))'), '2027-01-04');
  assert.equal(run('ymd(offsetDay(new Date(2024,2,1),-1))'), '2024-02-29');
});

test('boundary events appear once and day filtering uses local calendar dates', async () => {
  const {run, nodes, context} = fixture();
  context.ids = [];
  await run(`
    registerAgendaCards((_,items) => ids.push(items[0].id));
    state.accountKey = 'demo';
    state.mode = 'week';
    weekStart = monday(new Date(2026,11,30));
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
    weekStart = monday(new Date(2026,11,7));
    let finish;
    state.monthRequests.set('2026-12',new Promise(resolve => finish=resolve));
    renderWeek()
  `);
  await run(`
    weekStart=monday(new Date(2027,0,11));
    state.monthCache.set('2027-01',[{id:'new',startDate:'2027-01-12'}]);
    renderWeek()
  `);
  run("state.monthCache.set('2026-12',[{id:'old',startDate:'2026-12-08'}]); finish()");
  await first;
  assert.deepEqual(context.ids,['new']);
});
