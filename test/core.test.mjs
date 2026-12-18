import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scoreIssue, rankIssues, rootBlockers, blockerChain, summarize } from '../src/core.js';

const NOW = Date.parse('2026-12-11T12:00:00Z');
const daysAgo = (d) => new Date(NOW - d * 864e5).toISOString();
const st = (cat, name = cat) => ({ name, statusCategory: { key: cat } });
const blocks = (inward, outward) => ({ type: { name: 'Blocks', inward: 'is blocked by', outward: 'blocks' }, ...(inward ? { inwardIssue: inward } : {}), ...(outward ? { outwardIssue: outward } : {}) });
const ref = (key, cat = 'indeterminate') => ({ key, fields: { status: st(cat) } });
const issue = (key, f) => ({ key, fields: { summary: key, status: st('indeterminate', 'In Progress'), priority: { name: 'Medium' }, updated: daysAgo(0), issuelinks: [], ...f } });

const A = issue('P-1', { issuelinks: [blocks(null, ref('P-2')), blocks(null, ref('P-3'))], updated: daysAgo(10), assignee: null, priority: { name: 'High' } });
const B = issue('P-2', { issuelinks: [blocks(ref('P-1'), null), blocks(null, ref('P-4'))], assignee: { displayName: 'Sam' } });
const C = issue('P-3', { issuelinks: [blocks(ref('P-1'), null)], duedate: '2026-12-08', assignee: { displayName: 'Ali' } });
const D = issue('P-4', { issuelinks: [blocks(ref('P-2'), null)], assignee: { displayName: 'Kim' } });
const DONE = issue('P-5', { status: st('done', 'Done'), updated: daysAgo(40) });
const FRESH = issue('P-6', { assignee: { displayName: 'Lee' }, priority: { name: 'Low' } });
const all = [A, B, C, D, DONE, FRESH];

test('stale in-progress, blocking, high priority, unassigned all score', () => {
  const s = scoreIssue(A, { now: NOW, staleDays: 5 });
  const codes = s.reasons.map((r) => r.code).sort();
  assert.deepEqual(codes, ['blocking', 'priority', 'stale', 'unassigned']);
  assert.equal(s.score, 30 + 20 + 10 + 10);
});

test('overdue and blocked issue', () => {
  const s = scoreIssue(C, { now: NOW });
  assert.ok(s.reasons.find((r) => r.code === 'overdue' && r.text === 'Overdue by 2 day(s)'));
  assert.ok(s.reasons.find((r) => r.code === 'blocked'));
});

test('done issues are ignored and blocks to done issues do not count', () => {
  assert.equal(scoreIssue(DONE, { now: NOW }).score, 0);
  const X = issue('P-9', { issuelinks: [blocks(ref('P-5', 'done'), null)] });
  assert.equal(scoreIssue(X, { now: NOW }).reasons.find((r) => r.code === 'blocked'), undefined);
});

test('ranking puts the worst first and drops zero scores', () => {
  const r = rankIssues(all, { now: NOW });
  assert.equal(r[0].key, 'P-1');
  assert.ok(!r.find((x) => x.key === 'P-5'));
  assert.ok(!r.find((x) => x.key === 'P-6'));
});

test('root blockers count transitive downstream work', () => {
  const roots = rootBlockers(all);
  assert.equal(roots[0].key, 'P-1');
  assert.equal(roots[0].totalDownstream, 3);
  assert.deepEqual(roots[0].downstream.sort(), ['P-2', 'P-3', 'P-4']);
  assert.equal(roots[0].isItselfBlocked, false);
});

test('blocker chain walks upward and survives cycles', async () => {
  const map = new Map(all.map((i) => [i.key, i]));
  const chain = await blockerChain('P-4', async (k) => map.get(k));
  assert.deepEqual(chain.map((c) => c.blocker), ['P-2', 'P-1']);
  const X = issue('C-1', { issuelinks: [blocks(ref('C-2'), null)] });
  const Y = issue('C-2', { issuelinks: [blocks(ref('C-1'), null)] });
  const m2 = new Map([[X.key, X], [Y.key, Y]]);
  const c2 = await blockerChain('C-1', async (k) => m2.get(k));
  assert.ok(c2.some((c) => c.cycle));
});

test('summary headline names the bottleneck', () => {
  const s = summarize(rankIssues(all, { now: NOW }), rootBlockers(all));
  assert.match(s.headline, /Biggest bottleneck: P-1 holds up 3 issue/);
});

test('the numbers promised in JUDGES.md', () => {
  const todo = (key, f) => issue(key, { status: st('new', 'To Do'), ...f });
  const me = { displayName: 'You' };
  const build = (firstDone) => {
    const cat = firstDone ? 'done' : 'new';
    return [
      todo('T-1', { status: st(cat), priority: { name: 'High' }, assignee: null, issuelinks: [blocks(null, ref('T-2', 'new'))] }),
      todo('T-2', { assignee: me, issuelinks: [blocks(ref('T-1', cat), null), blocks(null, ref('T-3', 'new'))] }),
      todo('T-3', { assignee: me, issuelinks: [blocks(ref('T-2', 'new'), null)] }),
    ];
  };
  const run = (list) => {
    const ranked = rankIssues(list, { now: NOW });
    return { ranked, headline: summarize(ranked, rootBlockers(list)).headline };
  };
  const before = run(build(false));
  assert.equal(before.headline, '0 critical, 1 high, 2 watch. Biggest bottleneck: T-1 holds up 2 issue(s).');
  assert.deepEqual(before.ranked.map((r) => [r.key, r.score]), [['T-2', 38], ['T-1', 30], ['T-3', 28]]);
  const after = run(build(true));
  assert.equal(after.headline, '0 critical, 0 high, 1 watch. Biggest bottleneck: T-2 holds up 1 issue(s).');
});
