import assert from 'node:assert/strict';
import test from 'node:test';
import { changesSince, choose, completed, enumerate, importGraph, unresolvedImport } from './selector.mjs';

const suites = ['tests/contracts.test.ts', 'tests/projection.test.ts'];
const consumer = 'packages/vault/src/projection.ts';
const graph = new Map([[consumer, new Set([suites[1]])], ...suites.map(file => [file, new Set()])]);
const pick = (...changes) => choose(suites, changes, () => graph);

test('reachable suites and changed suites are selected once, with an independent denominator', () => {
  assert.deepEqual(pick(['M', consumer], ['M', suites[1]], ['M', 'decisions.tsv']),
    { label: 'SELECTED', files: [suites[1]], total: 2 });
  assert.equal(pick(['A', suites[0]], ['M', consumer]).label, 'ALL');
});

test('delete, rename, unknown, workflow, toolchain and formal changes widen to all', () => {
  for (const row of [
    ['D', 'README.md'], ['R100', 'README.md'], ['M', 'tools/unclassified.txt'],
    ['M', '.github/workflows/policy.yml'], ['M', 'pnpm-lock.yaml'], ['M', 'formal/LmsBot/Budget.lean'],
  ]) assert.deepEqual(pick(row), { label: 'ALL', files: suites, total: 2 });
  assert.equal(choose(suites, [['M', consumer]], () => { throw new Error('missing graph'); }).label, 'ALL');
});

test('a docs page or the roadmap board alone stays on the smoke suite', () => {
  for (const path of [
    'docs/design/audit/PSTACK_REVIEW.md',
    'docs/design/demo-snippets/roadmap/units.json',
    'decisions/rows/selector-comment.tsv',
  ]) assert.deepEqual(pick(['M', path]), { label: 'SMOKE', files: [suites[0]], total: 2 });
  assert.equal(pick(['M', 'docs/design/audit/PSTACK_REVIEW.md'], ['M', consumer]).label, 'SELECTED');
});

test('only a documented nonruntime change may use the baseline smoke suite', () => {
  assert.deepEqual(pick(['M', 'README.md']), { label: 'SMOKE', files: [suites[0]], total: 2 });
  const readmeGraph = new Map(graph).set('README.md', new Set([consumer]));
  assert.deepEqual(choose(suites, [['M', 'README.md']], () => readmeGraph).files, [suites[1]]);
  assert.throws(() => changesSince('refs/heads/definitely-missing-b01-base'));
  assert.throws(() => choose([], [], () => graph));
});

test('the installed compiler resolves real product dependencies and the reviewed file-read edge', () => {
  const registered = enumerate();
  const realGraph = importGraph();
  const selected = choose(registered, [['M', 'workers/media/src/stitch.ts']], () => realGraph);
  assert.equal(selected.label, 'SELECTED');
  assert.ok(selected.files.includes('tests/media-stitch.test.ts'));
  assert.ok(choose(registered, [['M', 'tests/live-terra-check.ts']], () => realGraph)
    .files.includes('tests/providers-live-guard.test.ts'));
});

test('a literal prefix or comment cannot hide an unresolved dynamic import', () => {
  assert.equal(unresolvedImport("import('./a.js')"), false);
  assert.equal(unresolvedImport("import('./' + suffix)"), true);
  assert.equal(unresolvedImport('require /* fixture */ (target)'), true);
});

test('prose in a comment is not a dynamic import', () => {
  const header = '// Drive recording export/import (unit GW02). Design source:';
  assert.equal(unresolvedImport(header), false);
  assert.equal(unresolvedImport('/* export/import (unit GW02) */\nexport const ready = true;\n'), false);
  assert.equal(unresolvedImport(header + "\nimport('./a.js');"), false);
  assert.equal(unresolvedImport(header + "\nimport('./' + name);"), true);
});

test('missing, failed, empty or skipped suite evidence cannot claim a pass', () => {
  const row = { file: suites[0], success: true, passed: 1, skipped: 0 };
  assert.doesNotThrow(() => completed([suites[0]], [row]));
  for (const rows of [[], [{...row, success: false}], [{...row, passed: 0}], [{...row, skipped: 1}]]) {
    assert.throws(() => completed([suites[0]], rows));
  }
});
