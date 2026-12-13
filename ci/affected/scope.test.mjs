import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { needsFfmpeg, needsLean, resolveCheckedOutBase } from './scope.mjs';

const registry = JSON.parse(readFileSync('formal/claims.json', 'utf8'));
const smoke = { label: 'SMOKE', files: ['tests/contracts.test.ts'] };

test('a board-only or docs-only diff skips Lean and ffmpeg', () => {
  for (const files of [
    ['docs/design/demo-snippets/roadmap/units.json'],
    ['docs/design/audit/PSTACK_REVIEW.md'],
    ['README.md'],
    ['decisions/rows/selector-comment.tsv'],
  ]) {
    assert.equal(needsLean(files, registry), false, files[0]);
    assert.equal(needsFfmpeg(files, smoke), false, files[0]);
  }
});

test('a pull request is diffed against the checkout merge parent', () => {
  const head = '3d9df096915f9c38a9b191be2ecf86faa5b06196';
  const checkedOut = '9e8fc5800f21be8ca65e74626a5fb4eb281f3cd0';
  const eventBase = 'ebf54d7cd69ff996523251fa45996da654f67a6a';
  const base = resolveCheckedOutBase(
    { GITHUB_EVENT_NAME: 'pull_request', PR_HEAD: head, PR_BASE: eventBase },
    (rev) => (rev === 'HEAD^1' ? checkedOut : head),
  );
  assert.equal(base, checkedOut);
  assert.notEqual(base, eventBase);
});

test('a checkout that is not the pull request head is rejected', () => {
  assert.throws(() => resolveCheckedOutBase(
    { EVENT_NAME: 'pull_request', PR_HEAD: 'a'.repeat(40) },
    () => 'b'.repeat(40),
  ), /not a merge of the pull request head/);
});

test('a push does not ask git for a pull request base', () => {
  assert.equal(resolveCheckedOutBase({ EVENT_NAME: 'push' }, () => {
    throw new Error('git should not be called');
  }), null);
});

test('a pinned proof source, a proved module, or a media diff keeps its heavy check', () => {
  assert.equal(needsLean(['docs/design/ROUND2_SUPPLEMENT.md'], registry), true);
  assert.equal(needsLean(['packages/vault/src/paid-counter.ts'], registry), true);
  assert.equal(needsLean(['formal/LmsBot/Budget.lean'], registry), true);
  assert.equal(needsLean(['packages/vault/src/sql.ts'], registry), false);
  assert.equal(needsFfmpeg(['workers/media/src/stitch.ts'], smoke), true);
  assert.equal(needsFfmpeg(
    ['packages/vault/src/vault-store.ts'],
    { label: 'SELECTED', files: ['tests/media-transcribe.test.ts', 'tests/vault-store.test.ts'] },
  ), true);
  assert.equal(needsLean(null, registry), true);
  assert.equal(needsFfmpeg(null, null), true);
});
