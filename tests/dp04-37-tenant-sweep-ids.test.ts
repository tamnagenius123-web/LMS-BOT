// DP04.37 check 1, slice 2: student B, signed in, sends student A's ids (taken from A's own responses) to every route that
// takes one, through the real gateway handler over the student collection fixture (synthetic school, in-memory stores; no
// live school, Google or model calls). B must get the same answer as for an id that does not exist, and A's data must be
// unchanged afterwards. Inventory: docs/design/audit/DP04_37_TENANT_SWEEP.md. Family here: collected material (notices,
// inbox, calendar), study drafts and decks, course notes, notebooks and source details, agent proposals.
import assert from "node:assert/strict";
import test from "node:test";
import { bindStudy } from "./fixtures/be05/harness.js";
import { studentCollectionFixture } from "./student-collection-fixture.js";

const R = () => crypto.randomUUID();
const HEX = (c: string) => c.repeat(64);
type Json = Record<string, unknown>;

test("DP04.37 (1): B sending A's ids gets the answer for a missing id, and A's data is unchanged", async t => {
  const f = studentCollectionFixture(); t.after(f.close); bindStudy(f);
  const a = await f.connect(), b = await f.connect();
  assert.notEqual((await f.owner(a)).tenantId, (await f.owner(b)).tenantId);
  for (const cookie of [a, b]) assert.equal((await (await f.request("/api/student/collect", cookie, {})).json()).collection.status, "committed");
  const call = async (cookie: string, path: string, body?: unknown) => {
    const r = await f.request("/api/student/" + path, cookie, body);
    return { status: r.status, body: await r.json().catch(() => null) as Json | null };
  };
  const CK = "2099-1/SYN-101/01";

  // A's ids, from A's own responses.
  const aNotice = (await call(a, "course-notices", { action: "list", requestId: R(), courseKey: CK })).body!.notices as Json[];
  const aCursor = (await call(a, "course-notices", { action: "list", requestId: R(), courseKey: CK })).body!.cursor as string;
  const aDrafts = (await call(a, "study-drafts", { action: "list", requestId: R() })).body!.drafts as { draft: Json; units: unknown[] }[];
  const aNotes = await call(a, "course-notes", { action: "list", requestId: R(), courseId: CK });
  const aContext = aNotes.body!.context as string;
  const aNote = (await call(a, "course-notes", { action: "create", requestId: R(), courseId: CK, context: aContext, title: "A의 노트", body: "A만 읽는 본문" })).body!.note as Json;
  const aSources = (await call(a, "notebooks", { action: "list-sources", requestId: R() })).body!.sources as Json[];
  const aBook = (await call(a, "notebooks", { action: "select", requestId: R(), notebookId: "nb-a-only", expectedRevisionId: null,
    sources: aSources.map(({ artifactId, revisionId }) => ({ artifactId, revisionId })) })).body!.sourceSet as Json;
  const aEvents = (await call(a, "calendar", { action: "list", requestId: R() })).body!.events as Json[];
  assert.ok(aNotice.length && aDrafts.length && aNote && aBook && aEvents.length, "A has material of every kind");
  const pin = (x: Json) => ({ artifactId: x.artifactId as string, revisionId: x.revisionId as string });
  const notice = pin(aNotice[0]!), missingNotice = { artifactId: notice.artifactId.replace(/notice-1$/, "notice-missing"), revisionId: HEX("0") };
  const draft = aDrafts[0]!.draft as { artifactId: string; revisionId: string };
  const before = await aView();
  assert.deepEqual([before.notices.status, before.note.status, before.book.status], [200, 200, 200], "A's own ids work for A");

  /** B's answer to A's id must equal B's answer to an id that does not exist (status and body). */
  const same = async (label: string, path: string, withA: unknown, missing: unknown) => {
    const theirs = await call(b, path, withA), none = await call(b, path, missing);
    await t.test(`${label} (${theirs.status})`, () => {
      assert.equal(theirs.status, none.status, `${label}: status for A's id vs a missing id`);
      assert.deepEqual(theirs.body, none.body, `${label}: body for A's id vs a missing id`);
      assert.equal(JSON.stringify(theirs.body).includes("A만 읽는"), false, "A's text never reaches B");
    });
  };
  await same("course-notices read: A's notice pin", "course-notices", { action: "read", requestId: R(), courseKey: CK, ...notice },
    { action: "read", requestId: R(), courseKey: CK, ...missingNotice });
  await same("course-notices list: A's cursor", "course-notices", { action: "list", requestId: R(), courseKey: CK, cursor: aCursor },
    { action: "list", requestId: R(), courseKey: CK, cursor: Buffer.from(JSON.stringify({ version: 2, scope: HEX("1"), phase: "legacy", cursor: null })).toString("base64url") });
  await same("study-drafts confirm: A's draft pin", "study-drafts", { action: "confirm", requestId: R(), draft },
    { action: "confirm", requestId: R(), draft: { artifactId: draft.artifactId, revisionId: HEX("0") } });
  await same("study-deck: A's draft pin", "study-deck", { requestId: R(), draft }, { requestId: R(), draft: { artifactId: draft.artifactId, revisionId: HEX("0") } });
  await same("course-notes read: A's note in A's context", "course-notes", { action: "read", requestId: R(), courseId: CK, context: aContext, noteId: aNote.noteId },
    { action: "read", requestId: R(), courseId: CK, context: HEX("2"), noteId: HEX("3") });
  const bContext = (await call(b, "course-notes", { action: "list", requestId: R(), courseId: CK })).body!.context as string;
  await same("course-notes read: A's note in B's context", "course-notes", { action: "read", requestId: R(), courseId: CK, context: bContext, noteId: aNote.noteId },
    { action: "read", requestId: R(), courseId: CK, context: bContext, noteId: HEX("3") });
  await same("course-notes save: A's note in B's context", "course-notes", { action: "save", requestId: R(), courseId: CK, context: bContext,
    noteId: aNote.noteId, expectedRevisionId: aNote.revisionId, title: "B가 덮어씀", body: "B" },
  { action: "save", requestId: R(), courseId: CK, context: bContext, noteId: HEX("3"), expectedRevisionId: HEX("4"), title: "B가 덮어씀", body: "B" });
  await same("notebooks read: A's notebook id", "notebooks", { action: "read", requestId: R(), notebookId: "nb-a-only" },
    { action: "read", requestId: R(), notebookId: "nb-missing" });
  await same("notebooks select: A's notebook at A's revision", "notebooks", { action: "select", requestId: R(), notebookId: "nb-a-only",
    expectedRevisionId: aBook.revisionId, sources: [] }, { action: "select", requestId: R(), notebookId: "nb-missing", expectedRevisionId: aBook.revisionId, sources: [] });
  await same("notebooks select: A's sources into B's notebook", "notebooks", { action: "select", requestId: R(), notebookId: "nb-b", expectedRevisionId: null, sources: [notice] },
    { action: "select", requestId: R(), notebookId: "nb-b2", expectedRevisionId: null, sources: [missingNotice] });
  await same("source-detail: A's notebook and source", "source-detail", { requestId: R(), notebookId: "nb-a-only", sourceSetRevisionId: aBook.revisionId, source: notice },
    { requestId: R(), notebookId: "nb-missing", sourceSetRevisionId: aBook.revisionId, source: missingNotice });
  await same("agent proposals: A's note as a source", "agent/proposals", { requestId: R(), kind: "note-summary", courseKey: CK, sourceId: `note:${aNote.noteId}:${aNote.revisionId}` },
    { requestId: R(), kind: "note-summary", courseKey: CK, sourceId: `note:${HEX("3")}:${HEX("4")}` });
  await same("agent proposals: A's notice as a source", "agent/proposals",
    { requestId: R(), kind: "board-quiz", courseKey: CK, sourceId: `notice:${encodeURIComponent(notice.artifactId)}:${encodeURIComponent(notice.revisionId)}` },
    { requestId: R(), kind: "board-quiz", courseKey: CK, sourceId: `notice:${encodeURIComponent(missingNotice.artifactId)}:${encodeURIComponent(missingNotice.revisionId)}` });

  const runId = (aDrafts[0] as unknown as { runId: string }).runId;
  const rating = (id: string) => ({ kind: "rate", submission: { requestId: R(), runId: id, inputFormat: "text", rating: "down",
    reasons: ["inaccurate"], freeText: null, purposeContext: null } });
  await same("feedback rate: A's run", "feedback", rating(runId), rating("study-round:" + HEX("5")));

  await t.test("A's data is unchanged after everything B sent", async () => assert.deepEqual(await aView(), before));

  /** Everything of A's that B aimed at, as A reads it. */
  async function aView() {
    return {
      notices: await call(a, "course-notices", { action: "read", requestId: R(), courseKey: CK, ...pin(aNotice[0]!) }),
      drafts: (await call(a, "study-drafts", { action: "list", requestId: R() })).body,
      note: await call(a, "course-notes", { action: "read", requestId: R(), courseId: CK, context: aContext, noteId: aNote.noteId }),
      book: await call(a, "notebooks", { action: "read", requestId: R(), notebookId: "nb-a-only" }),
      ratings: (await call(a, "feedback", { kind: "list" })).body,
    };
  }
});

// Recordings: a recording pin names its owner (tenant and an owner hash in the artifact id). B aims A's pin, and the same
// shape with an unknown hash in A's namespace, at every recording route that takes one.
test("DP04.37 (1) recordings: B sending A's recording pin gets the answer for a missing one, and A's recording is unchanged", async t => {
  const { default: gateway } = await import("../workers/gateway/src/index.js");
  const { COLLECTION_ORIGIN: O } = await import("./student-collection-fixture.js");
  const f = studentCollectionFixture(); t.after(f.close);
  const a = await f.connect(), b = await f.connect();
  const samples = 8000, bytes = new Uint8Array(new ArrayBuffer(44 + samples * 2)), v = new DataView(bytes.buffer);
  const tag = (o: number, s: string) => [...s].forEach((c, i) => bytes[o + i] = c.charCodeAt(0));
  tag(0, "RIFF"); v.setUint32(4, 36 + samples * 2, true); tag(8, "WAVE"); tag(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true);
  v.setUint16(22, 1, true); v.setUint32(24, 8000, true); v.setUint32(28, 16000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  tag(36, "data"); v.setUint32(40, samples * 2, true); bytes[44] = 3;
  const send = async (cookie: string, path: string, init: { method?: string; body?: BodyInit; type?: string } = {}) => {
    const r = await gateway.fetch(new Request(O + "/api/student/" + path, { method: init.method ?? "GET", ...(init.body ? { body: init.body } : {}),
      headers: { cookie, ...(init.method === "POST" ? { origin: O, "content-type": init.type ?? "application/json" } : { "sec-fetch-site": "same-origin" }) } }), f.env);
    return { status: r.status, body: await r.json().catch(() => null) as unknown };
  };
  const uploaded = await send(a, "recordings", { method: "POST", body: new Blob([bytes]), type: "audio/wav" });
  assert.equal(uploaded.status, 200);
  const rec = (uploaded.body as { recording: { tenantId: string; artifactId: string; revisionId: string } }).recording;
  const fake = "f".repeat(64), missing = { ...rec, artifactId: rec.artifactId.replace(rec.revisionId, fake), revisionId: fake };
  const aView = async () => [await send(a, "recordings/alignment"), await send(a, "workspace/pick/recordings")];
  const before = await aView();
  const same = async (label: string, withA: () => Promise<{ status: number; body: unknown }>, none: () => Promise<{ status: number; body: unknown }>) => {
    const theirs = await withA(), absent = await none();
    await t.test(`${label} (${theirs.status})`, () => {
      assert.equal(theirs.status, absent.status, label);
      assert.deepEqual(theirs.body, absent.body, label);
    });
  };
  const json = (x: unknown) => ({ method: "POST", body: JSON.stringify(x) });
  await same("recordings transcribe: A's pin", () => send(b, "recordings/transcribe", json({ recording: rec, totalSeconds: 1 })),
    () => send(b, "recordings/transcribe", json({ recording: missing, totalSeconds: 1 })));
  await same("recordings attribute: A's pin", () => send(b, "recordings/attribute", json({ recording: rec, selection: { courseKey: "2099-1/SYN-101/01", date: "2099-03-02" } })),
    () => send(b, "recordings/attribute", json({ recording: missing, selection: { courseKey: "2099-1/SYN-101/01", date: "2099-03-02" } })));
  await same("recordings alignment: A's recording hash", () => send(b, "recordings/alignment?recording=" + rec.revisionId),
    () => send(b, "recordings/alignment?recording=" + fake));
  await t.test("B's own recording lists never show A's", async () => {
    for (const path of ["recordings/alignment", "workspace/pick/recordings"])
      assert.equal(JSON.stringify((await send(b, path)).body).includes(rec.revisionId), false, path);
  });
  await t.test("A's recordings are unchanged", async () => assert.deepEqual(await aView(), before));
});
