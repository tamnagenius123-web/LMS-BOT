import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { expectOk, expectStatus } from "./expect.js";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { Artifact, ArtifactRef } from "../packages/contracts/src/artifacts.js";
import type { AuditRecord, AuthContext } from "../packages/contracts/src/gateway.js";
import type {
  CompleteDownloadInput, DownloadPort, MediaProbePort, PrepareDownloadInput, VideoResolution,
} from "../packages/contracts/src/media.js";
import { dispatchAction } from "../packages/core/src/action-gateway.js";
import { hashValue } from "../packages/core/src/collection.js";
import { probeTools } from "../packages/runtime/src/dispatcher.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import {
  completeDownloadAction, curlDownloadPort, ffprobeMediaProbe, isCompleteDownloadInput,
  isPrepareDownloadInput, MediaDownloadStore, prepareDownloadAction,
} from "../workers/media/src/download.js";

// Synthetic fixtures only — no real content IDs, tenant paths, course
// identifiers, or network access. The download port is a stub writing local
// bytes; the one real-port test at the end checks the production ports locally.
const NOW = "2026-11-29T00:00:00Z";
const AUTH: AuthContext = { tenantId: "tenant-a", userId: "user-a", enabledCapabilities: ["read-source", "write-internal"] };
const COURSE = "2099-1/SYN-101/01";
const SOURCE_URL = "https://ssuin-object.commonscdn.com/ssu-contents/contents99/ssu9999999/SYNVID001/contents/media_files/mobile/ssmovie.mp4";
const FIXTURE_BYTES = new TextEncoder().encode("synthetic lecture bytes — not a real video");
const FIXTURE_SHA = createHash("sha256").update(FIXTURE_BYTES).digest("hex");

const resolution = (over: Partial<VideoResolution> = {}): VideoResolution => ({
  itemId: "item-1", courseKey: COURSE, status: "resolved",
  contentId: "SYNVID001", tenantPath: "contents99/ssu9999999", sourceUrl: SOURCE_URL,
  candidates: [{ contentId: "SYNVID001", tenantPath: "contents99/ssu9999999", url: SOURCE_URL,
    evidence: [{ kind: "commons-embed", matched: "https://commons.ssu.ac.kr/em/SYNVID001" }] }],
  evidence: [{ kind: "commons-embed", matched: "https://commons.ssu.ac.kr/em/SYNVID001" }],
  reason: null, ...over,
});

async function storeResolution(vault: VaultStore, detail: VideoResolution): Promise<ArtifactRef> {
  const contentHash = await hashValue(detail);
  const ref: ArtifactRef = { tenantId: "tenant-a",
    artifactId: `video-resolution/${detail.courseKey}/${detail.itemId}`, revisionId: contentHash };
  const artifact: Artifact<VideoResolution> = { schemaVersion: "1", ...ref, kind: "VideoResolution",
    courseKey: detail.courseKey, observedAt: NOW, contentHash,
    provenance: { state: "derived", method: "commons video resolution (F3-R2)" },
    state: detail.status === "resolved" ? "complete" : "partial",
    producer: { pluginId: "media-resolve", version: "0.1.0", runId: "fixture", release: "test" },
    inputRefs: [], evidenceRefs: [], data: detail };
  await vault.putArtifact(artifact);
  await vault.commitHead(ref, null);
  return ref;
}

interface Ports { download: DownloadPort; probe: MediaProbePort; calls: { download: number; probe: number } }
const stubPorts = (over: Partial<Ports> = {}): Ports => {
  const calls = { download: 0, probe: 0 };
  return { calls,
    download: { download: async (_url, destPath) => { calls.download += 1; writeFileSync(destPath, FIXTURE_BYTES); } },
    probe: { probeFile: async () => { calls.probe += 1; return { status: "ok", durationSeconds: 61.5, formatName: "mov,mp4,m4a" }; } },
    ...over };
};

// A clock that advances on every read, like production: a constant `now`
// makes a re-offered revision byte-identical and hides revision-identity bugs.
const advancingClock = (): (() => string) => {
  let at = Date.now();
  return () => new Date(at += 1000).toISOString();
};

function setup(ports: Ports = stubPorts(), clock: () => string = () => NOW, scratch = tmpdir()) {
  const objects = new MemoryObjectStore();
  const vault = new VaultStore(objects);
  const workdir = mkdtempSync(join(scratch, "lms-u36-"));
  const store = new MediaDownloadStore({ vault, objects, download: ports.download, probe: ports.probe,
    workdir, now: clock, release: "test" });
  const prepare = prepareDownloadAction(store);
  const complete = completeDownloadAction(store);
  const records: AuditRecord[] = [];
  const audit = { record: async (r: AuditRecord) => { records.push(r); return null; }, complete: async () => {} };
  const runPrepare = (input: PrepareDownloadInput, requestId: string, auth: AuthContext = AUTH) =>
    dispatchAction(auth, { tenantId: input.tenantId, pluginId: "media-download", actionId: prepare.id,
      requestId, resourceRefs: [input.resolution], input }, prepare, audit, () => NOW);
  const runComplete = (input: CompleteDownloadInput, requestId: string, auth: AuthContext = AUTH) =>
    dispatchAction(auth, { tenantId: input.tenantId, pluginId: "media-download", actionId: complete.id,
      requestId, resourceRefs: [input.prepare], input }, complete, audit, () => NOW);
  const prepareInput = async (detail: VideoResolution = resolution()): Promise<PrepareDownloadInput> =>
    ({ tenantId: "tenant-a", userId: "user-a", runId: "run-1", resolution: await storeResolution(vault, detail) });
  return { objects, vault, ports, records, runPrepare, runComplete, prepareInput };
}

test("prepare downloads through the port, stages content-addressed bytes, and stores the size+hash record", async () => {
  const h = setup();
  const result = await h.runPrepare(await h.prepareInput(), "req-p1");
  expectOk(result);
  expectStatus(result.value, "prepared");
  const detail = result.value.detail;
  assert.equal(detail.sourceUrl, SOURCE_URL);
  assert.equal(detail.contentId, "SYNVID001");
  assert.equal(detail.byteSize, FIXTURE_BYTES.length);
  assert.equal(detail.sha256, FIXTURE_SHA);
  assert.equal(h.ports.calls.download, 1);
  // The staged object is exactly the downloaded bytes, addressed by their hash.
  const staged = await h.objects.get(detail.objectKey);
  assert.ok(staged);
  assert.equal(staged.etag, FIXTURE_SHA);
  assert.deepEqual(staged.body, FIXTURE_BYTES);
  // Readback: the committed prepare head carries the same record, derived
  // from the resolution revision.
  const stored = await h.vault.readHead("tenant-a", result.value.prepare.artifactId);
  assert.ok(stored);
  assert.equal(stored.kind, "DownloadPrepare");
  assert.equal(stored.state, "partial");
  assert.deepEqual(stored.data, detail);
  assert.deepEqual(stored.inputRefs, [(await h.prepareInput()).resolution]);
});

test("prepare refuses unresolved and conflict resolutions without downloading or storing", async () => {
  const h = setup();
  const unresolved = await h.runPrepare(await h.prepareInput(resolution({ itemId: "item-2",
    status: "unresolved", sourceUrl: null, reason: "tenant path not confirmed" })), "req-u1");
  expectOk(unresolved);
  assert.equal(unresolved.value.status, "refused");
  const conflict = await h.runPrepare(await h.prepareInput(resolution({ itemId: "item-3",
    status: "conflict", sourceUrl: null, reason: "multiple tenant paths" })), "req-u2");
  expectOk(conflict);
  assert.equal(conflict.value.status, "refused");
  assert.equal(h.ports.calls.download, 0);
  const heads = await h.vault.listHeads("tenant-a");
  assert.deepEqual(heads.map(r => r.artifactId).filter(id => id.startsWith("download-prepare")), []);
});

test("prepare is idempotent: a re-run reuses the staged bytes and returns the same revision", async () => {
  const h = setup();
  const input = await h.prepareInput();
  const first = await h.runPrepare(input, "req-p1");
  const second = await h.runPrepare(input, "req-p2");
  expectOk(first); expectOk(second);
  expectStatus(first.value, "prepared"); expectStatus(second.value, "prepared");
  assert.deepEqual(second.value.prepare, first.value.prepare);
  assert.deepEqual(second.value.detail, first.value.detail);
  assert.equal(h.ports.calls.download, 1);
});

test("complete verifies the staged bytes and commits the MediaBundle original", async () => {
  const h = setup();
  const prepared = await h.runPrepare(await h.prepareInput(), "req-p1");
  expectOk(prepared); expectStatus(prepared.value, "prepared");
  const input: CompleteDownloadInput = { tenantId: "tenant-a", userId: "user-a", runId: "run-1",
    prepare: prepared.value.prepare };
  const result = await h.runComplete(input, "req-c1");
  expectOk(result);
  expectStatus(result.value, "completed");
  const detail = result.value.detail;
  assert.equal(detail.failure, null);
  assert.deepEqual(detail.original, { objectKey: prepared.value.detail.objectKey, sha256: FIXTURE_SHA,
    byteSize: FIXTURE_BYTES.length, durationSeconds: 61.5, formatName: "mov,mp4,m4a", probe: "ok" });
  // Readback: the bundle head is partial (audio/transcript land in later
  // units — a partial file set is never presented complete, F3-R1) and its
  // input chain names the exact prepare revision.
  const stored = await h.vault.readHead("tenant-a", result.value.bundle.artifactId);
  assert.ok(stored);
  assert.equal(stored.kind, "MediaBundle");
  assert.equal(stored.state, "partial");
  assert.deepEqual(stored.data, detail);
  assert.deepEqual(stored.inputRefs, [prepared.value.prepare]);
  // Idempotent: completing again returns the same bundle revision.
  const again = await h.runComplete(input, "req-c2");
  expectOk(again); expectStatus(again.value, "completed");
  assert.deepEqual(again.value.bundle, result.value.bundle);
});

test("complete with tampered staged bytes fails: no original is committed, the failure state is stored", async () => {
  const h = setup();
  const prepared = await h.runPrepare(await h.prepareInput(), "req-p1");
  expectOk(prepared); expectStatus(prepared.value, "prepared");
  await h.objects.put(prepared.value.detail.objectKey, new TextEncoder().encode("tampered bytes"));
  const result = await h.runComplete({ tenantId: "tenant-a", userId: "user-a", runId: "run-1",
    prepare: prepared.value.prepare }, "req-c1");
  expectOk(result);
  expectStatus(result.value, "failed");
  assert.match(result.value.reason, /hash/);
  assert.equal(result.value.detail.original, null);
  assert.match(result.value.detail.failure ?? "", /hash/);
  const stored = await h.vault.readHead("tenant-a", result.value.bundle.artifactId);
  assert.equal(stored?.state, "failed");
  assert.deepEqual(stored?.data, result.value.detail);
});

test("complete re-run is one revision; an outcome returning to an earlier state is a new revision on the head", async () => {
  const h = setup(stubPorts(), advancingClock());
  const prepared = await h.runPrepare(await h.prepareInput(), "req-p1");
  assert.equal(prepared.ok, true); if (!prepared.ok || prepared.value.status !== "prepared") return;
  const input: CompleteDownloadInput = { tenantId: "tenant-a", userId: "user-a", runId: "run-1",
    prepare: prepared.value.prepare };
  const first = await h.runComplete(input, "req-c1");
  const rerun = await h.runComplete({ ...input, runId: "run-2" }, "req-c2");
  assert.ok(first.ok && first.value.status === "completed");
  assert.ok(rerun.ok && rerun.value.status === "completed");
  assert.deepEqual(rerun.value.bundle, first.value.bundle);
  const artifactId = first.value.bundle.artifactId;
  assert.equal((await h.vault.readHeadEntry("tenant-a", artifactId))!.sequence, 0);
  // verified → tampered (failed) → restored (verified again): three revisions, head verified.
  await h.objects.put(prepared.value.detail.objectKey, new TextEncoder().encode("tampered bytes"));
  const failed = await h.runComplete(input, "req-c3");
  assert.ok(failed.ok && failed.value.status === "failed");
  await h.objects.put(prepared.value.detail.objectKey, FIXTURE_BYTES);
  const restored = await h.runComplete(input, "req-c4");
  assert.ok(restored.ok, restored.ok ? "" : restored.reason);
  assert.equal(restored.value.status, "completed");
  assert.deepEqual(restored.value.detail, first.value.detail);
  const head = await h.vault.readHeadEntry("tenant-a", artifactId);
  assert.equal(head!.sequence, 2);
  assert.equal(head!.artifact.revisionId, restored.value.bundle.revisionId);
  assert.notEqual(restored.value.bundle.revisionId, first.value.bundle.revisionId);
  assert.equal((await h.vault.readRevision(first.value.bundle))?.state, "partial");
  assert.equal((await h.vault.readRevision(failed.value.bundle))?.state, "failed");
});

test("complete records capability_absent honestly when ffprobe is unavailable", async () => {
  const ports = stubPorts({ probe: { probeFile: async () => ({ status: "capability_absent", tool: "ffprobe" }) } });
  const h = setup(ports);
  const prepared = await h.runPrepare(await h.prepareInput(), "req-p1");
  expectOk(prepared); expectStatus(prepared.value, "prepared");
  const result = await h.runComplete({ tenantId: "tenant-a", userId: "user-a", runId: "run-1",
    prepare: prepared.value.prepare }, "req-c1");
  expectOk(result); expectStatus(result.value, "completed");
  assert.equal(result.value.detail.original?.probe, "capability_absent");
  assert.equal(result.value.detail.original?.durationSeconds, null);
  assert.equal(result.value.detail.original?.sha256, FIXTURE_SHA);
});

test("complete fails the bundle when the probe cannot read a duration", async () => {
  const ports = stubPorts({ probe: { probeFile: async () => ({ status: "unreadable", reason: "no duration in probe output" }) } });
  const h = setup(ports);
  const prepared = await h.runPrepare(await h.prepareInput(), "req-p1");
  expectOk(prepared); expectStatus(prepared.value, "prepared");
  const result = await h.runComplete({ tenantId: "tenant-a", userId: "user-a", runId: "run-1",
    prepare: prepared.value.prepare }, "req-c1");
  expectOk(result);
  expectStatus(result.value, "failed");
  assert.match(result.value.reason, /duration/);
  const stored = await h.vault.readHead("tenant-a", result.value.bundle.artifactId);
  assert.equal(stored?.state, "failed");
});

test("a download killed at its time limit is timed_out: nothing is staged, and the next run downloads again", async () => {
  let slow = true;
  const ports = stubPorts();
  const fast = ports.download;
  ports.download = { download: async (url, dest) => {
    if (!slow) return fast.download(url, dest);
    ports.calls.download += 1;
    return { status: "timed_out", timeoutMs: 1_800_000 };
  } };
  const h = setup(ports);
  const input = await h.prepareInput();
  const first = await h.runPrepare(input, "req-p1");
  expectOk(first); expectStatus(first.value, "timed_out");
  assert.equal(first.value.timeoutMs, 1_800_000);
  assert.match(first.value.reason, /^timed_out: .*1800 s/);
  assert.equal(await h.vault.readHead("tenant-a", `download-prepare/${COURSE}/item-1`), null);
  assert.deepEqual(await h.objects.list("media-bytes/"), []);
  slow = false;
  const second = await h.runPrepare(input, "req-p2");
  expectOk(second); expectStatus(second.value, "prepared");
  assert.equal(h.ports.calls.download, 2);
});

test("a staging that failed validation is not reused: the re-run downloads again and records why", async () => {
  // The first response is an HTML 200 (a login page); the probe reads no duration from it.
  const html = new TextEncoder().encode("<html><body>login required</body></html>");
  const htmlSha = createHash("sha256").update(html).digest("hex");
  const served: Uint8Array[] = [html, html, FIXTURE_BYTES];
  const calls = { download: 0, probe: 0 };
  const h = setup({ calls,
    download: { download: async (_url, dest) => { writeFileSync(dest, served[calls.download++] ?? FIXTURE_BYTES); } },
    probe: { probeFile: async path => readFileSync(path)[0] === 0x3c
      ? { status: "unreadable", reason: "no readable duration in probe output" }
      : { status: "ok", durationSeconds: 61.5, formatName: "mov,mp4,m4a" } } }, advancingClock());
  const input = await h.prepareInput();
  const pass = async (n: number) => {
    const prepared = await h.runPrepare(input, `req-p${n}`);
    expectOk(prepared); expectStatus(prepared.value, "prepared");
    const completed = await h.runComplete({ tenantId: "tenant-a", userId: "user-a", runId: `run-${n}`,
      prepare: prepared.value.prepare }, `req-c${n}`);
    expectOk(completed);
    return { prepared: prepared.value, completed: completed.value };
  };
  const first = await pass(1);
  expectStatus(first.completed, "failed");
  assert.equal(first.prepared.detail.rejectedStaging, undefined);
  // Re-run while the source still serves HTML: fetched again, and the record names the rejection.
  const second = await pass(2);
  assert.equal(calls.download, 2);
  expectStatus(second.completed, "failed");
  assert.deepEqual(second.prepared.detail.rejectedStaging, { sha256: htmlSha, reason: first.completed.reason });
  // Re-run once the source serves media: fetched again, verified, and the reason stays on the record.
  const third = await pass(3);
  assert.equal(calls.download, 3);
  expectStatus(third.completed, "completed");
  assert.equal(third.prepared.detail.sha256, FIXTURE_SHA);
  assert.deepEqual(third.prepared.detail.rejectedStaging, second.prepared.detail.rejectedStaging);
  assert.equal(third.completed.detail.original?.sha256, FIXTURE_SHA);
  // A verified staging is reused again: no further download.
  const fourth = await pass(4);
  assert.equal(calls.download, 3);
  assert.deepEqual(fourth.prepared.prepare, third.prepared.prepare);
  assert.deepEqual(fourth.completed.bundle, third.completed.bundle);
});

test("cross-tenant dispatch is denied; foreign refs fail exact-shape validation", async () => {
  const h = setup();
  const input = await h.prepareInput();
  const foreign: PrepareDownloadInput = { ...input, tenantId: "tenant-b",
    resolution: { ...input.resolution, tenantId: "tenant-b" } };
  const denied = await h.runPrepare(foreign, "req-x");
  assert.equal(denied.ok, false);
  assert.equal(h.records.at(-1)!.outcome, "denied");
  assert.equal(h.ports.calls.download, 0);
  assert.equal(isPrepareDownloadInput(input), true);
  assert.equal(isPrepareDownloadInput({ ...input, resolution: { ...input.resolution, tenantId: "tenant-b" } }), false);
  assert.equal(isPrepareDownloadInput({ ...input, extra: 1 }), false);
  assert.equal(isCompleteDownloadInput({ tenantId: "tenant-a", userId: "user-a", runId: "run-1",
    prepare: input.resolution }), true);
  assert.equal(isCompleteDownloadInput({ tenantId: "tenant-a", userId: "user-a", runId: "",
    prepare: input.resolution }), false);
});

test("real ports: curl refuses any source outside the allow-list and ffprobe reads a staged file's duration", async t => {
  // The production ports run the fixed runtime commands. Where a bundled
  // tool is absent the honest assertion is the capability-absent contract;
  // the round-trip itself runs where the tools exist (this VM, the runtime
  // image).
  const scratch = mkdtempSync(join(tmpdir(), "lms-u36-real-"));
  const sandbox = { scratchDir: scratch, allowedHosts: ["ssuin-object.commonscdn.com"] };
  const tools = probeTools();
  const present = (name: string): boolean => tools.find(t => t.tool === name)?.present ?? false;
  if (!present("ffmpeg") || !present("ffprobe") || !present("curl")) {
    const probe = ffprobeMediaProbe(sandbox);
    assert.deepEqual(await probe.probeFile(join(scratch, "nonexistent.mp4")),
      { status: "capability_absent", tool: "ffprobe" });
    t.skip("ffmpeg/ffprobe/curl are not all installed here: the real download round-trip did not run");
    return;
  }
  const clip = join(scratch, "clip.mp4");
  // Fixture generation runs ffmpeg directly: a lavfi source is outside the dispatcher's shape.
  execFileSync("ffmpeg", ["-y", "-f", "lavfi", "-i", "testsrc=duration=2:size=128x96:rate=10", clip], { stdio: "ignore" });
  const clipBytes = readFileSync(clip);
  const clipSha = createHash("sha256").update(clipBytes).digest("hex");
  // The download port fetches nothing but an allow-listed https source into the scratch directory:
  // a local file URL (the old fixture route), plain http, and another host are refused before curl runs.
  const real = curlDownloadPort(sandbox);
  for (const url of [pathToFileURL(clip).href, "file:///proc/self/environ",
    "http://ssuin-object.commonscdn.com/a.mp4", "https://other.example.test/a.mp4"])
    await assert.rejects(real.download(url, join(scratch, "download.bin")), /download unavailable \(invalid_arguments\)/);
  await assert.rejects(real.download(SOURCE_URL, join(tmpdir(), "lms-u36-outside.bin")), /invalid_arguments/);
  assert.equal(existsSync(join(scratch, "download.bin")), false);
  const ports: Ports = { calls: { download: 0, probe: 0 },
    download: { download: async (_url, destPath) => { writeFileSync(destPath, clipBytes); } }, probe: ffprobeMediaProbe(sandbox) };
  const h = setup(ports, () => NOW, scratch);
  const input = await h.prepareInput(resolution());
  const prepared = await h.runPrepare(input, "req-p1");
  expectOk(prepared); expectStatus(prepared.value, "prepared");
  assert.equal(prepared.value.detail.sha256, clipSha);
  assert.equal(prepared.value.detail.byteSize, clipBytes.length);
  const completed = await h.runComplete({ tenantId: "tenant-a", userId: "user-a", runId: "run-1",
    prepare: prepared.value.prepare }, "req-c1");
  expectOk(completed); expectStatus(completed.value, "completed");
  assert.equal(completed.value.detail.original?.probe, "ok");
  const duration = completed.value.detail.original?.durationSeconds ?? 0;
  assert.ok(duration > 1.5 && duration < 2.5, `duration ${duration}`);
});
