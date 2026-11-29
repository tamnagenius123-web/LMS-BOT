import { artifactRef } from "../../../packages/contracts/src/artifacts.js";
import type { Artifact, ArtifactRef, EvidenceRef } from "../../../packages/contracts/src/artifacts.js";
import type { RawItem } from "../../../packages/contracts/src/collection.js";
import type { ActionRegistration } from "../../../packages/contracts/src/gateway.js";
import type { PluginManifest } from "../../../packages/contracts/src/plugin.js";
import type {
  ItemSourcePort, ResolutionEvidence, ResolveVideoInput, ResolveVideoOutput, ResolverOutcome,
  VideoResolution, VideoResolverPort, VideoSourceCandidate,
} from "../../../packages/contracts/src/media.js";
import { hashValue } from "../../../packages/core/src/collection.js";
import type { VaultStore } from "../../../packages/vault/src/vault-store.js";

// Source-backed video resolution (F3, unit U35): the media chain's first
// unit. It reads one stored viewer item and decides — from evidence in the
// item body alone — where the lecture's playable source is. U36 downloads
// from the resolved reference; this unit never fetches or downloads.
//
// The default resolver implements only the route the originals state
// (F3-R2; ORIGINALS_FIELDS §3, measured 2026-10-24): the content_id comes
// from the `commons.ssu.ac.kr/em/<content_id>` embed in the viewer; the
// tenant path is confirmed from a Commons thumbnail/URL naming the same
// content; the source URL is the documented Commons CDN pattern applied to
// those observed parts (or a URL of exactly that pattern observed verbatim).
// The legacy LMS fixed path is not applied to Canvas content, arbitrary
// media URLs on other hosts are not evidence, and no part of the result is
// guessed: an unconfirmed tenant path is `unresolved`, disagreeing evidence
// is `conflict`, and both are stored with the evidence that produced them.

const ID = "[A-Za-z0-9_-]{4,}";
const SEGMENTS = "[A-Za-z0-9_-]+(?:/[A-Za-z0-9_-]+)*";
const cdnUrl = (tenantPath: string, contentId: string): string =>
  `https://ssuin-object.commonscdn.com/ssu-contents/${tenantPath}/${contentId}/contents/media_files/mobile/ssmovie.mp4`;

interface Observed {
  embeds: Map<string, ResolutionEvidence[]>;
  tenants: Map<string, Map<string, ResolutionEvidence[]>>; // contentId -> tenantPath -> evidence
  direct: Map<string, Map<string, { url: string; evidence: ResolutionEvidence }>>;
  evidence: ResolutionEvidence[]; // every observation, in body order, deduplicated
}

function observe(body: string): Observed {
  const found: { index: number; run: () => void }[] = [];
  const evidence: ResolutionEvidence[] = [];
  const embeds = new Map<string, ResolutionEvidence[]>();
  const tenants = new Map<string, Map<string, ResolutionEvidence[]>>();
  const direct = new Map<string, Map<string, { url: string; evidence: ResolutionEvidence }>>();
  const addEvidence = (list: ResolutionEvidence[], ev: ResolutionEvidence): void => {
    if (!list.some(e => e.kind === ev.kind && e.matched === ev.matched)) list.push(ev);
  };
  const noteTenant = (contentId: string, tenantPath: string, ev: ResolutionEvidence): void => {
    let byTenant = tenants.get(contentId);
    if (!byTenant) tenants.set(contentId, byTenant = new Map());
    const list = byTenant.get(tenantPath) ?? [];
    addEvidence(list, ev);
    byTenant.set(tenantPath, list);
  };
  const scan = (pattern: RegExp, handle: (m: RegExpMatchArray) => void): void => {
    for (const m of body.matchAll(pattern)) found.push({ index: m.index, run: () => handle(m) });
  };
  scan(new RegExp(`https?://commons\\.ssu\\.ac\\.kr/em/(${ID})`, "g"), m => {
    const ev: ResolutionEvidence = { kind: "commons-embed", matched: m[0] };
    addEvidence(evidence, ev);
    const list = embeds.get(m[1]!) ?? [];
    addEvidence(list, ev);
    embeds.set(m[1]!, list);
  });
  // Any other Commons URL whose path names a content id also confirms the
  // tenant path in front of that id (the embed page's thumbnail is the
  // measured case). The documented Commons paths continue `/contents/…`
  // after the id, and requiring that suffix keeps a later path segment
  // (e.g. `media_files`) from being misread as the content id. The /em/
  // route itself is the embed scan above, not this.
  scan(new RegExp(`https?://commons\\.ssu\\.ac\\.kr/(${SEGMENTS})/(${ID})/contents/`, "g"), m => {
    if (m[1] === "em") return;
    const ev: ResolutionEvidence = { kind: "commons-thumbnail", matched: m[0] };
    addEvidence(evidence, ev);
    noteTenant(m[2]!, m[1]!, ev);
  });
  scan(new RegExp(`https?://ssuin-object\\.commonscdn\\.com/ssu-contents/(${SEGMENTS})/(${ID})/contents/media_files/mobile/ssmovie\\.mp4`, "g"), m => {
    const ev: ResolutionEvidence = { kind: "direct-media-url", matched: m[0] };
    addEvidence(evidence, ev);
    noteTenant(m[2]!, m[1]!, ev);
    let byTenant = direct.get(m[2]!);
    if (!byTenant) direct.set(m[2]!, byTenant = new Map());
    byTenant.set(m[1]!, { url: m[0], evidence: ev });
  });
  found.sort((a, b) => a.index - b.index);
  for (const f of found) f.run();
  return { embeds, tenants, direct, evidence };
}

function candidateFor(obs: Observed, contentId: string): VideoSourceCandidate | null {
  const byTenant = obs.tenants.get(contentId);
  if (!byTenant || byTenant.size !== 1) return null;
  const [tenantPath, tenantEvidence] = [...byTenant.entries()][0]!;
  const directHit = obs.direct.get(contentId)?.get(tenantPath);
  const evidence: ResolutionEvidence[] = [];
  for (const ev of [...(obs.embeds.get(contentId) ?? []), ...tenantEvidence,
    ...(directHit ? [directHit.evidence] : [])])
    if (!evidence.some(e => e.kind === ev.kind && e.matched === ev.matched)) evidence.push(ev);
  return { contentId, tenantPath, url: directHit?.url ?? cdnUrl(tenantPath, contentId), evidence };
}

export const commonsVideoResolver: VideoResolverPort = {
  resolve(item: RawItem): ResolverOutcome {
    if (item.kind !== "video") return { status: "not-video", reason: `item kind is ${item.kind}, not video` };
    const obs = observe(item.body);
    const embedIds = [...obs.embeds.keys()];
    const allIds = [...new Set([...embedIds, ...obs.tenants.keys()])];
    const candidates = allIds.map(id => candidateFor(obs, id)).filter(c => c !== null);
    if (embedIds.length > 1)
      return { status: "conflict", evidence: obs.evidence, candidates,
        reason: `multiple Commons embeds name different content ids: ${embedIds.join(", ")}` };
    if (embedIds.length === 1) {
      const contentId = embedIds[0]!;
      const foreign = allIds.filter(id => id !== contentId);
      if (foreign.length)
        return { status: "conflict", evidence: obs.evidence, candidates,
          reason: `embed content id ${contentId} disagrees with Commons evidence for ${foreign.join(", ")}` };
      const byTenant = obs.tenants.get(contentId);
      if (!byTenant)
        return { status: "unresolved", contentId, evidence: obs.evidence,
          reason: "tenant path not confirmed: no Commons thumbnail or documented CDN URL names this content id" };
      if (byTenant.size > 1)
        return { status: "conflict", evidence: obs.evidence, candidates,
          reason: `content id ${contentId} is confirmed under multiple tenant paths: ${[...byTenant.keys()].join(", ")}` };
      const candidate = candidates[0]!;
      return { status: "resolved", contentId, tenantPath: candidate.tenantPath,
        sourceUrl: candidate.url, candidates, evidence: obs.evidence };
    }
    // No embed: a verbatim documented-pattern CDN URL is itself observed
    // evidence and resolves; thumbnails alone do not (the content_id source
    // the spec names is the embed), and anything else is no evidence at all.
    const directIds = [...obs.direct.keys()];
    if (directIds.length === 1 && candidates.length === 1)
      return { status: "resolved", contentId: candidates[0]!.contentId,
        tenantPath: candidates[0]!.tenantPath, sourceUrl: candidates[0]!.url,
        candidates, evidence: obs.evidence };
    if (directIds.length > 1)
      return { status: "conflict", evidence: obs.evidence, candidates,
        reason: `multiple documented CDN URLs name different content ids: ${directIds.join(", ")}` };
    if (obs.tenants.size)
      return { status: "unresolved", contentId: null, evidence: obs.evidence,
        reason: "no Commons embed observed: thumbnails alone do not resolve a video source" };
    return { status: "unresolved", contentId: null, evidence: obs.evidence,
      reason: "no Commons embed, thumbnail, or documented CDN URL observed in the item body" };
  },
};

// The production item source: committed vault revisions only. A revision
// that never reached the head chain is an orphan and reads as absent.
export const vaultItemSource = (vault: VaultStore): ItemSourcePort => ({
  readItem: async ref => (await vault.readRevision(ref)) as Artifact<RawItem> | null,
});

export interface ResolveVideoDeps {
  vault: VaultStore; items: ItemSourcePort; resolver: VideoResolverPort;
  now(): string; release: string;
}

const resolutionArtifactId = (item: RawItem): string => `video-resolution/${item.courseKey}/${item.itemId}`;

export class VideoResolutionStore {
  constructor(private readonly deps: ResolveVideoDeps) {}

  async resolve(input: ResolveVideoInput): Promise<ResolveVideoOutput> {
    const stored = await this.deps.items.readItem(input.item);
    if (!stored) throw new Error(`referenced item artifact not found: ${input.item.artifactId}/${input.item.revisionId}`);
    const item = stored.data;
    if (stored.tenantId !== input.tenantId || item.tenantId !== input.tenantId)
      throw new Error("referenced item artifact belongs to another tenant");
    const outcome = this.deps.resolver.resolve(item);
    if (outcome.status === "not-video") return { status: "skipped", reason: outcome.reason };
    const detail: VideoResolution = {
      itemId: item.itemId, courseKey: item.courseKey, status: outcome.status,
      contentId: outcome.status === "resolved" ? outcome.contentId : outcome.status === "unresolved" ? outcome.contentId : null,
      tenantPath: outcome.status === "resolved" ? outcome.tenantPath : null,
      sourceUrl: outcome.status === "resolved" ? outcome.sourceUrl : null,
      candidates: outcome.status === "unresolved" ? [] : outcome.candidates,
      evidence: outcome.evidence,
      reason: outcome.status === "resolved" ? null : outcome.reason,
    };
    const ref = await this.publish(input, item, detail);
    return { status: detail.status, resolution: ref, detail };
  }

  // Same publication rules as the timetable store (F2-R7): revisionId is the
  // content hash, so re-resolving an unchanged item is a no-op returning the
  // committed ref, and a changed outcome advances the head on the same chain.
  private async publish(input: ResolveVideoInput, item: RawItem, detail: VideoResolution): Promise<ArtifactRef> {
    const contentHash = await hashValue(detail);
    const artifactId = resolutionArtifactId(item);
    const ref: ArtifactRef = { tenantId: input.tenantId, artifactId, revisionId: contentHash };
    const head = await this.deps.vault.readHeadEntry(input.tenantId, artifactId);
    if (head?.artifact.revisionId === contentHash) return ref;
    const itemRef = artifactRef(input.item);
    const evidenceRef: EvidenceRef = { ...itemRef, anchor: { kind: "body" } };
    const artifact: Artifact<VideoResolution> = { schemaVersion: "1", ...ref, kind: "VideoResolution",
      courseKey: item.courseKey, ...(item.weekKey ? { weekKey: item.weekKey } : {}),
      observedAt: this.deps.now(), contentHash,
      provenance: { state: "derived", method: "commons video resolution (F3-R2)" },
      state: detail.status === "resolved" ? "complete" : "partial",
      producer: { pluginId: "media-resolve", version: "0.1.0", runId: input.runId, release: this.deps.release },
      inputRefs: [itemRef], evidenceRefs: [evidenceRef], data: detail };
    try { await this.deps.vault.putArtifact(artifact); }
    catch { /* the revision is already stored (an earlier attempt stopped after the write); commitHead decides */ }
    for (let attempt = 0; attempt < 3; attempt++) {
      const current = await this.deps.vault.readHeadEntry(input.tenantId, artifactId);
      if (current?.artifact.revisionId === contentHash) return ref;
      const result = await this.deps.vault.commitHead(ref, current?.artifact.revisionId ?? null);
      if (result.status !== "conflict") return result.ref;
    }
    throw new Error(`video resolution publish conflict: ${artifactId}`);
  }
}

const fields = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;
const text = (value: unknown): value is string => typeof value === "string" && value.length > 0;
const hasShape = (value: unknown, keys: ReadonlySet<string>): Record<string, unknown> | null => {
  const input = fields(value);
  return input && Object.keys(input).every(key => keys.has(key)) ? input : null;
};
// Exact shape only, like every registration: an unknown key is a refusal, not
// something to ignore. The item ref must belong to the input's own tenant —
// a ref naming another tenant is a shape failure here, before any read.
export function isResolveVideoInput(value: unknown): value is ResolveVideoInput {
  const input = hasShape(value, new Set(["tenantId", "userId", "runId", "item"]));
  if (!input || !text(input.tenantId) || !text(input.userId) || !text(input.runId)) return false;
  const item = hasShape(input.item, new Set(["tenantId", "artifactId", "revisionId"]));
  return !!item && text(item.artifactId) && text(item.revisionId) && item.tenantId === input.tenantId;
}

const manifest: PluginManifest = {
  id: "media-resolve", version: "0.1.0", contractVersion: "1",
  inputs: ["RawItem"], outputs: ["VideoResolution"],
  capabilities: ["read-source", "write-internal"],
  stages: { resolve: { kind: "code" } },
};
export function resolveVideoAction(store: VideoResolutionStore): ActionRegistration<ResolveVideoInput, ResolveVideoOutput> {
  return { id: "media-resolve.resolve", manifest, capabilities: manifest.capabilities,
    validateInput: isResolveVideoInput, inputTenant: input => input.tenantId, inputUser: input => input.userId,
    execute: input => store.resolve(input) };
}
