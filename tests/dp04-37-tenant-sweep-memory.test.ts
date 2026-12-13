// DP04.37 check 1, slice 3c: memory decisions. The real gateway handler over a real MemoryBroker (SQLite, in-memory
// vault, a synthetic model), as tests/memory-broker.test.ts builds it. A proposes a memory and keeps it; B aims A's
// operation id and A's entry (artifact, revision, content hash) at every decision (keep, not-now, dont-remember, edit,
// delete) and must get the answer for an id that does not exist. Two cases: B in the same shared tenant as A (the
// legacy "ssu" tenant, where only the user differs) and B in another tenant. A's memory is unchanged afterwards.
import assert from "node:assert/strict";
import test from "node:test";
import type { ModelPort } from "../packages/contracts/src/model.js";
import { LearnerMemoryStore } from "../packages/vault/src/learner-memory/store.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { SqliteAudit } from "../packages/vault/src/sql-audit.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import gateway from "../workers/gateway/src/index.js";
import { MemoryBroker } from "../workers/gateway/src/memory-broker.js";

const origin = "https://gateway.fixture.invalid";

for (const [label, bTenant] of [["same shared tenant", "ssu"], ["another tenant", "app:" + "b".repeat(32)]] as const) {
  test(`DP04.37 (1) memory decisions, B in ${label}: B aiming A's memory gets the missing-id answer; A's memory is unchanged`, async t => {
    const { sql, close } = nodeSqlitePort(); t.after(close);
    const objects = new MemoryObjectStore(), entries = new LearnerMemoryStore(new VaultStore(objects), objects);
    const actor = { tenantId: "ssu", userId: "student-a", enabledCapabilities: ["write-internal"], studentMemoryVerified: true as const };
    const signal = { tenantId: actor.tenantId, userId: actor.userId, episode: { tenantId: actor.tenantId, sessionId: "session-a", turnRevision: "turn-a" },
      evidence: { tenantId: actor.tenantId, artifactId: "episode-a", revisionId: "rev-a", anchor: { kind: "body" as const } },
      summary: "Synthetic learner asks for worked examples.", scope: { kind: "user" as const }, entryKind: "preference" as const };
    const model: ModelPort = { async generate() {
      return { provider: "openai", model: "synthetic", effort: "low", text: JSON.stringify({ statement: "A만의 기억 문장", reason: "합성 이유" }),
        receipt: { providerRequestId: "synthetic", inputTokens: 1, outputTokens: 1, accountedUSD: 0, accounting: "conservative-upper-bound" } };
    } };
    const broker = new MemoryBroker(sql, entries, { async readEpisode(_o, sessionId, turnRevision) {
      return { ...signal, expiresAt: null, episode: { ...signal.episode, sessionId, turnRevision } };
    } }, model, undefined, async () => {});
    // Two sessions: the cookie names who asks.
    const sessions = new Map([["a".repeat(43), actor],
      ["b".repeat(43), { tenantId: bTenant, userId: "student-b", enabledCapabilities: ["read-source"], studentMemoryVerified: true as const }]]);
    let current = "a".repeat(43);
    const env = { APP_SESSIONS: { async readSession() { return { ...sessions.get(current)!, revokedAt: null, expiresAt: "2099-01-01T00:00:00Z" }; } },
      MEMORY_BROKER: broker, MEMORY_AUDIT: new SqliteAudit(sql) };
    let n = 0;
    const send = async (who: string, path: string, body: object) => {
      current = who;
      const response = await gateway.fetch(new Request(origin + path, { method: "POST",
        headers: { origin, cookie: "__Host-lms-session=" + who, "content-type": "application/json" },
        body: JSON.stringify({ requestId: `request-${++n}`, ...body }) }), env as never);
      return { status: response.status, body: await response.text() };
    };
    const A = "a".repeat(43), B = "b".repeat(43);
    const proposed = JSON.parse((await send(A, "/memory/proposals", { operationId: "op-a", action: "propose", sessionId: "session-a", turnRevision: "turn-a" })).body);
    const c = proposed.card.candidate as { artifactId: string; revisionId: string; contentHash: string };
    actor.enabledCapabilities = ["read-source"];
    const exact = { operationId: "op-a", artifactId: c.artifactId, revisionId: c.revisionId, contentHash: c.contentHash };
    assert.equal((await send(A, "/api/student/memory/decisions", { ...exact, action: "keep" })).status, 200, "A keeps A's memory");
    const [kept] = (await broker.review({ tenantId: "ssu", userId: "student-a" }, "")).items;
    const head = { operationId: "op-a", artifactId: kept!.artifactId, revisionId: kept!.revisionId, contentHash: kept!.contentHash };
    const aView = async () => JSON.stringify(await broker.review({ tenantId: "ssu", userId: "student-a" }, ""));
    const before = await aView();

    const missing = { operationId: "op-missing", artifactId: "memory/missing", revisionId: "r-missing", contentHash: "h-missing" };
    const decide = (body: object) => send(B, "/api/student/memory/decisions", body);
    for (const action of ["keep", "not-now", "dont-remember"]) {
      const theirs = await decide({ ...head, action }), none = await decide({ ...missing, action });
      await t.test(`${action} on A's memory (${theirs.status})`, () => assert.deepEqual(theirs, none));
    }
    {
      const theirs = await decide({ ...head, action: "edit-confirmed", statement: "B의 문장" }), none = await decide({ ...missing, action: "edit-confirmed", statement: "B의 문장" });
      await t.test(`edit-confirmed on A's memory (${theirs.status})`, () => assert.deepEqual(theirs, none));
    }
    {
      const del = (x: { operationId: string; artifactId: string }) => ({ action: "delete", operationId: x.operationId, artifactId: x.artifactId, deletionId: "d-" + n, includeEpisodes: true });
      const theirs = await decide(del(head)), none = await decide(del(missing));
      await t.test(`delete of A's memory (${theirs.status})`, () => assert.deepEqual(theirs, none));
    }
    await t.test("A's memory is unchanged and still says A's words", async () => {
      assert.equal(await aView(), before);
      assert.ok(before.includes("A만의 기억 문장"));
    });
  });
}
