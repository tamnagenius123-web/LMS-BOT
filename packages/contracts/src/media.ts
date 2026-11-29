import type { Artifact, ArtifactRef } from "./artifacts.js";
import type { RawItem } from "./collection.js";

// Video source resolution (F3, unit U35): a captured viewer item goes in, a
// stored VideoResolution comes out. A resolution is a claim about where the
// lecture's playable source lives, so every candidate carries the evidence it
// was derived from — the exact URL text observed in the item body. Nothing is
// resolved by guessing a URL pattern the sources do not document: the only
// route the originals state (F3-R2, ORIGINALS_FIELDS §3) is the Commons one —
// content_id from the `commons.ssu.ac.kr/em/<content_id>` embed, tenant path
// confirmed from a Commons thumbnail/URL for the same content, and the
// documented Commons CDN MP4 pattern. The old-LMS fixed path is not a
// universal Canvas rule and is never applied here.

// One observed URL in the item body, classified by the role it played.
export interface ResolutionEvidence {
  kind: "commons-embed" | "commons-thumbnail" | "direct-media-url";
  matched: string; // the exact URL text observed in the body
}

// A fully determined playable source: content and tenant path both observed,
// so the URL is either the documented pattern applied to observed parts or a
// documented-pattern URL observed verbatim.
export interface VideoSourceCandidate {
  contentId: string; tenantPath: string; url: string;
  evidence: readonly ResolutionEvidence[];
}

// The stored resolution record. `resolved` is the only status with a
// sourceUrl; `unresolved` names why no source could be backed (evidence may
// still be present — a partial observation is recorded, not discarded);
// `conflict` names the competing candidates instead of picking one.
export interface VideoResolution {
  itemId: string; courseKey: string;
  status: "resolved" | "unresolved" | "conflict";
  contentId: string | null; tenantPath: string | null; sourceUrl: string | null;
  candidates: readonly VideoSourceCandidate[];
  evidence: readonly ResolutionEvidence[];
  reason: string | null;
}

// What a resolver concludes from one item, before storage. `not-video` is a
// conclusion too: the pass states the skip instead of silently passing over.
export type ResolverOutcome =
  | { status: "resolved"; contentId: string; tenantPath: string; sourceUrl: string;
      candidates: readonly VideoSourceCandidate[]; evidence: readonly ResolutionEvidence[] }
  | { status: "unresolved"; reason: string; contentId: string | null;
      evidence: readonly ResolutionEvidence[] }
  | { status: "conflict"; reason: string; candidates: readonly VideoSourceCandidate[];
      evidence: readonly ResolutionEvidence[] }
  | { status: "not-video"; reason: string };

// The resolution rule is a port: the measured Commons rule is the default
// implementation, and a future observed route (EverLec, attachment launches)
// plugs in behind the same shape instead of growing this unit.
export interface VideoResolverPort { resolve(item: RawItem): ResolverOutcome }

// The stored item the resolution reads. The request names a revision; the
// bytes come from storage, never from request payloads.
export interface ItemSourcePort { readItem(ref: ArtifactRef): Promise<Artifact<RawItem> | null> }

export interface ResolveVideoInput {
  tenantId: string; userId: string; runId: string; item: ArtifactRef;
}
export type ResolveVideoOutput =
  | { status: "resolved" | "unresolved" | "conflict"; resolution: ArtifactRef; detail: VideoResolution }
  | { status: "skipped"; reason: string };
