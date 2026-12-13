import assert from "node:assert/strict";
import test from "node:test";
import type { ModelPort } from "../packages/contracts/src/model.js";
import { hashValue } from "../packages/core/src/collection.js";
import { ObservedNotebookOriginals } from "../packages/vault/src/learner-memory/notebook-originals.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { SqliteAudit } from "../packages/vault/src/sql-audit.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { r2ObjectStore } from "../workers/collector/src/r2-object-store.js";
import gateway from "../workers/gateway/src/index.js";
import { handleStudentNotebooks } from "../workers/gateway/src/student-notebooks.js";
import { fakeR2Bucket } from "./fake-r2-bucket.js";
import { seedNotebookOriginal } from "./student-notebook-fixture.js";

// MY07.3 slice B: ask -> generated answer -> saved answer -> reopened answer -> exact anchors, over the real gateway
// handler. The model is a fake; production passes no answer model yet, so the default route is the honest fallback.
const BODY = "기말고사 안내. 기말고사는 12월 18일 오후 2시입니다. 범위는 5장부터 9장까지입니다.";
const QUOTE = "기말고사는 12월 18일 오후 2시입니다.";
const origin = "https://fixture.invalid";

test("ask falls back honestly without a route, and a generated answer saves and reopens with exact anchors", async t => {
  const { sql, close } = nodeSqlitePort(); t.after(close);
  const bucket = fakeR2Bucket(), objects = r2ObjectStore(bucket), vault = new VaultStore(objects);
  const originals = new ObservedNotebookOriginals(objects, vault);
  const owner = { tenantId: "ssu", userId: "first" };
  let actor = owner;
  const audit = new SqliteAudit(sql);
  const env = { VAULT: bucket, AUDIT: audit, APP_SESSIONS: { async readSession() { return { ...actor, studentMemoryVerified: true,
    enabledCapabilities: ["read-source"], revokedAt: null, expiresAt: "2099-01-01T00:00:00Z" }; } } };
  const source = await seedNotebookOriginal(vault, originals, owner, "notice", true, "기말 안내", "notice", BODY);
  const model: ModelPort = { async generate(request) {
    assert.equal(request.task, "notebook-answer");
    return { provider: "openrouter", model: "fake/model", effort: request.effort, receipt: { providerRequestId: "fake",
      inputTokens: 1, outputTokens: 1, accountedUSD: 0, accounting: "conservative-upper-bound" },
      text: JSON.stringify({ sentences: [
        { text: "기말고사는 12월 18일 오후 2시예요.", citations: [{ passage: "P1", quote: QUOTE }] },
        { text: "지어낸 문장이에요.", citations: [{ passage: "P1", quote: "12월 25일입니다." }] },
      ] }) };
  } };
  const send = async (intent: object, withModel = false) => {
    const request = new Request(origin + "/api/student/notebooks", { method: "POST",
      headers: { origin, cookie: "__Host-lms-session=" + "q".repeat(43) },
      body: JSON.stringify({ requestId: crypto.randomUUID(), ...intent }) });
    const response = withModel
      ? await handleStudentNotebooks(request, bucket, env.APP_SESSIONS, audit, async who => (assert.deepEqual(who, owner), model))
      : await gateway.fetch(request, env);
    return { status: response.status, data: await response.json() };
  };
  const selected = await send({ action: "select", notebookId: "exam", sources: [source], expectedRevisionId: null });
  const sourceSetRevisionId = selected.data.sourceSet.revisionId;
  const ask = { action: "ask", notebookId: "exam", sourceSetRevisionId, question: "기말고사 언제야?",
    passages: [{ ...source, anchor: { kind: "span", start: 0, end: BODY.length } }] };

  const fallback = await send(ask);
  assert.equal(fallback.status, 200);
  assert.equal(fallback.data.status, "passages_only");
  assert.equal(fallback.data.reason, "no_route");
  assert.equal(fallback.data.passages[0].quote, BODY);

  const asked = await send(ask, true);
  assert.equal(asked.data.status, "generated");
  assert.equal(asked.data.answer.dropped, 1);
  assert.deepEqual(asked.data.answer.provenance, { state: "derived", method: "notebook-answer" });
  const [sentence] = asked.data.answer.sentences;
  const anchor = sentence.citations[0].evidence.anchor;
  assert.equal(BODY.slice(anchor.start, anchor.end), QUOTE);
  assert.equal((await send({ ...ask, sourceSetRevisionId: "stale-selection" }, true)).status, 409);

  const save = { action: "save-answer", notebookId: "exam", sourceSetRevisionId, model: asked.data.answer.model,
    sentences: [{ text: sentence.text, citations: [{ ...source, anchor }] }] };
  const saved = await send(save);
  assert.equal(saved.status, 200);
  assert.match(saved.data.noteId, /^[a-f0-9]{64}$/);
  // A span that does not resolve on the pinned revision cannot be saved behind generated prose.
  const outOfRange = { ...anchor, end: BODY.length + 3 };
  assert.equal((await send({ ...save, sentences: [{ text: "x", citations: [{ ...source, anchor: outOfRange }] }] })).status, 404);
  assert.equal((await send({ ...save, sentences: [{ text: "x", citations: [{ ...source, artifactId: "raw/course/other", anchor }] }] })).status, 404);
  assert.equal((await send({ ...save, sentences: [{ text: "x", citations: [] }] })).status, 400);

  const read = { action: "read-note", notebookId: "exam", noteId: saved.data.noteId };
  const reopened = await send(read);
  assert.equal(reopened.status, 200);
  assert.deepEqual(reopened.data.note.provenance, { state: "derived", method: "notebook-answer" });
  assert.equal(reopened.data.note.answer.model, "fake/model");
  assert.equal(reopened.data.note.answer.sentences[0].text, sentence.text);
  const cited = reopened.data.note.answer.sentences[0].citations[0];
  assert.equal(cited.quote, QUOTE);
  assert.deepEqual(cited.evidence.anchor, anchor);
  assert.equal(cited.stale, false);
  assert.deepEqual(reopened.data.note.citations, reopened.data.note.answer.sentences.flatMap((s: { citations: unknown[] }) => s.citations));
  assert.deepEqual((await send({ action: "list-notes", notebookId: "exam" })).data.noteIds, [saved.data.noteId]);

  // The original changes: the saved answer keeps its text and pinned quote, and the citation is marked stale.
  const pinned = (await vault.readRevision({ tenantId: owner.tenantId, ...source }))!;
  const changed = { ...structuredClone(pinned), revisionId: await hashValue("notice-v2"), contentHash: "fixture-v2",
    data: { ...(pinned.data as object), body: "변경: 기말고사는 12월 19일입니다." } };
  await vault.putArtifact(changed); await vault.commitHead(changed, source.revisionId);
  const staleRead = await send(read);
  assert.equal(staleRead.data.note.answer.sentences[0].text, sentence.text);
  assert.equal(staleRead.data.note.answer.sentences[0].citations[0].quote, QUOTE);
  assert.equal(staleRead.data.note.answer.sentences[0].citations[0].stale, true);

  actor = { ...owner, userId: "second" };
  assert.equal((await send(read)).status, 404);
  assert.equal((await send(ask)).status, 409, "no current selection for this owner, as save-note answers");
  const rows = JSON.stringify(sql.rows("SELECT * FROM action_audit"));
  assert.ok(!rows.includes("기말고사 언제야") && !rows.includes(sentence.text), "question and answer text stay out of the audit");
});
