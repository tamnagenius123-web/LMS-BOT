import assert from "node:assert/strict";
import test from "node:test";
import { WORKSPACE_SCOPE_URIS, type GoogleOAuthPort, type GoogleTokenGrant } from "../packages/contracts/src/workspace-connection.js";
import type { GmailMessage, GmailReadPort } from "../packages/contracts/src/gmail-context.js";
import { hashValue } from "../packages/core/src/collection.js";
import { masterKeyFromBase64 } from "../packages/vault/src/credentials.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { ProviderCredentialVault } from "../packages/vault/src/provider-credentials.js";
import { WorkspaceConnectionRefusal, WorkspaceConnectionService } from "../packages/providers/src/workspace-connection.js";
import { GmailContextRefusal, GmailProfessorContextReader } from "../packages/providers/src/gmail-context.js";

// GW03 — Gmail professor-context reader. Synthetic fixtures only: the
// fake Gmail port below is the only Gmail surface, its messages are
// invented, and no real mailbox, connection, or token exists here.

const KEY = Buffer.alloc(32, 9).toString("base64");
const TENANT = "tenant-a";
const USER = "user-a";
const ACCESS = "synthetic-google-access-1001";
const PROF = "prof.kim@example.edu";

const MSG1: GmailMessage = {
  messageId: "msg-1", threadId: "thread-1", senderAddress: PROF, senderName: "김교수",
  subject: "기말 일정 안내", sentAt: "2026-11-25T09:00:00+09:00",
  body: "기말시험은 12월 10일 오후 2시에 있습니다. 과제 제출은 12월 7일까지입니다.",
};
const MSG2: GmailMessage = {
  messageId: "msg-2", threadId: "thread-1", senderAddress: PROF, senderName: "김교수",
  subject: "Re: 기말 일정 안내", sentAt: "2026-11-26T10:30:00+09:00",
  body: "지난 공지를 확인해 주세요.",
};
const MSG3: GmailMessage = {
  messageId: "msg-3", threadId: "thread-2", senderAddress: "other@example.edu", senderName: null,
  subject: "다른 스레드", sentAt: "2026-11-25T12:00:00+09:00",
  body: "이 메시지는 선택되지 않은 스레드에 있다.",
};

class FakeOAuth implements GoogleOAuthPort {
  grant: GoogleTokenGrant = {
    accessToken: ACCESS, refreshToken: "synthetic-google-refresh-1002", expiresInSec: 3600,
    grantedScopeUris: [WORKSPACE_SCOPE_URIS["gmail-read"]],
  };
  async exchangeCode(): Promise<GoogleTokenGrant> { return this.grant; }
  async refresh(): Promise<Omit<GoogleTokenGrant, "grantedScopeUris">> {
    return { accessToken: ACCESS, expiresInSec: 3600 };
  }
  async revoke(): Promise<void> {}
}

class FakeGmail implements GmailReadPort {
  readonly threadCalls: string[] = [];
  readonly courseCalls: { courseKey: string; senderAddresses: readonly string[] }[] = [];
  readonly tokens: string[] = [];
  threads: ReadonlyMap<string, readonly GmailMessage[]> = new Map([
    ["thread-1", [MSG1, MSG2]], ["thread-2", [MSG3]],
  ]);
  courseInbox: readonly GmailMessage[] = [MSG1, MSG2, MSG3];
  async readThread(accessToken: string, threadId: string): Promise<readonly GmailMessage[]> {
    this.tokens.push(accessToken); this.threadCalls.push(threadId);
    return this.threads.get(threadId) ?? [];
  }
  async readCourseMessages(accessToken: string, courseKey: string,
    senderAddresses: readonly string[]): Promise<readonly GmailMessage[]> {
    this.tokens.push(accessToken); this.courseCalls.push({ courseKey, senderAddresses });
    return this.courseInbox.filter(m => senderAddresses.includes(m.senderAddress));
  }
}

function setup() {
  const { sql, close } = nodeSqlitePort();
  const vault = new ProviderCredentialVault(sql, masterKeyFromBase64(KEY, "test-v1"));
  const oauth = new FakeOAuth();
  const workspace = new WorkspaceConnectionService(TENANT, USER, sql, {
    credentials: vault, oauth, now: () => 1_700_000_000_000,
  });
  const gmail = new FakeGmail();
  const reader = new GmailProfessorContextReader({ workspace, gmail });
  return { close, oauth, workspace, gmail, reader };
}

async function connectGmail(s: ReturnType<typeof setup>) {
  const { consent } = s.workspace.beginConnect(["gmail-read"]);
  await s.workspace.completeConnect(consent.consentId, consent.state, "synthetic-auth-code");
}

test("a thread selection reads exactly the selected threads and nothing else", async () => {
  const s = setup();
  try {
    await connectGmail(s);
    const ctx = await s.reader.read({ kind: "threads", threadIds: ["thread-1"] });
    assert.deepEqual(s.gmail.threadCalls, ["thread-1"]);
    assert.deepEqual(s.gmail.courseCalls, []);
    assert.deepEqual(s.gmail.tokens, [ACCESS]); // the GW01 lease, nothing else
    assert.deepEqual(ctx.messages.map(m => m.messageId), ["msg-1", "msg-2"]);
  } finally { s.close(); }
});

test("source records preserve the original message ID, timestamp and source hash", async () => {
  const s = setup();
  try {
    await connectGmail(s);
    const ctx = await s.reader.read({ kind: "threads", threadIds: ["thread-1"] });
    const first = ctx.messages[0]!;
    assert.equal(first.messageId, "msg-1");
    assert.equal(first.threadId, "thread-1");
    assert.equal(first.senderAddress, PROF);
    assert.equal(first.sentAt, "2026-11-25T09:00:00+09:00");
    assert.equal(first.sourceHash, await hashValue(
      [MSG1.messageId, MSG1.threadId, MSG1.senderAddress, MSG1.sentAt, MSG1.subject, MSG1.body]));
    // Every emitted record carries the epistemic status literally.
    for (const m of ctx.messages) assert.equal(m.epistemicStatus, "sender-statement-unconfirmed");
    for (const c of ctx.dateCandidates) assert.equal(c.epistemicStatus, "sender-statement-unconfirmed");
  } finally { s.close(); }
});

test("date candidates are U43 candidates over the message body, bound to their message", async () => {
  const s = setup();
  try {
    await connectGmail(s);
    const ctx = await s.reader.read({ kind: "threads", threadIds: ["thread-1"] });
    const source = ctx.messages.find(m => m.messageId === "msg-1")!;
    const dates = ctx.dateCandidates.filter(c => c.messageId === "msg-1");
    assert.ok(dates.length >= 2);
    for (const c of dates) {
      assert.equal(c.sourceHash, source.sourceHash);
      // The candidate's span slices back to its own text in the body.
      assert.equal(MSG1.body.slice(c.candidate.span.start, c.candidate.span.end), c.candidate.text);
    }
    const exam = dates.find(c => c.candidate.date === "2026-12-10");
    assert.ok(exam);
    assert.equal(exam.candidate.status, "resolved");
    assert.equal(exam.candidate.time, "14:00");
    // The message without date expressions yields no candidates.
    assert.deepEqual(ctx.dateCandidates.filter(c => c.messageId === "msg-2"), []);
  } finally { s.close(); }
});

test("a course selection reads only the explicitly configured sender addresses for that course", async () => {
  const s = setup();
  try {
    await connectGmail(s);
    const ctx = await s.reader.read({ kind: "course", courseKey: "2150000001", senderAddresses: [PROF] });
    assert.deepEqual(s.gmail.courseCalls, [{ courseKey: "2150000001", senderAddresses: [PROF] }]);
    assert.deepEqual(s.gmail.threadCalls, []);
    assert.deepEqual(ctx.messages.map(m => m.messageId), ["msg-1", "msg-2"]);
  } finally { s.close(); }
});

test("an empty selection is refused before any lease or Gmail call", async () => {
  const s = setup();
  try {
    await connectGmail(s);
    for (const selection of [
      { kind: "threads", threadIds: [] },
      { kind: "course", courseKey: "2150000001", senderAddresses: [] },
    ] as const) {
      await assert.rejects(s.reader.read(selection),
        (e: unknown) => e instanceof GmailContextRefusal && e.code === "empty_selection");
    }
    assert.deepEqual(s.gmail.threadCalls, []);
    assert.deepEqual(s.gmail.courseCalls, []);
  } finally { s.close(); }
});

test("without the gmail-read grant the GW01 lease refusal propagates and Gmail is never called", async () => {
  const s = setup();
  try {
    s.oauth.grant = { ...s.oauth.grant, grantedScopeUris: [WORKSPACE_SCOPE_URIS.drive] };
    const { consent } = s.workspace.beginConnect(["drive"]);
    await s.workspace.completeConnect(consent.consentId, consent.state, "synthetic-auth-code");
    await assert.rejects(s.reader.read({ kind: "threads", threadIds: ["thread-1"] }),
      (e: unknown) => e instanceof WorkspaceConnectionRefusal && e.code === "scope_not_granted");
    assert.deepEqual(s.gmail.threadCalls, []);
  } finally { s.close(); }
});

test("with no workspace connection the read refuses no_connection and Gmail is never called", async () => {
  const s = setup();
  try {
    await assert.rejects(s.reader.read({ kind: "threads", threadIds: ["thread-1"] }),
      (e: unknown) => e instanceof WorkspaceConnectionRefusal && e.code === "no_connection");
    assert.deepEqual(s.gmail.threadCalls, []);
    assert.deepEqual(s.gmail.courseCalls, []);
  } finally { s.close(); }
});

test("a message appearing in two selected threads is recorded once", async () => {
  const s = setup();
  try {
    await connectGmail(s);
    s.gmail.threads = new Map([["thread-1", [MSG1]], ["thread-2", [MSG1, MSG3]]]);
    const ctx = await s.reader.read({ kind: "threads", threadIds: ["thread-1", "thread-2"] });
    assert.deepEqual(ctx.messages.map(m => m.messageId), ["msg-1", "msg-3"]);
    assert.equal(ctx.dateCandidates.filter(c => c.messageId === "msg-1").length,
      ctx.dateCandidates.length - ctx.dateCandidates.filter(c => c.messageId === "msg-3").length);
  } finally { s.close(); }
});

// U85: the source record carries fromSelf as read, and the source hash stays over the same canonical fields, so
// citations of a message read before U85 keep matching.
test("source records carry fromSelf outside the source hash, and leave it out when Gmail gave no labels", async () => {
  const s = setup();
  try {
    await connectGmail(s);
    s.gmail.threads = new Map([["thread-1", [{ ...MSG1, fromSelf: false }, { ...MSG2, fromSelf: true }, MSG3]]]);
    const ctx = await s.reader.read({ kind: "threads", threadIds: ["thread-1"] });
    assert.deepEqual(ctx.messages.map(m => m.fromSelf), [false, true, undefined]);
    assert.equal("fromSelf" in ctx.messages[2]!, false);
    assert.equal(ctx.messages[0]!.sourceHash, await hashValue(
      [MSG1.messageId, MSG1.threadId, MSG1.senderAddress, MSG1.sentAt, MSG1.subject, MSG1.body]));
  } finally { s.close(); }
});
