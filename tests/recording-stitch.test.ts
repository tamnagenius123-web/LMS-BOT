import assert from "node:assert/strict";
import test from "node:test";
import { planRollingWindows } from "../packages/providers/src/rolling-transcription.js";
import { stitchRollingFragments, type RollingStitchFragment } from "../workers/media/src/stitch.js";

// Issue #972: the final stitch of a rolling phone-recording transcript, built on U39's assembly rule.
// Synthetic fragments only. 32 seconds plans two windows: [0, 30) overlapping [28, 32) by 2 seconds.
const windows = planRollingWindows(32);
const ref = (index: number) => ({ tenantId: "t", artifactId: `recording/x#transcript-${index}`, revisionId: `r${index}` });
const fragment = (index: number, text: string, words: [string, number][], accountedUSD = 0.01): RollingStitchFragment =>
  ({ index, transcript: ref(index), text, accountedUSD, words: words.map(([w, start]) => ({ text: w, start, end: start + 0.4 })) });

test("the overlap is split at its midpoint and each window keeps only the words it owns, verbatim", () => {
  const stitched = stitchRollingFragments(windows, [
    fragment(0, "alpha beta gamma, delta", [["alpha", 0], ["beta", 10], ["gamma", 28.5], ["delta", 29.5]]),
    fragment(1, "gamma, delta epsilon.", [["gamma", 0.5], ["delta", 1.5], ["epsilon", 2.5]]),
  ]);
  assert.equal(stitched.text, "alpha beta gamma,\n\ndelta epsilon.");
  assert.equal(stitched.status, "complete");
  assert.deepEqual(stitched.untrimmedSeams, []);
  assert.deepEqual(stitched.segments.map(s => [s.index, s.startSeconds, s.endSeconds]), [[0, 0, 29], [1, 29, 32]]);
  // Words sit at recording offsets and their spans point into the stitched text.
  const words = stitched.segments.flatMap(s => s.words);
  assert.deepEqual(words.map(w => [w.text, w.start]), [["alpha", 0], ["beta", 10], ["gamma", 28.5], ["delta", 29.5], ["epsilon", 30.5]]);
  for (const word of words) assert.equal(stitched.text.slice(word.span!.start, word.span!.end), word.text);
  assert.equal(stitched.accountedUSD, 0.02);
  assert.deepEqual(stitched.completeness, { expected: 2, present: [0, 1], missing: [] });
});

test("a seam whose cut cannot be proven keeps both texts whole and is named, never guessed", () => {
  // Window 1's first timed word lies in window 0's share, and the rest of its text is untimed.
  const stitched = stitchRollingFragments(windows, [
    fragment(0, "synthetic fragment 1", [["synthetic", 0]]),
    fragment(1, "synthetic fragment 2", [["synthetic", 0]]),
  ]);
  assert.equal(stitched.text, "synthetic fragment 1\n\nsynthetic fragment 2");
  assert.deepEqual(stitched.untrimmedSeams, [1]);
  assert.equal(stitched.status, "complete");
});

test("a missing window is a gap: the neighbour keeps its whole range and the cost is unknown", () => {
  const stitched = stitchRollingFragments(windows, [fragment(0, "alpha beta gamma delta", [["alpha", 0], ["beta", 10], ["gamma", 28.5], ["delta", 29.5]])]);
  assert.equal(stitched.status, "partial");
  assert.equal(stitched.text, "alpha beta gamma delta");
  assert.deepEqual(stitched.gaps.map(g => [g.index, g.startSeconds, g.endSeconds]), [[1, 28, 32]]);
  assert.deepEqual(stitched.completeness, { expected: 2, present: [0], missing: [1] });
  assert.equal(stitched.accountedUSD, null);
  const empty = stitchRollingFragments(windows, [fragment(0, "alpha", [["alpha", 0]]), fragment(1, "  ", [])]);
  assert.equal(empty.gaps[0]?.reason, "stored window transcript is empty");
});

test("windows that do not chain, and a window with two fragments, are refused", () => {
  assert.throws(() => stitchRollingFragments([{ ...windows[0]! }, { ...windows[1]!, offsetSeconds: 29 }], []), /contiguous/);
  assert.throws(() => stitchRollingFragments(windows, [fragment(0, "a", []), fragment(0, "b", [])]), /two fragments/);
});
