import assert from "node:assert/strict";
import test from "node:test";
import { MEMO_PLAN_DEFAULTS, planHybridRetrieval, type CandidateLink, type HybridPlanParameters,
  type ProtectedGroup } from "../packages/core/src/retrieval/hybrid-plan.js";

const params = (bufferQuotas: HybridPlanParameters["bufferQuotas"], extra: Partial<HybridPlanParameters> = {}): HybridPlanParameters =>
  ({ ...MEMO_PLAN_DEFAULTS, bufferQuotas, ...extra });
const ids = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => `${prefix}-${String(i).padStart(3, "0")}`);
const shuffle = <T>(rows: readonly T[]) => [...rows.filter((_, i) => i % 2), ...rows.filter((_, i) => !(i % 2))].reverse();

test("memo defaults are the stated §2.4 numbers and quotas have no invented default", () => {
  assert.deepEqual(MEMO_PLAN_DEFAULTS, { laneDepth: { course: 30, wiki: 6, episode: 4 }, rrfConstant: 60,
    laneWeights: { lexical: 1, dense: 1 }, maxLinkAdditions: 8, candidateBuffer: 64, shortlist: 24 });
  const lanes = [{ corpus: "course" as const, lexical: ["a"], dense: null }];
  assert.throws(() => planHybridRetrieval({ lanes }, params({})), RangeError);
  assert.throws(() => planHybridRetrieval({ lanes }, params({ course: 64 }, { shortlist: 65 })), RangeError);
  assert.throws(() => planHybridRetrieval({ lanes: [...lanes, ...lanes] }, params({ course: 64 })), RangeError);
});

test("required evidence groups survive the 64-record buffer and the 24-unit shortlist under adversarial scores", () => {
  // Every flooding candidate tops both lanes; required members appear in no lane at all.
  const flood = ids("flood", 120), wiki = ids("wiki", 20);
  const groups: ProtectedGroup[] = [
    { id: "table", kind: "table-group", corpus: "course", members: ["tbl-header", "tbl-row-1", "tbl-row-2"] },
    { id: "pair", kind: "contradiction-pair", corpus: "course", members: ["claim-a", "claim-b"] },
    { id: "fix", kind: "correction", corpus: "course", members: ["correction"] },
    { id: "notice", kind: "current-notice", corpus: "course", members: ["notice"] },
    { id: "support", kind: "multi-source-support", corpus: "course", members: ["s1", "s2", "s3"] },
    ...ids("source", 14).map(id => ({ id, kind: "selected-source" as const, corpus: "course" as const, members: [id + "-witness"] })),
  ];
  const required = groups.flatMap(g => g.members);
  assert.equal(required.length, 24);
  const input = { lanes: [{ corpus: "course" as const, lexical: flood, dense: [...flood].reverse() },
    { corpus: "wiki" as const, lexical: wiki, dense: wiki }], protectedGroups: groups };
  const plan = planHybridRetrieval(input, params({ course: 64, wiki: 6 }));
  assert.equal(plan.status, "planned");
  assert.equal(plan.buffer.length, 64);
  assert.equal(plan.shortlist.length, 24);
  for (const stage of [plan.buffer, plan.shortlist]) {
    for (const id of required) assert.ok(stage.some(u => u.corpus === "course" && u.id === id), id);
  }
  assert.ok(plan.receipt.groups.every(g => g.buffer && g.shortlist));
  // Group order and member order inside the input do not change the plan.
  const reordered = planHybridRetrieval({ ...input, protectedGroups: shuffle(groups).map(g => ({ ...g, members: [...g.members].reverse() })) },
    params({ course: 64, wiki: 6 }));
  assert.deepEqual(reordered.buffer, plan.buffer);
  assert.deepEqual(reordered.shortlist, plan.shortlist);
});

test("required evidence that overflows a cutoff turns the plan sectioned instead of pruning it", () => {
  const lanes = [{ corpus: "course" as const, lexical: ids("x", 30), dense: ids("x", 30) }];
  const group = (n: number): ProtectedGroup[] => [{ id: "g", kind: "table-group", corpus: "course", members: ids("req", n) }];
  const shortlistOverflow = planHybridRetrieval({ lanes, protectedGroups: group(25) }, params({ course: 64 }));
  assert.equal(shortlistOverflow.status, "sectioned");
  assert.deepEqual(shortlistOverflow.receipt.overflow, { stage: "shortlist", requiredUnits: 25, limit: 24 });
  assert.deepEqual(shortlistOverflow.shortlist, []);
  assert.deepEqual(shortlistOverflow.buffer.slice(0, 25).map(u => u.id), ids("req", 25));
  const bufferOverflow = planHybridRetrieval({ lanes, protectedGroups: group(65) }, params({ course: 64 }));
  assert.deepEqual(bufferOverflow.receipt.overflow, { stage: "buffer", requiredUnits: 65, limit: 64 });
  assert.deepEqual(bufferOverflow.buffer.map(u => u.id), ids("req", 65));
  assert.ok(bufferOverflow.receipt.entries.filter(e => e.id.startsWith("x-")).every(e => e.buffer === "buffer-limit"));
});

test("corpus quotas bound discretionary records per corpus and the buffer bounds their sum", () => {
  const lanes = [
    { corpus: "course" as const, lexical: ids("c-lex", 40), dense: ids("c-den", 40) },
    { corpus: "wiki" as const, lexical: ids("w-lex", 10), dense: ids("w-den", 10) },
    { corpus: "episode" as const, lexical: ids("e-lex", 10), dense: ids("e-den", 10) },
  ];
  const plan = planHybridRetrieval({ lanes }, params({ course: 40, wiki: 6, episode: 4 }));
  const per = (corpus: string) => plan.buffer.filter(u => u.corpus === corpus).length;
  assert.deepEqual([per("course"), per("wiki"), per("episode")], [40, 6, 4]);
  for (const corpus of ["course", "wiki", "episode"]) {
    assert.ok(plan.receipt.entries.some(e => e.corpus === corpus && e.buffer === "corpus-quota"), corpus);
  }
  const tight = planHybridRetrieval({ lanes }, params({ course: 60, wiki: 12, episode: 8 }));
  assert.equal(tight.buffer.length, 64);
  assert.ok(tight.receipt.entries.some(e => e.buffer === "buffer-limit"));
  assert.deepEqual(tight.receipt.lanes.map(l => l.lexical), [{ read: 30, truncated: 10 }, { read: 6, truncated: 4 }, { read: 4, truncated: 6 }]);
});

test("reciprocal-rank fusion is deterministic and breaks exact ties by UTF-8 binary ID order", () => {
  const lanes = [{ corpus: "course" as const, lexical: ["both", "𐀀", "lex-only", "both"], dense: ["both", "", "dense-only"] }];
  const plan = planHybridRetrieval({ lanes }, params({ course: 64 }));
  // 1/61+1/61 first; equal 1/62 ties resolved as UTF-8 bytes (EE.. < F0..), unlike UTF-16 order.
  assert.deepEqual(plan.shortlist.map(u => u.id), ["both", "", "𐀀", "dense-only", "lex-only"]);
  const both = plan.receipt.entries.find(e => e.id === "both")!;
  assert.deepEqual(both.ranks, { lexical: 1, dense: 1 });
  assert.equal(both.fused, 2 / 61);
  assert.deepEqual(planHybridRetrieval({ lanes }, params({ course: 64 })), plan);
  const weighted = planHybridRetrieval({ lanes: [{ corpus: "course", lexical: ["a"], dense: ["b"] }] },
    params({ course: 64 }, { laneWeights: { lexical: 1, dense: 2 } }));
  assert.deepEqual(weighted.shortlist.map(u => u.id), ["b", "a"]);
});

test("anchor, neighbor and distant additions follow their seed, respect quotas and stop at eight overall", () => {
  const seeds = ids("seed", 12);
  const links: CandidateLink[] = seeds.flatMap(id => (["anchor", "neighbor", "distant"] as const)
    .map(kind => ({ from: { corpus: "course" as const, id }, to: { corpus: "course" as const, id: `${id}-${kind}` }, kind })));
  links.push({ from: { corpus: "course", id: "seed-000" }, to: { corpus: "wiki", id: "wiki-hint" }, kind: "distant" });
  const plan = planHybridRetrieval({ lanes: [{ corpus: "course", lexical: seeds, dense: null }], links }, params({ course: 64 }));
  assert.deepEqual(plan.buffer.slice(0, 5).map(u => u.id), ["seed-000", "seed-000-anchor", "seed-000-neighbor", "seed-000-distant", "seed-001"]);
  const added = plan.receipt.entries.filter(e => e.origin === "link");
  assert.equal(added.length, 8);
  assert.deepEqual(plan.receipt.links, { admitted: 8, declined: links.length - 8 });
  assert.deepEqual(added[0]!.link, { from: { corpus: "course", id: "seed-000" }, kind: "anchor" });
  // A link into a corpus outside the plan, or past a full quota, is declined rather than admitted.
  assert.ok(!plan.buffer.some(u => u.id === "wiki-hint"));
  const quota = planHybridRetrieval({ lanes: [{ corpus: "course", lexical: seeds.slice(0, 2), dense: null }], links }, params({ course: 2 }));
  // An admitted addition consumes its corpus quota like any discretionary record.
  assert.deepEqual(quota.buffer.map(u => u.id), ["seed-000", "seed-000-anchor"]);
  assert.equal(quota.receipt.entries.find(e => e.id === "seed-001")!.buffer, "corpus-quota");
});

test("receipts account for every considered record once and stay bounded by the plan parameters", () => {
  const lanes = [{ corpus: "course" as const, lexical: ids("l", 500), dense: ids("d", 500) },
    { corpus: "wiki" as const, lexical: ids("w", 500), dense: null }];
  const groups: ProtectedGroup[] = [{ id: "g", kind: "correction", corpus: "course", members: ["fix"] }];
  const links: CandidateLink[] = ids("l", 30).map(id => ({ from: { corpus: "course", id }, to: { corpus: "course", id: id + "+1" }, kind: "neighbor" }));
  const plan = planHybridRetrieval({ lanes, protectedGroups: groups, links }, params({ course: 50, wiki: 6 }));
  const { entries } = plan.receipt;
  assert.ok(entries.length <= 30 * 2 + 6 * 2 + 1 + 8);
  assert.equal(new Set(entries.map(e => e.corpus + "/" + e.id)).size, entries.length);
  assert.deepEqual(entries.filter(e => e.buffer === "kept").map(e => e.id).sort(), plan.buffer.map(u => u.id).sort());
  assert.deepEqual(entries.filter(e => e.shortlist === "kept").map(e => e.id).sort(), plan.shortlist.map(u => u.id).sort());
  for (const e of entries) {
    assert.ok(e.buffer === "kept" ? e.shortlist !== "not-in-buffer" : e.shortlist === "not-in-buffer", e.id);
  }
  assert.deepEqual(plan.receipt.lanes, [
    { corpus: "course", lexical: { read: 30, truncated: 470 }, dense: { read: 30, truncated: 470 } },
    { corpus: "wiki", lexical: { read: 6, truncated: 494 }, dense: "unavailable" }]);
  assert.deepEqual(plan.receipt.groups, [{ id: "g", kind: "correction", members: 1, buffer: true, shortlist: true }]);
});

test("without a dense projection the plan keeps the lexical order after required evidence", () => {
  const lexical = ids("lex", 40);
  const witness: ProtectedGroup = { id: "w", kind: "selected-source", corpus: "course", members: ["lex-029"] };
  const plan = planHybridRetrieval({ lanes: [{ corpus: "course", lexical, dense: null }], protectedGroups: [witness] }, params({ course: 64 }));
  assert.deepEqual(plan.buffer.map(u => u.id), ["lex-029", ...lexical.slice(0, 29)]);
  assert.deepEqual(plan.shortlist.map(u => u.id), ["lex-029", ...lexical.slice(0, 23)]);
  assert.equal(plan.receipt.lanes[0]!.dense, "unavailable");
});
