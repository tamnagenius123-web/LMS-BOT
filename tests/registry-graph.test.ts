import test from "node:test";
import assert from "node:assert/strict";
import { MemorySaver } from "@langchain/langgraph";
import { StaticPluginRegistry, validateManifest } from "../packages/core/src/plugin-registry.js";
import { actionGraph } from "../packages/core/src/action-graph.js";
import { dispatchAction } from "../packages/core/src/action-gateway.js";
import { lmsWatch, lmsWatchAction } from "../packages/core/src/plugins/lms-watch.js";
import type { Artifact } from "../packages/contracts/src/artifacts.js";
import type { CollectionPorts, CollectionRound, CollectionSnapshot } from "../packages/contracts/src/collection.js";
import type { ActionRegistration } from "../packages/contracts/src/gateway.js";
import type { Capability, PluginManifest } from "../packages/contracts/src/plugin.js";
import { SqliteAudit } from "../packages/vault/src/sql-audit.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";

// Synthetic fixtures only — no real tenant, course, or account identifiers.
const NOW = "2026-11-29T00:00:00Z";

function syntheticPorts(snapshots: Artifact<CollectionSnapshot>[], onList?: () => void): CollectionPorts {
  return {
    now: () => NOW, release: "synthetic-release",
    limits: { concurrency: 1, perService: { canvas: 1, learningx: 1 }, maxPages: 1 },
    source: {
      list: async () => { onList?.(); return { items: [], nextCursor: null }; },
      body: async () => { throw new Error("empty fixture has no bodies"); },
    },
    store: {
      load: async (t, day) => ({ tenantId: t.tenantId, sourceId: t.sourceId, cursor: null, seenIds: [],
        dailyBudget: { day, requestLimit: 10, requestsUsed: 0 } }),
      consumeRequest: async (_t, day) => ({ day, requestLimit: 10, requestsUsed: 1 }),
      commitRaw: async () => { throw new Error("empty fixture has no writes"); },
      checkpointCursor: async () => {},
      saveSnapshot: async value => { snapshots.push(structuredClone(value)); },
      loadSnapshot: async () => null,
    },
  };
}

test("validateManifest accepts the bundled lms-watch manifest, which names its real input contract", () => {
  validateManifest(lmsWatch.manifest);
  assert.deepEqual(lmsWatch.manifest.inputs, ["CollectionRound"]);
  // CourseBinding is not defined in packages/contracts yet, so a manifest may not name it.
  assert.throws(() => validateManifest({ ...lmsWatch.manifest, inputs: ["CourseBinding"] }), /unknown contract/);
});

test("a resolved action validates its input at the gateway: malformed or forged request input never reaches the plugin", async () => {
  const { sql, close } = nodeSqlitePort();
  let reads = 0;
  const ports = syntheticPorts([], () => { reads++; });
  try {
    const action = new StaticPluginRegistry([lmsWatchAction(ports)]).resolveAction("lms-watch.collect");
    const auth = { tenantId: "synthetic-a", userId: "presenter", enabledCapabilities: action.capabilities };
    const good = { tenantId: auth.tenantId, roundId: "round-1", day: "2026-11-29",
      targetCourses: [{ tenantId: auth.tenantId, courseKey: "c1", sourceId: "canvas/c1", service: "canvas" }] };
    const audit = new SqliteAudit(sql);
    const send = (requestId: string, input: unknown) => dispatchAction(auth, { actionId: "lms-watch.collect",
      pluginId: "lms-watch", tenantId: auth.tenantId, requestId, resourceRefs: [], input }, action, audit, () => NOW);
    for (const [id, bad] of [["bad-1", { ...good, targetCourses: "c1" }], ["bad-2", { ...good, previous: { data: {} } }],
      ["bad-3", { ...good, targetCourses: [{ ...good.targetCourses[0], service: "moodle" }] }], ["bad-4", null]] as const) {
      const result = await send(id, bad);
      assert.deepEqual(result, { ok: false, code: "permission_denied", reason: "invalid action input" });
    }
    assert.equal(reads, 0);
    assert.equal((await send("good-1", good)).ok, true);
    assert.equal(reads, 1);
  } finally { close(); }
});

test("validateManifest rejects an unknown contract name", () => {
  const bad: PluginManifest = { ...lmsWatch.manifest, outputs: ["RawItem", "GradeReport"] };
  assert.throws(() => validateManifest(bad), /unknown contract/);
});

test("validateManifest rejects an unknown capability", () => {
  const bad: PluginManifest = { ...lmsWatch.manifest,
    capabilities: ["read-source", "teleport"] as unknown as readonly Capability[] };
  assert.throws(() => validateManifest(bad), /unknown capability/);
});

test("validateManifest rejects a wrong contract version", () => {
  const bad = { ...lmsWatch.manifest, contractVersion: "2" } as unknown as PluginManifest;
  assert.throws(() => validateManifest(bad), /invalid plugin manifest/);
});

test("registry resolves a registered action and rejects unknown ids and duplicates", () => {
  const ports = syntheticPorts([]);
  const registry = new StaticPluginRegistry([lmsWatchAction(ports)]);
  const resolved = registry.resolveAction("lms-watch.collect");
  assert.equal(resolved.id, "lms-watch.collect");
  assert.equal(resolved.manifest.id, "lms-watch");
  assert.throws(() => registry.resolveAction("lms-watch.other"), /unregistered action/);
  assert.throws(() => new StaticPluginRegistry([lmsWatchAction(ports), lmsWatchAction(ports)]),
    /duplicate action registration/);
});

test("registry rejects a registration whose capabilities exceed its manifest", () => {
  const ports = syntheticPorts([]);
  const base = lmsWatchAction(ports);
  const inflated: ActionRegistration<CollectionRound, Artifact<CollectionSnapshot>> =
    { ...base, capabilities: [...base.capabilities, "publish-study-page"] };
  assert.throws(() => new StaticPluginRegistry([inflated]), /capabilities must equal/);
});

test("registry rejects a registration that drops capabilities its manifest declares", () => {
  const base = lmsWatchAction(syntheticPorts([]));
  const attendance: PluginManifest = { ...base.manifest, capabilities: ["execute-attendance"] };
  assert.throws(() => new StaticPluginRegistry([{ ...base, manifest: attendance, capabilities: [] }]), /capabilities must equal/);
  assert.throws(() => new StaticPluginRegistry([{ ...base, capabilities: ["read-source"] }]), /capabilities must equal/);
  assert.throws(() => new StaticPluginRegistry([{ ...base, manifest: { ...base.manifest, capabilities: [] }, capabilities: [] }]),
    /capabilities must equal/);
});

test("LangGraph runs lms-watch through the gateway and SQLite audit, reading back the snapshot", async () => {
  const { sql, close } = nodeSqlitePort();
  const snapshots: Artifact<CollectionSnapshot>[] = [];
  let reads = 0;
  const ports = syntheticPorts(snapshots, () => {
    // The collection body runs only after dispatch, so the committed audit row must
    // already be visible here: audit-before-dispatch, observed from inside the action.
    assert.equal(sql.rows("SELECT outcome FROM action_audit")[0]!.outcome, "allowed");
    reads++;
  });
  try {
    const registry = new StaticPluginRegistry([lmsWatchAction(ports)]);
    const action = registry.resolveAction("lms-watch.collect");
    const auth = { tenantId: "synthetic-a", userId: "presenter", enabledCapabilities: action.capabilities };
    const input: CollectionRound = { tenantId: auth.tenantId, roundId: "round-1", day: "2026-11-29",
      targetCourses: [{ tenantId: auth.tenantId, courseKey: "c1", sourceId: "canvas/c1", service: "canvas" }] };
    const audit = new SqliteAudit(sql), saver = new MemorySaver();
    const graph = actionGraph(auth, action, audit, ports.now, saver);
    const result = await graph.invoke({ actionId: "lms-watch.collect", pluginId: "lms-watch",
      tenantId: auth.tenantId, requestId: "round-1", resourceRefs: [], input }, "round-1");
    assert.equal(result.ok, true);
    assert.equal(reads, 1);
    assert.equal(snapshots[0]!.data.status, "collected");
    assert.deepEqual(await graph.stored("round-1"), result);
    // Cross-tenant: the same saver and the same thread name under tenant B's auth see nothing of tenant A.
    const other = actionGraph({ ...auth, tenantId: "synthetic-b", userId: "other" }, action, audit, ports.now, saver);
    assert.equal(await other.stored("round-1"), undefined);
    assert.equal(await other.stored(JSON.stringify(["synthetic-a", "round-1"])), undefined);
    assert.deepEqual(await graph.stored("round-1"), result);
    assert.equal(sql.rows("SELECT COUNT(*) AS n FROM action_audit")[0]!.n, 1);
  } finally { close(); }
});
