import assert from "node:assert/strict";
import test from "node:test";
import type { Artifact, ArtifactRef, EvidenceRef } from "../packages/contracts/src/artifacts.js";
import type { StudyUnit } from "../packages/contracts/src/study.js";
import { validateReportDeck, type ReportDeckSpec } from "../packages/core/src/slide-deck.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { SqliteAudit } from "../packages/vault/src/sql-audit.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { r2ObjectStore } from "../workers/collector/src/r2-object-store.js";
import { handleStudentStudyDeck } from "../workers/gateway/src/student-study-deck.js";
import { fakeR2Bucket } from "./fake-r2-bucket.js";

// SK03.14 — POST /api/student/study-deck over fake stores: the student's own exact study-page revision becomes a
// validated, rendered deck; another student's page, a missing or stale page and a page with no cited text are refused.
const TENANT = "app:" + "1".repeat(32), PEER = "app:" + "2".repeat(32), USER = "fixture-owner", NOW = "2026-12-14T00:00:00Z";

async function setup(t: { after(fn: () => void): void }) {
  const db = nodeSqlitePort(); t.after(db.close);
  const bucket = fakeR2Bucket(), vault = new VaultStore(r2ObjectStore(bucket)), audit = new SqliteAudit(db.sql);
  const session = { tenantId: TENANT, read: true };
  const sessions = { readSession: async () => ({ tenantId: session.tenantId, userId: USER, studentMemoryVerified: true as const,
    enabledCapabilities: session.read ? ["read-source" as const] : [], revokedAt: null, expiresAt: "2099-01-01T00:00:00Z" }) };
  const put = async (tenantId: string, artifactId: string, revisionId: string, kind: Artifact<unknown>["kind"], data: unknown) => {
    const ref = { tenantId, artifactId, revisionId };
    await vault.putArtifact({ schemaVersion: "1", ...ref, kind, state: "draft", courseKey: "2099-1/SYN-101/01", observedAt: NOW,
      contentHash: revisionId, inputRefs: [], evidenceRefs: [], provenance: { state: "derived", method: "fixture" },
      producer: { pluginId: "study-page-builder", version: "1", runId: "build", release: "fixture" }, data });
    await vault.commitHead(ref, await vault.headRevision(tenantId, artifactId));
    return ref;
  };
  const notes = await put(TENANT, "notes/lec8", "n1", "RawItem", { title: "8주차 강의 노트" });
  const ev = (ref: ArtifactRef, page: number): EvidenceRef => ({ ...ref, anchor: { kind: "page", page } });
  const unit = (unitId: string, over: Partial<StudyUnit>): StudyUnit => ({ unitId, header: `단원 ${unitId}`, cue: "", summary: "요약",
    readCheck: { prompt: "" }, selfTest: [], markers: [], sourceRefs: [], checkpoints: [], body: [], ...over });
  const studyPage = (tenantId: string, week: string, revisionId: string, units: StudyUnit[]) => put(tenantId, `study-page/2099-1/SYN-101/01/${week}`,
    revisionId, "StudyPageDraft", { courseKey: "2099-1/SYN-101/01", weekKey: week, title: `${week} 학습`, overview: "개요", units,
      sourceMap: [notes], integrity: { violations: [] } });
  const cited = [unit("u1", { checkpoints: [{ text: "BFS는 큐를 쓴다.", evidence: ev(notes, 3) }] })];
  const send = (draft: object, origin = "https://fixture.invalid") => handleStudentStudyDeck(new Request("https://fixture.invalid/api/student/study-deck", {
    method: "POST", headers: { origin, cookie: "__Host-lms-session=" + "x".repeat(32) },
    body: JSON.stringify({ requestId: crypto.randomUUID(), draft }) }), bucket, sessions, audit);
  return { db, vault, bucket, audit, sessions, session, studyPage, cited, unit, ev, notes, send };
}
const pin = ({ artifactId, revisionId }: ArtifactRef) => ({ artifactId, revisionId });

test("the student's own current study page returns a validated deck with citations and its rendered HTML", async t => {
  const s = await setup(t);
  const draft = await s.studyPage(TENANT, "w08", "r1", s.cited);
  const response = await s.send(pin(draft));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  const body = await response.json() as { status: string; draft: unknown; deck: ReportDeckSpec; html: string };
  assert.equal(body.status, "ok");
  assert.deepEqual(body.draft, pin(draft));
  validateReportDeck(body.deck);
  assert.deepEqual(body.deck.sources.map(x => [x.title, x.artifactId, x.revisionId, x.locator]), [["8주차 강의 노트", "notes/lec8", "n1", "p. 3"]]);
  assert.ok(body.html.includes("BFS는 큐를 쓴다.") && body.html.includes("8주차 강의 노트"));
  assert.doesNotMatch(JSON.stringify(s.db.sql.rows("SELECT * FROM action_audit")), /BFS는|8주차/, "the audit holds no page text");
});

test("another student's page, a missing or stale page and a page with no cited text are refused honestly", async t => {
  const s = await setup(t);
  const peer = await s.studyPage(PEER, "w08", "p1", s.cited);
  assert.deepEqual([(await s.send(pin(peer))).status], [404], "a peer's page is not found in the student's own tenant");
  assert.equal((await s.send({ artifactId: "study-page/2099-1/SYN-101/01/absent", revisionId: "r" })).status, 404);
  const old = await s.studyPage(TENANT, "w08", "r1", s.cited);
  await s.studyPage(TENANT, "w08", "r2", s.cited);
  const stale = await s.send(pin(old));
  assert.deepEqual([stale.status, await stale.json()], [409, { status: "changed" }]);
  const uncited = await s.studyPage(TENANT, "w09", "r1", [s.unit("u1", { body: [{ kind: "generated-interpretation", text: "해석",
    locator: "", evidence: s.ev(s.notes, 1) }] })]);
  const refused = await s.send(pin(uncited));
  assert.deepEqual([refused.status, await refused.json()], [422, { status: "no_cited_text" }]);
  assert.equal((await s.send({ artifactId: "notes/lec8", revisionId: "n1" })).status, 400, "only study pages are outlined");
});

test("admission follows the study-drafts rules: origin, tenant and read permission", async t => {
  const s = await setup(t);
  const draft = await s.studyPage(TENANT, "w08", "r1", s.cited);
  assert.equal((await s.send(pin(draft), "https://elsewhere.invalid")).status, 403);
  s.session.read = false; assert.equal((await s.send(pin(draft))).status, 403);
  s.session.read = true; s.session.tenantId = "ssu"; assert.equal((await s.send(pin(draft))).status, 403);
});

test("the gateway entry serves the route: the mount itself, not only the handler", async t => {
  const s = await setup(t);
  const draft = await s.studyPage(TENANT, "w08", "r1", s.cited);
  const { default: gateway } = await import("../workers/gateway/src/index.js");
  const response = await gateway.fetch(new Request("https://fixture.invalid/api/student/study-deck", { method: "POST",
    headers: { origin: "https://fixture.invalid", cookie: "__Host-lms-session=" + "x".repeat(32) },
    body: JSON.stringify({ requestId: crypto.randomUUID(), draft: pin(draft) }) }), { VAULT: s.bucket, AUDIT: s.audit, APP_SESSIONS: s.sessions });
  assert.equal(response.status, 200);
  const body = await response.json() as { status: string; html: string };
  assert.equal(body.status, "ok");
  assert.doesNotMatch(body.html, /\b(?:src|href)\s*=\s*["']?(?:https?:)?\/\/|url\(\s*["']?(?:https?:)?\/\/|@import/i,
    "the preview HTML makes no external fetch, so it works in a sandboxed srcdoc iframe");
});
