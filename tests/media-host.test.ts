import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { Artifact, ArtifactRef } from "../packages/contracts/src/artifacts.js";
import type { GatewayResult } from "../packages/contracts/src/gateway.js";
import type { VideoResolution } from "../packages/contracts/src/media.js";
import type { RuntimeSlice } from "../packages/contracts/src/runtime.js";
import { hashValue } from "../packages/core/src/collection.js";
import { startRuntimeService } from "../packages/runtime/src/lifecycle.js";
import { composeMediaHostActions, mediaHostPorts, type MediaPlan } from "../packages/runtime/src/media-host.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { partBroker, R2_MIN_PART_BYTES } from "../packages/vault/src/object-parts.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { partedBytes } from "../workers/media/src/media-bytes.js";
import { FakeMultipartBucket } from "./fake-multipart-bucket.js";

// LV04 — the media host served by the real runtime HTTP service. Admitted slices run the plan the
// gateway issued for them: prepare → complete → extract over a local fixture file, with a fake
// download host and stub ffprobe/ffmpeg ports. No network, no deployment.
const TENANT = "tenant-a", USER = "student-a", NOW = "2026-12-14T00:00:00Z";
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const GOOD = "Bearer synthetic-slice-credential";

async function host(t: { after(fn: () => Promise<void>): void }) {
  const scratchDir = await mkdtemp(join(tmpdir(), "lv04-host-"));
  t.after(() => rm(scratchDir, { recursive: true, force: true }));
  const objects = new MemoryObjectStore(), vault = new VaultStore(objects), bucket = new FakeMultipartBucket();
  const original = randomBytes(64 * 1024);
  const downloads: string[] = [];
  const actions = composeMediaHostActions({
    sandbox: { scratchDir, allowedHosts: [] }, objects, now: () => NOW, release: "test",
    bytes: partedBytes(partBroker(bucket, { partBytes: R2_MIN_PART_BYTES, requestBodyLimitBytes: 8 * 1024 * 1024 })(TENANT), R2_MIN_PART_BYTES),
    commands: {
      download: { download: async (url, dest) => { downloads.push(url); await writeFile(dest, original); } },
      probe: { probeFile: async path => (sha(await readFile(path)) === sha(original)
        ? { status: "ok", durationSeconds: 1200, formatName: "mp4" } : { status: "unreadable", reason: "not the fixture" }) },
      audio: { extract: async (_i, o) => { await writeFile(o, "synthetic mp3"); return { status: "ok" }; },
        extractChunk: async (_i, o, start) => { await writeFile(o, `chunk ${start}`); return { status: "ok" }; } },
      audioProbe: { probeAudio: async () => ({ status: "ok", durationSeconds: 1200, channels: 1, sampleRateHz: 16000, formatName: "mp3" }) },
    } });
  const plans = new Map<string, MediaPlan>(), results = new Map<string, GatewayResult<unknown>>(), completions: string[] = [];
  const audit = { async record() { return null; }, async complete() {} };
  const ports = mediaHostPorts({ actions, audit, now: () => NOW,
    verify: async ({ authorization, requested }) => authorization === GOOD ? requested : null,
    plans: { read: async slice => plans.get(slice.attemptId) ?? null,
      complete: async (slice, result) => { completions.push(slice.attemptId); results.set(slice.attemptId, result); } } });
  const service = await startRuntimeService({ host: "127.0.0.1", port: 0, ports });
  t.after(() => service.close());
  const slice = (attemptId: string, tenantId = TENANT): RuntimeSlice => ({ tenantId, userId: USER, taskId: "lecture-1", service: "lms",
    attemptId, leaseId: "lease-1", checkpointRef: null, deadline: "2099-01-01T00:00:00Z", remainingActions: 0, remainingDecisionCalls: 0 });
  const call = (operation: "admit" | "status", s: RuntimeSlice, authorization = GOOD) => fetch(`${service.url}/runtime/slices`,
    { method: "POST", headers: { "content-type": "application/json", authorization }, body: JSON.stringify({ operation, slice: s }) });
  return { vault, bucket, original, downloads, plans, results, completions, ports, slice, call };
}

async function storeResolution(vault: VaultStore): Promise<ArtifactRef> {
  const detail: VideoResolution = { itemId: "item-1", courseKey: "2099-1/SYN-101/01", status: "resolved", contentId: "SYNVID001",
    tenantPath: "contents99/ssu9999999", sourceUrl: "https://media.synthetic.test/ssmovie.mp4", candidates: [], evidence: [], reason: null };
  const contentHash = await hashValue(detail);
  const ref: ArtifactRef = { tenantId: TENANT, artifactId: "video-resolution/2099-1/SYN-101/01/item-1", revisionId: contentHash };
  const artifact: Artifact<VideoResolution> = { schemaVersion: "1", ...ref, kind: "VideoResolution", courseKey: detail.courseKey,
    observedAt: NOW, contentHash, provenance: { state: "derived", method: "fixture" }, state: "complete",
    producer: { pluginId: "media-resolve", version: "0.1.0", runId: "fixture", release: "test" }, inputRefs: [], evidenceRefs: [], data: detail };
  await vault.putArtifact(artifact);
  await vault.commitHead(ref, null);
  return ref;
}

test("admitted slices run the issued plans: prepare → complete → extract, with results returned through the plan port", async t => {
  const h = await host(t);
  const run = async (attemptId: string, actionId: MediaPlan["actionId"], input: unknown) => {
    h.plans.set(attemptId, { tenantId: TENANT, userId: USER, attemptId, actionId, input });
    const admitted = await h.call("admit", h.slice(attemptId));
    assert.equal(admitted.status, 202);
    await h.ports.settled(attemptId);
    assert.deepEqual(await (await h.call("status", h.slice(attemptId))).json(), { status: "completed" });
    const result = h.results.get(attemptId);
    assert.ok(result?.ok);
    return (result as { ok: true; value: Record<string, unknown> }).value;
  };
  const base = { tenantId: TENANT, userId: USER, runId: "lecture-1" };
  const prepared = await run("attempt-1", "media-download.prepare", { ...base, resolution: await storeResolution(h.vault) });
  assert.equal(prepared.status, "prepared");
  assert.deepEqual(h.downloads, ["https://media.synthetic.test/ssmovie.mp4"]);
  const completed = await run("attempt-2", "media-download.complete", { ...base, prepare: prepared.prepare });
  assert.equal(completed.status, "completed");
  const extracted = await run("attempt-3", "media-audio.extract", { ...base, bundle: completed.bundle });
  assert.equal(extracted.status, "extracted");
  assert.equal((extracted.detail as { audio: { chunks: unknown[] } }).audio.chunks.length, 2);
  assert.ok(h.bucket.objects.size >= 4, "original, audio and two chunks were staged through parts");
  assert.equal((await h.call("admit", h.slice("attempt-1"))).status, 202, "a replayed admission reports the accepted run");
  await h.ports.settled("attempt-1");
  assert.deepEqual(h.completions, ["attempt-1", "attempt-2", "attempt-3"], "and does not run it again");
});

test("an unverified slice, a slice with no issued plan, or a plan for another tenant is refused and runs nothing", async t => {
  const h = await host(t);
  h.plans.set("attempt-x", { tenantId: TENANT, userId: USER, attemptId: "attempt-x", actionId: "media-download.prepare",
    input: { tenantId: TENANT, userId: USER, runId: "r", resolution: await storeResolution(h.vault) } });
  assert.equal((await h.call("admit", h.slice("attempt-x"), "Bearer wrong")).status, 403);
  assert.equal((await h.call("admit", h.slice("attempt-missing"))).status, 409);
  assert.equal((await h.call("admit", h.slice("attempt-x", "tenant-b"))).status, 409);
  assert.equal((await h.call("status", h.slice("attempt-x"))).status, 404, "nothing was admitted");
  assert.deepEqual(h.downloads, []);
  assert.deepEqual(await (await fetch(new URL("/health", (await h.call("status", h.slice("x"))).url))).json(),
    { service: "runtime", protocolVersion: 1, ready: true });
});
