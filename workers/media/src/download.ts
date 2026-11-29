import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { artifactRef } from "../../../packages/contracts/src/artifacts.js";
import type { Artifact, ArtifactRef } from "../../../packages/contracts/src/artifacts.js";
import type { ActionRegistration } from "../../../packages/contracts/src/gateway.js";
import type { PluginManifest } from "../../../packages/contracts/src/plugin.js";
import type {
  CompleteDownloadInput, CompleteDownloadOutput, DownloadPort, DownloadPrepareData, DownloadTimedOut,
  MediaBundleData, MediaOriginal, MediaProbePort, PrepareDownloadInput, PrepareDownloadOutput,
  VideoResolution,
} from "../../../packages/contracts/src/media.js";
import { hashValue } from "../../../packages/core/src/collection.js";
import type { CommandSandbox } from "../../../packages/contracts/src/runtime.js";
import { dispatchCommand } from "../../../packages/runtime/src/dispatcher.js";
import type { ObjectStorePort } from "../../../packages/vault/src/object-store.js";
import { publishRevision } from "../../../packages/vault/src/publish-revision.js";
import type { VaultStore } from "../../../packages/vault/src/vault-store.js";

// Download and preserved original (F3, unit U36): the media chain's second
// unit. Prepare fetches a U35-resolved source through the runtime's fixed
// curl command and stages the bytes under a content-addressed object key,
// recording size + SHA-256; complete re-reads the staged bytes, verifies
// them against that record, probes the file, and only then commits the
// MediaBundle. A failed verification commits nothing as an original — the
// bundle head advances to a `failed` record naming why, so the failure is
// durable state instead of a silent gap (plan.md: transport error or
// unreadable duration leaves an incomplete artifact).
//
// The measured download rules (F3-R3; ORIGINALS_FIELDS §4): a direct file
// goes through curl `-L --fail` with the fixed UA; no cookies are attached
// (the Commons CDN is tokenless and school cookies are not forwarded to it
// by default); the duration must be readable by ffprobe before the bundle
// counts as verified. Playlist/yt-dlp routing is not reachable from a U35
// resolution, which only ever names the documented direct MP4.

const FIXED_UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";
const sha256Hex = (body: Uint8Array): string => createHash("sha256").update(body).digest("hex");
// Percent-encoded like the vault's own key parts, so a tenant id can never
// be read as a key separator in the media object space either.
const mediaObjectKey = (tenantId: string, sha256: string): string =>
  `media-bytes/${encodeURIComponent(tenantId)}/${sha256}`;

// Production download port: the runtime's fixed `fetch` (curl) command and
// nothing else — no shell, no cookie forwarding, the measured UA. The sandbox
// names the scratch directory (the store's workdir) and the media hosts the
// deployment allows; any other URL or destination is refused by the dispatcher.
// The transfer limit is chosen here, not left at the dispatcher's 60 s default:
// the measured lecture original is 443 MB (ORIGINALS_FIELDS §3), which fits
// 30 minutes down to ~250 kB/s. Bounded — a stalled transfer still ends.
export const DOWNLOAD_TIMEOUT_MS = 30 * 60_000;
export const curlDownloadPort = (sandbox: CommandSandbox, timeoutMs: number = DOWNLOAD_TIMEOUT_MS): DownloadPort => ({
  async download(url: string, destPath: string): Promise<void | DownloadTimedOut> {
    const result = await dispatchCommand({ sandbox, command: "fetch", timeoutMs,
      args: ["-L", "--fail", "-A", FIXED_UA, "-o", destPath, url] });
    if (!result.ok && result.code === "timed_out") return { status: "timed_out", timeoutMs: result.timeoutMs };
    if (!result.ok) throw new Error(`download unavailable (${result.code}): ${result.reason}`);
    if (result.exitCode !== 0)
      throw new Error(`download failed: curl exited ${result.exitCode}: ${result.stderr.trim().slice(0, 200)}`);
  },
});

// Production probe port: the runtime's fixed ffprobe command. An absent
// ffprobe is capability_absent — reported, never replaced by a guess.
export const ffprobeMediaProbe = (sandbox: CommandSandbox): MediaProbePort => ({
  async probeFile(path: string) {
    const result = await dispatchCommand({ sandbox, command: "ffprobe",
      args: ["-v", "error", "-show_entries", "format=duration,format_name", "-of", "json", path] });
    if (!result.ok) {
      if (result.code === "capability_absent") return { status: "capability_absent", tool: "ffprobe" };
      return { status: "unreadable", reason: `ffprobe dispatch refused (${result.code}): ${result.reason}` };
    }
    if (result.exitCode !== 0)
      return { status: "unreadable", reason: `ffprobe exited ${result.exitCode}: ${result.stderr.trim().slice(0, 200)}` };
    let parsed: { format?: { duration?: string; format_name?: string } };
    try { parsed = JSON.parse(result.stdout) as typeof parsed; }
    catch { return { status: "unreadable", reason: "ffprobe output was not JSON" }; }
    const duration = Number(parsed.format?.duration);
    if (!Number.isFinite(duration) || duration <= 0)
      return { status: "unreadable", reason: "no readable duration in probe output" };
    return { status: "ok", durationSeconds: duration, formatName: parsed.format?.format_name ?? null };
  },
});

export interface MediaDownloadDeps {
  vault: VaultStore; objects: ObjectStorePort;
  download: DownloadPort; probe: MediaProbePort;
  workdir: string; now(): string; release: string;
}

const prepareArtifactId = (d: Pick<VideoResolution, "courseKey" | "itemId">): string => `download-prepare/${d.courseKey}/${d.itemId}`;
const bundleArtifactId = (d: DownloadPrepareData): string => `media-bundle/${d.courseKey}/${d.itemId}`;

export class MediaDownloadStore {
  constructor(private readonly deps: MediaDownloadDeps) {}

  async prepare(input: PrepareDownloadInput): Promise<PrepareDownloadOutput> {
    const stored = await this.deps.vault.readRevision(input.resolution) as Artifact<VideoResolution> | null;
    if (!stored) throw new Error(`referenced resolution artifact not found: ${input.resolution.artifactId}/${input.resolution.revisionId}`);
    if (stored.tenantId !== input.tenantId) throw new Error("referenced resolution artifact belongs to another tenant");
    const detail = stored.data;
    if (detail.status !== "resolved" || !detail.sourceUrl || !detail.contentId || !detail.tenantPath)
      return { status: "refused",
        reason: `resolution is ${detail.status}${detail.reason ? `: ${detail.reason}` : ""} — only a resolved source may be downloaded` };
    const artifactId = prepareArtifactId(detail);
    // Resume rule (ORIGINALS_FIELDS §4): an existing valid staging for this
    // exact source is reused — the re-run downloads nothing. A staging that
    // completion already rejected is not valid: it is dropped from the chain
    // and fetched again, or one bad response (a login page served as 200)
    // would fail this item on every later run.
    const head = await this.deps.vault.readHeadEntry(input.tenantId, artifactId);
    let rejectedStaging: DownloadPrepareData["rejectedStaging"];
    if (head) {
      const prev = head.artifact.data as DownloadPrepareData;
      if (prev.sourceUrl === detail.sourceUrl) {
        rejectedStaging = await this.rejection(input.tenantId, prev);
        const staged = rejectedStaging ? null : await this.deps.objects.get(prev.objectKey);
        if (staged && staged.etag === prev.sha256 && staged.body.length === prev.byteSize)
          return { status: "prepared", prepare: artifactRef(head.artifact), detail: prev };
      }
    }
    const scratch = await mkdtemp(join(this.deps.workdir, "u36-prepare-"));
    let bytes: Uint8Array;
    try {
      const dest = join(scratch, "download.bin");
      const transfer = await this.deps.download.download(detail.sourceUrl, dest);
      if (transfer) return { status: "timed_out", timeoutMs: transfer.timeoutMs,
        reason: `timed_out: the download was killed at its ${transfer.timeoutMs / 1000} s limit — nothing was staged` };
      bytes = await readFile(dest);
    } finally { await rm(scratch, { recursive: true, force: true }); }
    const sha256 = sha256Hex(bytes);
    const objectKey = mediaObjectKey(input.tenantId, sha256);
    if (!(await this.deps.objects.putIfMatch(objectKey, bytes, null))) {
      const existing = await this.deps.objects.get(objectKey);
      if (!existing || existing.etag !== sha256)
        throw new Error(`staged object integrity mismatch at ${objectKey}`);
    }
    const data: DownloadPrepareData = { itemId: detail.itemId, courseKey: detail.courseKey,
      contentId: detail.contentId, tenantPath: detail.tenantPath, sourceUrl: detail.sourceUrl,
      objectKey, byteSize: bytes.length, sha256, ...(rejectedStaging ? { rejectedStaging } : {}) };
    const ref = await this.publish({ tenantId: input.tenantId, artifactId, kind: "DownloadPrepare",
      courseKey: detail.courseKey, weekKey: stored.weekKey, state: "partial",
      method: "media download prepare (F3-R3)", data, inputRefs: [artifactRef(input.resolution)],
      runId: input.runId });
    return { status: "prepared", prepare: ref, detail: data };
  }

  async complete(input: CompleteDownloadInput): Promise<CompleteDownloadOutput> {
    const stored = await this.deps.vault.readRevision(input.prepare) as Artifact<DownloadPrepareData> | null;
    if (!stored) throw new Error(`referenced prepare artifact not found: ${input.prepare.artifactId}/${input.prepare.revisionId}`);
    if (stored.tenantId !== input.tenantId) throw new Error("referenced prepare artifact belongs to another tenant");
    const prep = stored.data;
    let failure: string | null = null;
    let original: MediaOriginal | null = null;
    const staged = await this.deps.objects.get(prep.objectKey);
    if (!staged) {
      failure = `staged object missing: ${prep.objectKey}`;
    } else {
      const actualSha = sha256Hex(staged.body);
      if (actualSha !== prep.sha256 || staged.body.length !== prep.byteSize) {
        failure = `staged bytes hash mismatch: prepare recorded sha256 ${prep.sha256} (${prep.byteSize} bytes), `
          + `staged object hashes to ${actualSha} (${staged.body.length} bytes)`;
      } else {
        const scratch = await mkdtemp(join(this.deps.workdir, "u36-probe-"));
        try {
          const path = join(scratch, "staged.bin");
          await writeFile(path, staged.body);
          const outcome = await this.deps.probe.probeFile(path);
          if (outcome.status === "ok")
            original = { objectKey: prep.objectKey, sha256: prep.sha256, byteSize: prep.byteSize,
              durationSeconds: outcome.durationSeconds, formatName: outcome.formatName, probe: "ok" };
          else if (outcome.status === "capability_absent")
            // The bytes are hash-verified; only the duration check could not
            // run in this runtime. That absence is recorded on the bundle
            // itself — downstream stages see probe: "capability_absent" and
            // no duration, never an invented one.
            original = { objectKey: prep.objectKey, sha256: prep.sha256, byteSize: prep.byteSize,
              durationSeconds: null, formatName: null, probe: "capability_absent" };
          else failure = `probe found no readable duration: ${outcome.reason}`;
        } finally { await rm(scratch, { recursive: true, force: true }); }
      }
    }
    const data: MediaBundleData = { itemId: prep.itemId, courseKey: prep.courseKey,
      contentId: prep.contentId, original, audio: null, failure };
    const artifactId = bundleArtifactId(prep);
    const ref = await this.finished(input.tenantId, artifactId, data)
      ?? await this.publish({ tenantId: input.tenantId, artifactId,
        kind: "MediaBundle", courseKey: prep.courseKey, weekKey: stored.weekKey,
        state: failure ? "failed" : "partial", method: "media download complete (F3-R3)",
        data, inputRefs: [artifactRef(input.prepare)], runId: input.runId });
    return failure
      ? { status: "failed", bundle: ref, detail: data, reason: failure }
      : { status: "completed", bundle: ref, detail: data };
  }

  // The staging `prev` names was rejected when the bundle head is a failed
  // completion (no original) judged on those same bytes. The failed bundle
  // keeps the reason; the next prepare record repeats it beside the new bytes.
  private async rejection(tenantId: string, prev: DownloadPrepareData): Promise<DownloadPrepareData["rejectedStaging"]> {
    const bundle = await this.deps.vault.readHead(tenantId, bundleArtifactId(prev)) as Artifact<MediaBundleData> | null;
    if (!bundle || bundle.data.original || !bundle.data.failure) return undefined;
    const builtOn = bundle.inputRefs.find(ref => ref.artifactId === prepareArtifactId(prev));
    const judged = builtOn ? await this.deps.vault.readRevision(builtOn) as Artifact<DownloadPrepareData> | null : null;
    return judged?.data.sha256 === prev.sha256 ? { sha256: prev.sha256, reason: bundle.data.failure } : undefined;
  }

  // Re-running a finished complete is a no-op. Later stages (U37 audio)
  // advance this same bundle chain from the revision complete committed, each
  // naming the bundle revision it built on in inputRefs. So when the head
  // descends, through those refs, from a revision holding exactly this
  // outcome, that revision is the already-committed result: it is returned
  // and the head — with the later stages' work — is left where it is.
  private async finished(tenantId: string, artifactId: string, data: MediaBundleData): Promise<ArtifactRef | null> {
    const contentHash = await hashValue(data);
    const visited = new Set<string>();
    let cursor = await this.deps.vault.readHead(tenantId, artifactId);
    while (cursor && !visited.has(cursor.revisionId)) {
      if (cursor.contentHash === contentHash) return artifactRef(cursor);
      visited.add(cursor.revisionId);
      const builtOn = cursor.inputRefs.find(ref => ref.artifactId === artifactId);
      cursor = builtOn ? await this.deps.vault.readRevision(builtOn) : null;
    }
    return null;
  }

  // Same publication rules as U35 (F2-R7 pattern), through publishRevision:
  // re-running an unchanged step is a no-op returning the committed ref, and
  // a changed outcome advances the head as a new revision on the same chain.
  private async publish(args: { tenantId: string; artifactId: string; kind: string; courseKey: string;
    weekKey?: string; state: Artifact<unknown>["state"]; method: string; data: unknown;
    inputRefs: readonly ArtifactRef[]; runId: string }): Promise<ArtifactRef> {
    return (await publishRevision(this.deps.vault, { schemaVersion: "1", tenantId: args.tenantId,
      artifactId: args.artifactId, kind: args.kind,
      courseKey: args.courseKey, ...(args.weekKey ? { weekKey: args.weekKey } : {}),
      provenance: { state: "derived", method: args.method }, state: args.state,
      producer: { pluginId: "media-download", version: "0.1.0", runId: args.runId, release: this.deps.release },
      inputRefs: args.inputRefs, evidenceRefs: [], data: args.data }, () => this.deps.now())).ref;
  }
}

const fields = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;
const text = (value: unknown): value is string => typeof value === "string" && value.length > 0;
const hasShape = (value: unknown, keys: ReadonlySet<string>): Record<string, unknown> | null => {
  const input = fields(value);
  return input && Object.keys(input).every(key => keys.has(key)) ? input : null;
};
// Exact shape only, like every registration: an unknown key is a refusal.
// The named ref must belong to the input's own tenant — a ref naming
// another tenant is a shape failure here, before any read.
const isOwnRef = (value: unknown, tenantId: unknown): value is ArtifactRef => {
  const ref = hasShape(value, new Set(["tenantId", "artifactId", "revisionId"]));
  return !!ref && text(ref.artifactId) && text(ref.revisionId) && ref.tenantId === tenantId;
};
export function isPrepareDownloadInput(value: unknown): value is PrepareDownloadInput {
  const input = hasShape(value, new Set(["tenantId", "userId", "runId", "resolution"]));
  return !!input && text(input.tenantId) && text(input.userId) && text(input.runId)
    && isOwnRef(input.resolution, input.tenantId);
}
export function isCompleteDownloadInput(value: unknown): value is CompleteDownloadInput {
  const input = hasShape(value, new Set(["tenantId", "userId", "runId", "prepare"]));
  return !!input && text(input.tenantId) && text(input.userId) && text(input.runId)
    && isOwnRef(input.prepare, input.tenantId);
}

const manifest: PluginManifest = {
  id: "media-download", version: "0.1.0", contractVersion: "1",
  inputs: ["VideoResolution"], outputs: ["DownloadPrepare", "MediaBundle"],
  capabilities: ["read-source", "write-internal"],
  stages: { prepare: { kind: "code" }, complete: { kind: "code" } },
};
export function prepareDownloadAction(store: MediaDownloadStore): ActionRegistration<PrepareDownloadInput, PrepareDownloadOutput> {
  return { id: "media-download.prepare", manifest, capabilities: manifest.capabilities,
    validateInput: isPrepareDownloadInput, inputTenant: input => input.tenantId, inputUser: input => input.userId,
    execute: input => store.prepare(input) };
}
export function completeDownloadAction(store: MediaDownloadStore): ActionRegistration<CompleteDownloadInput, CompleteDownloadOutput> {
  return { id: "media-download.complete", manifest, capabilities: manifest.capabilities,
    validateInput: isCompleteDownloadInput, inputTenant: input => input.tenantId, inputUser: input => input.userId,
    execute: input => store.complete(input) };
}
