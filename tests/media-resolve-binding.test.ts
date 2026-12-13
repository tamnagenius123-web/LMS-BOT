import assert from "node:assert/strict";
import test from "node:test";
import type { ArtifactRef } from "../packages/contracts/src/artifacts.js";
import type { CourseTarget, ItemHeader } from "../packages/contracts/src/collection.js";
import type { ResolveVideoOutput } from "../packages/contracts/src/media.js";
import { dispatchAction } from "../packages/core/src/action-gateway.js";
import { collectRound } from "../packages/core/src/collection.js";
import { PersistentCollectionStore, collectionNamespace } from "../packages/vault/src/collection-store.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { createCanvasSource, type CanvasFetchPort } from "../workers/collector/src/canvas-source.js";
import { composeMediaActions } from "../workers/media/src/composition.js";
import { RULES, json } from "./canvas-raw.js";

// LV01 — the production media Worker resolves committed video items without injected
// ports, and a video item takes the real collection path (Canvas source → collectRound →
// PersistentCollectionStore) into a vault revision that resolution reads. Synthetic only:
// the Canvas route rules are the test fixture's (the live decoder is unobserved).
const owner = { tenantId: "synthetic", userId: "student" };
const target: CourseTarget = { tenantId: owner.tenantId, courseKey: "2099-1/SYN-101/01", sourceId: "canvas/syn-101", service: "canvas" };
const day = "2099-03-02", now = () => day + "T00:00:00Z";
const TENANT_PATH = "contents99/ssu9999999";
const VIDEO_BODY = `<iframe src="https://commons.ssu.ac.kr/em/SYNVID001"></iframe>
  <img src="https://commons.ssu.ac.kr/${TENANT_PATH}/SYNVID001/contents/media_files/thumbnail.jpg">`;

async function collectVideo(objects: MemoryObjectStore, kind: ItemHeader["kind"] = "video"): Promise<ArtifactRef> {
  const header: ItemHeader = { itemId: "video-1", modifiedAt: now(), kind };
  const fetch: CanvasFetchPort = {
    fetchPage: async () => json({ items: [header], nextCursor: null }),
    fetchBody: async () => json({ ...header, title: "Week 1 lecture", body: VIDEO_BODY,
      sourceLocator: "canvas:synthetic/video-1", attachments: [] }),
  };
  const store = new PersistentCollectionStore(objects, owner, [target], { requestLimit: 10, current: async () => true });
  const snapshot = await collectRound({ tenantId: owner.tenantId, roundId: "round-1", day, targetCourses: [target] },
    { source: createCanvasSource(fetch, RULES), store, now, release: "synthetic", artifactNamespace: await collectionNamespace(owner),
      limits: { concurrency: 1, perService: { canvas: 1, learningx: 1 }, maxPages: 2 } });
  assert.equal(snapshot.data.status, "collected");
  const artifactId = `${await collectionNamespace(owner)}/raw/${encodeURIComponent(target.sourceId)}/${encodeURIComponent(header.itemId)}`;
  const head = await new VaultStore(objects).readHead(owner.tenantId, artifactId);
  assert.ok(head, "the collected item is a committed vault revision");
  assert.equal((head.data as { kind: string; bodyFetched: boolean }).kind, kind);
  assert.equal((head.data as { bodyFetched: boolean }).bodyFetched, true);
  return { tenantId: head.tenantId, artifactId: head.artifactId, revisionId: head.revisionId };
}

async function resolve(objects: MemoryObjectStore, item: ArtifactRef) {
  const action = composeMediaActions({ OBJECTS: objects })?.get("media-resolve.resolve");
  assert.ok(action, "resolve is registered by default whenever OBJECTS is bound");
  const audit = { async record() { return null; }, async complete() {} };
  return dispatchAction({ ...owner, enabledCapabilities: action.capabilities },
    { tenantId: owner.tenantId, pluginId: action.manifest.id, actionId: action.id, requestId: `resolve-${item.revisionId}`,
      resourceRefs: [item], input: { ...owner, runId: "lv01", item } }, action, audit, now);
}

function valueOf(outcome: Awaited<ReturnType<typeof resolve>>): ResolveVideoOutput {
  assert.equal(outcome.ok, true);
  return (outcome as { ok: true; value: unknown }).value as ResolveVideoOutput;
}

test("a collected video item resolves through the default production bindings", async () => {
  const objects = new MemoryObjectStore();
  const item = await collectVideo(objects);
  const outcome = await resolve(objects, item);
  assert.equal(outcome.ok, true);
  const output = valueOf(outcome);
  assert.equal(output.status, "resolved");
  assert.equal(output.detail.tenantPath, TENANT_PATH);
});

test("a non-video item is skipped, not resolved", async () => {
  const objects = new MemoryObjectStore();
  const outcome = await resolve(objects, await collectVideo(objects, "notice"));
  assert.equal(valueOf(outcome).status, "skipped");
});

test("injected ports still take precedence over the defaults", async () => {
  const objects = new MemoryObjectStore();
  let resolved = 0;
  const action = composeMediaActions({ OBJECTS: objects, VIDEO_RESOLVER: {
    resolve: () => { resolved++; return { status: "not-video", reason: "injected" }; } } })!.get("media-resolve.resolve")!;
  const item = await collectVideo(objects);
  const audit = { async record() { return null; }, async complete() {} };
  await dispatchAction({ ...owner, enabledCapabilities: action.capabilities }, { tenantId: owner.tenantId,
    pluginId: action.manifest.id, actionId: action.id, requestId: "r", resourceRefs: [item],
    input: { ...owner, runId: "lv01", item } }, action, audit, now);
  assert.equal(resolved, 1);
});
