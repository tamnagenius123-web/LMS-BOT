import test from "node:test";
import assert from "node:assert/strict";
import { MemorySaver } from "@langchain/langgraph";
import type { CollectionPorts, CollectionRound, CollectionSnapshot } from "../packages/contracts/src/collection.js";
import type { Artifact } from "../packages/contracts/src/artifacts.js";
import { actionGraph } from "../packages/core/src/action-graph.js";
import { SqliteAudit } from "../packages/vault/src/sql-audit.js";
import { lmsWatchAction } from "../plugins/lms-watch/src/index.js";
import { sqliteFixture } from "./sql-fixture.js";

test("LangGraph runs lms-watch through SQLite audit and reads back the exact collection snapshot", async () => {
  const { sql, close } = sqliteFixture(); let reads = 0;
  const snapshots: Artifact<CollectionSnapshot>[] = [];
  const ports: CollectionPorts = {
    now: () => "2026-11-29T00:00:00Z", release: "synthetic-release", limits: { concurrency: 1, perService: { canvas: 1, learningx: 1 }, maxPages: 1 },
    source: { list: async () => { assert.equal(sql.rows("SELECT outcome FROM action_audit")[0]!.outcome, "allowed");
      reads++; return { items: [], nextCursor: null }; }, body: async () => { throw Error("empty fixture has no bodies"); } },
    store: { load: async (t, day) => ({ tenantId: t.tenantId, sourceId: t.sourceId, cursor: null, seenIds: [],
      dailyBudget: { day, requestLimit: 10, requestsUsed: 0 } }),
      consumeRequest: async (_t, day) => ({ day, requestLimit: 10, requestsUsed: 1 }),
      commitRaw: async () => { throw Error("empty fixture has no writes"); }, checkpointCursor: async () => {},
      saveSnapshot: async value => { snapshots.push(structuredClone(value)); } },
  };
  try {
    const auth = { tenantId: "synthetic-a", userId: "presenter", enabledCapabilities: lmsWatchAction(ports).capabilities };
    const input: CollectionRound = { tenantId: auth.tenantId, roundId: "round-1", day: "2026-11-29",
      targetCourses: [{ tenantId: auth.tenantId, courseKey: "c1", sourceId: "canvas/c1", service: "canvas" }] };
    const graph = actionGraph(auth, lmsWatchAction(ports), new SqliteAudit(sql), ports.now, new MemorySaver());
    const config = { configurable: { thread_id: "synthetic-a:round-1" } };
    const output = await graph.invoke({ request: { actionId: "lms-watch.collect", pluginId: "lms-watch",
      tenantId: auth.tenantId, requestId: "round-1", resourceRefs: [], input } }, config);
    assert.equal(output.result?.ok, true); assert.equal(reads, 1);
    assert.equal(snapshots[0]!.data.status, "collected");
    const checkpoint = await graph.getState(config);
    assert.deepEqual(checkpoint.values.result, output.result);
    assert.equal(sql.rows("SELECT COUNT(*) AS n FROM action_audit")[0]!.n, 1);
  } finally { close(); }
});
