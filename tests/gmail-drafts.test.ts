import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { WORKSPACE_SCOPE_URIS, type GoogleOAuthPort, type GoogleTokenGrant } from "../packages/contracts/src/workspace-connection.js";
import type { GmailDraftMessage, GmailDraftPort, GmailRemoteDraft } from "../packages/contracts/src/gmail-drafts.js";
import { hashValue } from "../packages/core/src/collection.js";
import { masterKeyFromBase64 } from "../packages/vault/src/credentials.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { ProviderCredentialVault } from "../packages/vault/src/provider-credentials.js";
import { WorkspaceConnectionRefusal, WorkspaceConnectionService } from "../packages/providers/src/workspace-connection.js";
import { GmailDraftRefusal, ProfessorDraftService } from "../packages/providers/src/gmail-drafts.js";

// GW04 — professor email drafts. Synthetic fixtures only: the fake
// Gmail draft port below is the only Gmail surface, its drafts are
// invented, and no real mailbox, connection, or token exists here.

const KEY = Buffer.alloc(32, 9).toString("base64");
const TENANT = "tenant-a";
const USER = "user-a";
const ACCESS = "synthetic-google-access-2001";
const PROF = "prof.kim@example.edu";
const NOW = 1_700_000_000_000;

const BODY1 = "교수님, 안녕하세요. 기말 과제 제출 기한 연장을 요청드립니다.";
const BODY2 = "교수님, 안녕하세요. 지난 메일에 이어 기한 연장의 사유를 보탭니다.";

class FakeOAuth implements GoogleOAuthPort {
  grant: GoogleTokenGrant = {
    accessToken: ACCESS, refreshToken: "synthetic-google-refresh-2002", expiresInSec: 3600,
    grantedScopeUris: [WORKSPACE_SCOPE_URIS["gmail-drafts"]],
  };
  async exchangeCode(): Promise<GoogleTokenGrant> { return this.grant; }
  async refresh(): Promise<Omit<GoogleTokenGrant, "grantedScopeUris">> {
    return { accessToken: ACCESS, expiresInSec: 3600 };
  }
  async revoke(): Promise<void> {}
}

class FakeGmailDrafts implements GmailDraftPort {
  readonly calls: { method: string; token: string }[] = [];
  readonly store = new Map<string, GmailDraftMessage>();
  private seq = 0;
  async createDraft(accessToken: string, message: GmailDraftMessage): Promise<GmailRemoteDraft> {
    this.calls.push({ method: "createDraft", token: accessToken });
    const draftId = `remote-draft-${++this.seq}`;
    this.store.set(draftId, { to: [...message.to], subject: message.subject, body: message.body, threadId: message.threadId });
    return { draftId, ...this.store.get(draftId)! };
  }
  async getDraft(accessToken: string, draftId: string): Promise<GmailRemoteDraft | null> {
    this.calls.push({ method: "getDraft", token: accessToken });
    const found = this.store.get(draftId);
    return found ? { draftId, ...found } : null;
  }
  async updateDraft(accessToken: string, draftId: string, message: GmailDraftMessage): Promise<GmailRemoteDraft> {
    this.calls.push({ method: "updateDraft", token: accessToken });
    this.store.set(draftId, { to: [...message.to], subject: message.subject, body: message.body, threadId: message.threadId });
    return { draftId, ...this.store.get(draftId)! };
  }
  async deleteDraft(accessToken: string, draftId: string): Promise<void> {
    this.calls.push({ method: "deleteDraft", token: accessToken });
    this.store.delete(draftId);
  }
}

function setup() {
  const { sql, close } = nodeSqlitePort();
  const vault = new ProviderCredentialVault(sql, masterKeyFromBase64(KEY, "test-v1"));
  const oauth = new FakeOAuth();
  const workspace = new WorkspaceConnectionService(TENANT, USER, sql, {
    credentials: vault, oauth, now: () => NOW,
  });
  const gmail = new FakeGmailDrafts();
  const drafts = new ProfessorDraftService(TENANT, USER, sql, { workspace, gmail, now: () => NOW });
  return { close, sql, oauth, workspace, gmail, drafts };
}

async function connectDrafts(s: ReturnType<typeof setup>) {
  const { consent } = s.workspace.beginConnect(["gmail-drafts"]);
  await s.workspace.completeConnect(consent.consentId, consent.state, "synthetic-auth-code");
}

const INPUT1 = { to: [PROF], subject: "기말 과제 기한 연장 요청", body: BODY1, threadId: "thread-1" };

test("create binds the draft to its exact body hash and recipient set", async () => {
  const s = setup();
  try {
    await connectDrafts(s);
    const draft = await s.drafts.createDraft(INPUT1);
    // The binding is the hash of the exact content written remotely.
    assert.equal(draft.bodyHash, await hashValue([INPUT1.to, INPUT1.subject, INPUT1.body, INPUT1.threadId]));
    assert.deepEqual(draft.to, [PROF]);
    assert.equal(draft.revision, 1);
    assert.equal(draft.status, "active");
    assert.equal(draft.regeneratedFrom, null);
    // The remote draft holds exactly the message given, written with
    // the GW01 lease token and nothing else.
    assert.deepEqual(s.gmail.calls, [{ method: "createDraft", token: ACCESS }]);
    assert.deepEqual(s.gmail.store.get(draft.remoteDraftId),
      { to: [PROF], subject: INPUT1.subject, body: BODY1, threadId: "thread-1" });
    // Readback returns the head record plus its single bound revision.
    const readback = s.drafts.readback(draft.draftKey);
    assert.equal(readback.draft.bodyHash, draft.bodyHash);
    assert.equal(readback.revisions.length, 1);
    assert.equal(readback.revisions[0]!.action, "create");
    assert.equal(readback.revisions[0]!.bodyHash, draft.bodyHash);
    assert.deepEqual(readback.revisions[0]!.to, [PROF]);
  } finally { s.close(); }
});

test("the draft surface has no send-shaped operation anywhere", async () => {
  const s = setup();
  try {
    // The port seam's whole surface is the four draft operations.
    assert.deepEqual(
      Object.getOwnPropertyNames(FakeGmailDrafts.prototype).filter(m => m !== "constructor").sort(),
      ["createDraft", "deleteDraft", "getDraft", "updateDraft"]);
    assert.ok(!("send" in s.gmail));
    // The service surface likewise: no method name carries a send.
    const serviceMethods = Object.getOwnPropertyNames(ProfessorDraftService.prototype)
      .filter(m => m !== "constructor");
    assert.ok(serviceMethods.every(m => !/send/i.test(m)), serviceMethods.join(","));
    assert.ok(!("send" in s.drafts));
    // And the shipped sources declare no send call at all: the word
    // appears in prose (the operation that must NOT exist) but never
    // as an invoked or declared method.
    for (const file of ["../packages/contracts/src/gmail-drafts.ts", "../packages/providers/src/gmail-drafts.ts"]) {
      const source = readFileSync(new URL(file, import.meta.url), "utf8");
      assert.ok(!/\bsend\s*\(/.test(source), `${file} must not declare or call a send`);
    }
  } finally { s.close(); }
});

test("edit writes a new bound revision and never mutates the earlier one", async () => {
  const s = setup();
  try {
    await connectDrafts(s);
    const created = await s.drafts.createDraft(INPUT1);
    const edited = await s.drafts.editDraft(created.draftKey,
      { to: [PROF], subject: INPUT1.subject, body: BODY2 });
    assert.equal(edited.revision, 2);
    assert.equal(edited.bodyHash, await hashValue([[PROF], INPUT1.subject, BODY2, "thread-1"]));
    assert.notEqual(edited.bodyHash, created.bodyHash);
    // The remote draft was updated in place with the new exact content.
    assert.deepEqual(s.gmail.calls.map(c => c.method), ["createDraft", "updateDraft"]);
    assert.equal(s.gmail.store.get(created.remoteDraftId)!.body, BODY2);
    // History keeps both revisions, each with its own binding.
    const readback = s.drafts.readback(created.draftKey);
    assert.equal(readback.revisions.length, 2);
    assert.equal(readback.revisions[0]!.revision, 1);
    assert.equal(readback.revisions[0]!.bodyHash, created.bodyHash);
    assert.equal(readback.revisions[0]!.action, "create");
    assert.equal(readback.revisions[1]!.revision, 2);
    assert.equal(readback.revisions[1]!.bodyHash, edited.bodyHash);
    assert.equal(readback.revisions[1]!.action, "edit");
    assert.equal(readback.draft.revision, 2);
  } finally { s.close(); }
});

test("edit refuses unknown and discarded drafts before any Gmail call", async () => {
  const s = setup();
  try {
    await connectDrafts(s);
    await assert.rejects(s.drafts.editDraft("no-such-draft", { to: [PROF], subject: "x", body: "y" }),
      (e: unknown) => e instanceof GmailDraftRefusal && e.code === "draft_not_found");
    const created = await s.drafts.createDraft(INPUT1);
    await s.drafts.discardDraft(created.draftKey);
    const callsBefore = s.gmail.calls.length;
    await assert.rejects(s.drafts.editDraft(created.draftKey, { to: [PROF], subject: "x", body: "y" }),
      (e: unknown) => e instanceof GmailDraftRefusal && e.code === "draft_discarded");
    assert.equal(s.gmail.calls.length, callsBefore);
  } finally { s.close(); }
});

test("discard deletes the remote draft, closes the record, and a repeat discard reports absent", async () => {
  const s = setup();
  try {
    await connectDrafts(s);
    const created = await s.drafts.createDraft(INPUT1);
    const out = await s.drafts.discardDraft(created.draftKey);
    assert.equal(out.status, "discarded");
    if (out.status === "discarded") assert.equal(out.draft.status, "discarded");
    assert.equal(s.gmail.store.has(created.remoteDraftId), false);
    assert.deepEqual(s.gmail.calls.map(c => c.method), ["createDraft", "deleteDraft"]);
    // The record is terminal: verification refuses rather than
    // reporting on a draft the user closed.
    await assert.rejects(s.drafts.verifyDraft(created.draftKey),
      (e: unknown) => e instanceof GmailDraftRefusal && e.code === "draft_discarded");
    const again = await s.drafts.discardDraft(created.draftKey);
    assert.deepEqual(again, { status: "absent" });
    // Discarding a draft that never existed is a refusal, not absent.
    await assert.rejects(s.drafts.discardDraft("no-such-draft"),
      (e: unknown) => e instanceof GmailDraftRefusal && e.code === "draft_not_found");
  } finally { s.close(); }
});

test("regenerate creates a fresh draft linked to its source and leaves the source untouched", async () => {
  const s = setup();
  try {
    await connectDrafts(s);
    const source = await s.drafts.createDraft(INPUT1);
    const regen = await s.drafts.regenerateDraft(source.draftKey,
      { to: [PROF], subject: INPUT1.subject, body: BODY2 });
    assert.notEqual(regen.draftKey, source.draftKey);
    assert.notEqual(regen.remoteDraftId, source.remoteDraftId);
    assert.equal(regen.regeneratedFrom, source.draftKey);
    assert.equal(regen.revision, 1);
    // The thread carries over: a regenerated professor draft still
    // belongs to the conversation it answers.
    assert.equal(regen.threadId, "thread-1");
    assert.equal(regen.bodyHash, await hashValue([[PROF], INPUT1.subject, BODY2, "thread-1"]));
    // The source record and its remote draft are exactly as created.
    const sourceNow = s.drafts.readback(source.draftKey);
    assert.equal(sourceNow.draft.bodyHash, source.bodyHash);
    assert.equal(sourceNow.draft.status, "active");
    assert.equal(s.gmail.store.get(source.remoteDraftId)!.body, BODY1);
    assert.equal(s.drafts.readback(regen.draftKey).revisions[0]!.action, "regenerate");
  } finally { s.close(); }
});

test("verify reads the remote draft back and reports whether it still matches the binding", async () => {
  const s = setup();
  try {
    await connectDrafts(s);
    const created = await s.drafts.createDraft(INPUT1);
    const ok = await s.drafts.verifyDraft(created.draftKey);
    assert.deepEqual(ok, {
      draftKey: created.draftKey, present: true, matches: true,
      boundHash: created.bodyHash, remoteHash: created.bodyHash,
    });
    // An out-of-band edit in Gmail (the user revising the draft in
    // the Gmail UI) breaks the match — verification reports the
    // divergence instead of blessing it.
    s.gmail.store.get(created.remoteDraftId)!.body = "사용자가 Gmail에서 직접 고친 본문";
    const diverged = await s.drafts.verifyDraft(created.draftKey);
    assert.equal(diverged.present, true);
    assert.equal(diverged.matches, false);
    assert.equal(diverged.boundHash, created.bodyHash);
    assert.notEqual(diverged.remoteHash, created.bodyHash);
    // An out-of-band deletion reads back as absent.
    s.gmail.store.delete(created.remoteDraftId);
    const gone = await s.drafts.verifyDraft(created.draftKey);
    assert.deepEqual(gone, {
      draftKey: created.draftKey, present: false, matches: false,
      boundHash: created.bodyHash, remoteHash: null,
    });
  } finally { s.close(); }
});

test("source citations are recorded verbatim and stay outside the content binding", async () => {
  const s = setup();
  try {
    await connectDrafts(s);
    const citations = [{ messageId: "msg-1", sourceHash: "a".repeat(64) }];
    const cited = await s.drafts.createDraft({ ...INPUT1, citedSources: citations });
    const plain = await s.drafts.createDraft(INPUT1);
    assert.deepEqual(cited.citedSources, citations);
    assert.deepEqual(s.drafts.readback(cited.draftKey).revisions[0]!.citedSources, citations);
    // The binding covers the message content (recipients, subject,
    // body, thread) — citations are provenance about the draft, not
    // part of the message, so identical content binds identically.
    assert.equal(cited.bodyHash, plain.bodyHash);
  } finally { s.close(); }
});

test("an empty recipient set is refused before any lease or Gmail call", async () => {
  const s = setup();
  try {
    await connectDrafts(s);
    for (const to of [[], ["  "]] as const) {
      await assert.rejects(s.drafts.createDraft({ to, subject: "x", body: "y" }),
        (e: unknown) => e instanceof GmailDraftRefusal && e.code === "empty_recipients");
    }
    assert.deepEqual(s.gmail.calls, []);
  } finally { s.close(); }
});

test("without the gmail-drafts grant the GW01 lease refusal propagates and Gmail is never called", async () => {
  const s = setup();
  try {
    s.oauth.grant = { ...s.oauth.grant, grantedScopeUris: [WORKSPACE_SCOPE_URIS["gmail-read"]] };
    const { consent } = s.workspace.beginConnect(["gmail-read"]);
    await s.workspace.completeConnect(consent.consentId, consent.state, "synthetic-auth-code");
    await assert.rejects(s.drafts.createDraft(INPUT1),
      (e: unknown) => e instanceof WorkspaceConnectionRefusal && e.code === "scope_not_granted");
    assert.deepEqual(s.gmail.calls, []);
  } finally { s.close(); }
});

test("with no workspace connection creation refuses no_connection and Gmail is never called", async () => {
  const s = setup();
  try {
    await assert.rejects(s.drafts.createDraft(INPUT1),
      (e: unknown) => e instanceof WorkspaceConnectionRefusal && e.code === "no_connection");
    assert.deepEqual(s.gmail.calls, []);
  } finally { s.close(); }
});

test("drafts are invisible and uneditable across users on the same store", async () => {
  const s = setup();
  try {
    await connectDrafts(s);
    const created = await s.drafts.createDraft(INPUT1);
    // A second service bound to another user over the same store:
    // the first user's draft does not exist in its world at all.
    const other = new ProfessorDraftService(TENANT, "user-b", s.sql,
      { workspace: s.workspace, gmail: s.gmail, now: () => NOW });
    assert.deepEqual(other.listDrafts(), []);
    assert.throws(() => other.readback(created.draftKey),
      (e: unknown) => e instanceof GmailDraftRefusal && e.code === "draft_not_found");
    await assert.rejects(other.editDraft(created.draftKey, { to: [PROF], subject: "x", body: "y" }),
      (e: unknown) => e instanceof GmailDraftRefusal && e.code === "draft_not_found");
    // The owner still sees exactly their one draft.
    assert.deepEqual(s.drafts.listDrafts().map(d => d.draftKey), [created.draftKey]);
  } finally { s.close(); }
});

// U67 — a request key makes draft creation idempotent. After an UNKNOWN answer the student retries
// the same draft with the same key; Gmail must still hold exactly one draft.
const KEYED = { ...INPUT1, requestKey: "req-0001-synthetic" };
const gmailCreates = (s: ReturnType<typeof setup>) => s.gmail.calls.filter(c => c.method === "createDraft").length;

test("U67: a retry with the same request key returns the first draft and creates no second one", async () => {
  const s = setup();
  try {
    await connectDrafts(s);
    const first = await s.drafts.createDraft(KEYED);
    const retry = await s.drafts.createDraft(KEYED);
    assert.equal(retry.draftKey, first.draftKey);
    assert.equal(retry.remoteDraftId, first.remoteDraftId);
    assert.equal(gmailCreates(s), 1);
    assert.equal(s.gmail.store.size, 1);
    assert.deepEqual(s.drafts.listDrafts().map(d => d.draftKey), [first.draftKey]);
    // A deliberate new draft carries a new key and is a second draft.
    const second = await s.drafts.createDraft({ ...KEYED, requestKey: "req-0002-synthetic" });
    assert.notEqual(second.draftKey, first.draftKey);
    assert.equal(s.gmail.store.size, 2);
  } finally { s.close(); }
});

test("U67: a request key reused for different content is refused before Gmail is called", async () => {
  const s = setup();
  try {
    await connectDrafts(s);
    await s.drafts.createDraft(KEYED);
    await assert.rejects(s.drafts.createDraft({ ...KEYED, body: BODY2 }),
      (e: unknown) => e instanceof GmailDraftRefusal && e.code === "request_key_reused");
    assert.equal(gmailCreates(s), 1);
  } finally { s.close(); }
});

test("U67: a request key is scoped to its owner; another user's same key makes their own draft", async () => {
  const s = setup();
  try {
    await connectDrafts(s);
    const mine = await s.drafts.createDraft(KEYED);
    const other = new ProfessorDraftService(TENANT, "user-b", s.sql, { workspace: s.workspace, gmail: s.gmail, now: () => NOW });
    const theirs = await other.createDraft(KEYED);
    assert.notEqual(theirs.draftKey, mine.draftKey);
    assert.equal(gmailCreates(s), 2);
  } finally { s.close(); }
});

test("U67: two concurrent requests with one key reach Gmail once; the other is refused draft_in_progress", async () => {
  const s = setup();
  try {
    await connectDrafts(s);
    let release!: () => void;
    const gate = new Promise<void>(r => { release = r; });
    const create = s.gmail.createDraft.bind(s.gmail);
    s.gmail.createDraft = async (token, message) => { await gate; return create(token, message); };
    const both = Promise.allSettled([s.drafts.createDraft(KEYED), s.drafts.createDraft(KEYED)]);
    await new Promise(r => setTimeout(r, 20));
    release();
    const settled = await both;
    const made = settled.flatMap(r => r.status === "fulfilled" ? [r.value] : []);
    const refused = settled.flatMap(r => r.status === "rejected" ? [r.reason] : []);
    assert.equal(made.length, 1);
    assert.ok(refused.length === 1 && refused[0] instanceof GmailDraftRefusal && refused[0].code === "draft_in_progress");
    assert.equal((await s.drafts.createDraft(KEYED)).draftKey, made[0]!.draftKey);
    assert.equal(gmailCreates(s), 1);
  } finally { s.close(); }
});

test("U67: a key is freed when Google refused (4xx), kept when the answer is unknown", async () => {
  const { GoogleApiError } = await import("../packages/providers/src/google-http.js");
  let now = NOW;
  const s = setup();
  const drafts = new ProfessorDraftService(TENANT, USER, s.sql, { workspace: s.workspace, gmail: s.gmail, now: () => now });
  try {
    await connectDrafts(s);
    const create = s.gmail.createDraft.bind(s.gmail);
    s.gmail.createDraft = async () => { throw new GoogleApiError(400, "INVALID_ARGUMENT"); };
    await assert.rejects(drafts.createDraft(KEYED), (e: unknown) => e instanceof GoogleApiError);
    s.gmail.createDraft = create;
    const made = await drafts.createDraft(KEYED); // Google said no, so nothing exists: the same key may create
    assert.equal(s.gmail.store.size, 1);
    // A lost answer (network fault after the request left) may have created a draft: the key stays held.
    const lost = { ...KEYED, requestKey: "req-0003-synthetic" };
    s.gmail.createDraft = async (token, message) => { await create(token, message); throw new TypeError("network connection lost"); };
    await assert.rejects(drafts.createDraft(lost), (e: unknown) => e instanceof TypeError);
    s.gmail.createDraft = create;
    await assert.rejects(drafts.createDraft(lost),
      (e: unknown) => e instanceof GmailDraftRefusal && e.code === "draft_in_progress");
    assert.equal(s.gmail.store.size, 2);
    // Only a hold that has gone stale (far past any client timeout) lets the key try again.
    now += 10 * 60_000;
    assert.notEqual((await drafts.createDraft(lost)).draftKey, made.draftKey);
  } finally { s.close(); }
});
