import test from "node:test";
import assert from "node:assert/strict";
import type { Artifact, ArtifactRef } from "../packages/contracts/src/artifacts.js";
import type { RawItem } from "../packages/contracts/src/collection.js";
import type { AuditRecord, AuthContext } from "../packages/contracts/src/gateway.js";
import type { VideoResolution, VideoResolverPort, ResolveVideoInput } from "../packages/contracts/src/media.js";
import { dispatchAction } from "../packages/core/src/action-gateway.js";
import { hashValue } from "../packages/core/src/collection.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import {
  commonsVideoResolver, isResolveVideoInput, resolveVideoAction, vaultItemSource, VideoResolutionStore,
} from "../workers/media/src/resolve-video.js";

// Synthetic fixtures only — no real content IDs, tenant paths, or course
// identifiers. The tenant path below is invented on purpose: resolution must
// derive it from the thumbnail evidence, never from a hardcoded value.
const NOW = "2026-11-29T00:00:00Z";
const AUTH: AuthContext = { tenantId: "tenant-a", userId: "user-a", enabledCapabilities: ["read-source", "write-internal"] };
const TENANT_PATH = "contents99/ssu9999999";
const CDN_URL = `https://ssuin-object.commonscdn.com/ssu-contents/${TENANT_PATH}/SYNVID001/contents/media_files/mobile/ssmovie.mp4`;

const RESOLVED_BODY = `<div class="viewer">
  <iframe src="https://commons.ssu.ac.kr/em/SYNVID001" allowfullscreen></iframe>
  <img class="thumb" src="https://commons.ssu.ac.kr/${TENANT_PATH}/SYNVID001/contents/media_files/thumbnail.jpg">
</div>`;
const EMBED_ONLY_BODY = `<iframe src="https://commons.ssu.ac.kr/em/SYNVID001"></iframe>`;
const CONFLICT_BODY = `<iframe src="https://commons.ssu.ac.kr/em/SYNVID001"></iframe>
  <img src="https://commons.ssu.ac.kr/${TENANT_PATH}/SYNVID002/contents/media_files/thumbnail.jpg">`;
const NO_EVIDENCE_BODY = `<p>Week 3 video</p><a href="https://example.invalid/watch?v=1">watch</a>`;

const item = (over: Partial<RawItem> = {}): RawItem => ({
  itemId: "item-1", modifiedAt: NOW, kind: "video", tenantId: "tenant-a",
  sourceId: "learningx/syn-course", courseKey: "2099-1/SYN-101/01", body: RESOLVED_BODY,
  title: "Week 3 video", sourceLocator: "canvas:synthetic/item-1", bodyFetched: true,
  attachments: [], ...over,
});

async function storeItem(vault: VaultStore, raw: RawItem): Promise<ArtifactRef> {
  const contentHash = await hashValue([raw.itemId, raw.modifiedAt, raw.kind, raw.title, raw.body,
    raw.sourceLocator, raw.attachments]);
  const ref: ArtifactRef = { tenantId: raw.tenantId,
    artifactId: `raw-item/${raw.courseKey}/${raw.itemId}`, revisionId: contentHash };
  const artifact: Artifact<RawItem> = { schemaVersion: "1", ...ref, kind: "RawItem",
    courseKey: raw.courseKey, observedAt: NOW, contentHash,
    provenance: { state: "original", sourceLocator: raw.sourceLocator }, state: "complete",
    producer: { pluginId: "lms-watch", version: "1.0.0", runId: "fixture", release: "test" },
    inputRefs: [], evidenceRefs: [], data: raw };
  await vault.putArtifact(artifact);
  await vault.commitHead(ref, (await vault.readHead(ref.tenantId, ref.artifactId))?.revisionId ?? null);
  return ref;
}

// A clock that advances on every read, like production: a constant `now`
// makes a re-offered revision byte-identical and hides revision-identity bugs.
const advancingClock = (): (() => string) => {
  let at = Date.now();
  return () => new Date(at += 1000).toISOString();
};

function setup(resolver: VideoResolverPort = commonsVideoResolver, clock: () => string = () => NOW) {
  const vault = new VaultStore(new MemoryObjectStore());
  const store = new VideoResolutionStore({ vault, items: vaultItemSource(vault), resolver,
    now: clock, release: "test" });
  const action = resolveVideoAction(store);
  const records: AuditRecord[] = [];
  const audit = { record: async (r: AuditRecord) => { records.push(r); return null; }, complete: async () => {} };
  const run = (input: ResolveVideoInput, requestId: string, auth: AuthContext = AUTH) =>
    dispatchAction(auth, { tenantId: input.tenantId, pluginId: "media-resolve", actionId: action.id,
      requestId, resourceRefs: [input.item], input }, action, audit, () => NOW);
  const input = async (raw: RawItem): Promise<ResolveVideoInput> =>
    ({ tenantId: raw.tenantId, userId: "user-a", runId: "run-1", item: await storeItem(vault, raw) });
  return { vault, action, records, run, input };
}

test("a viewer item resolves from embed + thumbnail evidence; the stored artifact reads back with provenance", async () => {
  const h = setup();
  const input = await h.input(item());
  const result = await h.run(input, "req-1");
  assert.equal(result.ok, true); if (!result.ok) return;
  if (result.value.status === "skipped") return assert.fail("a video item must not be skipped");
  assert.equal(result.value.status, "resolved");
  const detail = result.value.detail;
  assert.equal(detail.contentId, "SYNVID001");
  assert.equal(detail.tenantPath, TENANT_PATH);
  assert.equal(detail.sourceUrl, CDN_URL);
  assert.equal(detail.reason, null);
  assert.deepEqual(detail.evidence.map(e => e.kind), ["commons-embed", "commons-thumbnail"]);
  assert.equal(detail.candidates.length, 1);
  assert.equal(detail.candidates[0]!.url, CDN_URL);
  // Readback: the committed head is the same revision, derived from the item,
  // with the item body as its evidence anchor.
  const stored = await h.vault.readHead("tenant-a", result.value.resolution.artifactId);
  assert.ok(stored);
  assert.equal(stored.revisionId, result.value.resolution.revisionId);
  assert.equal(stored.kind, "VideoResolution");
  assert.equal(stored.state, "complete");
  assert.deepEqual(stored.provenance, { state: "derived", method: "commons video resolution (F3-R2)" });
  assert.deepEqual(stored.inputRefs, [input.item]);
  assert.deepEqual(stored.evidenceRefs, [{ ...input.item, anchor: { kind: "body" } }]);
  assert.deepEqual(stored.data, detail);
  // Idempotent: re-running the same input returns the same revision.
  const again = await h.run(input, "req-2");
  assert.equal(again.ok, true); if (!again.ok || again.value.status === "skipped") return;
  assert.deepEqual(again.value.resolution, result.value.resolution);
});

test("no embed evidence resolves nothing: unresolved, no guessed URL, partial artifact", async () => {
  const h = setup();
  const result = await h.run(await h.input(item({ body: NO_EVIDENCE_BODY })), "req-1");
  assert.equal(result.ok, true); if (!result.ok || result.value.status === "skipped") return;
  assert.equal(result.value.status, "unresolved");
  assert.equal(result.value.detail.status, "unresolved");
  assert.equal(result.value.detail.sourceUrl, null);
  assert.deepEqual(result.value.detail.evidence, []);
  const stored = await h.vault.readHead("tenant-a", result.value.resolution.artifactId);
  assert.equal(stored?.state, "partial");
});

test("an embed without tenant-path confirmation stays unresolved and keeps its evidence", async () => {
  const h = setup();
  const result = await h.run(await h.input(item({ body: EMBED_ONLY_BODY })), "req-1");
  assert.equal(result.ok, true); if (!result.ok || result.value.status === "skipped") return;
  assert.equal(result.value.detail.status, "unresolved");
  assert.equal(result.value.detail.contentId, "SYNVID001");
  assert.equal(result.value.detail.tenantPath, null);
  assert.equal(result.value.detail.sourceUrl, null);
  assert.match(result.value.detail.reason ?? "", /tenant path/);
  assert.deepEqual(result.value.detail.evidence.map(e => e.kind), ["commons-embed"]);
});

test("embed and thumbnail naming different content ids is a conflict, never a pick", async () => {
  const h = setup();
  const result = await h.run(await h.input(item({ body: CONFLICT_BODY })), "req-1");
  assert.equal(result.ok, true); if (!result.ok || result.value.status === "skipped") return;
  assert.equal(result.value.detail.status, "conflict");
  assert.equal(result.value.detail.sourceUrl, null);
  assert.deepEqual(result.value.detail.candidates.map(c => c.contentId), ["SYNVID002"]);
  assert.match(result.value.detail.reason ?? "", /SYNVID001/);
  assert.match(result.value.detail.reason ?? "", /SYNVID002/);
});

test("a non-video item is explicitly skipped and stores no resolution", async () => {
  const h = setup();
  const result = await h.run(await h.input(item({ kind: "notice" })), "req-1");
  assert.equal(result.ok, true); if (!result.ok) return;
  assert.equal(result.value.status, "skipped");
  const heads = await h.vault.listHeads("tenant-a");
  assert.deepEqual(heads.map(r => r.artifactId), ["raw-item/2099-1/SYN-101/01/item-1"]);
});

test("cross-tenant dispatch is denied; a foreign item ref fails exact-shape validation", async () => {
  const h = setup();
  const input = await h.input(item());
  const foreign: ResolveVideoInput = { ...input, tenantId: "tenant-b",
    item: { ...input.item, tenantId: "tenant-b" } };
  const denied = await h.run(foreign, "req-x");
  assert.equal(denied.ok, false);
  assert.equal(h.records.at(-1)!.outcome, "denied");
  assert.equal(isResolveVideoInput(input), true);
  assert.equal(isResolveVideoInput({ ...input, item: { ...input.item, tenantId: "tenant-b" } }), false);
  assert.equal(isResolveVideoInput({ ...input, extra: 1 }), false);
  assert.equal(isResolveVideoInput({ ...input, runId: "" }), false);
});

test("resolving item revision A, then B, then A again advances the head each time; an exact re-run does not", async () => {
  const h = setup(commonsVideoResolver, advancingClock());
  const atA = await h.input(item());
  const atB = await h.input(item({ body: EMBED_ONLY_BODY }));
  const a1 = await h.run(atA, "req-a1");
  const b = await h.run(atB, "req-b");
  const a2 = await h.run(atA, "req-a2");
  assert.ok(a1.ok && a1.value.status === "resolved");
  assert.ok(b.ok && b.value.status === "unresolved");
  assert.ok(a2.ok, a2.ok ? "" : a2.reason);
  assert.ok(a2.value.status === "resolved");
  assert.deepEqual(a2.value.detail, a1.value.detail);
  assert.equal(new Set([a1.value.resolution, b.value.resolution, a2.value.resolution].map(r => r.revisionId)).size, 3);
  const artifactId = a1.value.resolution.artifactId;
  const head = await h.vault.readHeadEntry("tenant-a", artifactId);
  assert.equal(head!.sequence, 2);
  assert.equal(head!.artifact.revisionId, a2.value.resolution.revisionId);
  assert.equal(head!.artifact.state, "complete");
  assert.equal((await h.vault.readRevision(a1.value.resolution))?.state, "complete");
  assert.equal((await h.vault.readRevision(b.value.resolution))?.state, "partial");
  const a3 = await h.run({ ...atA, runId: "run-2" }, "req-a3");
  assert.ok(a3.ok && a3.value.status === "resolved");
  assert.deepEqual(a3.value.resolution, a2.value.resolution);
  assert.equal((await h.vault.readHeadEntry("tenant-a", artifactId))!.sequence, 2);
});

test("the resolver is a port: an injected resolver's outcome is what gets stored", async () => {
  const stub: VideoResolverPort = { resolve: () => ({ status: "unresolved",
    reason: "stub resolver declines", contentId: null, evidence: [] }) };
  const h = setup(stub);
  const result = await h.run(await h.input(item()), "req-1");
  assert.equal(result.ok, true); if (!result.ok || result.value.status === "skipped") return;
  const detail: VideoResolution = result.value.detail;
  assert.equal(detail.status, "unresolved");
  assert.equal(detail.reason, "stub resolver declines");
});
