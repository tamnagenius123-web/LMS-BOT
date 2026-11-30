// Explicit offline E2E over the built student app and the real gateway and collector fetch handlers.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import collector from "../workers/collector/src/index.ts";
import { r2ObjectStore } from "../workers/collector/src/r2-object-store.ts";
import { courseKeyOf } from "../workers/collector/src/timetable.ts";
import gateway from "../workers/gateway/src/index.ts";
import { AppSessionStore } from "../workers/gateway/src/durable/user-runtime-do.ts";
import { withStudentWeb } from "../workers/gateway/src/web-serving.ts";
import { ObservedNotebookOriginals } from "../packages/vault/src/learner-memory/notebook-originals.ts";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.ts";
import { SqliteAudit } from "../packages/vault/src/sql-audit.ts";
import { VaultStore } from "../packages/vault/src/vault-store.ts";
import { fakeR2Bucket } from "./fake-r2-bucket.ts";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const app = withStudentWeb(gateway, () => html);
const origin = "https://notices.invalid", term = "2099-1", courseCode = "자료   구조(기초)/실습%", section = "01";
const courseName = "합성 자료 읽기", courseKey = courseKeyOf(term, courseCode, section), sourceId = "canvas-fixture-01";
const owner = { tenantId: "ssu", userId: "fixture-reader" }, peer = { ...owner, userId: "fixture-peer" };
const title = "기말 자료 배부 안내", ending = "마지막 확인 문장입니다. 장소는 목요일에 안내합니다.";
const body = "첫 문단입니다.\n\n" + "원문 확인용 중간 문장입니다. ".repeat(100) + "\n" + ending;
const token = "n".repeat(43), digest = createHash("sha256").update(token).digest("hex");
const db = nodeSqlitePort(), sessions = new AppSessionStore(db.sql), audit = new SqliteAudit(db.sql);
const bucket = fakeR2Bucket(), objects = r2ObjectStore(bucket), vault = new VaultStore(objects);
const collection = { VAULT: bucket, ACTIVE_TERM: term, AUDIT: audit };
const session = { ...owner, studentMemoryVerified: true, enabledCapabilities: ["read-source"],
  revokedAt: null, expiresAt: "2099-12-31T00:00:00Z" };
const header = { itemId: "notice-1", kind: "notice", modifiedAt: "2099-01-02T00:00:00Z" };
const target = { tenantId: owner.tenantId, service: "canvas", sourceId, courseKey };

async function action(id, input, env) {
  const response = await collector.fetch(new Request("https://collector.invalid/actions", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({
      ...owner, actionId: id, pluginId: id.split(".")[0], requestId: crypto.randomUUID(), input,
    }),
  }), env);
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.ok, true);
  return result.value;
}

// One fresh synthetic upstream read. Fanout publishes the RawItem and its observation through its production code.
async function collectNotice() {
  const budget = { day: "2099-01-02", requestLimit: 2, requestsUsed: 0 };
  const state = { tenantId: owner.tenantId, sourceId, cursor: null, seenIds: [], dailyBudget: budget };
  const persist = async artifact => {
    await vault.putArtifact(artifact);
    assert.equal((await vault.commitHead(artifact, null)).status, "committed");
  };
  const source = {
    async list(t) { assert.deepEqual(t, target); return { items: [header], nextCursor: null }; },
    async body(t, h) {
      assert.deepEqual(t, target); assert.deepEqual(h, header);
      return { ...h, tenantId: t.tenantId, courseKey, sourceId, title, body, sourceLocator: "fixture:notice", attachments: [], bodyFetched: true };
    },
  };
  const result = await action("lms-watch.fanout", { ...owner, targetCourses: [target], roundId: "notices", day: budget.day }, {
    ...collection, STUDENT_COLLECTION_SOURCE: { async open() { return { owner, source,
      current: async () => (await sessions.readSession(digest))?.userId === owner.userId }; } },
    COLLECTION_STORE: {
      async load() { return structuredClone(state); },
      async consumeRequest() { return ++budget.requestsUsed <= budget.requestLimit ? { ...budget } : null; },
      async commitRaw(_t, artifact) { await persist(artifact); state.seenIds.push({ itemId: header.itemId, revisionId: artifact.revisionId }); return true; },
      async checkpointCursor(_t, cursor) { state.cursor = cursor; },
      saveSnapshot: persist, async loadSnapshot() { return null; },
    },
  });
  assert.equal(result.snapshot.data.status, "collected");
  const [ref] = result.snapshot.data.results[0].snapshot.artifactRefs;
  const grants = new ObservedNotebookOriginals(objects, vault);
  assert.equal(await grants.canRead(owner, ref), true);
  assert.equal(await grants.canRead(peer, ref), false);
  return ref;
}

const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN,
  args: ["--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND"] });
try {
  await sessions.putSession(digest, session);
  const sync = await action("timetable-sync.sync", { ...owner, syncId: "notice-course", term,
    capture: { sourceLocator: "fixture:timetable", records: [{ courseCode, section, title: courseName,
      meetings: [{ dayOfWeek: "mon", periodText: "3-4", room: "합성 강의실" }] }] },
    mappings: [{ term, courseCode, section, service: target.service, sourceId }],
  }, collection);
  assert.equal(sync.status, "synced");
  assert.equal(courseKey, "2099-1/자료 구조(기초)%2F실습%25/01");
  assert.deepEqual(sync.targets, [target]);
  const ref = await collectNotice(), reads = [], actions = [], external = [];
  const env = { VAULT: bucket, ACTIVE_TERM: term, APP_SESSIONS: sessions, AUDIT: audit,
    COLLECTOR: { async fetch(req) { reads.push(await req.clone().json()); return collector.fetch(req, collection); } },
    STUDENT_CONNECTION: { async connectionStatus() { return { sealed: true, loginId: null, record: {
      verificationStatus: "verified", verificationReason: null, collectionStatus: "committed", collectionReason: null, updatedAt: null,
    } }; } },
  };
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
  await context.addCookies([{ name: "__Host-lms-session", value: token, url: origin, secure: true, httpOnly: true }]);
  await context.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin !== origin) { external.push(url.origin); return route.abort(); }
    const response = await app.fetch(new Request(url, { method: req.method(), headers: await req.allHeaders(), body: req.postData() }), env);
    if (url.pathname === "/api/student/course-notices")
      actions.push({ input: req.postDataJSON(), status: response.status, output: await response.clone().json() });
    await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(5_000);
  const [overview] = await Promise.all([page.waitForResponse(origin + "/api/student/overview"), page.goto(origin)]);
  assert.equal(overview.status(), 200, "student overview must accept the timetable's stored course key");
  assert.equal((await overview.json()).courses[0].id, courseKey);
  const course = page.getByRole("listitem").filter({ hasText: courseName });
  await course.waitFor();
  assert.deepEqual(reads[0], owner);
  assert.equal(actions.length, 0);
  await course.getByRole("button", { name: /수집된 공지/ }).click();
  const notice = page.getByRole("button", { name: title, exact: true });
  await notice.waitFor();
  assert.equal(actions.length, 1);
  assert.deepEqual(actions[0].output.notices, [{ artifactId: ref.artifactId, revisionId: ref.revisionId, title }]);
  assert.equal(await page.getByText(ending, { exact: false }).count(), 0);
  await notice.click();
  await page.getByText(ending, { exact: false }).waitFor();
  assert.equal(await page.getByText(ending, { exact: false }).textContent(), body);
  assert.deepEqual(actions.map(r => [r.input.action, r.input.courseKey, r.status]), [["list", courseKey, 200], ["read", courseKey, 200]]);
  assert.equal(actions[1].input.artifactId, ref.artifactId);
  assert.equal(actions[1].input.revisionId, ref.revisionId);

  const notes = page.getByRole("region", { name: "강의 노트", exact: true });
  const selectCourse = () => notes.getByRole("combobox", { name: /^과목/ }).selectOption(courseKey);
  const noteTitle = "실습 시간에 확인할 질문";
  const noteBody = "기말 자료의 예제를 다시 풀었다.\n\n두 번째 문단에 남긴 질문은 (1)과 (2)다.";
  const noteResponse = action => page.waitForResponse(r => r.url() === origin + "/api/student/course-notes" &&
    r.request().method() === "POST" && r.request().postDataJSON().action === action);
  const [empty] = await Promise.all([noteResponse("list"), selectCourse()]);
  assert.equal(empty.status(), 200);
  assert.deepEqual((await empty.json()).notes, []);
  await notes.getByRole("button", { name: "새 노트", exact: true }).click();
  await notes.getByLabel("노트 제목", { exact: true }).fill(noteTitle);
  await notes.getByLabel("노트 본문", { exact: true }).fill(noteBody);
  const [created] = await Promise.all([noteResponse("create"), notes.getByRole("button", { name: "노트 저장", exact: true }).click()]);
  assert.equal(created.status(), 200);
  const { note } = await created.json();
  assert.equal(note.courseId, courseKey);
  assert.equal(note.body, noteBody);
  await notes.getByText("노트를 저장했어요.", { exact: true }).waitFor();
  await page.reload();
  const [listed] = await Promise.all([noteResponse("list"), selectCourse()]);
  assert.equal(listed.status(), 200);
  assert.deepEqual((await listed.json()).notes, [{ noteId: note.noteId, revisionId: note.revisionId, title: noteTitle }]);
  const [reopened] = await Promise.all([noteResponse("read"), notes.getByRole("button", { name: noteTitle, exact: true }).click()]);
  assert.equal(reopened.status(), 200);
  assert.deepEqual((await reopened.json()).note, note);
  const editor = notes.getByLabel("노트 본문", { exact: true });
  await editor.waitFor();
  assert.equal(await editor.inputValue(), noteBody);
  assert.deepEqual(external, []);
  console.log("PASS built student timetable → exact granted notice → save and reopen the same course note after reload.");
} finally { await browser.close(); db.close(); }
