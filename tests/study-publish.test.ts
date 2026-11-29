import test from "node:test";
import assert from "node:assert/strict";
import type { ArtifactRef, EvidenceRef } from "../packages/contracts/src/artifacts.js";
import type { AuditRecord, AuthContext } from "../packages/contracts/src/gateway.js";
import type {
  MarkStudyUnitReadInput, PublishStudyPageInput, ReadPublicationInput,
  ReadStudyProgressInput, StudyPageDraftData,
} from "../packages/contracts/src/study.js";
import { dispatchAction } from "../packages/core/src/action-gateway.js";
import { hashValue } from "../packages/core/src/collection.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { PageProgressStore } from "../packages/vault/src/progress.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import {
  isMarkStudyUnitReadInput, isPublishStudyPageInput, markStudyUnitReadAction,
  publishStudyPageAction, readPublicationAction, readStudyProgressAction,
  StudyPublishStore,
} from "../workers/study/src/publish.js";

// Synthetic fixtures only — no real course identifiers or page content.
// Drafts are stored directly at this unit's boundary: U51 consumes the
// stored StudyPageDraft artifacts U49 produces (generation itself is
// covered by tests/study-page.test.ts).
const NOW = "2026-11-29T00:00:00Z";
const AUTH: AuthContext = { tenantId: "tenant-a", userId: "user-a",
  enabledCapabilities: ["read-source", "write-internal", "publish-study-page"] };
const COURSE = "2099-1/SYN-101/01";
const WEEK = "week-03";
const SRC: ArtifactRef = { tenantId: "tenant-a", artifactId: `raw-item/${COURSE}/item-1`, revisionId: "fixture-src" };
const EV: EvidenceRef = { ...SRC, anchor: { kind: "body" } };

function draftData(unitIds: readonly string[], title = "Fixture page"): StudyPageDraftData {
  return { courseKey: COURSE, weekKey: WEEK, title, overview: "Generated overview.",
    units: unitIds.map(id => ({ unitId: id, header: `Header ${id}`, cue: `Cue ${id}`,
      body: [{ kind: "body" as const, text: `Body ${id}`, locator: "canvas:item-1 body", evidence: EV }],
      summary: `Summary ${id}`, readCheck: { prompt: `Read check ${id}` },
      selfTest: [], checkpoints: [], markers: [], sourceRefs: [SRC] })),
    sourceMap: [SRC],
    integrity: { chunks: { expected: 1, actual: 1 }, selfTest: { expected: 0, actual: 0 },
      checkpoints: { expected: 0, actual: 0 }, violations: [],
      rendering: { status: "not-verified", note: "desktop/mobile rendering is checked on the web surface (U51)" } },
    generation: { model: "fixture-model", calls: [], accountedUSD: 0 } };
}

function setup() {
  const vault = new VaultStore(new MemoryObjectStore());
  const { sql } = nodeSqlitePort();
  const progress = new PageProgressStore(sql);
  const records: AuditRecord[] = [];
  const audit = { record: async (r: AuditRecord) => { records.push(r); return null; }, complete: async () => {} };
  const store = new StudyPublishStore({ vault, progress, now: () => NOW, release: "test" });
  const actions = { publish: publishStudyPageAction(store), readPub: readPublicationAction(store),
    mark: markStudyUnitReadAction(store), readProg: readStudyProgressAction(store) };
  const publish = (input: PublishStudyPageInput, requestId: string, auth: AuthContext = AUTH) =>
    dispatchAction(auth, { tenantId: input.tenantId, pluginId: "study-page-publish",
      actionId: actions.publish.id, requestId, resourceRefs: [input.draft], input },
      actions.publish, audit, () => NOW);
  const readPub = (input: ReadPublicationInput, requestId: string) =>
    dispatchAction(AUTH, { tenantId: input.tenantId, pluginId: "study-page-publish",
      actionId: actions.readPub.id, requestId, resourceRefs: [input.publication], input },
      actions.readPub, audit, () => NOW);
  const mark = (input: MarkStudyUnitReadInput, requestId: string, auth: AuthContext = AUTH) =>
    dispatchAction(auth, { tenantId: input.tenantId, pluginId: "study-page-publish",
      actionId: actions.mark.id, requestId, resourceRefs: [input.publication], input },
      actions.mark, audit, () => NOW);
  const readProg = (input: ReadStudyProgressInput, requestId: string, auth: AuthContext = AUTH) =>
    dispatchAction(auth, { tenantId: input.tenantId, pluginId: "study-page-publish",
      actionId: actions.readProg.id, requestId, resourceRefs: [input.publication], input },
      actions.readProg, audit, () => NOW);
  const storeDraft = async (data: StudyPageDraftData, state: "draft" | "failed" = "draft"): Promise<ArtifactRef> => {
    const contentHash = await hashValue(data);
    const ref: ArtifactRef = { tenantId: "tenant-a",
      artifactId: `study-page/${COURSE}/${WEEK}`, revisionId: contentHash };
    const head = await vault.readHeadEntry("tenant-a", ref.artifactId);
    if (head?.artifact.revisionId === contentHash) return ref;
    await vault.putArtifact({ schemaVersion: "1", ...ref, kind: "StudyPageDraft",
      courseKey: COURSE, weekKey: WEEK, observedAt: NOW, contentHash,
      provenance: { state: "derived", method: "fixture draft (U49 shape)" }, state,
      producer: { pluginId: "study-page-builder", version: "0.1.0", runId: "fixture", release: "test" },
      inputRefs: [SRC], evidenceRefs: [EV], data });
    const result = await vault.commitHead(ref, head?.artifact.revisionId ?? null);
    assert.notEqual(result.status, "conflict");
    return ref;
  };
  return { vault, records, publish, readPub, mark, readProg, storeDraft };
}
const publishInput = (draft: ArtifactRef): PublishStudyPageInput =>
  ({ tenantId: "tenant-a", userId: "user-a", runId: "run-1", draft, approver: "user-a" });
const markInput = (publication: ArtifactRef, unitId: string): MarkStudyUnitReadInput =>
  ({ tenantId: "tenant-a", userId: "user-a", runId: "run-1", publication, unitId });

test("a confirmed clean draft publishes: render check recorded, approver provenance, readback agrees", async () => {
  const h = setup();
  const draft = await h.storeDraft(draftData(["unit-1", "unit-2"]));
  const result = await h.publish(publishInput(draft), "req-1");
  assert.equal(result.ok, true); if (!result.ok || result.value.status !== "published") return;
  const detail = result.value.detail;
  assert.deepEqual(detail.draft, draft);
  assert.equal(detail.approver, "user-a");
  assert.deepEqual(detail.units, [{ unitId: "unit-1" }, { unitId: "unit-2" }]);
  assert.equal(detail.supersedesRevision, null);
  // The render check U49 deferred ran here and is recorded with its numbers.
  assert.equal(detail.rendering.status, "verified");
  assert.equal(detail.rendering.method, "render-to-structure");
  assert.equal(detail.rendering.units, 2);
  assert.equal(detail.rendering.blocks, 2);
  // Readback: the stored publication stands on the user's confirmation.
  const stored = await h.vault.readRevision(result.value.publication);
  assert.ok(stored);
  assert.equal(stored.kind, "StudyPagePublication");
  assert.equal(stored.state, "complete");
  assert.deepEqual(stored.provenance, { state: "user-confirmed", userId: "user-a", confirmedAt: NOW });
  assert.deepEqual(stored.inputRefs, [draft]);
  const read = await h.readPub({ tenantId: "tenant-a", userId: "user-a", publication: result.value.publication }, "req-2");
  assert.equal(read.ok, true); if (!read.ok || read.value.status !== "found") return;
  assert.deepEqual(read.value.detail, detail);
});

test("re-publishing the same draft revision is a no-op returning the existing publication", async () => {
  const h = setup();
  const draft = await h.storeDraft(draftData(["unit-1"]));
  const first = await h.publish(publishInput(draft), "req-1");
  assert.equal(first.ok, true); if (!first.ok || first.value.status !== "published") return;
  const second = await h.publish(publishInput(draft), "req-2");
  assert.equal(second.ok, true); if (!second.ok) return;
  assert.equal(second.value.status, "already-published");
  if (second.value.status !== "already-published") return;
  assert.deepEqual(second.value.publication, first.value.publication);
  const head = await h.vault.readHeadEntry("tenant-a", first.value.publication.artifactId);
  assert.equal(head?.sequence, 0);
});

test("red: a failed draft is refused with its violations named, and nothing publishes", async () => {
  const h = setup();
  const data = draftData(["unit-1"]);
  const failed: StudyPageDraftData = { ...data,
    integrity: { ...data.integrity, violations: ["unit-1: body block 0 does not match the cited source verbatim (F5-R6)"] } };
  const draft = await h.storeDraft(failed, "failed");
  const result = await h.publish(publishInput(draft), "req-1");
  assert.equal(result.ok, true); if (!result.ok) return;
  assert.equal(result.value.status, "refused");
  if (result.value.status !== "refused") return;
  assert.ok(result.value.reason.includes("did not pass integrity"));
  assert.ok(result.value.reason.includes("verbatim"));
  assert.equal(await h.vault.readHead("tenant-a", `study-publication/${COURSE}/${WEEK}`), null);
});

test("red: an absent draft is refused — there is nothing to confirm", async () => {
  const h = setup();
  const ghost: ArtifactRef = { tenantId: "tenant-a", artifactId: `study-page/${COURSE}/${WEEK}`, revisionId: "no-such-revision" };
  const result = await h.publish(publishInput(ghost), "req-1");
  assert.equal(result.ok, true); if (!result.ok) return;
  assert.equal(result.value.status, "refused");
  if (result.value.status !== "refused") return;
  assert.ok(result.value.reason.includes("not found"));
});

test("red: a stale confirmation cannot publish a later edit (F5-R8)", async () => {
  const h = setup();
  const v1 = await h.storeDraft(draftData(["unit-1"], "Fixture page v1"));
  const v2 = await h.storeDraft(draftData(["unit-1"], "Fixture page v2"));
  const stale = await h.publish(publishInput(v1), "req-1");
  assert.equal(stale.ok, true); if (!stale.ok) return;
  assert.equal(stale.value.status, "refused");
  if (stale.value.status !== "refused") return;
  assert.ok(stale.value.reason.includes("stale confirmation"));
  assert.equal(await h.vault.readHead("tenant-a", `study-publication/${COURSE}/${WEEK}`), null);
  const current = await h.publish(publishInput(v2), "req-2");
  assert.equal(current.ok, true); if (!current.ok) return;
  assert.equal(current.value.status, "published");
});

test("a newer draft supersedes the prior publication; the superseded revision stays readable", async () => {
  const h = setup();
  const v1 = await h.storeDraft(draftData(["unit-1"], "Fixture page v1"));
  const first = await h.publish(publishInput(v1), "req-1");
  assert.equal(first.ok, true); if (!first.ok || first.value.status !== "published") return;
  const v2 = await h.storeDraft(draftData(["unit-1", "unit-2"], "Fixture page v2"));
  const second = await h.publish(publishInput(v2), "req-2");
  assert.equal(second.ok, true); if (!second.ok || second.value.status !== "published") return;
  assert.equal(second.value.detail.supersedesRevision, first.value.publication.revisionId);
  assert.deepEqual(second.value.detail.draft, v2);
  const old = await h.readPub({ tenantId: "tenant-a", userId: "user-a", publication: first.value.publication }, "req-3");
  assert.equal(old.ok, true); if (!old.ok || old.value.status !== "found") return;
  assert.deepEqual(old.value.detail.draft, v1);
  const head = await h.vault.readHeadEntry("tenant-a", second.value.publication.artifactId);
  assert.equal(head?.sequence, 1);
});

test("red: the render check refuses a draft with no units — the page would render empty", async () => {
  const h = setup();
  const draft = await h.storeDraft(draftData([]));
  const result = await h.publish(publishInput(draft), "req-1");
  assert.equal(result.ok, true); if (!result.ok) return;
  assert.equal(result.value.status, "refused");
  if (result.value.status !== "refused") return;
  assert.ok(result.value.reason.includes("rendering check failed"));
  assert.ok(result.value.reason.includes("no units"));
});

test("red: the render check refuses a draft whose unit ids repeat — the structure would be ambiguous", async () => {
  const h = setup();
  const draft = await h.storeDraft(draftData(["unit-1", "unit-1"]));
  const result = await h.publish(publishInput(draft), "req-1");
  assert.equal(result.ok, true); if (!result.ok) return;
  assert.equal(result.value.status, "refused");
  if (result.value.status !== "refused") return;
  assert.ok(result.value.reason.includes("rendering check failed"));
  assert.ok(result.value.reason.includes("appears twice"));
});

test("progress: marks accumulate per unit and the fraction is computed from the stored marks", async () => {
  const h = setup();
  const draft = await h.storeDraft(draftData(["unit-1", "unit-2"]));
  const published = await h.publish(publishInput(draft), "req-1");
  assert.equal(published.ok, true); if (!published.ok || published.value.status !== "published") return;
  const pub = published.value.publication;
  const first = await h.mark(markInput(pub, "unit-1"), "req-2");
  assert.equal(first.ok, true); if (!first.ok || first.value.status !== "marked") return;
  assert.deepEqual(first.value.progress.units, [
    { unitId: "unit-1", read: true, markedAt: NOW },
    { unitId: "unit-2", read: false, markedAt: null } ]);
  assert.equal(first.value.progress.markedUnits, 1);
  assert.equal(first.value.progress.totalUnits, 2);
  assert.equal(first.value.progress.fraction, 0.5);
  // Re-marking the same unit changes nothing (idempotent).
  const again = await h.mark(markInput(pub, "unit-1"), "req-3");
  assert.equal(again.ok, true); if (!again.ok || again.value.status !== "marked") return;
  assert.equal(again.value.progress.markedUnits, 1);
  const both = await h.mark(markInput(pub, "unit-2"), "req-4");
  assert.equal(both.ok, true); if (!both.ok || both.value.status !== "marked") return;
  assert.equal(both.value.progress.fraction, 1);
  // Readback from the server store agrees with the mark responses.
  const read = await h.readProg({ tenantId: "tenant-a", userId: "user-a", publication: pub }, "req-5");
  assert.equal(read.ok, true); if (!read.ok || read.value.status !== "found") return;
  assert.deepEqual(read.value.progress, both.value.progress);
});

test("progress binds to the publication revision: a superseding publication starts unmarked, old marks stay readable", async () => {
  const h = setup();
  const v1 = await h.storeDraft(draftData(["unit-1", "unit-2"], "Fixture page v1"));
  const first = await h.publish(publishInput(v1), "req-1");
  assert.equal(first.ok, true); if (!first.ok || first.value.status !== "published") return;
  await h.mark(markInput(first.value.publication, "unit-1"), "req-2");
  const v2 = await h.storeDraft(draftData(["unit-1", "unit-3"], "Fixture page v2"));
  const second = await h.publish(publishInput(v2), "req-3");
  assert.equal(second.ok, true); if (!second.ok || second.value.status !== "published") return;
  const fresh = await h.readProg({ tenantId: "tenant-a", userId: "user-a", publication: second.value.publication }, "req-4");
  assert.equal(fresh.ok, true); if (!fresh.ok || fresh.value.status !== "found") return;
  assert.equal(fresh.value.progress.markedUnits, 0);
  assert.equal(fresh.value.progress.totalUnits, 2);
  assert.equal(fresh.value.progress.fraction, 0);
  const old = await h.readProg({ tenantId: "tenant-a", userId: "user-a", publication: first.value.publication }, "req-5");
  assert.equal(old.ok, true); if (!old.ok || old.value.status !== "found") return;
  assert.deepEqual(old.value.progress.units, [
    { unitId: "unit-1", read: true, markedAt: NOW },
    { unitId: "unit-2", read: false, markedAt: null } ]);
  assert.equal(old.value.progress.fraction, 0.5);
});

test("red: marking a unit outside the published revision, or an absent publication, is refused", async () => {
  const h = setup();
  const draft = await h.storeDraft(draftData(["unit-1"]));
  const published = await h.publish(publishInput(draft), "req-1");
  assert.equal(published.ok, true); if (!published.ok || published.value.status !== "published") return;
  const unknown = await h.mark(markInput(published.value.publication, "unit-9"), "req-2");
  assert.equal(unknown.ok, true); if (!unknown.ok) return;
  assert.equal(unknown.value.status, "refused");
  if (unknown.value.status !== "refused") return;
  assert.ok(unknown.value.reason.includes("not part of the published revision"));
  const ghost: ArtifactRef = { tenantId: "tenant-a",
    artifactId: `study-publication/${COURSE}/${WEEK}`, revisionId: "no-such-revision" };
  const absent = await h.mark(markInput(ghost, "unit-1"), "req-3");
  assert.equal(absent.ok, true); if (!absent.ok) return;
  assert.equal(absent.value.status, "refused");
  const absentRead = await h.readProg({ tenantId: "tenant-a", userId: "user-a", publication: ghost }, "req-4");
  assert.equal(absentRead.ok, true); if (!absentRead.ok) return;
  assert.equal(absentRead.value.status, "absent");
});

test("progress is per user, the publish capability gates the plugin, cross-tenant dispatch is denied, validators are exact-shape", async () => {
  const h = setup();
  const draft = await h.storeDraft(draftData(["unit-1"]));
  const published = await h.publish(publishInput(draft), "req-1");
  assert.equal(published.ok, true); if (!published.ok || published.value.status !== "published") return;
  const pub = published.value.publication;
  await h.mark(markInput(pub, "unit-1"), "req-2");
  const userB: AuthContext = { tenantId: "tenant-a", userId: "user-b",
    enabledCapabilities: ["read-source", "write-internal", "publish-study-page"] };
  const other = await h.readProg({ tenantId: "tenant-a", userId: "user-b", publication: pub }, "req-3", userB);
  assert.equal(other.ok, true); if (!other.ok || other.value.status !== "found") return;
  assert.equal(other.value.progress.markedUnits, 0);
  // Without the publish-study-page capability the gateway denies every
  // action of this plugin before execution.
  const noPublish: AuthContext = { tenantId: "tenant-a", userId: "user-a",
    enabledCapabilities: ["read-source", "write-internal"] };
  const denied = await h.publish(publishInput(draft), "req-4", noPublish);
  assert.equal(denied.ok, false);
  // Cross-tenant: the input names another tenant than the auth context.
  const foreign: PublishStudyPageInput = { ...publishInput(draft), tenantId: "tenant-b",
    draft: { ...draft, tenantId: "tenant-b" } };
  const cross = await h.publish(foreign, "req-5");
  assert.equal(cross.ok, false);
  assert.equal(h.records.at(-1)!.outcome, "denied");
  // Exact-shape validators.
  const good = publishInput(draft);
  assert.equal(isPublishStudyPageInput(good), true);
  assert.equal(isPublishStudyPageInput({ ...good, draft: { ...draft, tenantId: "tenant-b" } }), false);
  assert.equal(isPublishStudyPageInput({ ...good, extra: 1 }), false);
  const { approver: _dropped, ...noApprover } = good;
  assert.equal(isPublishStudyPageInput(noApprover), false);
  assert.equal(isPublishStudyPageInput({ ...good, approver: "" }), false);
  assert.equal(isMarkStudyUnitReadInput(markInput(pub, "unit-1")), true);
  assert.equal(isMarkStudyUnitReadInput({ ...markInput(pub, "unit-1"), unitId: "" }), false);
});
