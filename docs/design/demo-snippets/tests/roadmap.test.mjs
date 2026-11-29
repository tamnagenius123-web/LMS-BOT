import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  checkState, claimUnit, generatedWritebackMessage, isGeneratedOnlyWriteback, mergeReadiness, observe,
  parseUnitId, readyUnits, releaseClaim, renderGraph, setBlock, unitNotes,
  validateRoadmap,
} from '../packages/core/src/roadmap.ts';

// Synthetic identifiers/hashes only; these are not repository execution receipts.
const HEAD = 'a'.repeat(40), BASE = 'b'.repeat(40), BODY = 'c'.repeat(64);
const input = { head_sha: HEAD, base_sha: BASE, body_hash: BODY };
const run = (name, overrides = {}) => ({
  name, workflow_path: `.github/workflows/${name}.yml`, run_id: 100,
  run_number: 1, attempt: 1, requested_head_sha: HEAD, status: 'completed',
  conclusion: 'success', evaluated_input: input, ...overrides,
});
const pr = (overrides = {}) => ({
  number: 7, unit_id: 'U1', status: 'open', ...input, clean_merge: true,
  checks: [run('ci'), run('policy')], ...overrides,
});
const unit = (id, predecessors) => ({
  unit_id: id, title: id, predecessors, lane: 'A', state: 'unclaimed',
  claim: null, block: null, observation: { sequence: 0, pr: null },
});
const seed = () => ({ schema_version: 1, revision: 0, source: 'synthetic regression',
  units: [unit('U1', []), unit('U2', ['U1'])] });
const apply = (doc, sequence, snapshot) =>
  observe(doc, 'U1', { sequence, pr: snapshot }, doc.revision);

test('only ready + unclaimed can be claimed; persistence revision detects competing claims', () => {
  const doc = seed();
  assert.deepEqual(readyUnits(doc), ['U1']);
  assert.throws(() => claimUnit(doc, 'U2', 'builder', 0), /ready \+ unclaimed/);
  const claimed = claimUnit(doc, 'U1', 'builder-a', 0);
  assert.equal(claimed.units[0].state, 'claimed');
  assert.throws(() => claimUnit(claimed, 'U1', 'builder-b', 0), /revision conflict/);
  assert.throws(() => claimUnit(claimed, 'U1', 'builder-b', 1), /ready \+ unclaimed/);
  assert.deepEqual(readyUnits(releaseClaim(claimed, 'U1', 'builder-a', 1)), ['U1']);
});

test('merge decision is current-head ci + current-body policy success and clean merge only', () => {
  assert.equal(mergeReadiness(pr()).eligible, true);
  assert.equal(mergeReadiness(pr({ clean_merge: null })).eligible, false);
  assert.equal(mergeReadiness(pr({ status: 'closed' })).eligible, false);
  assert.equal(mergeReadiness(pr({ head_sha: 'd'.repeat(40) })).eligible, false);
  assert.equal(checkState(pr({ checks: [run('ci', {
    evaluated_input: { ...input, base_sha: 'not-a-commit' },
  })] }), 'ci'), 'stale');
  assert.equal(checkState(pr({ body_hash: 'f'.repeat(64) }), 'policy'), 'stale');
  assert.equal(checkState(pr({ checks: [run('ci', { evaluated_input: null })] }), 'ci'), 'stale');
  assert.equal(mergeReadiness(pr({ checks: [run('ci'), run('policy', { conclusion: 'skipped' })] })).eligible, false);
  // No branch protection, approval, main-green, dependency or roadmap-state predicate.
  const blocked = setBlock(seed(), 'U1', { state: 'blocked_source', reason: 'fixture missing' }, 0);
  const observed = apply(blocked, 1, pr());
  assert.equal(observed.units[0].state, 'blocked_source');
  assert.equal(mergeReadiness(observed.units[0].observation.pr).eligible, true);
});

test('advancing main is advisory: same-head green checks and a clean merge remain eligible', () => {
  const current = pr({ base_sha: 'e'.repeat(40) });
  assert.equal(checkState(current, 'ci'), 'success');
  assert.equal(checkState(current, 'policy'), 'success');
  assert.equal(mergeReadiness(current).eligible, true);
  const observed = apply(seed(), 1, current);
  assert.match(unitNotes(observed.units[0]).join(' '), /base.*advisory/);
  assert.equal(current.checks[0].evaluated_input.base_sha, BASE); // provenance retained
});

test('a queued rerun or newer failed run supersedes old success regardless of array order', () => {
  const retry = run('ci', { attempt: 2, status: 'queued', conclusion: null, evaluated_input: null });
  assert.equal(checkState(pr({ checks: [retry, run('ci'), run('policy')] }), 'ci'), 'queued');
  const newer = run('ci', { run_id: 101, run_number: 2, conclusion: 'failure' });
  assert.equal(checkState(pr({ checks: [run('ci'), newer] }), 'ci'), 'failure');
  assert.equal(checkState(pr({ checks: [newer, run('ci')] }), 'ci'), 'failure');
  const unrelatedOldHead = run('ci', { run_number: 99, requested_head_sha: 'e'.repeat(40) });
  assert.equal(checkState(pr({ checks: [unrelatedOldHead, run('ci')] }), 'ci'), 'success');
});

test('reconciliation handles delayed snapshots, close/reopen, manual blocks and actual merge', () => {
  let doc = claimUnit(seed(), 'U1', 'builder', 0);
  doc = apply(doc, 2, pr());
  assert.equal(doc.units[0].state, 'pr_open'); // green never fabricates merged
  assert.equal(apply(doc, 1, pr({ status: 'closed' })), doc);
  assert.equal(apply(doc, 2, pr()), doc); // duplicate observation is idempotent
  doc = apply(doc, 3, pr({ status: 'closed' }));
  assert.equal(doc.units[0].state, 'claimed');
  doc = apply(doc, 4, pr({ checks: [run('ci', {
    run_number: 2, status: 'in_progress', conclusion: null, evaluated_input: null,
  })] }));
  assert.equal(doc.units[0].state, 'ci_running');
  doc = setBlock(doc, 'U1', { state: 'blocked_authorization', reason: 'live test not authorized' }, doc.revision);
  doc = apply(doc, 5, pr());
  assert.equal(doc.units[0].state, 'blocked_authorization');
  doc = setBlock(doc, 'U1', null, doc.revision);
  assert.equal(doc.units[0].state, 'pr_open');
  doc = apply(doc, 6, pr({ status: 'merged', checks: [] }));
  assert.equal(doc.units[0].state, 'merged');
  assert.deepEqual(readyUnits(doc), ['U2']);
  assert.match(unitNotes(doc.units[0]).join(' '), /evidence not reconstructed/);
  assert.equal(apply(doc, 7, pr({ status: 'closed' })), doc); // terminal observed merge
});

test('unit mapping and invalid dependency graphs fail visibly', () => {
  assert.equal(parseUnitId('## Unit ID\nU03.1\n\n## Blast radius\nCore'), 'U03.1');
  assert.throws(() => parseUnitId('## Unit ID\nU1 U2'), /one exact ID/);
  assert.throws(() => parseUnitId('## Unit ID\nU1\n## Unit ID\nU2'), /Exactly one/);
  assert.throws(() => validateRoadmap({ ...seed(), units: [unit('U1', ['unknown'])] }), /missing predecessor/);
  assert.throws(() => validateRoadmap({ ...seed(), units: [unit('U1', ['U2']), unit('U2', ['U1'])] }), /cycle/);
  assert.throws(() => apply(seed(), 1, pr({ unit_id: 'U2' })), /Invalid PR identity/);
});

test('self-loop guard recognizes only bot-authored observed-output changes; never code', () => {
  const before = seed(), after = apply(before, 1, pr());
  const change = { actor: 'roadmap-bot', botActor: 'roadmap-bot', before, after,
    changedPaths: ['roadmap/units.json', 'roadmap/graph.mmd'] };
  assert.equal(isGeneratedOnlyWriteback(change), true);
  assert.match(generatedWritebackMessage(change), /\[skip ci\]/);
  assert.equal(isGeneratedOnlyWriteback({ ...change, actor: 'human' }), false);
  assert.equal(isGeneratedOnlyWriteback({ ...change, changedPaths: ['packages/core/src/roadmap.ts'] }), false);
  assert.throws(() => generatedWritebackMessage({ ...change,
    changedPaths: ['packages/core/src/roadmap.ts'] }), /Refuse CI skip/);
  assert.equal(isGeneratedOnlyWriteback({ ...change, after: claimUnit(before, 'U1', 'builder', 0) }), false);
  assert.equal(isGeneratedOnlyWriteback({ ...change,
    after: { ...after, units: after.units.map(u => ({ ...u, title: 'changed definition' })) } }), false);
});

test('demo seed is a complete 18-node logical chain, entirely unclaimed, with reproducible graph', () => {
  const doc = JSON.parse(readFileSync(new URL('../roadmap/units.json', import.meta.url), 'utf8'));
  validateRoadmap(doc);
  assert.equal(doc.units.length, 18);
  assert.equal(doc.units.every(u => u.state === 'unclaimed'), true);
  assert.deepEqual(readyUnits(doc), ['B00']);
  const graph = renderGraph(doc);
  assert.equal(graph, renderGraph(doc));
  assert.equal((graph.match(/ --> /g) ?? []).length, 17);
  assert.match(graph, /B00: unclaimed \(ready\)/);
  assert.match(graph, /U61: unclaimed/);
});
