import assert from "node:assert/strict";
import test from "node:test";
import gateway from "../workers/gateway/src/index.js";
import { artifactRef } from "../packages/contracts/src/artifacts.js";
import { seedNotebookOriginal } from "./student-notebook-fixture.js";
import { SqliteAudit } from "../packages/vault/src/sql-audit.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { ObservedNotebookOriginals } from "../packages/vault/src/learner-memory/notebook-originals.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { r2ObjectStore } from "../workers/collector/src/r2-object-store.js";
import { fakeR2Bucket } from "./fake-r2-bucket.js";

test("verified students list and select only their observed originals in independently versioned notebooks", async t => {
  const { sql, close } = nodeSqlitePort(); t.after(close);
  const bucket = fakeR2Bucket(), objects = r2ObjectStore(bucket), vault = new VaultStore(objects);
  const originals = new ObservedNotebookOriginals(objects, vault);
  const a = { tenantId: "ssu", userId: "first" }, b = { ...a, userId: "second" };
  let actor = a, verified = true;
  const audit = new SqliteAudit(sql);
  const env = { VAULT: bucket, AUDIT: audit, APP_SESSIONS: { async readSession() { return { ...actor,
    ...(verified ? { studentMemoryVerified: true } : {}), enabledCapabilities: ["read-source"], revokedAt: null, expiresAt: "2099-01-01T00:00:00Z" }; } } };
  const seed = (id: string, authorized: boolean) => seedNotebookOriginal(vault, originals, a, id, authorized);
  const one = await seed("one", true), beyond = await seed("unseen", false);
  const send = async (intent: object) => {
    const response = await gateway.fetch(new Request("https://fixture.invalid/api/student/notebooks", { method: "POST",
      headers: { origin: "https://fixture.invalid", cookie: "__Host-lms-session=" + "q".repeat(43) },
      body: JSON.stringify({ requestId: crypto.randomUUID(), ...intent }) }), env);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    return { status: response.status, data: await response.json() };
  };
  const select = (sources: typeof one[], expectedRevisionId: string | null) => send({ action: "select", notebookId: "common", sources, expectedRevisionId });
  assert.equal((await send({ action: "list-sources", userId: "second" })).status, 400);
  assert.equal((await send({ action: "select", notebookId: "common", sources: [one] })).status, 400);
  assert.deepEqual((await send({ action: "list-sources" })).data.sources, [{ ...one, title: "Title one" }]);
  assert.equal((await select([beyond], null)).status, 404);
  assert.equal((await send({ action: "read", notebookId: "common" })).status, 404);
  const kept = await select([one], null); assert.equal(kept.status, 200);
  const revision = kept.data.sourceSet.revisionId;
  const noteInput = { action: "save-note", notebookId: "common", sourceSetRevisionId: revision,
    citations: [{ ...one, anchor: { kind: "span", start: 0, end: 7 } }] };
  assert.equal((await send({ ...noteInput, excerpt: "not trustworthy" })).status, 400);
  const note = await send(noteInput);
  assert.equal(note.status, 200);
  assert.match(note.data.noteId, /^[a-f0-9]{64}$/);
  assert.deepEqual((await send(noteInput)).data, note.data);
  const readNote = { action: "read-note", notebookId: "common", noteId: note.data.noteId };
  assert.equal((await send(readNote)).data.note.citations[0].quote, "private");
  const listNotes = { action: "list-notes", notebookId: "common" };
  assert.deepEqual((await send(listNotes)).data, { noteIds: [note.data.noteId], cursor: null });
  assert.deepEqual((await send({ ...listNotes, notebookId: "other" })).data.noteIds, []);
  actor = b;
  assert.deepEqual((await send(listNotes)).data.noteIds, []);
  assert.equal((await send(readNote)).status, 404);
  actor = a;
  verified = false;
  assert.equal((await send(readNote)).status, 401);
  verified = true;

  assert.deepEqual(kept.data.sourceSet.sources, [artifactRef({ ...one, tenantId: "ssu" })]);
  assert.deepEqual((await send({ action: "list-notebooks" })).data.notebooks, ["common"]);
  assert.equal((await select([], "obsolete")).status, 409);
  actor = b;
  assert.deepEqual((await send({ action: "list-sources" })).data.sources, []);
  assert.deepEqual((await send({ action: "list-notebooks" })).data.notebooks, []);
  assert.equal((await send({ action: "read", notebookId: "common" })).status, 404);
  assert.equal((await select([one], null)).status, 404);
  assert.equal((await select([], null)).status, 200);
  actor = a;
  assert.equal((await send({ action: "read", notebookId: "common" })).data.sourceSet.revisionId, revision);
  const two = await seed("two", true), three = await seed("three", true);
  const page = await send({ action: "list-sources" });
  assert.equal(page.data.sources.length, 2); assert.ok(page.data.cursor);
  const next = await send({ action: "list-sources", cursor: page.data.cursor });
  assert.deepEqual([...page.data.sources, ...next.data.sources].map(ref => ref.artifactId).sort(), [one, two, three].map(ref => ref.artifactId).sort());
  assert.equal(next.data.cursor, null);
  const racing = await Promise.all([select([two], revision), select([three], revision)]);
  assert.deepEqual(racing.map(r => r.status).sort(), [200, 409]);
  const winner = racing.find(r => r.status === 200)!;
  assert.deepEqual((await send({ action: "read", notebookId: "common" })).data.sourceSet, winner.data.sourceSet);
  const { artifactId, revisionId } = winner.data.sourceSet.sources[0];
  const retired = { artifactId, revisionId };
  await vault.deleteHead(a.tenantId, retired.artifactId);
  assert.deepEqual((await send({ action: "list-notebooks" })).data.notebooks, ["common"]);
  assert.deepEqual((await send({ action: "read", notebookId: "common" })).data, {
    reselection: { notebookId: "common", expectedRevisionId: winner.data.sourceSet.revisionId, sources: [] },
  });
  assert.equal((await select([retired], winner.data.sourceSet.revisionId)).status, 404);
  actor = b;
  assert.deepEqual((await send({ action: "read", notebookId: "common" })).data.sourceSet.sources, []);
  actor = a;
  const restored = await select([one], winner.data.sourceSet.revisionId);
  assert.equal(restored.status, 200);
  assert.deepEqual((await send({ action: "read", notebookId: "common" })).data.sourceSet, restored.data.sourceSet);
  const admitted = bucket.put.bind(bucket);
  let expiryArmed = true;
  bucket.put = async (...args) => { const stored = await admitted(...args);
    if (expiryArmed && args[0].includes("notebook-owners/") && args[0].includes("revisions/")) { verified = false; expiryArmed = false; }
    return stored; };
  assert.equal((await select([], restored.data.sourceSet.revisionId)).status, 403);
  verified = true;
  assert.deepEqual((await send({ action: "read", notebookId: "common" })).data.sourceSet, restored.data.sourceSet);
  const complete = audit.complete.bind(audit);
  audit.complete = async (...args) => { await complete(...args); verified = false; };
  assert.equal((await send({ action: "list-sources" })).status, 403);
  assert.ok(!JSON.stringify(sql.rows("SELECT * FROM action_audit")).includes(one.artifactId));
});
