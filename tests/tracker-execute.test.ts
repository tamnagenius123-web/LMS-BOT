import assert from "node:assert/strict";
import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { applyBoardPatch, renderBoardEdit } from "../tools/tracker/src/board-write.js";
import type { BoardDocument, BoardUnitRecord } from "../tools/tracker/src/board-write.js";
import { runCli } from "../tools/tracker/src/cli.js";
import { planExecution, readSwitches } from "../tools/tracker/src/execute.js";
import { computeFrontier, buildGraph } from "../tools/tracker/src/graph.js";
import type { AgentProfile, Board, CoordinationEvent, NegotiationCommand } from "../tools/tracker/src/types.js";

const T0 = Date.parse("2026-11-30T00:00:00.000Z");
const MIN = 60_000;
const iso = (ms: number): string => new Date(ms).toISOString();
const unit = (unit_id: string, state: string, predecessors: string[] = [], owner: string | null = null): BoardUnitRecord => ({
  unit_id, version: "1.0.0", title: unit_id, predecessors, lane: "core", state, claim: owner ? { owner } : null, block: null,
  observation: { sequence: 0, pr: null }, implementationScope: "synthetic", evidence: [], followUps: [],
});
const doc = (): BoardDocument => ({ $schema: "./units.schema.json", schema_version: 1, revision: 7, source: "synthetic", units: [unit("A", "merged"), unit("B", "unclaimed", ["A"]), unit("C", "unclaimed", ["B"]), unit("D", "claimed", ["A"], "holder")] });
const live = { boardWrites: true, liveAssignment: true, splitExecution: true };

test("typed claim and release patches advance the revision once and keep every other field", () => {
  const r = applyBoardPatch(doc(), { expectedRevision: 7, reason: "t", ops: [{ op: "claim", unit_id: "B", owner: "agent-1" }, { op: "release", unit_id: "D", owner: "holder" }] });
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.equal(r.doc.revision, 8);
  assert.deepEqual(r.doc.units.find((u) => u.unit_id === "B")?.claim, { owner: "agent-1" });
  assert.equal(r.doc.units.find((u) => u.unit_id === "D")?.state, "unclaimed");
  assert.equal(r.doc.units.find((u) => u.unit_id === "B")?.implementationScope, "synthetic");
});

test("the writer refuses stale revisions, unready or taken units, other holders and untyped operations — all or nothing", () => {
  const cases: [unknown[], number, string][] = [
    [[{ op: "claim", unit_id: "B", owner: "x" }], 6, "REVISION_CONFLICT"],
    [[{ op: "claim", unit_id: "C", owner: "x" }], 7, "NOT_READY"],
    [[{ op: "claim", unit_id: "D", owner: "x" }], 7, "NOT_CLAIMABLE"],
    [[{ op: "release", unit_id: "D", owner: "x" }], 7, "NOT_HOLDER"],
    [[{ op: "claim", unit_id: "B", owner: "x", state: "merged" }], 7, "INVALID_OP"],
    [[{ op: "set_state", unit_id: "B", state: "merged" }], 7, "INVALID_OP"],
    [[{ op: "claim", unit_id: "B", owner: "x" }, { op: "claim", unit_id: "Z", owner: "x" }], 7, "UNKNOWN_UNIT"],
  ];
  for (const [ops, rev, code] of cases) {
    const r = applyBoardPatch(doc(), { expectedRevision: rev, reason: "t", ops: ops as never });
    assert.equal(!r.ok && r.code, code, code);
  }
});

test("split children are registered after the parent, which then depends on them; cycles and bad IDs are refused", () => {
  const children = [{ unit_id: "C.1", title: "c1", predecessors: ["B"] }, { unit_id: "C.2", title: "c2", predecessors: ["C.1"] }];
  const r = applyBoardPatch(doc(), { expectedRevision: 7, reason: "t", ops: [{ op: "add_split_children", parent: "C", negotiationId: "n1", children }] });
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.deepEqual(r.doc.units.map((u) => u.unit_id), ["A", "B", "C", "C.1", "C.2", "D"]);
  assert.deepEqual(r.doc.units.find((u) => u.unit_id === "C")?.predecessors, ["B", "C.1", "C.2"]);
  const cyc = applyBoardPatch(doc(), { expectedRevision: 7, reason: "t", ops: [{ op: "add_split_children", parent: "C", negotiationId: "n1", children: [{ unit_id: "C.1", title: "c1", predecessors: ["C"] }, { unit_id: "C.2", title: "c2", predecessors: [] }] }] });
  assert.equal(!cyc.ok && cyc.code, "GRAPH_INVALID");
  const id = applyBoardPatch(doc(), { expectedRevision: 7, reason: "t", ops: [{ op: "add_split_children", parent: "C", negotiationId: "n1", children: [{ unit_id: "c-1", title: "x", predecessors: [] }, { unit_id: "C.2", title: "y", predecessors: [] }] }] });
  assert.equal(!id.ok && id.code, "INVALID_UNIT_ID");
});

test("rendering touches only the changed units and the revision line of the real board", () => {
  const text = readFileSync(new URL("../docs/design/demo-snippets/roadmap/units.json", import.meta.url), "utf8");
  const real = JSON.parse(text) as BoardDocument;
  // The live board changes under every merge: claim a ready unit when one exists, otherwise release a held one.
  // Either edit rewrites one unit of the real board's text, which is what this test is about.
  const ready = computeFrontier(buildGraph(real as unknown as Board)).ready.find((id) => real.units.find((u) => u.unit_id === id)?.block === null);
  const held = real.units.find((u) => u.state === "claimed" && u.block === null && typeof u.claim?.owner === "string");
  const op = ready !== undefined
    ? { op: "claim" as const, unit_id: ready, owner: "synthetic-agent" }
    : held !== undefined && held.claim !== null ? { op: "release" as const, unit_id: held.unit_id, owner: held.claim.owner } : undefined;
  assert.ok(op, "the live board has a ready unit to claim or a held unit to release");
  const target = op.unit_id;
  const r = applyBoardPatch(real, { expectedRevision: real.revision, reason: "t", ops: [op] });
  assert.equal(r.ok, true);
  if (!r.ok) return;
  const out = renderBoardEdit(text, real, r.doc);
  const strip = (t: string): string => {
    const lines = t.split("\n");
    const key = lines.indexOf(`   "unit_id": ${JSON.stringify(target)},`);
    let s0 = key;
    while (lines[s0] !== "  {") s0--;
    let e0 = key;
    while (lines[e0] !== "  }," && lines[e0] !== "  }") e0++;
    lines.splice(s0, e0 - s0 + 1);
    return lines.filter((l) => !l.startsWith(' "revision": ')).join("\n");
  };
  assert.equal(strip(out), strip(text), "every line outside the claimed unit and the revision is byte-identical");
  assert.match(out, new RegExp(` "revision": ${real.revision + 1},`));
  assert.deepEqual(JSON.parse(out), JSON.parse(JSON.stringify(r.doc)));
});

const profile = (agentId: string, autoAccept: string[]): AgentProfile => ({ agentId, wakeMode: "webhook", capabilities: ["core"], capacityWipHours: 8, autoAccept });
const beat = (agentId: string, at: number): CoordinationEvent => ({ kind: "heartbeat", eventId: `hb-${agentId}`, at: iso(at), agentId, signal: "alive" });

test("live assignment claims only for fresh agents that opted into the lane", () => {
  const profiles = new Map([["opted", profile("opted", ["core"])], ["shy", profile("shy", [])]]);
  const plan = planExecution(doc(), [beat("opted", T0), beat("shy", T0)], profiles, T0 + MIN, live);
  assert.deepEqual(plan.patch?.ops, [{ op: "claim", unit_id: "B", owner: "opted" }]);
  const stale = planExecution(doc(), [beat("opted", T0)], profiles, T0 + 600 * MIN, live);
  assert.equal(stale.patch, null, "a stale heartbeat is not eligible");
  assert.equal(planExecution(doc(), [beat("opted", T0)], profiles, T0 + MIN, { ...live, liveAssignment: false }).patch, null);
  assert.equal(planExecution(doc(), [beat("opted", T0)], profiles, T0 + MIN, { ...live, boardWrites: false }).patch, null);
});

test("split execution registers children only for a committed split negotiation", () => {
  const neg = (eventId: string, at: number, command: NegotiationCommand): CoordinationEvent => ({ kind: "negotiation", eventId, at: iso(at), command });
  const children = [{ resource: "D.1", writeScope: ["units/D/a/"], predecessors: [] }, { resource: "D.2", writeScope: ["units/D/b/"], predecessors: ["D.1"] }];
  const open = neg("e1", T0, { type: "open", id: "s1", kind: "split", resource: "D", requester: "req", generation: 1, manifestHash: "D@1.0.0", proposal: { scopes: [], children, evidence: ["e"], reason: "parallel parts" } });
  const accept = neg("e2", T0 + MIN, { type: "respond", id: "s1", by: "holder", response: "accept" });
  const commit = neg("e3", T0 + 2 * MIN, { type: "commit", id: "s1", ttlMs: MIN });
  assert.equal(planExecution(doc(), [open, accept], new Map(), T0 + 3 * MIN, { ...live, liveAssignment: false }).patch, null, "approval alone executes nothing");
  const plan = planExecution(doc(), [open, accept, commit], new Map(), T0 + 3 * MIN, { ...live, liveAssignment: false });
  const op = plan.patch?.ops[0];
  assert.equal(op?.op, "add_split_children");
  const r = applyBoardPatch(doc(), plan.patch!);
  assert.equal(r.ok, true);
  if (r.ok) assert.deepEqual(r.doc.units.find((u) => u.unit_id === "D")?.predecessors, ["A", "D.1", "D.2"]);
});

test("the parameter manifest switches every execution path, and the CLI writes atomically with a revision check", async () => {
  const params = JSON.parse(readFileSync(new URL("../tools/orchestration/parameters.json", import.meta.url), "utf8")) as unknown;
  assert.deepEqual(readSwitches(params), live);
  const dir = mkdtempSync(join(tmpdir(), "board-"));
  const board = join(dir, "units.json");
  writeFileSync(board, JSON.stringify(doc(), null, 1) + "\n");
  const profiles = join(dir, "profiles.json");
  writeFileSync(profiles, JSON.stringify([profile("opted", ["core"])]));
  const events = join(dir, "events.json");
  writeFileSync(events, JSON.stringify([beat("opted", T0)]));
  const r = await runCli(["apply", "--board", board, "--profiles", profiles, "--events", events, "--now", iso(T0 + MIN), "--write"]);
  assert.equal(r.code, 0, r.stderr + r.stdout);
  const after = JSON.parse(readFileSync(board, "utf8")) as BoardDocument;
  assert.equal(after.revision, 8);
  assert.deepEqual(after.units.find((u) => u.unit_id === "B")?.claim, { owner: "opted" });
  copyFileSync(board, board + ".bak");
  const again = await runCli(["apply", "--board", board, "--profiles", profiles, "--events", events, "--now", iso(T0 + MIN), "--write"]);
  assert.equal(again.code, 0);
  assert.match(again.stdout, /nothing to execute/, "a second run finds the unit already claimed");
});
