// DP03.3 repair round 1 — the flow (R13, R15, R16): another tab moving the record re-shows this stage at the record's
// step; a connected student's run never records a 'later' exit; a stage at its gate is not closed as 'returning' when
// the gate's re-read finds a connection. The browser half is dp033/rep1/rep1-probe.mjs 'twotabs', 'replay', 'stale'.
import assert from "node:assert/strict";
import test from "node:test";
import { createOnboardingFlow, type FlowDeps, type StageHost } from "../apps/web/src/core/onboarding/controller.js";
import { freshRecord, hasConnection, reduceOnboarding } from "../apps/web/src/core/onboarding/flow.js";
import type { LivePhase, OnboardingRecord } from "../apps/web/src/core/types.js";

const rec = (patch: Partial<OnboardingRecord> = {}): OnboardingRecord => ({ ...freshRecord(1), ...patch });

// ---------- R13 · R16: the controller ----------
function harness(o: { mode?: "preview" | "live"; search?: string; record?: OnboardingRecord | null; phase?: LivePhase | null } = {}) {
  const log: string[] = [];
  let record = o.record ?? null, phase = o.phase ?? null, open = false;
  const stage: StageHost = {
    get open() { return open; },
    show(step, how) { open = true; log.push(`show ${step}${how.resume ? " resume" : ""}${how.from ? " from " + how.from : ""}`); },
    close() { open = false; log.push("close"); },
    toast(on) { log.push(`toast ${on}`); },
    land(how, reveal) { open = false; log.push(`land${how.still ? " still" : ""}`); reveal(); },
    tour() { log.push("tour"); },
  };
  const deps: FlowDeps = {
    mode: o.mode ?? "preview", search: o.search ?? "", record: () => record,
    write: r => { record = r; log.push(`write ${r.step}${r.exit ? " exit " + r.exit : ""}`); },
    phase: () => phase, waited: () => 9999, now: () => 2, later: () => () => {}, attr: () => {}, lockToday: () => {}, stage,
  };
  const flow = createOnboardingFlow(deps);
  flow.start(); flow.mounted();
  return { flow, log, get record() { return record; }, set record(r) { record = r; }, setPhase(p: LivePhase) { phase = p; } };
}

test("R13: another tab moving the record to another step re-shows this stage there (statically), so its buttons work", () => {
  const h = harness();
  assert.equal(h.record?.step, "arrive");
  h.log.length = 0;
  h.record = rec({ step: "gate", skipped: true }); // tab 1 pressed 바로 연결
  h.flow.changed({ scopes: ["onboarding"], source: "sync" });
  assert.deepEqual(h.log, ["show gate resume", "toast false"], "drawn at the record's step, statically, no write");
  h.log.length = 0;
  h.flow.command("later");
  assert.equal(h.record?.exit, "later", "the gate's own button moves this tab now");
  assert.ok(h.log.includes("land"));
  // the same step again (only the example changed) redraws statically too; a completed record still closes
  const g = harness();
  g.record = rec({ step: "arrive", example: { pick: null, boarded: false } });
  g.log.length = 0;
  g.flow.changed({ scopes: ["onboarding"], source: "sync" });
  assert.deepEqual(g.log, [], "nothing changed for this tab: nothing redrawn");
  g.record = rec({ step: "done", completed: true, exit: "later" });
  g.flow.changed({ scopes: ["onboarding"], source: "sync" });
  assert.deepEqual(g.log, ["close"]);
});

test("R16: a connected student's run never records a 'later' exit (replay landing, 건너뛰기, 나중에)", () => {
  for (const phase of ["verified", "unverified", "rejected", "needs-user", "reauth"] as const) assert.equal(hasConnection(phase), true, phase);
  for (const phase of ["signed-out", "server-unavailable", "checking", null] as const) assert.equal(hasConnection(phase), false, String(phase));
  // reducer: the connected flag
  assert.equal(reduceOnboarding(rec({ step: "gate" }), { type: "land", connected: true }, 2)?.exit, "returning");
  assert.equal(reduceOnboarding(rec({ step: "gate" }), { type: "later", connected: true }, 2)?.exit, "returning");
  assert.equal(reduceOnboarding(rec({ step: "body" }), { type: "skip", connected: true }, 2)?.exit, "returning");
  assert.equal(reduceOnboarding(rec({ step: "gate", exit: "later" }), { type: "land", connected: true }, 2)?.exit, "returning", "an older run's 'later' is not this run's");
  assert.equal(reduceOnboarding(rec({ step: "gate", exit: "connect" }), { type: "land", connected: true }, 2)?.exit, "connect", "a submit made here stays a fact");
  assert.equal(reduceOnboarding(rec({ step: "gate" }), { type: "land" }, 2)?.exit, "later", "signed out: still 나중에");
  // the flow passes it: ?onboarding=1 for a verified + ready student → 바로 연결 → landing A
  const h = harness({ mode: "live", search: "?onboarding=1", phase: "verified", record: rec({ step: "done", completed: true, exit: "later" }) });
  h.flow.command("connect-now");
  h.flow.command("land");
  assert.equal(h.record?.step, "done");
  assert.equal(h.record?.exit, "returning");
  const s = harness({ mode: "live", search: "?onboarding=1", phase: "verified" });
  s.flow.command("skip");
  assert.equal(s.record?.exit, "returning");
  const out = harness({ mode: "live", phase: "signed-out" });
  out.flow.command("skip");
  assert.equal(out.record?.exit, "later", "a signed-out student who skips is still 나중에");
});

test("R15 (flow): a stage at the gate is not closed as 'returning' when the re-read finds a connection — the gate shows it", () => {
  const h = harness({ mode: "live", phase: "signed-out" });
  h.flow.command("connect-now");
  h.log.length = 0;
  h.setPhase("verified");
  h.flow.live();
  assert.deepEqual(h.log, [], "the gate itself shows the verified state (and lands A by itself when ready)");
  const early = harness({ mode: "live", phase: "signed-out" });
  early.setPhase("verified");
  early.log.length = 0;
  early.flow.live();
  assert.deepEqual(early.log, ["write done exit returning", "close"], "U3's rule before the gate stands: a connected student never sees 00–03");
});
