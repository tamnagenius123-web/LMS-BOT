import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { importsFromDisk, matches, relativeImports, selectChromium } from './chromium.mjs';

const manifest = JSON.parse(readFileSync('ci/affected/chromium-manifest.json', 'utf8'));
const enforced = manifest.enforced.map(entry => entry.file);
const toy = {
  groups: { web: ['apps/web/**', 'packages/**'] },
  always: ['ci/affected/chromium*', 'pnpm-lock.yaml'],
  enforced: [
    { file: 'tests/a-chromium.mjs', seconds: 3, paths: ['@web', 'tests/live-failure-injection.mjs'] },
    { file: 'tests/b-chromium.mjs', seconds: 5, paths: ['workers/gateway/**', '@web'] },
    { file: 'tests/c-chromium.mjs', seconds: 2, paths: ['packages/runtime/**'] },
  ],
  excluded: [{ file: 'tests/red-chromium.mjs', card: 'DP04.30', reason: 'red on main' }],
};

test('a push to main runs every enforced script and never an excluded one', () => {
  const s = selectChromium(toy, null);
  assert.equal(s.label, 'ALL');
  assert.deepEqual(s.scripts, ['tests/a-chromium.mjs', 'tests/b-chromium.mjs', 'tests/c-chromium.mjs']);
  assert.deepEqual(selectChromium(manifest, null).scripts, enforced);
});

test('a diff that touches no selecting path runs none', () => {
  for (const files of [['README.md'], ['decisions/rows/x.tsv'], ['workers/media/src/stitch.ts'], ['docs/design/demo-snippets/roadmap/units.json'], []]) {
    const s = selectChromium(toy, files);
    assert.equal(s.label, 'NONE', files.join());
    assert.deepEqual(s.scripts, []);
  }
});

test('a web, gateway, script or helper change selects the scripts that list it', () => {
  assert.deepEqual(selectChromium(toy, ['apps/web/src/options/c/notes.ts']).scripts, ['tests/a-chromium.mjs', 'tests/b-chromium.mjs']);
  assert.deepEqual(selectChromium(toy, ['workers/gateway/src/student-feedback.ts']).scripts, ['tests/b-chromium.mjs']);
  assert.deepEqual(selectChromium(toy, ['tests/c-chromium.mjs']).scripts, ['tests/c-chromium.mjs']);
  assert.deepEqual(selectChromium(toy, ['tests/live-failure-injection.mjs']).scripts, ['tests/a-chromium.mjs']);
  assert.equal(selectChromium(toy, ['apps/web/src/main.ts']).label, 'SELECTED');
});

test('a change to the selector, the manifest or the pinned browser runs every enforced script', () => {
  for (const file of ['ci/affected/chromium-manifest.json', 'ci/affected/chromium.mjs', 'pnpm-lock.yaml']) assert.equal(selectChromium(toy, [file]).label, 'ALL', file);
});

test('an excluded script is not selected even when its own file changes', () => {
  assert.deepEqual(selectChromium(toy, ['tests/red-chromium.mjs']).scripts, []);
});

test('globs: ** crosses directories, * stays in one segment', () => {
  assert.ok(matches('apps/web/**', 'apps/web/src/a/b.ts'));
  assert.ok(matches('ci/affected/chromium*', 'ci/affected/chromium-run.mjs'));
  assert.ok(!matches('ci/affected/chromium*', 'ci/affected/x/chromium.mjs'));
  assert.ok(!matches('apps/web/**', 'apps/webx/a.ts'));
  assert.ok(matches('pnpm-lock.yaml', 'pnpm-lock.yaml'));
});

test('the manifest names every Chromium script once, as enforced or excluded with its owning card', () => {
  const all = readdirSync('tests').filter(name => name.endsWith('-chromium.mjs')).map(name => 'tests/' + name).sort();
  const named = [...enforced, ...manifest.excluded.map(entry => entry.file)];
  assert.equal(new Set(named).size, named.length, 'a script is named twice');
  const missing = all.filter(file => !named.includes(file)), gone = named.filter(file => !all.includes(file));
  assert.deepEqual({ missing, gone }, { missing: [], gone: [] },
    'every tests/*-chromium.mjs needs one entry in ci/affected/chromium-manifest.json: under "enforced" with its seconds and '
    + 'selecting paths once it is green on main, else under "excluded" with its owning card; remove entries for deleted scripts');
  for (const entry of manifest.excluded) assert.match(entry.card, /^[A-Z]+\d+(\.\d+)*$/, entry.file);
  for (const entry of manifest.enforced) {
    assert.ok(existsSync(entry.file), entry.file);
    assert.ok(Number.isFinite(entry.seconds) && entry.seconds > 0, entry.file);
  }
});

test('a file a script imports or reads selects it without a manifest entry', () => {
  const importsOf = file => (file === 'tests/c-chromium.mjs' ? ['tests/helper.mjs', 'packages/runtime/src/driver.ts'] : []);
  assert.deepEqual(selectChromium(toy, ['tests/helper.mjs'], importsOf).scripts, ['tests/c-chromium.mjs']);
  assert.deepEqual(selectChromium(toy, ['tests/helper.mjs']).scripts, []);
  assert.deepEqual(relativeImports('tests/x-chromium.mjs', [
    'import a from "./live-failure-injection.mjs";', 'const b = await import("../workers/gateway/src/index.ts");',
    'const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url));', 'import c from "node:fs";',
  ].join('\n')), ['apps/web/dist/index.html', 'tests/live-failure-injection.mjs', 'workers/gateway/src/index.ts']);
});

test('on the real manifest every enforced script is selected by each file it imports or reads', () => {
  const importsOf = importsFromDisk();
  for (const entry of manifest.enforced) {
    for (const path of importsOf(entry.file)) assert.ok(selectChromium(manifest, [path], importsOf).scripts.includes(entry.file), `${entry.file} ← ${path}`);
  }
});
