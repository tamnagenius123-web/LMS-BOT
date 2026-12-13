import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import test from "node:test";
import { ONBOARDING_GROUPS } from "../apps/web/scripts/check-plan.mjs";

// The plan check.mjs would run, as printed by --list: one row key per line, nothing built, served or launched.
const CHECK = new URL("../apps/web/scripts/check.mjs", import.meta.url).pathname;
function plan(...flags: string[]) {
  const run = spawnSync(process.execPath, [CHECK, "--list", ...flags], { encoding: "utf8", timeout: 60_000 });
  return { status: run.status, rows: run.stdout.split("\n").filter(Boolean), stderr: run.stderr };
}
const rows = (...flags: string[]) => { const result = plan(...flags); assert.equal(result.status, 0, result.stderr); return result.rows; };
const sorted = (values: readonly string[]) => [...values].sort();

test("with no flags the plan is the preview and live matrix, each row once", () => {
  const all = rows(), preview = rows("--modes", "preview"), live = rows("--modes", "live");
  assert.ok(preview.length > 0 && live.length > 0);
  assert.equal(new Set(all).size, all.length);
  assert.deepEqual(all, [...preview, ...live]);
  assert.ok(all.every(row => /^(preview|connections|live) /.test(row)));
});

test("shards of one run are disjoint and their union is exactly the unsharded run, onboarding groups included", () => {
  for (const modes of [[], ["--modes", "preview,live,onboarding"], ["--modes", "onboarding", "--groups", "needs,keys,connected"],
    ["--modes", "live", "--options", "c", "--views", "today,courses"]]) {
    const whole = rows(...modes);
    for (const n of [2, 3, 7]) {
      const parts = Array.from({ length: n }, (_, index) => rows(...modes, "--shard", `${index + 1}/${n}`));
      assert.deepEqual(sorted(parts.flat()), sorted(whole), `${modes.join(" ") || "default"} in ${n} shards`);
    }
    assert.deepEqual(rows(...modes, "--jobs", "4"), whole, "--jobs never changes which rows run");
  }
  const onboarding = rows("--modes", "onboarding");
  assert.deepEqual(onboarding.map(row => row.split(" ")[1]), ["corpus", ...ONBOARDING_GROUPS]);
  assert.deepEqual(rows("--modes", "onboarding", "--groups", "keys,r8"), onboarding.filter(row => / (corpus|keys|r8)( |$)/.test(row)));
});

test("malformed --shard, --jobs or --groups is refused instead of silently running nothing", () => {
  for (const flags of [["--shard", "0/2"], ["--shard", "3/2"], ["--shard", "1/0"], ["--shard", "half"], ["--jobs", "0"], ["--jobs", "two"],
    ["--modes", "onboarding", "--groups", "nope"]]) {
    const result = plan(...flags);
    assert.equal(result.status, 2, flags.join(" ")); assert.equal(result.rows.length, 0); assert.match(result.stderr, /expects|unknown/);
  }
});

test("the onboarding group list matches every group check-onboarding.mjs runs", () => {
  const source = readFileSync(new URL("../apps/web/scripts/check-onboarding.mjs", import.meta.url), "utf8");
  const used = new Set([...source.matchAll(/want\("([a-z0-9]+)"\)/g)].map(match => match[1]!));
  assert.deepEqual(sorted([...used]), sorted(ONBOARDING_GROUPS));
});
