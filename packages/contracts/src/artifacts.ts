export interface ArtifactRef { tenantId: string; artifactId: string; revisionId: string }
export interface EvidenceRef extends ArtifactRef {
  anchor: { kind: "body" } | { kind: "time"; startSeconds: number; endSeconds: number }
    | { kind: "page"; page: number } | { kind: "span"; start: number; end: number };
}
export type Provenance =
  | { state: "original"; sourceLocator: string }
  | { state: "derived"; method: string }
  | { state: "user-confirmed"; userId: string; confirmedAt: string };
export interface Artifact<T> extends ArtifactRef {
  schemaVersion: "1"; kind: string; courseKey?: string; weekKey?: string;
  observedAt: string; sourceOccurredAt?: string; contentHash: string; provenance: Provenance;
  state: "draft" | "complete" | "partial" | "failed";
  producer: { pluginId: string; version: string; runId: string; release: string };
  inputRefs: readonly ArtifactRef[]; evidenceRefs: readonly EvidenceRef[]; data: T;
}
export interface EvidencePack {
  tenantId: string; courseKey: string; weekKey: string;
  members: readonly Artifact<unknown>[];
  claims: readonly { text: string; provenance: Provenance; evidenceRefs: readonly EvidenceRef[] }[];
}
export const refKey = (r: ArtifactRef): string => JSON.stringify([r.tenantId, r.artifactId, r.revisionId]);
export const artifactRef = (a: ArtifactRef): ArtifactRef =>
  ({ tenantId: a.tenantId, artifactId: a.artifactId, revisionId: a.revisionId });

const REF_KEYS = new Set(["tenantId", "artifactId", "revisionId"]);

export function sameTenantRef(value: unknown, tenantId: unknown): value is ArtifactRef {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const ref = value as Record<string, unknown>;
  if (!Object.keys(ref).every(key => REF_KEYS.has(key))) return false;
  return typeof ref.artifactId === "string" && ref.artifactId.length > 0
    && typeof ref.revisionId === "string" && ref.revisionId.length > 0
    && ref.tenantId === tenantId;
}
export function assertEvidencePack(pack: EvidencePack): void {
  const members = new Map(pack.members.map(a => [refKey(a), a]));
  if (members.size !== pack.members.length) throw new Error("duplicate pack revision");
  const anchor = (r: EvidenceRef): void => {
    const a = r.anchor;
    if ((a.kind === "time" && (!Number.isFinite(a.startSeconds) || !Number.isFinite(a.endSeconds)
      || a.startSeconds < 0 || a.endSeconds <= a.startSeconds))
      || (a.kind === "page" && (!Number.isSafeInteger(a.page) || a.page < 1))
      || (a.kind === "span" && (!Number.isSafeInteger(a.start) || !Number.isSafeInteger(a.end) || a.start < 0 || a.end <= a.start)))
      throw new Error("invalid evidence anchor");
  };
  for (const a of pack.members) {
    if (a.tenantId !== pack.tenantId || a.courseKey !== pack.courseKey || a.weekKey !== pack.weekKey)
      throw new Error("evidence scope mismatch");
  }
  const trace = (ref: ArtifactRef, visiting = new Set<string>()): void => {
    const key = refKey(ref), a = members.get(key);
    if (!a || visiting.has(key)) throw new Error("missing or cyclic evidence");
    if (a.provenance.state === "original") {
      if (!a.provenance.sourceLocator || a.inputRefs.length) throw new Error("original needs an untransformed source");
      return;
    }
    if (!a.inputRefs.length) throw new Error("derived evidence has no original inputs");
    for (const input of a.inputRefs) trace(input, new Set([...visiting, key]));
    for (const evidence of a.evidenceRefs) { anchor(evidence); trace(evidence, new Set([...visiting, key])); }
  };
  for (const claim of pack.claims) {
    if (!claim.evidenceRefs.length) throw new Error("unsourced claim");
    for (const ref of claim.evidenceRefs) { anchor(ref); trace(ref); }
  }
}
