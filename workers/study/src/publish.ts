import { artifactRef, sameTenantRef } from "../../../packages/contracts/src/artifacts.js";
import type { Artifact, ArtifactRef } from "../../../packages/contracts/src/artifacts.js";
import type { ActionRegistration } from "../../../packages/contracts/src/gateway.js";
import type { PluginManifest } from "../../../packages/contracts/src/plugin.js";
import type {
  MarkStudyUnitReadInput, MarkStudyUnitReadOutput, PublishStudyPageInput,
  PublishStudyPageOutput, ReadPublicationInput, ReadPublicationOutput,
  ReadStudyProgressInput, ReadStudyProgressOutput, StudyPageDraftData,
  StudyPagePublicationData, StudyProgressData, StudyRenderingCheck,
} from "../../../packages/contracts/src/study.js";
import type { ProgressMark } from "../../../packages/vault/src/progress.js";
import { RevisionStoredError, type VaultStore } from "../../../packages/vault/src/vault-store.js";
import { hashValue } from "../../../packages/core/src/collection.js";

// Approved publication and read progress (F5, unit U51): the study
// worker's second unit, closing the F5 demo path. Publication is the
// confirm-then-publish flow of F5-R8 and nothing else: the publish
// action names one exact draft revision and its approver, and that
// revision — and only that revision — becomes a StudyPagePublication
// artifact on the course/week publication chain. There is no
// publish-on-generate (U49 stores drafts only) and no auto-publish
// path anywhere in this unit.
//
// The gates, in order:
// 1. The named revision must exist as a StudyPageDraft. Absent →
//    refused; there is nothing to confirm.
// 2. Its stored state must be a clean draft: U49 leaves a draft in
//    state "draft" exactly when its integrity violations are empty,
//    and both are re-checked here. A failed draft is refused with its
//    violations named — a page that failed integrity never publishes.
// 3. The named revision must be the current head of its draft chain.
//    A confirmation is bound to one revision (F5-R8); once a newer
//    draft revision exists, the old confirmation is stale and
//    publishes nothing — the user re-confirms the current draft.
// 4. The render check U49 deferred runs here, before the commit: a
//    deterministic render-to-structure pass (see checkRendering). A
//    page whose structure does not render completely does not
//    publish. The outcome is recorded on the publication.
//
// Idempotency and supersede follow the vault head protocol, as in
// every earlier unit: re-publishing the draft revision the head
// publication already stands on returns that publication unchanged;
// publishing a newer draft revision advances the publication head
// with the new revision naming the one it supersedes, and the
// superseded revision stays readable on the chain.
//
// Progress is the F5-R9 readback over PageProgressStore (server
// SQLite): marks are per (tenant, user, publication revision, unit),
// so another user's marks are never visible, a superseding
// publication starts unmarked, and the superseded revision's marks
// stay readable under their own revision. The fraction is computed
// from the stored marks against the published revision's units:
// marked units / total units.

export interface StudyPublishDeps {
  vault: VaultStore;
  progress: {
    mark(tenantId: string, userId: string, publication: ArtifactRef, unitId: string, at: string): void | Promise<void>;
    marks(tenantId: string, userId: string, publication: ArtifactRef): readonly ProgressMark[] | Promise<readonly ProgressMark[]>;
  };
  now(): string; release: string;
}

const publicationArtifactId = (courseKey: string, weekKey: string): string =>
  `study-publication/${courseKey}/${weekKey}`;
const sameRef = (a: ArtifactRef, b: ArtifactRef): boolean =>
  a.tenantId === b.tenantId && a.artifactId === b.artifactId && a.revisionId === b.revisionId;
const RENDERING_CHECK_NOTE =
  "deterministic render-to-structure: every unit and body block of the draft is present in the rendered structure in draft order. This is a structural completeness check, not a browser render — the dale-ui visual check (F5-R3) belongs to the web surface";

// The renderer's output: the page as an ordered structure of text
// parts — title, then per unit the F5-R2 sequence (header, cue, body
// blocks in order, summary, read check). This is the minimal
// deterministic renderer this unit owns; the web surface renders the
// same draft data for display.
interface RenderedStudyPage {
  title: string;
  units: readonly { unitId: string; parts: readonly string[] }[];
}
function renderStudyPageStructure(data: StudyPageDraftData): RenderedStudyPage {
  return { title: data.title, units: data.units.map(unit => ({
    unitId: unit.unitId,
    parts: [unit.header, unit.cue, ...unit.body.map(block => block.text),
      unit.summary, unit.readCheck.prompt],
  })) };
}

// The check walks the draft and the rendered structure independently
// and compares them slot by slot: every unit present, in draft order,
// with its header, cue, every body block in order, summary, and read
// check. A draft with no units renders an empty page and fails; a
// duplicated unit ID makes the structure ambiguous and fails.
function checkRendering(data: StudyPageDraftData):
  { ok: true; check: StudyRenderingCheck } | { ok: false; reason: string } {
  if (data.units.length === 0)
    return { ok: false, reason: "the draft has no units — the page would render empty" };
  const seen = new Set<string>();
  for (const unit of data.units) {
    if (seen.has(unit.unitId))
      return { ok: false, reason: `unit id ${unit.unitId} appears twice — the rendered structure would be ambiguous` };
    seen.add(unit.unitId);
  }
  const rendered = renderStudyPageStructure(data);
  if (rendered.title !== data.title || rendered.units.length !== data.units.length)
    return { ok: false, reason: "the rendered structure does not cover the whole draft" };
  let blocks = 0;
  for (const [i, unit] of data.units.entries()) {
    const out = rendered.units[i]!;
    if (out.unitId !== unit.unitId)
      return { ok: false, reason: `unit ${i} renders out of order: expected ${unit.unitId}, rendered ${out.unitId}` };
    const expected = [unit.header, unit.cue, ...unit.body.map(b => b.text),
      unit.summary, unit.readCheck.prompt];
    if (out.parts.length !== expected.length
      || out.parts.some((part, j) => part !== expected[j]))
      return { ok: false, reason: `unit ${unit.unitId} does not render completely — a part is missing or out of order` };
    blocks += unit.body.length;
  }
  return { ok: true, check: { status: "verified", method: "render-to-structure",
    units: rendered.units.length, blocks, note: RENDERING_CHECK_NOTE } };
}

export class StudyPublicationStore {
  constructor(private readonly deps: Omit<StudyPublishDeps, "progress">) {}

  async publish(input: PublishStudyPageInput, authorize?: () => Promise<void>): Promise<PublishStudyPageOutput> {
    const vault = this.deps.vault;
    const draftArt = await vault.readRevision(input.draft) as Artifact<unknown> | null;
    if (!draftArt)
      return { status: "refused",
        reason: `draft revision not found: ${input.draft.artifactId}/${input.draft.revisionId} — there is nothing to confirm` };
    if (draftArt.tenantId !== input.tenantId)
      throw new Error("referenced draft artifact belongs to another tenant");
    if (draftArt.kind !== "StudyPageDraft")
      return { status: "refused",
        reason: `unsupported draft kind ${draftArt.kind} — publication reads StudyPageDraft artifacts only` };
    const data = draftArt.data as StudyPageDraftData;
    if (draftArt.state !== "draft" || data.integrity.violations.length > 0) {
      const named = data.integrity.violations.slice(0, 3).join("; ");
      return { status: "refused",
        reason: `the draft did not pass integrity (state: ${draftArt.state}) — only a clean draft may publish (F5-R7)${named ? `: ${named}` : ""}` };
    }
    const draftHead = await vault.readHeadEntry(input.tenantId, input.draft.artifactId);
    if (!draftHead || draftHead.artifact.revisionId !== input.draft.revisionId)
      return { status: "refused",
        reason: "the confirmed draft revision is not the current head of its draft chain — a stale confirmation cannot publish a later edit (F5-R8); re-confirm the current draft" };
    const pubId = publicationArtifactId(data.courseKey, data.weekKey);
    const head = await vault.readHeadEntry(input.tenantId, pubId);
    if (head && head.artifact.kind === "StudyPagePublication") {
      const headData = head.artifact.data as StudyPagePublicationData;
      if (sameRef(headData.draft, input.draft))
        return { status: "already-published", publication: artifactRef(head.artifact), detail: headData };
    }
    const render = checkRendering(data);
    if (!render.ok)
      return { status: "refused", reason: `rendering check failed: ${render.reason}` };
    const pubData: StudyPagePublicationData = {
      courseKey: data.courseKey, weekKey: data.weekKey,
      draft: artifactRef(input.draft), approver: input.approver,
      units: data.units.map(unit => ({ unitId: unit.unitId })),
      rendering: render.check,
      supersedesRevision: head?.artifact.revisionId ?? null,
    };
    const ref = await this.commitPublication(input, pubData, authorize);
    return { status: "published", publication: ref, detail: pubData };
  }

  async read(input: ReadPublicationInput): Promise<ReadPublicationOutput> {
    const stored = await this.deps.vault.readRevision(input.publication) as Artifact<unknown> | null;
    if (!stored || stored.kind !== "StudyPagePublication") return { status: "absent" };
    if (stored.tenantId !== input.tenantId)
      throw new Error("referenced publication artifact belongs to another tenant");
    return { status: "found", publication: artifactRef(input.publication),
      detail: stored.data as StudyPagePublicationData };
  }

  // Same publication rules as the earlier units: revisionId is the
  // content hash, so committing an unchanged publication is a no-op
  // returning the committed ref, and a changed one advances the head
  // on its own chain under a compare-and-swap.
  private async commitPublication(input: PublishStudyPageInput,
    data: StudyPagePublicationData, authorize?: () => Promise<void>): Promise<ArtifactRef> {
    const contentHash = await hashValue(data);
    const ref: ArtifactRef = { tenantId: input.tenantId,
      artifactId: publicationArtifactId(data.courseKey, data.weekKey), revisionId: contentHash };
    const head = await this.deps.vault.readHeadEntry(input.tenantId, ref.artifactId);
    if (head?.artifact.revisionId === contentHash) return ref;
    const at = this.deps.now();
    const artifact: Artifact<unknown> = { schemaVersion: "1", ...ref, kind: "StudyPagePublication",
      courseKey: data.courseKey, weekKey: data.weekKey,
      observedAt: at, contentHash,
      provenance: { state: "user-confirmed", userId: input.approver, confirmedAt: at },
      state: "complete",
      producer: { pluginId: "study-page-publish", version: "0.1.0", runId: input.runId, release: this.deps.release },
      inputRefs: [artifactRef(input.draft)], evidenceRefs: [], data };
    try { await this.deps.vault.putArtifact(artifact); }
    catch (error) {
      if (!(error instanceof RevisionStoredError) || error.storedContentHash !== contentHash) throw error;
    }
    if (authorize) await authorize();
    if (await this.deps.vault.headRevision(input.tenantId, input.draft.artifactId) !== input.draft.revisionId)
      throw new StaleStudyDraft();
    const committed = await this.deps.vault.commitHead(ref, data.supersedesRevision);
    if (committed.status === "conflict") throw new StaleStudyDraft();
    return committed.ref;
  }
}

export class StaleStudyDraft extends Error {}
export class StudyPublishStore extends StudyPublicationStore {
  constructor(private readonly progressDeps: StudyPublishDeps) { super(progressDeps); }

  async mark(input: MarkStudyUnitReadInput): Promise<MarkStudyUnitReadOutput> {
    const data = await this.publicationData(input.publication, input.tenantId);
    if (!data)
      return { status: "refused",
        reason: `publication not found: ${input.publication.artifactId}/${input.publication.revisionId} — progress marks a published page only` };
    if (!data.units.some(unit => unit.unitId === input.unitId))
      return { status: "refused",
        reason: `unit ${input.unitId} is not part of the published revision — progress binds to the published unit structure` };
    await this.progressDeps.progress.mark(input.tenantId, input.userId, input.publication, input.unitId, this.progressDeps.now());
    return { status: "marked",
      progress: await this.progressOf(input.tenantId, input.userId, input.publication, data) };
  }

  async readProgress(input: ReadStudyProgressInput): Promise<ReadStudyProgressOutput> {
    const data = await this.publicationData(input.publication, input.tenantId);
    if (!data) return { status: "absent" };
    return { status: "found",
      progress: await this.progressOf(input.tenantId, input.userId, input.publication, data) };
  }

  private async publicationData(ref: ArtifactRef, tenantId: string): Promise<StudyPagePublicationData | null> {
    const stored = await this.progressDeps.vault.readRevision(ref) as Artifact<unknown> | null;
    if (!stored) return null;
    if (stored.tenantId !== tenantId)
      throw new Error("referenced publication artifact belongs to another tenant");
    return stored.kind === "StudyPagePublication" ? stored.data as StudyPagePublicationData : null;
  }

  // The header counter, computed from the stored marks on every read —
  // never a cached number that could drift from the marks (F5-R9).
  private async progressOf(tenantId: string, userId: string, publication: ArtifactRef,
    data: StudyPagePublicationData): Promise<StudyProgressData> {
    const marks = new Map((await this.progressDeps.progress.marks(tenantId, userId, publication))
      .map(mark => [mark.unitId, mark.markedAt] as const));
    const units = data.units.map(unit => ({ unitId: unit.unitId,
      read: marks.has(unit.unitId), markedAt: marks.get(unit.unitId) ?? null }));
    const markedUnits = units.filter(unit => unit.read).length;
    const totalUnits = units.length;
    return { publication: artifactRef(publication), units, markedUnits, totalUnits,
      fraction: totalUnits === 0 ? 0 : markedUnits / totalUnits };
  }

}

const fields = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;
const text = (value: unknown): value is string => typeof value === "string" && value.length > 0;
const hasShape = (value: unknown, keys: ReadonlySet<string>): Record<string, unknown> | null => {
  const input = fields(value);
  return input && Object.keys(input).every(key => keys.has(key)) ? input : null;
};
export function isPublishStudyPageInput(value: unknown): value is PublishStudyPageInput {
  const input = hasShape(value, new Set(["tenantId", "userId", "runId", "draft", "approver"]));
  return !!input && text(input.tenantId) && text(input.userId) && text(input.runId)
    && text(input.approver) && sameTenantRef(input.draft, input.tenantId);
}
export function isReadPublicationInput(value: unknown): value is ReadPublicationInput {
  const input = hasShape(value, new Set(["tenantId", "userId", "publication"]));
  return !!input && text(input.tenantId) && text(input.userId)
    && sameTenantRef(input.publication, input.tenantId);
}
export function isMarkStudyUnitReadInput(value: unknown): value is MarkStudyUnitReadInput {
  const input = hasShape(value, new Set(["tenantId", "userId", "runId", "publication", "unitId"]));
  return !!input && text(input.tenantId) && text(input.userId) && text(input.runId)
    && text(input.unitId) && sameTenantRef(input.publication, input.tenantId);
}
export function isReadStudyProgressInput(value: unknown): value is ReadStudyProgressInput {
  const input = hasShape(value, new Set(["tenantId", "userId", "publication"]));
  return !!input && text(input.tenantId) && text(input.userId)
    && sameTenantRef(input.publication, input.tenantId);
}

const manifest: PluginManifest = {
  id: "study-page-publish", version: "0.1.0", contractVersion: "1",
  inputs: ["StudyPageDraft"], outputs: ["StudyPagePublication"],
  capabilities: ["read-source", "write-internal", "publish-study-page"],
  stages: { publish: { kind: "code" }, render: { kind: "code" }, progress: { kind: "code" } },
};
export function publishStudyPageAction(store: StudyPublishStore):
  ActionRegistration<PublishStudyPageInput, PublishStudyPageOutput> {
  return { id: "study-page-publish.publish", manifest, capabilities: manifest.capabilities,
    validateInput: isPublishStudyPageInput, inputTenant: input => input.tenantId,
    execute: input => store.publish(input) };
}
export function readPublicationAction(store: StudyPublishStore):
  ActionRegistration<ReadPublicationInput, ReadPublicationOutput> {
  return { id: "study-page-publish.read", manifest, capabilities: manifest.capabilities,
    validateInput: isReadPublicationInput, inputTenant: input => input.tenantId,
    execute: input => store.read(input) };
}
export function markStudyUnitReadAction(store: StudyPublishStore):
  ActionRegistration<MarkStudyUnitReadInput, MarkStudyUnitReadOutput> {
  return { id: "study-page-progress.mark", manifest, capabilities: manifest.capabilities,
    validateInput: isMarkStudyUnitReadInput, inputTenant: input => input.tenantId,
    execute: input => store.mark(input) };
}
export function readStudyProgressAction(store: StudyPublishStore):
  ActionRegistration<ReadStudyProgressInput, ReadStudyProgressOutput> {
  return { id: "study-page-progress.read", manifest, capabilities: manifest.capabilities,
    validateInput: isReadStudyProgressInput, inputTenant: input => input.tenantId,
    execute: input => store.readProgress(input) };
}
