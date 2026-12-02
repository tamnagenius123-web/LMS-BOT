import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';

function runFixture(t, body) {
  const prefix = join(resolve(tmpdir()), 'lms-ci-output-');
  const root = mkdtempSync(prefix);
  t.after(() => {
    assert.ok(root.startsWith(prefix));
    rmSync(root, { recursive: true, force: true });
  });
  mkdirSync(join(root, 'ci/affected'), { recursive: true });
  mkdirSync(join(root, 'tests'));
  for (const file of ['run.mjs', 'selector.mjs', 'report.mjs'])
    copyFileSync(new URL(file, import.meta.url), join(root, 'ci/affected', file));
  symlinkSync(resolve('node_modules'), join(root, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
  writeFileSync(join(root, 'package.json'), '{"type":"module"}');
  writeFileSync(join(root, 'tests/fixture.test.ts'), "import test from 'node:test';\n" + body);
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  return spawnSync(process.execPath, ['ci/affected/run.mjs', '--all'], { cwd: root, encoding: 'utf8', env });
}

test('successful product runs report counts without every passing test or filename', t => {
  const result = runFixture(t, "test('passing detail', () => {});");
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, '');
  assert.equal(result.stdout, 'Running ALL 1/1 product suites\nALL 1/1 product suites passed; 1 tests passed, 0 skipped\n');
});

test('failed product runs keep diagnostics and a failing exit status', t => {
  const result = runFixture(t, "test('broken fixture', () => { console.error('diagnostic '.repeat(12000) + 'END_DIAGNOSTIC'); throw new Error('failure detail retained'); });");
  assert.notEqual(result.status, 0);
  assert.ok(result.stderr.length > 100_000);
  assert.match(result.stderr, /END_DIAGNOSTIC/);
  assert.match(result.stderr, /failure detail retained/);
  assert.doesNotMatch(result.stdout, /product suites passed/);
});

test('a skipped product test still fails the completeness check', t => {
  const result = runFixture(t, "test('unavailable tool', t => t.skip('required tool absent'));");
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /incomplete suite/);
  assert.doesNotMatch(result.stdout, /product suites passed/);
});
