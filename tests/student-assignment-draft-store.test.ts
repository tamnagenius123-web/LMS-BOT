import assert from "node:assert/strict";
import test from "node:test";
import { AssignmentDraftError, PENDING_LIMIT_MS, StudentAssignmentDrafts } from "../packages/vault/src/student-assignment-drafts.js";
import { CourseNotes } from "../packages/vault/src/course-notes.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import type { ModelPort } from "../packages/contracts/src/model.js";

const owner = { tenantId: "shared", userId: "student" }, course = "test-course";
const source = { artifactId: "assignment/1", revisionId: "r1", title: "도시 조사", body: "📚 학교 주변을 조사하세요." };
const quote = "학교 주변", start = source.body.indexOf(quote);
const answer = { body: "학교 주변 조사 계획", evidence: [{start, end: start + quote.length, text: quote}] };
const authorized = async () => {};
function fixture(value: unknown = answer) {
  const objects = new MemoryObjectStore(), drafts = new StudentAssignmentDrafts(objects, owner);
  let calls = 0;
  const model: ModelPort = { async generate(r) {
    calls++; assert.equal(r.task, "form-draft"); assert.ok(r.input.includes(source.body));
    return {text: JSON.stringify(value), model: "fixture", provider: "openai", effort: r.effort,
      receipt: {providerRequestId: "fixture", accounting: "conservative-upper-bound", accountedUSD: 0, inputTokens: 2, outputTokens: 1}};
  } };
  return { objects, drafts, model, calls: () => calls };
}
test("exact-hash confirmed draft creates one private course note, idempotently across sessions and concurrent saves", async () => {
  const f = fixture();
  const ready = await f.drafts.generate(course, source, "request", f.model, authorized);
  assert.equal(ready.body, answer.body); assert.equal(ready.evidence[0]!.text, quote);
  assert.equal(ready.evidence[0]!.sourceRef.revisionId, source.revisionId);
  const notes = await CourseNotes.forCourse(f.objects, owner.tenantId, owner.userId, course);
  assert.equal((await notes.list()).notes.length, 0);
  const reloaded = new StudentAssignmentDrafts(f.objects, owner);
  assert.deepEqual(await reloaded.generate(course, source, "request", f.model, authorized, async () => false), ready);
  assert.equal(f.calls(), 1);
  await assert.rejects(reloaded.save(course, source, "0".repeat(64), authorized));
  await assert.rejects(reloaded.save(course, source, ready.draftHash, authorized, {...ready.draft, revisionId: "wrong"}));
  await assert.rejects(reloaded.save(course, {...source, body:"another revision"}, ready.draftHash, authorized));
  await assert.rejects(new StudentAssignmentDrafts(f.objects, {...owner, userId:"peer"}).read(course,source,ready.draftHash,authorized));
  assert.equal((await notes.list()).notes.length, 0);
  const saved = await Promise.all([1,2].map(() => reloaded.save(course,source,ready.draftHash,authorized,ready.draft)));
  assert.equal(saved[0]!.noteId,saved[1]!.noteId); assert.equal((await notes.list()).notes.length,1);
});
test("pending admissions cannot rebuy on retry or concurrent generate, including after a lost model result", async () => {
  const f=fixture(); let called=0;
  let release!: () => void, entered!: () => void;
  const admission = new Promise<void>(r => entered=r), hold = new Promise<void>(r => release=r);
  const model:ModelPort={async generate() { called++; entered(); await hold; throw Error("network lost"); }};
  const active=f.drafts.generate(course,source,"same",model,authorized);
  await admission;
  await assert.rejects(f.drafts.generate(course,source,"same",model,authorized));
  release(); await assert.rejects(active);
  await assert.rejects(f.drafts.generate(course,source,"same",model,authorized));
  assert.equal(called,1);
});
test("unavailable model, stale authorization and invalid original evidence never produce a draft", async () => {
  const f=fixture();
  await assert.rejects(f.drafts.generate(course,source,"r",f.model,authorized,async()=>false));
  await assert.rejects(f.drafts.generate(course,source,"r",f.model,async()=>{throw Error("revoked")}));
  assert.equal(f.calls(),0);
  for (const e of [{start:0,end:1,text:source.body.slice(0,1)}, {start:0,end:2,text:"wrong"}, {start:100,end:101,text:"x"}]) {
    const invalid=fixture({...answer,evidence:[e]});
    await assert.rejects(invalid.drafts.generate(course,source,"r",invalid.model,authorized));
    assert.equal(invalid.calls(),1);
  }
});

test("a crash between model completion and vault commit resumes publication without purchasing again", async () => {
  const f = fixture();
  const original = f.objects.putIfMatch.bind(f.objects);
  let interrupt = true;
  f.objects.putIfMatch = async (key, body, etag) => {
    if (interrupt && key.startsWith("obj/")) { interrupt = false; throw new Error("simulated interruption"); }
    return original(key, body, etag);
  };
  await assert.rejects(f.drafts.generate(course, source, "recover", f.model, authorized));
  const recovered = await new StudentAssignmentDrafts(f.objects, owner).generate(course, source, "recover", f.model, authorized);
  assert.equal(recovered.body, answer.body);
  assert.equal(f.calls(), 1);
});

test("withdrawn permission after generation blocks draft publication and a revoked save creates no note", async () => {
  const f = fixture();
  let allowed = true;
  const authorize = async () => { if (!allowed) throw Error("not enrolled"); };
  const revoking: ModelPort = { async generate(r) {
    const result = await f.model.generate(r);
    allowed = false;
    return result;
  } };
  await assert.rejects(f.drafts.generate(course, source, "revoke", revoking, authorize));
  assert.deepEqual(await f.objects.list("obj/"), []);
  allowed = true;
  const ready = await f.drafts.generate(course, source, "again", f.model, authorize);
  allowed = false;
  await assert.rejects(f.drafts.save(course, source, ready.draftHash, authorize));
  const notes = await CourseNotes.forCourse(f.objects, owner.tenantId, owner.userId, course);
  assert.equal((await notes.list()).notes.length, 0);
});

// U73: a request still being written answers "in progress" (202), never "failed" (409); only a request that really failed,
// or one whose pending admission outlived any model call, is closed. Polling the same request never calls the model again.
test("U73: a request still being written is in progress, then picked up without a second model call", async () => {
  const f = fixture();
  let release!: () => void, entered!: () => void;
  const admitted = new Promise<void>(r => entered = r), hold = new Promise<void>(r => release = r);
  let called = 0;
  const slow: ModelPort = { async generate(r) { called++; entered(); await hold; return f.model.generate(r); } };
  const first = f.drafts.generate(course, source, "inflight", slow, authorized);
  await admitted;
  await assert.rejects(f.drafts.generate(course, source, "inflight", slow, authorized),
    (e: unknown) => e instanceof AssignmentDraftError && e.status === 202);
  release();
  const done = await first;
  assert.deepEqual(await f.drafts.generate(course, source, "inflight", slow, authorized), done, "the poll reads the stored draft");
  assert.equal(called, 1);
});

test("U73: a request whose model call failed is closed (409), and so is a pending admission older than any model call", async () => {
  let now = Date.parse("2026-12-14T00:00:00Z");
  const objects = new MemoryObjectStore(), drafts = new StudentAssignmentDrafts(objects, owner, () => now);
  const failing: ModelPort = { async generate() { throw Error("provider failed"); } };
  await assert.rejects(drafts.generate(course, source, "failed", failing, authorized));
  await assert.rejects(drafts.generate(course, source, "failed", failing, authorized),
    (e: unknown) => e instanceof AssignmentDraftError && e.status === 409);
  // A worker that died mid-call leaves the admission pending: in progress at first, closed once it is stale.
  let entered!: () => void;
  const admitted = new Promise<void>(r => entered = r);
  const hung: ModelPort = { generate() { entered(); return new Promise(() => {}); } };
  void drafts.generate(course, source, "hung", hung, authorized);
  await admitted;
  await assert.rejects(drafts.generate(course, source, "hung", hung, authorized), (e: unknown) => e instanceof AssignmentDraftError && e.status === 202);
  now += PENDING_LIMIT_MS + 1;
  await assert.rejects(drafts.generate(course, source, "hung", hung, authorized), (e: unknown) => e instanceof AssignmentDraftError && e.status === 409);
});
