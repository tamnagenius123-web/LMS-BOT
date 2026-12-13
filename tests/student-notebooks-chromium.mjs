// Explicit browser E2E. See apps/web/README.md for the build and browser requirements.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import gateway from "../workers/gateway/src/index.ts";
import { knowledgeShard, UserKnowledgeMemory } from "../workers/gateway/src/durable/user-knowledge.ts";
import { withStudentWeb } from "../workers/gateway/src/web-serving.ts";
import { r2ObjectStore } from "../workers/collector/src/r2-object-store.ts";
import { SqliteAudit } from "../packages/vault/src/sql-audit.ts";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.ts";
import { ObservedNotebookOriginals } from "../packages/vault/src/learner-memory/notebook-originals.ts";
import { VaultStore } from "../packages/vault/src/vault-store.ts";
import { persistentFixtureBucket } from "./student-overview-fixture.ts";
import { verifyCourseNotes } from "./course-notes-browser.mjs";
import { seedNotebookOriginal } from "./student-notebook-fixture.ts";
import { hashValue } from "../packages/core/src/collection.ts";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const app = withStudentWeb(gateway, () => html);
const origin = "https://notebooks.invalid", id = "synthetic-notes";
const owner = { tenantId: "ssu", userId: "fixture-owner" };
const peer = { ...owner, userId: "fixture-peer" };
const tokens = ["a".repeat(43), "b".repeat(43)];
const digest = token => createHash("sha256").update(token).digest("hex");
const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
// DP04.53: the whole journey runs at 1440 and at 390, each width from a fresh store, session table and browser context.
try { for (const width of [1440, 390]) await journey(width); } finally { await browser.close(); }

async function journey(width) {
const sessions = new Map([[digest(tokens[0]), owner], [digest(tokens[1]), peer]]);
const db = nodeSqlitePort();
const storage = persistentFixtureBucket();
let ctx;
try {
  const bucket = storage.bucket, objects = r2ObjectStore(bucket), vault = new VaultStore(objects);
  const grants = new ObservedNotebookOriginals(objects, vault);
  const answer = "기말고사 일정은 목요일로 변경되었습니다.";
  const original = await seedNotebookOriginal(vault, grants, owner, "retired(1)", true, "<b>합성 원본</b>", "notice",
    "수업 안내입니다. ".repeat(48) + answer);
  await seedNotebookOriginal(vault, grants, owner, "keep", true, "남은 자료");
  const shard = await knowledgeShard(owner.tenantId);
  const courseId = "shared-course";
  const members = new Set([owner.userId, peer.userId]);
  const env = { VAULT: bucket, AUDIT: new SqliteAudit(db.sql), STUDENT_OVERVIEW: {
    async readOverview(tenantId, userId) {
      assert.equal(tenantId, owner.tenantId);
      assert.ok(userId === owner.userId || userId === peer.userId);
      return { status: "ready", tenantId, userId, updatedAt: null, courses: members.has(userId)
        ? [{ id: courseId, name: "합성 공통 강의", schedule: null, room: null }] : [] };
    },
  }, USER_KNOWLEDGE: {
    idFromName: name => name,
    get(id) {
      assert.equal(id, shard);
      return new UserKnowledgeMemory(db.sql, objects, async tenant => await knowledgeShard(tenant) === shard);
    },
  }, APP_SESSIONS: {
    async readSession(digest) {
      const account = sessions.get(digest);
      return account && { ...account, enabledCapabilities: ["read-source"], studentMemoryVerified: true,
        expiresAt: "2099-01-01T00:00:00Z", revokedAt: null };
    },
  } };
  ctx = await browser.newContext({ viewport: { width, height: width > 500 ? 900 : 844 }, serviceWorkers: "block" });
  const useSession = token => ctx.addCookies([{ name: "__Host-lms-session", value: token, url: origin, secure: true, httpOnly: true }]);
  await useSession(tokens[0]);
  const actions = [], requests = [];
  let readGate, citeGate, wrongCitation = false;
  const holdRead = () => {
    const received = Promise.withResolvers(), release = Promise.withResolvers();
    readGate = { received, release };
    return { received: received.promise, release: release.resolve };
  };
  const disconnect = Promise.withResolvers();
  const connection = { state: "connected", loginId: null, credential: "sealed", verification: { status: "verified", reason: null },
    collection: { status: "not_started", reason: null }, updatedAt: null };
  await ctx.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url());
    requests.push(url.origin);
    if (url.origin !== origin) return route.abort();
    if (url.pathname === "/api/student/connection") return route.fulfill({ json: connection });
    if (url.pathname === "/api/student/disconnect") {
      await disconnect.promise;
      return route.fulfill({ json: { ...connection, state: "unconnected", credential: "absent" } });
    }
    if (url.pathname === "/api/student/notebooks" || url.pathname === "/api/student/course-search") actions.push(req.postDataJSON());
    const response = await app.fetch(new Request(url, { method: req.method(), headers: await req.allHeaders(), body: req.postData() }), env);
    if (url.pathname === "/api/student/notebooks" && req.postDataJSON().action === "read-note") {
      if (wrongCitation) {
        wrongCitation = false;
        const body = await response.json();
        body.note.notebookId = "wrong-notebook";
        return route.fulfill({ status: 200, json: body });
      }
      if (citeGate) {
        const gate = citeGate;
        citeGate = undefined;
        gate.received.resolve();
        await gate.release.promise;
      }
    }
    if (readGate && url.pathname === "/api/student/course-notes" && req.postDataJSON().action === "read") {
      const gate = readGate;
      readGate = undefined;
      gate.received.resolve();
      await gate.release.promise;
    }
    return route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(5_000);
  await page.addInitScript(() => {
    window.notebookEvents = [];
    document.addEventListener("student-notebook-change", e => window.notebookEvents.push(e.detail));
  });
  await page.goto(origin + "/?onboarding=0");
  await verifyCourseNotes({ page, courseId, reopen: storage.reopen, holdRead,
    asOwner: () => useSession(tokens[0]), asPeer: () => useSession(tokens[1]),
    removeOwnerCourse: () => members.delete(owner.userId), restoreOwnerCourse: () => members.add(owner.userId) });
  const summary = page.getByText("노트북 자료 선택", { exact: true });
  const name = page.getByLabel("노트북 ID", { exact: true });
  // Pinned to the seeded revision: the MY07.2 steps below commit a newer revision of the same original.
  const originalBox = page.getByRole("checkbox", { name: new RegExp("합성 원본.* · " + original.revisionId.slice(0, 12) + "$") });
  const keepBox = page.getByRole("checkbox", { name: /남은 자료/ });
  const open = async (notebookId = id) => {
    await summary.click();
    await name.fill(notebookId);
    await page.getByRole("button", { name: "노트북 열기", exact: true }).click();
  };
  const save = async () => {
    await page.getByRole("button", { name: "선택 저장", exact: true }).click();
    await page.getByText("자료 선택을 저장했어요.", { exact: true }).waitFor();
    return page.evaluate(() => window.notebookEvents.at(-1));
  };
  const active = () => page.evaluate(() => window.notebookEvents.at(-1));
  const cleared = { notebookId: null, sourceSetRevisionId: null };
  assert.equal(actions.length, 0);
  await open();
  await originalBox.check(); await keepBox.check();
  assert.equal(await page.locator("fieldset b").count(), 0);
  assert.equal(await page.getByText(answer, { exact: false }).count(), 0);
  const first = await save();
  assert.equal(first.notebookId, id); assert.ok(first.sourceSetRevisionId);
  await page.reload(); await open(); await originalBox.waitFor();
  assert.equal(await originalBox.isChecked(), true);
  assert.deepEqual(await active(), first);
  const searchPanel = page.getByRole("region", { name: "선택한 노트북의 공지·과제 검색" });
  const query = searchPanel.getByRole("searchbox");
  const meaning = searchPanel.getByRole("checkbox", { name: "의미 검색 사용" });
  assert.equal(await meaning.isChecked(), false);
  assert.equal(actions.filter(a => a.query).length, 0);
  await query.fill("기말고사");
  await query.press("Enter");
  await searchPanel.locator("li p").filter({ hasText: answer }).waitFor();
  assert.ok((await searchPanel.locator("li p").textContent()).length <= 240);
  assert.equal(await searchPanel.locator("li b").count(), 0);
  assert.equal(actions.find(a => a.query).sourceSetRevisionId, first.sourceSetRevisionId);
  assert.notEqual(actions.find(a => a.query).semantic, true);
  await searchPanel.getByRole("button", { name: "인용 저장", exact: true }).click();
  await searchPanel.getByText("인용을 저장했어요.", { exact: true }).waitFor();
  const saveNote = actions.find(a => a.action === "save-note");
  assert.equal(saveNote.sourceSetRevisionId, first.sourceSetRevisionId);
  assert.equal(saveNote.citations[0].artifactId, original.artifactId);
  assert.equal(JSON.stringify(saveNote).includes(answer), false);
  await searchPanel.getByRole("button", { name: "저장한 인용 열기", exact: true }).click();
  await searchPanel.getByLabel("저장한 인용").getByText(answer, { exact: false }).waitFor();
  const originalNoteId = actions.find(a => a.action === "read-note").noteId;
  const originalQuote = await searchPanel.getByLabel("저장한 인용").locator("blockquote").textContent();
  const searchAndSave = async () => {
    await query.fill("기말고사");
    await query.press("Enter");
    await searchPanel.getByRole("button", { name: "인용 저장", exact: true }).click();
    await searchPanel.getByText("인용을 저장했어요.", { exact: true }).waitFor();
  };
  wrongCitation = true;
  await searchPanel.getByRole("button", { name: "저장한 인용 열기", exact: true }).click();
  await searchPanel.getByText(/자료 선택이 바뀌었어요/).waitFor();
  assert.equal(await searchPanel.locator("blockquote").count(), 0);
  await page.reload(); await open(); await searchPanel.waitFor(); await searchAndSave();
  const gate = { received: Promise.withResolvers(), release: Promise.withResolvers() };
  citeGate = gate;
  await searchPanel.getByRole("button", { name: "저장한 인용 열기", exact: true }).click();
  await gate.received.promise;
  await originalBox.uncheck();
  gate.release.resolve();
  assert.equal(await searchPanel.count(), 0);
  await page.reload(); await open(); await searchPanel.waitFor(); await searchAndSave();
  sessions.delete(digest(tokens[0]));
  await searchPanel.getByRole("button", { name: "저장한 인용 열기", exact: true }).click();
  await searchPanel.getByText(/계정 연결을 확인한 뒤/).waitFor();
  assert.equal(await searchPanel.locator("blockquote").count(), 0);
  sessions.set(digest(tokens[0]), owner);
  await page.reload(); await open(); await searchPanel.waitFor();
  const savedPanel = searchPanel.getByRole("region", { name: "저장한 인용 목록" });
  const discover = () => savedPanel.getByRole("button", { name: "저장한 인용 목록", exact: true }).click();
  const reopen = () => savedPanel.getByRole("button", { name: "저장한 인용 열기", exact: true }).click();
  await discover(); await reopen();
  await savedPanel.getByText(answer, { exact: false }).waitFor();
  assert.equal(await savedPanel.locator("blockquote").count(), 1);
  assert.equal(await savedPanel.locator("blockquote").textContent(), originalQuote);
  assert.equal(actions.filter(a => a.action === "read-note").at(-1).noteId, originalNoteId);
  await page.reload(); await open("another-notebook"); await save(); await searchPanel.waitFor();
  await discover();
  await savedPanel.getByText("저장한 인용이 없어요.").waitFor();
  assert.equal(await savedPanel.locator("blockquote").count(), 0);
  await page.reload(); await open(); await searchPanel.waitFor();
  await discover(); await reopen();
  await savedPanel.getByText(answer, { exact: false }).waitFor();

  // MY07.2 acceptance: a saved citation opens its original and lands on the exact cited UTF-16 span.
  const detailPanel = searchPanel.getByRole("region", { name: "선택한 자료 원문" });
  const landsOnSpan = async () => {
    await savedPanel.getByRole("button", { name: "인용 원문 열기", exact: true }).click();
    await detailPanel.getByText("인용한 부분을 표시했어요.", { exact: true }).waitFor();
    const mark = detailPanel.locator("mark");
    assert.equal(await mark.count(), 1);
    assert.equal(await mark.textContent(), originalQuote);
    assert.ok(originalQuote.includes(answer));
    assert.equal(await mark.evaluate(node => node === document.activeElement), true, "focus lands on the cited span");
    const body = await mark.evaluate(node => node.parentElement.textContent);
    const cited = actions.filter(a => a.action === "save-note")[0].citations[0].anchor;
    assert.equal(body.slice(cited.start, cited.end), originalQuote, "the marked span is the saved anchor, not a text search");
    assert.equal(await mark.evaluate(node => node.previousSibling?.textContent.length ?? 0), cited.start);
    await detailPanel.getByRole("button", { name: "원문 닫기", exact: true }).click();
  };
  await landsOnSpan();

  // The original changes upstream: a newer revision is committed and observed. The saved note keeps the
  // quote of the pinned revision (derived, never rewritten), the stale marker stays visible, and the citation
  // still lands on the span of the version it was saved from.
  const pinned = await vault.readRevision({ tenantId: owner.tenantId, artifactId: original.artifactId, revisionId: original.revisionId });
  const changed = structuredClone(pinned);
  changed.revisionId = await hashValue("retired(1)-changed");
  changed.contentHash = "fixture-retired(1)-changed";
  changed.data.body = "변경 공지: 기말고사 일정은 금요일로 다시 변경되었습니다.";
  await vault.putArtifact(changed); await vault.commitHead(changed, original.revisionId);
  await grants.observe(owner, changed, async () => true);
  await page.reload(); await open(); await searchPanel.waitFor();
  await discover(); await reopen();
  await savedPanel.getByText("더 최신 원문이 있어요. 이 인용은 저장 당시 버전입니다.", { exact: true }).waitFor();
  assert.equal(await savedPanel.locator("blockquote").textContent(), originalQuote);
  const staleRead = await page.evaluate(async ([notebookId, noteId]) => (await fetch("/api/student/notebooks", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "read-note", requestId: crypto.randomUUID(), notebookId, noteId }) })).json(), [id, originalNoteId]);
  assert.equal(staleRead.note.provenance.state, "derived", "a saved note is a derived artifact, not a confirmed claim");
  assert.equal(staleRead.note.citations[0].stale, true);
  assert.equal(staleRead.note.citations[0].quote, originalQuote);
  await landsOnSpan();
  await query.fill("기말고사");
  const beforeOptIn = actions.length;
  await meaning.check();
  assert.equal(actions.length, beforeOptIn);
  await query.press("Enter");
  await searchPanel.getByRole("status").filter({ hasText: "단어 검색" }).waitFor();
  assert.equal(actions.at(-1).semantic, true);
  await searchPanel.getByRole("button", { name: "선택 자료 색인 준비" }).click();
  await searchPanel.getByRole("status").filter({ hasText: "준비할 수 없어요" }).waitFor();
  assert.equal(actions.at(-1).action, "prepare");
  await originalBox.uncheck();
  assert.deepEqual(await active(), cleared);
  assert.equal(await searchPanel.count(), 0);
  await summary.click();
  await open();
  await searchPanel.waitFor();
  assert.equal(await meaning.isChecked(), false);
  await summary.click();
  assert.deepEqual(await active(), cleared);
  assert.equal(await searchPanel.count(), 0);

  await vault.deleteHead(owner.tenantId, original.artifactId);
  await page.reload(); await open();
  await page.getByText(/일부 자료를 더 이상 읽을 수 없어요/).waitFor();
  assert.equal(await searchPanel.count(), 0);
  await keepBox.waitFor();
  assert.deepEqual(await active(), cleared);
  assert.equal(await keepBox.isChecked(), true);
  assert.equal(await originalBox.count(), 0);
  const repaired = await save();
  assert.equal(repaired.notebookId, id); assert.notEqual(repaired.sourceSetRevisionId, first.sourceSetRevisionId);
  await discover(); await reopen();
  await searchPanel.getByText(/자료 선택이 바뀌었어요/).waitFor();
  assert.equal(await savedPanel.locator("blockquote").count(), 0);
  const writes = actions.filter(a => a.action === "select" && a.notebookId === id);
  assert.deepEqual(writes.map(a => a.expectedRevisionId), [null, first.sourceSetRevisionId]);
  assert.deepEqual(writes[1].sources.map(r => r.artifactId), ["raw/course/keep"]);

  await page.getByRole("button", { name: "연결 해제", exact: true }).click();
  assert.equal(await summary.isVisible(), false);
  assert.equal(await page.getByText("남은 자료", { exact: true }).count(), 0);
  assert.deepEqual(await active(), cleared);
  sessions.delete(digest(tokens[0]));
  disconnect.resolve();
  await page.getByText("학생 계정이 연결되어 있지 않아요.", { exact: true }).waitFor();
  await useSession(tokens[1]);
  await page.reload(); await open();
  await page.getByText("선택할 수 있는 수집 자료가 없어요.", { exact: true }).waitFor();
  assert.equal(await page.getByRole("checkbox").count(), 0);
  assert.deepEqual(await active(), cleared);
  const peers = await save();
  assert.equal(peers.notebookId, id); assert.notEqual(peers.sourceSetRevisionId, repaired.sourceSetRevisionId);
  await discover();
  await savedPanel.getByText("저장한 인용이 없어요.").waitFor();
  assert.equal(await savedPanel.locator("blockquote").count(), 0);
  assert.deepEqual([...new Set(requests)], [origin]);
  console.log(`PASS ${width}: built student workspace: separate prose notes and exact cited notes, revoked note suppression, source selection repair and account switch`);
} finally { await ctx?.close(); db.close(); storage.close(); }
}
