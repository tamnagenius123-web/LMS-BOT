import assert from "node:assert/strict";
import test from "node:test";
import { collectorCollectPort } from "../workers/gateway/src/student-connection.js";
import { collectionNamespace } from "../packages/vault/src/collection-store.js";
import type { StudentCollectionAuthority, StudentCollectionResult } from "../packages/contracts/src/student-collection.js";

const authority: StudentCollectionAuthority = { tenantId: "synthetic-tenant", userId: "student",
  sessionDigest: "a".repeat(64), generation: 3 };
const result: StudentCollectionResult = { roundId: "round-1", sequence: 1, status: "partial",
  startedAt: "2026-11-30T01:00:00Z", finishedAt: "2026-11-30T01:00:10Z", baselineRoundId: "prior",
  snapshotRef: { tenantId: authority.tenantId, artifactId: `${await collectionNamespace(authority)}/collection/round-1`, revisionId: "revision-1" },
  courses: [{ courseKey: "course-a", status: "collected", added: 2, changed: 1 }, { courseKey: "course-b", status: "failed", fault: "source_unavailable" }] };

test("collector dispatch carries original authority and retains the stored partial outcome", async () => {
  let called: Request | undefined;
  const dispatch = collectorCollectPort({ fetch: async request => { called = request; return Response.json({ ok: true, result }); } });
  assert.deepEqual(await dispatch(authority.tenantId, authority.userId, authority), { ok: true, result });
  assert.ok(called);
  assert.equal(new URL(called.url).pathname, "/internal/student-collection");
  assert.deepEqual(await called.json(), authority);
});

test("HTTP success or a bare acknowledgement cannot claim that a collection was stored", async () => {
  for (const body of [{ ok: true }, { ok: true, result: { ...result, snapshotRef: { ...result.snapshotRef, tenantId: "peer" } } },
    { ok: true, result: { ...result, sequence: undefined } },
    { ok: true, result: { ...result, courses: [] } }, { ok: true, result: { ...result, status: "collected" } }]) {
    const dispatch = collectorCollectPort({ fetch: async () => Response.json(body) });
    assert.equal((await dispatch(authority.tenantId, authority.userId, authority)).ok, false);
  }
});
