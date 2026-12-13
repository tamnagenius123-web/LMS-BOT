import assert from "node:assert/strict";
import { artifactRef, type Artifact, type ArtifactRef } from "../packages/contracts/src/artifacts.js";
import type { RawItem } from "../packages/contracts/src/collection.js";
import type { AuditCompletion, AuditPort, AuditRecord } from "../packages/contracts/src/gateway.js";
import type { MediaBundleData } from "../packages/contracts/src/media.js";
import { hashValue } from "../packages/core/src/collection.js";
import { ObservedNotebookOriginals } from "../packages/vault/src/learner-memory/notebook-originals.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { r2ObjectStore, type R2BucketLike } from "../workers/collector/src/r2-object-store.js";
import { courseKeyOf, TimetableStore } from "../workers/collector/src/timetable.js";
import { timetableOverviewPort } from "../workers/collector/src/student-timetable-overview.js";
import gateway from "../workers/gateway/src/index.js";
import { MediaStitchStore } from "../workers/media/src/stitch.js";
import { fakeR2Bucket } from "./fake-r2-bucket.js";

export const NOW = "2026-12-01T00:00:00Z";
export const CANARY = "SYNTHETIC_PRIVATE_STORAGE_CANARY";
export async function fixture() {
  const owner = { tenantId: "app:" + "a".repeat(32), userId: "student" };
  const peer = { ...owner, userId: "peer" }, term = "2099-1", courseId = courseKeyOf(term, "SYN-101", "01");
  const resident = fakeR2Bucket();
  const bucket: R2BucketLike = { ...resident, async list(options) {
    const page = await resident.list(options), objects = page.objects.slice(0, options?.limit ?? page.objects.length);
    const truncated = page.truncated || objects.length < page.objects.length;
    return { objects, truncated, ...(truncated ? { cursor: objects.at(-1)!.key } : {}) };
  }, async get(key) {
    const object = await resident.get(key); if (!object) return null;
    const bytes = new Uint8Array(await object.arrayBuffer());
    return { ...object, size: bytes.length, body: new ReadableStream<Uint8Array>({ start(controller) {
      controller.enqueue(bytes); controller.close();
    } }) };
  } };
  const objects = r2ObjectStore(bucket), vault = new VaultStore(objects);
  const originals = new ObservedNotebookOriginals(objects, vault);
  const timetable = new TimetableStore(vault, { now: () => NOW, release: "synthetic" });
  // `who` enrolls another student in the same course (DP04.37 sweeps a second tenant); the owner by default.
  const enroll = async (sections = ["01"], sourceId = "source01", who: { tenantId: string; userId: string } = owner) => timetable.sync({ ...who, term,
    syncId: crypto.randomUUID(), capture: { sourceLocator: "fixture:timetable", records: sections.map(section =>
      ({ courseCode: "SYN-101", section, title: "Synthetic course", meetings: [] })) },
    mappings: sections.map(section => ({ term, courseCode: "SYN-101", section, service: "canvas", sourceId })) });
  await enroll();
  const state = { actor: owner, verified: true, read: true, valid: true };
  const env = { VAULT: bucket, STUDENT_OVERVIEW: timetableOverviewPort(timetable, term), APP_SESSIONS: {
    async readSession() { return state.valid ? { ...state.actor, studentMemoryVerified: state.verified ? true : undefined,
      enabledCapabilities: state.read ? ["read-source"] : [], expiresAt: "2099-01-01T00:00:00Z", revokedAt: null } : null; },
  } };
  const records: AuditRecord[] = [], completions: AuditCompletion[] = [];
  const audit: AuditPort = { async record(row) { records.push(row); return null; },
    async complete(_tenant, _request, value) { completions.push(value); } };
  const publish = lecturePublisher(vault, owner, courseId, NOW);
  async function seed(itemId: string, options: { peer?: boolean; sourceId?: string; courseKey?: string;
    transcript?: "complete" | "partial" | "none"; failure?: boolean; orphan?: boolean; text?: string; source?: Artifact<RawItem> } = {}) {
    const key = options.courseKey ?? courseId, sourceId = options.sourceId ?? "source01";
    const raw: RawItem = { ...owner, courseKey: key, sourceId, itemId, kind: "video", title: "Lecture " + itemId,
      body: CANARY, bodyFetched: true, sourceLocator: "https://fixture.invalid/" + CANARY, attachments: [], modifiedAt: NOW };
    const source = options.source ?? await publish("RawItem", `raw/${sourceId}/${itemId}`, raw, [], { courseKey: key,
      producer: { pluginId: "lms-watch", version: "1", runId: "fixture", release: "synthetic" },
      provenance: { state: "original", sourceLocator: raw.sourceLocator } });
    await originals.observe(options.peer ? peer : owner, source as Artifact<RawItem>, async () => true);
    const { bundle, transcript, chunk, prepare } = await seedLectureChain({ vault, owner, publish, now: NOW }, key, itemId, source, options);
    if (options.orphan) await vault.deleteHead(owner.tenantId, bundle.artifactId);
    return { source, bundle, transcript, chunk, prepare };
  }
  const send = (query: Record<string, string> = {}, headers: Record<string, string> = {}) => gateway.fetch(
    new Request("https://fixture.invalid/api/student/lectures?" + new URLSearchParams({ courseId, ...query }),
      { headers: { cookie: "__Host-lms-session=" + "q".repeat(43), "sec-fetch-site": "same-origin", ...headers } }), { ...env, AUDIT: audit });
  return { owner, peer, state, env, vault, bucket, objects, originals, courseId, seed, send, publish, enroll, records, completions, audit };
}

type Publish = (kind: string, artifactId: string, data: unknown, inputRefs?: ArtifactRef[], extra?: Partial<Artifact<unknown>>) => Promise<Artifact<unknown>>;

/** Publishes synthetic derived artifacts for one owner (each a new committed head revision). */
export function lecturePublisher(vault: VaultStore, owner: { tenantId: string; userId: string }, courseId: string, now: string): Publish {
  let revision = 0;
  return async function publish(kind, artifactId, data, inputRefs = [], extra = {}) {
    const artifact: Artifact<unknown> = { schemaVersion: "1", ...owner, artifactId, revisionId: "r" + ++revision,
      courseKey: courseId, contentHash: await hashValue(data), kind, state: "complete", observedAt: now,
      producer: { pluginId: "synthetic", version: "1", runId: "fixture", release: "synthetic" },
      provenance: { state: "derived", method: "synthetic fixture" }, inputRefs, evidenceRefs: [], data, ...extra };
    const previous = await vault.headRevision(artifact.tenantId, artifactId);
    await vault.putArtifact(artifact); await vault.commitHead(artifact, previous);
    return artifact;
  };
}

/**
 * The media chain behind a collected lecture video (resolution → prepare → bundle → chunk → chunk transcript → U39
 * stitch), synthetic down to the transcript text. Shared by this fixture and the option C E2E journey.
 */
export async function seedLectureChain(deps: { vault: VaultStore; owner: { tenantId: string; userId: string }; publish: Publish; now: string },
  key: string, itemId: string, source: Artifact<unknown>, options: { transcript?: "complete" | "partial" | "none"; failure?: boolean; text?: string } = {}) {
  const { vault, owner, publish } = deps, NOW = deps.now;
  const common = { itemId, courseKey: key, contentId: "SYN" + itemId };
  const resolution = await publish("VideoResolution", `video-resolution/${key}/${itemId}`, common, [artifactRef(source)], { courseKey: key });
  const prepare = await publish("DownloadPrepare", `download-prepare/${key}/${itemId}`, { ...common, sourceUrl: CANARY }, [artifactRef(resolution)], { courseKey: key });
  const base: MediaBundleData = { ...common, failure: options.failure ? CANARY : null, audio: null,
    original: options.failure ? null : { objectKey: CANARY, sha256: "fixture-sha", byteSize: 10,
      durationSeconds: 30, formatName: "mp4", probe: "ok" } };
  const initial = await publish("MediaBundle", `media-bundle/${key}/${itemId}`, base, [artifactRef(prepare)], { courseKey: key, state: "partial" });
  const chunk = await publish("AudioChunk", `audio-chunk/${key}/${itemId}/0`, { ...common, index: 0, startSeconds: 0, endSeconds: 30 }, [artifactRef(initial)], { courseKey: key });
  const data: MediaBundleData = { ...base, audio: { objectKey: CANARY, sha256: "fixture-sha", byteSize: 8,
    durationSeconds: 30, formatName: "mp3", probe: "ok", settings: { channels: 1, sampleRateHz: 16000, bitrateKbps: 64, format: "mp3" },
    chunks: [{ index: 0, startSeconds: 0, endSeconds: 30, chunk: artifactRef(chunk), objectKey: CANARY, sha256: "fixture-sha", byteSize: 8 }] } };
  const bundle = await publish("MediaBundle", initial.artifactId, data, [artifactRef(initial)], { courseKey: key, state: options.failure ? "failed" : "partial" });
  let transcript: ArtifactRef | null = null;
  if (options.transcript !== "none" && !options.failure) {
    if (options.transcript !== "partial") await publish("ChunkTranscript", `chunk-transcript/${key}/${itemId}/0`, {
      chunk: artifactRef(chunk), index: 0, offsetSeconds: 0, durationSeconds: 30, text: options.text ?? "Synthetic lecture words.",
      words: [], profileId: "synthetic", providerRequestId: CANARY, accountedUSD: 0 }, [artifactRef(chunk), artifactRef(bundle)], { courseKey: key });
    const stitched = await new MediaStitchStore({ vault, now: () => NOW, release: "synthetic" }).stitch({ ...owner,
      runId: "fixture", bundle: artifactRef(bundle) });
    assert.notEqual(stitched.status, "refused");
    if (stitched.status !== "refused") transcript = stitched.transcript;
  }
  return { bundle, transcript, chunk, prepare };
}
