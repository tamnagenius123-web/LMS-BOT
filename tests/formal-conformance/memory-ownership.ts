import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { copyFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ModelPort } from "../../packages/contracts/src/model.js";
import { assertSnapshotUsable, type LearnerSnapshot } from "../../packages/contracts/src/learner-memory.js";
import { MemoryObjectStore } from "../../packages/vault/src/memory-object-store.js";
import { nodeSqlitePort } from "../../packages/vault/src/node-sqlite.js";
import { SqliteAudit } from "../../packages/vault/src/sql-audit.js";
import { VaultStore } from "../../packages/vault/src/vault-store.js";
import { LearnerDependentCopies } from "../../packages/vault/src/learner-memory/dependent-copies.js";
import { EpisodicMemoryStore } from "../../packages/vault/src/learner-memory/episodes.js";
import { LearnerMemoryProjection } from "../../packages/vault/src/learner-memory/projection.js";
import { LearnerMemoryStore } from "../../packages/vault/src/learner-memory/store.js";
import { TimetableStore } from "../../workers/collector/src/timetable.js";
import gateway from "../../workers/gateway/src/index.js";
import { MemoryBroker } from "../../workers/gateway/src/memory-broker.js";

const now = () => "2026-11-30T00:00:00Z";
const owner = { tenantId: "tenant-fixture", userId: "student-fixture" };
const origin = "https://memory.example";
type Session = typeof owner;
type Database = ReturnType<typeof nodeSqlitePort>;
type Candidate = { tenantId: string; artifactId: string; revisionId: string; contentHash: string };

function workspace(db: Database, objects: MemoryObjectStore, model: ModelPort) {
  const vault = new VaultStore(objects), projection = new LearnerMemoryProjection(db.sql);
  const entries = new LearnerMemoryStore(vault, objects, projection);
  const episodes = new EpisodicMemoryStore(db.sql, objects, () => Date.parse(now()));
  const copies = new LearnerDependentCopies(db.sql);
  const broker = new MemoryBroker(db.sql, entries, episodes, model, now);
  const timetable = new TimetableStore(vault, { now, release: "fixture" });
  const audit = new SqliteAudit(db.sql);
  async function post(path: string, body: object, session: Session = owner) {
    const request = new Request(origin + path, { method: "POST",
      headers: { origin, cookie: "__Host-lms-session=" + "s".repeat(43) },
      body: JSON.stringify({ requestId: randomUUID(), ...body }) });
    const response = await gateway.fetch(request, { MEMORY_BROKER: broker, MEMORY_AUDIT: audit,
      APP_SESSIONS: { async readSession() { return { ...session, enabledCapabilities: ["read-source", "write-internal"],
        revokedAt: null, expiresAt: "2099-01-01T00:00:00Z" }; } } });
    return { status: response.status, data: await response.json() };
  }
  async function visible(session = owner): Promise<number[]> {
    const values: number[] = [];
    const source = await timetable.read({ ...session, term: "fixture-term" });
    if (source.status === "found") values.push(Number(source.timetable.courses[0]!.title));
    for (const kind of ["user", "memory"]) {
      const result = await post("/memory/projections", { action: "read-projection", kind }, session);
      assert.equal(result.status, 200);
      const body = result.data.projection.result.body as string;
      for (const line of body ? body.split("\n") : []) {
        const match = (kind === "user" ? /^(\d+)$/ : /^(\d+) \(\[wiki\]\(wiki\/[^/]+\/[^/]+\.md\)\)$/).exec(line);
        assert.ok(match, "unexpected rendered memory statement");
        values.push(Number(match[1]));
      }
    }
    return values;
  }
  return { entries, episodes, copies, projection, vault, timetable, post, visible };
}

async function replayMemoryOwnership(): Promise<void> {
  const lean = JSON.parse(execFileSync("lake", ["env", "lean", "-DwarningAsError=true", "--run", "MemoryOwnershipReplay.lean"], {
    cwd: fileURLToPath(new URL("../../formal/", import.meta.url)), encoding: "utf8", timeout: 90_000,
  }));
  assert.deepEqual(lean, { beforeReindex: [62, 40], afterReindex: [63, 40], staleDecision: false,
    beforeErase: [63, 40, 92], copyBefore: [110], otherUser: [], otherTenant: [], afterRestore: [63, 40], copyAfter: [], oldGenerationAccepted: false });
  const db = nodeSqlitePort(), objects = new MemoryObjectStore();
  const backup = join(tmpdir(), `synthetic-memory-backup-${randomUUID()}.sqlite`);
  const dependentValues = (store: Database) => store.sql.rows("SELECT body FROM learner_copy_fts WHERE tenant=? AND kind='snapshot' AND copy_id=?",
    owner.tenantId, "fixture-copy").map(row => Number(row.body));
  let suggestion = "40", modelCalls = 0;
  const model: ModelPort = { async generate() {
    modelCalls++;
    return { provider: "openai", model: "synthetic", effort: "low", text: JSON.stringify({ statement: suggestion, reason: "Fixture preference." }),
      receipt: { providerRequestId: "synthetic", inputTokens: 1, outputTokens: 1, accountedUSD: 0, accounting: "conservative-upper-bound" } };
  } };
  try {
    const app = workspace(db, objects, model);
    const capture = (value: number) => app.timetable.sync({ ...owner, term: "fixture-term", syncId: "fixture-scan",
      capture: { sourceLocator: "fixture", records: [{ courseCode: "SYN", section: "1", title: String(value), meetings: [] }] }, mappings: [] });
    const first = await capture(62);
    const command = (operationId: string, body: object, session = owner) => app.post("/memory/proposals", { operationId, ...body }, session);
    async function propose(op: string, kind: "preference" | "concept_hypothesis"): Promise<Candidate> {
      const episode = { tenantId: owner.tenantId, sessionId: "fixture-session", turnRevision: op };
      assert.equal(await app.episodes.capture(owner, { ...owner, episode, scope: { kind: "user" }, source: "conversation", permission: "permitted",
        text: "Synthetic practice signal.", recordedAt: now(), pinned: false, entryKind: kind,
        evidence: { ...first.timetable, anchor: { kind: "body" } } }), "retained");
      const result = await command(op, { action: "propose", sessionId: episode.sessionId, turnRevision: op });
      assert.equal(result.status, 200);
      return result.data.card.candidate;
    }
    const target = ({ artifactId, revisionId, contentHash }: Candidate) => ({ artifactId, revisionId, contentHash });
    const note = await propose("note", "preference");
    assert.equal((await command("note", { action: "keep", ...target(note) })).status, 200);
    const noteRevision = (await app.entries.readCurrentEntry(owner.tenantId, note.artifactId))!.revisionId;
    suggestion = "91";
    const hypothesis = await propose("hypothesis", "concept_hypothesis");
    assert.deepEqual(await app.visible(), lean.beforeReindex);
    const second = await capture(63);
    await app.projection.rebuild(app.vault, owner.tenantId, new Set());
    assert.notEqual(first.timetable.revisionId, second.timetable.revisionId);
    assert.equal((await app.entries.readCurrentEntry(owner.tenantId, note.artifactId))?.revisionId, noteRevision);
    assert.equal((await app.entries.readCurrentEntry(owner.tenantId, hypothesis.artifactId))?.data.lifecycle, "proposed");
    assert.deepEqual(await app.visible(), lean.afterReindex);
    assert.equal((await command("hypothesis", { action: "edit-and-keep", ...target(hypothesis), statement: "92" })).status, 200);
    const current = (await app.entries.readCurrentEntry(owner.tenantId, hypothesis.artifactId))!;
    const stale = await command("hypothesis", { action: "edit-confirmed", ...target(hypothesis), statement: "91" });
    assert.equal(stale.status === 200, lean.staleDecision);
    assert.equal(stale.status, 409);
    app.copies.save(owner.tenantId, "snapshot", "fixture-copy", [current.artifactId], "110");
    assert.deepEqual(await app.visible(), lean.beforeErase);
    assert.deepEqual(dependentValues(db), lean.copyBefore);
    const other = { ...owner, userId: "other-student" };
    assert.deepEqual(await app.visible(other), lean.otherUser);
    assert.deepEqual(await app.visible({ ...owner, tenantId: "other-tenant" }), lean.otherTenant);
    const snapshot: LearnerSnapshot = { snapshotId: "fixture-copy", tenantId: owner.tenantId, soulHash: "soul",
      userProjectionHash: "user", memoryProjectionHash: "memory", entryRevisions: [targetRef(current)], notebookSourceSet: null,
      overlay: null, contextLimits: { maxEntries: 2, maxRelations: 0 }, createdAt: now() };
    assertSnapshotUsable(snapshot, await app.entries.listDeletions(owner.tenantId));
    db.sql.run("VACUUM INTO ?", backup);
    const pastObjects = new MemoryObjectStore();
    for (const key of await objects.list("")) await pastObjects.put(key, (await objects.get(key))!.body);
    const erase = { action: "delete", artifactId: current.artifactId, deletionId: "fixture-delete", includeEpisodes: false };
    assert.equal((await command("hypothesis", erase, other)).status, 404);
    const put = objects.put.bind(objects);
    objects.put = async (key, body) => {
      if (key.includes("/deletions/")) throw Error("synthetic completion interrupted");
      return put(key, body);
    };
    const interrupted = await command("hypothesis", erase);
    assert.equal(interrupted.status, 503); assert.equal(interrupted.data.state, "deletion-pending");
    const pending = await app.entries.listDeletions(owner.tenantId);
    objects.put = put;
    assert.equal((await command("hypothesis", erase)).data.state, "deleted");
    const complete = await app.entries.listDeletions(owner.tenantId);
    assert.deepEqual([pending[0]?.status, complete[0]?.status], ["pending", "complete"]);
    for (const registry of [pending, complete]) {
      assert.equal(registry.length, 1);
      const restoredFile = backup + "-" + registry[0]!.status;
      copyFileSync(backup, restoredFile);
      const restoredDb = nodeSqlitePort(restoredFile);
      try {
        const oldObjects = new MemoryObjectStore();
        for (const key of await pastObjects.list("")) await oldObjects.put(key, (await pastObjects.get(key))!.body);
        const staleBackup = workspace(restoredDb, oldObjects, model);
        // Before reconciliation this backup still contains the old head, projection text and dependent snapshot.
        assert.equal((await staleBackup.entries.readCurrentEntry(owner.tenantId, current.artifactId))?.data.statement, "92");
        assert.deepEqual(await staleBackup.visible(), lean.beforeErase);
        assert.deepEqual(dependentValues(restoredDb), lean.copyBefore);
        assert.equal(restoredDb.sql.rows("SELECT 1 FROM learner_copy_fts WHERE kind='projection' AND body LIKE '92 %'").length, 1);
        await staleBackup.entries.recordDeletion(registry[0]!);
        const recovery = workspace(restoredDb, oldObjects, model);
        assert.deepEqual(await recovery.visible(), lean.afterRestore); // first broker read runs its restore hook
        assert.deepEqual(dependentValues(restoredDb), lean.copyAfter);
        assert.equal((await recovery.post("/memory/proposals", { operationId: "hypothesis", action: "read" })).status, 410);
        assert.equal(await recovery.entries.readCurrentEntry(owner.tenantId, current.artifactId), null);
        assert.throws(() => recovery.copies.save(owner.tenantId, "snapshot", "late-copy", [current.artifactId], "110"), /deleted/);
        assert.throws(() => assertSnapshotUsable(snapshot, registry), /deleted/);
        assert.equal((await recovery.episodes.readEpisode(owner, "fixture-session", "hypothesis"))?.summary, "Synthetic practice signal.");
      } finally { restoredDb.close(); rmSync(restoredFile); }
    }
    assert.equal(modelCalls, 2);
    console.log("FM04 owner and restore: Lean and the gateway/vault/SQLite return [62,40] then [63,40]; exact confirmation adds 92, and restoring old heads and FTS with the deletion registry excludes 92 and its dependent 110.");
  } finally { db.close(); rmSync(backup, { force: true }); }
}

function targetRef({ tenantId, artifactId, revisionId }: Candidate) { return { tenantId, artifactId, revisionId }; }

await replayMemoryOwnership();
console.log("FM07_FIXTURE " + JSON.stringify({
  claimId: "canonical_memory_consumption_safe",
  productionModulePaths: [
    "packages/contracts/src/learner-memory.ts",
    "packages/vault/src/learner-memory/dependent-copies.ts",
    "packages/vault/src/learner-memory/episodes.ts",
    "packages/vault/src/learner-memory/projection.ts",
    "packages/vault/src/learner-memory/store.ts",
    "packages/vault/src/vault-store.ts",
    "workers/collector/src/timetable.ts",
    "workers/gateway/src/memory-broker.ts"
  ],
  observedTraceCount: 1, matchedTraceCount: 1, mismatchCount: 0, excludedTraceCount: 0,
  knownGaps: ["One synthetic ownership and restore trace compares the Lean observations with gateway, vault and SQLite readbacks using a surviving deletion registry. Provider prefixes, queued jobs and study-page publishing are outside this comparison."],
  status: "observed-with-gaps",
}));
