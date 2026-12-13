// Row planning for check.mjs (issue #860): flag parsing for --jobs/--shard and the onboarding groups a shard runs.
// check.mjs builds its keyed row list before any build, server or browser starts, so --list can print it and a test
// can prove that the shards of one run are disjoint and together are exactly the unsharded run.

/** Every onboarding group, in check-onboarding.mjs order (its want("…") calls; tests/web-check-plan.test.ts keeps them equal). */
export const ONBOARDING_GROUPS = ["main", "dark", "reduced", "exits", "drop", "gate", "needs", "keys", "connected",
  "gate2", "gate3", "r3c", "gate4", "r5", "r7", "r8", "keys2", "firstrun", "dock", "dup"];

/** `--shard k/n` (default 1/1): this process runs every n-th row starting at the k-th (1-based). */
export function parseShard(value = "1/1") {
  const match = /^(\d+)\/(\d+)$/.exec(value), k = Number(match?.[1]), n = Number(match?.[2]);
  if (!match || n < 1 || k < 1 || k > n) throw new Error(`--shard expects k/n with 1 <= k <= n, got ${JSON.stringify(value)}`);
  return { k, n };
}
/** `--jobs n` (default 1): renders at once. */
export function parseJobs(value = "1") {
  const n = Number(value);
  if (!/^\d+$/.test(value) || n < 1) throw new Error(`--jobs expects a positive integer, got ${JSON.stringify(value)}`);
  return n;
}
/** The rows of `rows` that shard {k, n} runs. */
export const shardRows = (rows, { k, n }) => rows.filter((_, index) => index % n === k - 1);

/** Onboarding units for this shard: the corpus row (strings × fixture markers, no browser) and the journey groups.
 *  Unsharded, it is today's run: the corpus plus --groups, or every group (groups null). */
export function onboardingPlan(requested, shard) {
  const unknown = (requested ?? []).filter(group => !ONBOARDING_GROUPS.includes(group));
  if (unknown.length) throw new Error(`unknown onboarding group(s): ${unknown.join(", ")}`);
  if (shard.n === 1) return { corpus: true, groups: requested };
  const mine = shardRows(["corpus", ...ONBOARDING_GROUPS.filter(group => !requested || requested.includes(group))], shard);
  return { corpus: mine.includes("corpus"), groups: mine.filter(unit => unit !== "corpus") };
}
