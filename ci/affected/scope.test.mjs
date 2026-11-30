import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { needsFfmpeg, needsLean } from './scope.mjs';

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
