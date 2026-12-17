import { artifactRef, sameTenantRef, assertEvidencePack, refKey } from "../../../packages/contracts/src/artifacts.js";
import { HIGHLIGHTER_COVERAGE_MAX, placeMarkers } from "../../../packages/contracts/src/study-markers.js";
import type { Artifact, ArtifactRef, EvidenceRef } from "../../../packages/contracts/src/artifacts.js";
import type { ActionRegistration } from "../../../packages/contracts/src/gateway.js";
import { ModelFault, ROUTES } from "../../../packages/contracts/src/model.js";
import type { ModelPort, ModelResult, TaskKind } from "../../../packages/contracts/src/model.js";
import type { PluginManifest } from "../../../packages/contracts/src/plugin.js";
import type { TranscriptData } from "../../../packages/contracts/src/speech.js";
import type {
  BuildStudyPageInput, BuildStudyPageOutput, ProfessorListData, StudyBodyBlock,
  StudyGenerationRecord, StudyIntegrity, StudyMarker, StudyMarkerKind,
  StudyPageDraftData, StudyUnit,
} from "../../../packages/contracts/src/study.js";
import { hashValue } from "../../../packages/core/src/collection.js";
import { htmlText, isHtmlBody } from "../../../packages/core/src/html-text.js";
import { publishRevision } from "../../../packages/vault/src/publish-revision.js";
import type { VaultStore } from "../../../packages/vault/src/vault-store.js";
import { groundStudyUnits } from "./page-grounding.js";

// Study-page draft generation (F5, unit U49): the study worker's first
// unit. The flow is the F5 plan's: a scoped evidence pack is read at its
// exact revisions, an outline call (high) partitions the content members
// into units, bounded unit writers (medium) draft each unit, a final
// call (high) names and introduces the page — and then deterministic
// code, not the model, decides whether the result is a draft or a
// failure. All model calls go through the injected ModelPort, which in
// production composition is the B02.6 broker adapter over the shared
// paid counter (F5-R12/F3-R15): this unit adds no second meter and no
// provider adapter of its own.
//
// Resume only after validating the exact evidence pack. Historical drafts
// without a template revision are rebuilt on their next request.

export interface StudyPageBuildDeps {
  verifyCollection?: (input: BuildStudyPageInput) => Promise<boolean>;
  vault: VaultStore;
  model: ModelPort; // production: the B02.6 broker adapter (metered, routed)
  now(): string; release: string; modelProfileRevision?: string;
}

const draftArtifactId = (input: BuildStudyPageInput): string =>
  `study-page/${input.courseKey}/${input.weekKey}`;
const MARKER_KINDS: readonly StudyMarkerKind[] =
  ["core-sentence", "memorization", "evidence", "emphasis", "keyword", "exam-point"];
const BLOCK_KINDS: readonly StudyBodyBlock["kind"][] =
  ["quote", "professor-interpretation", "generated-interpretation", "body"];
// The unit-writer schema is the existing F5 house format (ORIGINALS_FIELDS §5).
const HOUSE_FORMAT = Object.freeze({
  revision: "study-page/F5-v1",
  // U78: appended only when the unit has a transcript source; a unit without one is sent the instructions above unchanged.
  transcriptInstructions: " A transcript source lists its segments with their times: a professor-interpretation block quoting a transcript cites the one segment that contains the words, as {\"kind\":\"time\",\"startSeconds\":<segment start>,\"endSeconds\":<segment end>}.",
  unitInstructions: "You are a bounded unit writer for a study page. Write one unit from the supplied sources only. Return only JSON: {\"cue\":\"...\",\"blocks\":[{\"kind\":\"quote|professor-interpretation|generated-interpretation|body\",\"text\":\"...\",\"locator\":\"...\",\"evidence\":{\"artifactId\":\"...\",\"revisionId\":\"...\",\"anchor\":{\"kind\":\"body\"}}}],\"summary\":\"...\",\"readCheck\":\"...\",\"selfTest\":[{\"question\":\"...\",\"answer\":\"...\",\"evidence\":{...}}],\"checkpoints\":[{\"text\":\"...\",\"evidence\":{...}}],\"markers\":[{\"kind\":\"core-sentence|memorization|evidence|emphasis|keyword|exam-point\",\"text\":\"...\",\"evidence\":{...}}]}. Quote and professor-interpretation blocks copy the source text verbatim. Every evidence ref names one of this unit's sources at its exact revision. core-sentence and emphasis markers are allowed only from the supplied professor list; when it is null, emit none.",
});
const RENDERING_NOTE =
  "desktop/mobile rendering is checked on the web surface (U51); this draft records it as a limitation, not a verification (F5-R7)";

// The readable source text of a pack member, for verbatim comparison.
// Kinds outside the collected/transcribed chain have no readable text
// here: they can be cited as evidence, but a quotation against them
// cannot be verified and therefore cannot pass.
function sourceText(member: Artifact<unknown>): string | null {
  const data = member.data as { body?: unknown; text?: unknown } | null;
  if (!data || typeof data !== "object") return null;
  if (member.kind === "RawItem") return typeof data.body === "string" ? data.body : null;
  if (member.kind === "Transcript") return typeof data.text === "string" ? data.text : null;
  return null;
}
function sourceLocator(member: Artifact<unknown>): string {
  return member.provenance.state === "original" ? member.provenance.sourceLocator : member.artifactId;
}
// Projection is only for model input; stored-body span offsets and transcript times stay original.
function modelText(member: Artifact<unknown>): string {
  const text = sourceText(member) ?? "";
  return member.kind === "RawItem" ? htmlText(text).text : text;
}
function inputPolicy(content: readonly Artifact<unknown>[]): { inputPolicy?: string } {
  return content.some(m => (m.kind === "RawItem" && isHtmlBody(sourceText(m) ?? "")) || (sourceText(m)?.length ?? 0) > 400)
    ? { inputPolicy: "readable-excerpt/v1" } : {};
}
function unitSource(m: Artifact<unknown>) {
  return { artifactId: m.artifactId, revisionId: m.revisionId, locator: sourceLocator(m), text: modelText(m),
    ...(m.kind === "Transcript" ? { segments: ((m.data as TranscriptData).segments ?? [])
      .map(({ startSeconds, endSeconds, text }) => ({ startSeconds, endSeconds, text })) } : {}) };
}
class StudyInputTooLarge extends Error {}
function stageInput(task: TaskKind, instructions: string, payload: unknown): string {
  const serialized = JSON.stringify(payload);
  // Same UTF-8 input + instructions ceiling as both production model adapters, before admission.
  const bytes = new TextEncoder().encode(serialized + instructions).byteLength;
  if (bytes > 96_000) throw new StudyInputTooLarge(`${task} input exceeds 96000 bytes (${bytes}); this stage was not dispatched`);
  return serialized;
}
// Verbatim means the source says exactly this: a span anchor must slice
// to the text, a time anchor must sit inside one transcript segment
// containing it, a body anchor must contain it. A page anchor has no
// readable text in this chain, so it never verifies a quotation.
function verifiesVerbatim(member: Artifact<unknown>, anchor: EvidenceRef["anchor"], text: string): boolean {
  const source = sourceText(member);
  if (source === null || text.length === 0) return false;
  if (anchor.kind === "span") return source.slice(anchor.start, anchor.end) === text;
  if (anchor.kind === "time") {
    if (member.kind !== "Transcript") return source.includes(text);
    const segments = (member.data as TranscriptData).segments ?? [];
    return segments.some(segment => segment.startSeconds <= anchor.startSeconds
      && anchor.endSeconds <= segment.endSeconds && segment.text.includes(text));
  }
  if (anchor.kind === "body") return modelText(member).includes(text);
  return false;
}

interface UnitPlan {
  unitId: string; header: string; memberIds: readonly string[];
  expectedSelfTest: number; expectedCheckpoints: number;
}
interface RawUnit {
  cue: string; summary: string; readCheck: string;
  blocks: readonly { kind: StudyBodyBlock["kind"]; text: string; locator: string; evidence: EvidenceRef }[];
  selfTest: readonly { question: string; answer: string; evidence: EvidenceRef }[];
  checkpoints: readonly { text: string; evidence: EvidenceRef }[];
  markers: readonly { kind: StudyMarkerKind; text: string; evidence: EvidenceRef }[];
}

export class StudyPageBuildStore {
  constructor(private readonly deps: StudyPageBuildDeps) {}

  async build(input: BuildStudyPageInput): Promise<BuildStudyPageOutput> {
    if (input.collectionSnapshot && !await this.deps.verifyCollection?.(input))
      return { status: "refused", reason: "collection evidence no longer current" };
    if (input.members.length === 0)
      return { status: "refused", reason: "evidence pack is empty — no evidence, no draft (F5-R1)" };
    const members: Artifact<unknown>[] = [];
    const missing: string[] = [];
    for (const ref of input.members) {
      const stored = await this.deps.vault.readRevision(ref);
      if (stored) members.push(stored); else missing.push(`${ref.artifactId}/${ref.revisionId}`);
    }
    if (missing.length > 0)
      return this.fail(input, [`evidence member not found: ${missing.join(", ")}`],
        { expected: input.members.length, actual: 0 });
    try {
      assertEvidencePack({ tenantId: input.tenantId, courseKey: input.courseKey,
        weekKey: input.weekKey, members: input.collectionSnapshot
          ? members.map(member => member.weekKey ? member : { ...member, weekKey: input.weekKey }) : members, claims: [] });
    } catch (error) {
      return this.fail(input,
        [`evidence pack scope invalid: ${error instanceof Error ? error.message : String(error)}`],
        { expected: members.length, actual: 0 });
    }
    const profileRevision = this.deps.modelProfileRevision?.trim();
    const buildCacheKey = await hashValue({
      tenant: input.tenantId, user: input.userId, course: input.courseKey, week: input.weekKey,
      sources: input.members.map(artifactRef), task: "study-page-builder.build", skill: manifest.version,
      release: this.deps.release, profile: profileRevision ? { revision: profileRevision } : { runId: input.runId },
      efforts: [ROUTES["study-outline"], ROUTES["study-unit"], ROUTES["study-final"]],
      template: HOUSE_FORMAT.revision, integrityPolicy: "F5-R1-R7/v1+RAG-06/v1",
      ...inputPolicy(members),
    });
    const head = await this.deps.vault.readHeadEntry(input.tenantId, draftArtifactId(input));
    if (head?.artifact.kind === "StudyPageDraft") {
      const detail = head.artifact.data as StudyPageDraftData;
      if (detail.houseFormatRevision === HOUSE_FORMAT.revision && detail.buildCacheKey === buildCacheKey) {
        return { status: head.artifact.state === "failed" ? "failed" : "draft",
          draft: artifactRef(head.artifact), detail };
      }
    }
    const listMember = members.find(m => m.kind === "ProfessorList");
    const professorList: ProfessorListData | null = listMember
      ? parseProfessorList(listMember.data) : null;
    const listViolations: string[] = listMember && !professorList
      ? ["ProfessorList member is malformed — its markers cannot be grounded, so the list counts as absent"] : [];
    const content = members.filter(m => m.kind !== "ProfessorList");
    const calls: StudyGenerationRecord["calls"][number][] = [];
    let generated: { title: string; overview: string; units: StudyUnit[]; expectedSelfTest: number; expectedCheckpoints: number; model: string };
    try {
      generated = await this.generate(input, buildCacheKey, content, professorList, calls);
    } catch (error) {
      if (error instanceof StudyInputTooLarge)
        return this.fail(input, [error.message], { expected: content.length, actual: 0 }, calls, buildCacheKey);
      if (error instanceof ModelFault && error.code === "budget_wait")
        return { status: "waiting_budget", reason: error.message };
      throw error;
    }
    // A content member counts as covered only when a unit the outline
    // assigned it to actually cites it — assignment alone is not use,
    // and an out-of-assignment citation is already a violation above.
    const cited = new Set<string>();
    for (const unit of generated.units) {
      const assigned = new Set(unit.sourceRefs.map(refKey));
      const all = [...unit.body.map(b => b.evidence), ...unit.selfTest.map(s => s.evidence),
        ...unit.checkpoints.map(c => c.evidence), ...unit.markers.map(m => m.evidence)];
      for (const e of all) if (assigned.has(refKey(e))) cited.add(refKey(e));
    }
    const violations = [...listViolations,
      ...checkIntegrity(content, professorList, generated.units,
        generated.expectedSelfTest, generated.expectedCheckpoints)];
    if (cited.size !== content.length)
      violations.push(`chunk count mismatch: expected ${content.length} cited content members, actual ${cited.size} (F5-R7)`);
    // RAG-06: source-check model-written body text; removed claims and lost coverage are recorded, not hidden.
    const grounded = groundStudyUnits(generated.units, content, sourceText);
    violations.push(...grounded.violations);
    const integrity: StudyIntegrity = {
      chunks: { expected: content.length, actual: cited.size },
      selfTest: { expected: generated.expectedSelfTest,
        actual: generated.units.reduce((n, u) => n + u.selfTest.length, 0) },
      checkpoints: { expected: generated.expectedCheckpoints,
        actual: generated.units.reduce((n, u) => n + u.checkpoints.length, 0) },
      violations,
      rendering: { status: "not-verified", note: RENDERING_NOTE }, grounding: grounded.grounding,
    };
    const generation: StudyGenerationRecord = { model: generated.model,
      calls, accountedUSD: calls.reduce((sum, c) => sum + c.accountedUSD, 0) };
    const data: StudyPageDraftData = { courseKey: input.courseKey, weekKey: input.weekKey,
      title: generated.title, overview: generated.overview, units: grounded.units,
      sourceMap: input.members.map(artifactRef), integrity, generation,
      houseFormatRevision: HOUSE_FORMAT.revision, buildCacheKey };
    const status = violations.length === 0 ? "draft" : "failed";
    const ref = await this.publish(input, data, status);
    return { status, draft: ref, detail: data };
  }

  // A pre-generation failure (missing or out-of-scope evidence) still
  // leaves its record as a failed draft on the chain — the plan's rule
  // is that the result stays failed/draft, never silently absent.
  private async fail(input: BuildStudyPageInput,
    violations: readonly string[], chunks: { expected: number; actual: number },
    calls: StudyGenerationRecord["calls"] = [], buildCacheKey?: string): Promise<BuildStudyPageOutput> {
    const data: StudyPageDraftData = { courseKey: input.courseKey, weekKey: input.weekKey,
      title: "", overview: "", units: [], sourceMap: input.members.map(artifactRef),
      integrity: { chunks, selfTest: { expected: 0, actual: 0 }, checkpoints: { expected: 0, actual: 0 },
        violations, rendering: { status: "not-verified", note: RENDERING_NOTE } },
      generation: { model: "", calls, accountedUSD: calls.reduce((sum, c) => sum + c.accountedUSD, 0) },
      ...(buildCacheKey ? { buildCacheKey, houseFormatRevision: HOUSE_FORMAT.revision } : {}) };
    const ref = await this.publish(input, data, "failed");
    return { status: "failed", draft: ref, detail: data };
  }

  private async generate(input: BuildStudyPageInput, buildCacheKey: string, content: readonly Artifact<unknown>[],
    professorList: ProfessorListData | null,
    calls: StudyGenerationRecord["calls"][number][]):
    Promise<{ title: string; overview: string; units: StudyUnit[]; expectedSelfTest: number; expectedCheckpoints: number; model: string }> {
    const byId = new Map(content.map(m => [m.artifactId, m]));
    // A member that cannot fit even on its own must not buy an unusable outline first.
    // Exact planned payloads (including headers and combined members) are checked again at dispatch.
    for (const member of content) stageInput("study-unit", HOUSE_FORMAT.unitInstructions
      + (member.kind === "Transcript" ? HOUSE_FORMAT.transcriptInstructions : ""),
      { professorList, sources: [unitSource(member)] });
    const { plans, model } = await this.outline(input, content, byId, calls);
    const units: StudyUnit[] = [];
    for (const plan of plans) {
      const sources = plan.memberIds.map(id => byId.get(id)!);
      const raw = (await this.saved(input, buildCacheKey, "study-unit", `unit/${plan.unitId}`, parseUnit,
        HOUSE_FORMAT.unitInstructions + (sources.some(m => m.kind === "Transcript") ? HOUSE_FORMAT.transcriptInstructions : ""),
        { stage: "unit", unitId: plan.unitId, header: plan.header,
          expectedSelfTest: plan.expectedSelfTest, expectedCheckpoints: plan.expectedCheckpoints,
          professorList,
          sources: sources.map(unitSource) },
        4096, calls)).parsed;
      units.push(assembleUnit(input.tenantId, plan, sources, parseUnit(raw)));
    }
    const fin = (await this.saved(input, buildCacheKey, "study-final", "final", parseFinal,
      "You are the final assembly stage of a study-page builder. Given the finished units' headers and summaries, name the page and write a one-paragraph overview. The overview is generated interpretation; do not quote or attribute anything to the professor. Return only JSON: {\"title\":\"...\",\"overview\":\"...\"}.",
      { stage: "final", courseKey: input.courseKey, weekKey: input.weekKey,
        units: units.map(u => ({ unitId: u.unitId, header: u.header, summary: u.summary })) },
      1024, calls)).parsed;
    const { title, overview } = parseFinal(fin);
    return { title, overview, units,
      expectedSelfTest: plans.reduce((n, p) => n + p.expectedSelfTest, 0),
      expectedCheckpoints: plans.reduce((n, p) => n + p.expectedCheckpoints, 0),
      model };
  }

  private async outline(input: BuildStudyPageInput, content: readonly Artifact<unknown>[],
    byId: ReadonlyMap<string, Artifact<unknown>>, calls: StudyGenerationRecord["calls"][number][]):
    Promise<{ plans: UnitPlan[]; model: string }> {
    const profileRevision = this.deps.modelProfileRevision?.trim();
    const cacheKey = await hashValue({
      tenant: input.tenantId, user: input.userId, course: input.courseKey, week: input.weekKey,
      sources: content.map(artifactRef), task: "study-outline", skill: manifest.version,
      release: this.deps.release, profile: profileRevision ? { revision: profileRevision } : { runId: input.runId },
      effort: ROUTES["study-outline"], template: HOUSE_FORMAT.revision, integrityPolicy: "F5-R1-R7/v1",
      ...inputPolicy(content),
    });
    const artifactId = `study-outline/${input.courseKey}/${input.weekKey}`;
    const head = await this.deps.vault.readHead(input.tenantId, artifactId);
    const cached = head?.kind === "StudyPageOutline" && head.state === "complete"
      && head.producer.pluginId === manifest.id ? record(head.data) : null;
    if (cached?.cacheKey === cacheKey && typeof cached.model === "string" && cached.model.length > 0) {
      try {
        const plans = parseOutline(cached.outline, byId);
        if (plans.reduce((n, plan) => n + plan.memberIds.length, 0) === content.length)
          return { plans, model: cached.model };
      } catch { /* A malformed cached mapping is rebuilt from the validated evidence pack. */ }
    }
    const excerpts = content.map(m => {
      const text = modelText(m);
      return { artifactId: m.artifactId, revisionId: m.revisionId, kind: m.kind,
        locator: sourceLocator(m), excerpt: text.slice(0, 400),
        ...(text.length > 400 ? { excerptTruncated: true, originalCharacters: text.length } : {}) };
    });
    const excerptLimits = excerpts.filter(m => m.excerptTruncated).map(m => ({
      member: artifactRef(byId.get(m.artifactId)!), originalCharacters: m.originalCharacters!, shownCharacters: 400 }));
    const generated = await this.call(input, cacheKey, "study-outline", "outline",
      "You are the outline stage of a study-page builder. Partition the supplied content members into study units in source order; assign every content member to exactly one unit. Return only JSON: {\"units\":[{\"unitId\":\"stable-slug\",\"header\":\"...\",\"memberArtifactIds\":[\"...\"],\"expectedSelfTest\":0,\"expectedCheckpoints\":0}]}. expectedSelfTest and expectedCheckpoints are the item counts each unit writer must produce.",
      { stage: "outline", courseKey: input.courseKey, weekKey: input.weekKey,
        members: excerpts },
      2048, calls);
    const plans = parseOutline(generated.parsed, byId);
    // Keep the original expected counts even if a later unit fails or waits for budget.
    if (plans.reduce((n, plan) => n + plan.memberIds.length, 0) === content.length)
      await publishRevision(this.deps.vault, { schemaVersion: "1", tenantId: input.tenantId,
        artifactId, kind: "StudyPageOutline", courseKey: input.courseKey, weekKey: input.weekKey,
        provenance: { state: "derived", method: "study outline and unit mapping from scoped content revisions (F5)" },
        state: "complete",
        producer: { pluginId: manifest.id, version: manifest.version, runId: input.runId, release: this.deps.release },
        inputRefs: content.map(artifactRef), evidenceRefs: [],
        data: { cacheKey, outline: generated.parsed, model: generated.model,
          ...(excerptLimits.length ? { excerptLimits } : {}) } }, this.deps.now,
      input.collectionSnapshot ? () => this.checkCollection(input) : undefined);
    return { plans, model: generated.model };
  }

  /** U121: a unit or final stage whose output this pack already paid for is read back, never paid again. Each stage's
   *  parsed output is saved as soon as it returns (before the next paid call), keyed like the outline: over the stage's
   *  exact payload (plan, sources at their revisions, professor list) and the build's stable fields. A cap refusal
   *  partway (waiting_budget) therefore resumes at the first unfinished stage. The saved call record joins `calls`, so
   *  the page's cost shows each stage once. An entry that does not match or does not parse is ignored and regenerated. */
  private async saved(input: BuildStudyPageInput, buildCacheKey: string, task: "study-unit" | "study-final", suffix: string,
    validate: (raw: unknown) => unknown, instructions: string, payload: unknown, maxOutputTokens: number,
    calls: StudyGenerationRecord["calls"][number][]): Promise<{ parsed: unknown; model: string }> {
    const profileRevision = this.deps.modelProfileRevision?.trim();
    const cacheKey = await hashValue({
      tenant: input.tenantId, user: input.userId, course: input.courseKey, week: input.weekKey, stage: suffix, task,
      payload, instructions, skill: manifest.version, release: this.deps.release,
      profile: profileRevision ? { revision: profileRevision } : { runId: input.runId },
      effort: ROUTES[task], template: HOUSE_FORMAT.revision, integrityPolicy: "F5-R1-R7/v1",
    });
    const artifactId = `study-stage/${input.courseKey}/${input.weekKey}/${suffix}`;
    const head = await this.deps.vault.readHead(input.tenantId, artifactId);
    const cached = head?.kind === "StudyPageStage" && head.state === "complete" && head.producer.pluginId === manifest.id
      ? record(head.data) : null;
    const savedCall = record(cached?.call);
    if (cached?.cacheKey === cacheKey && typeof cached.model === "string" && savedCall && savedCall.task === task) {
      try {
        validate(cached.parsed);
        calls.push(savedCall as StudyGenerationRecord["calls"][number]);
        return { parsed: cached.parsed, model: cached.model };
      } catch { /* A malformed saved stage is regenerated from the validated evidence pack. */ }
    }
    const generated = await this.call(input, buildCacheKey, task, suffix, instructions, payload, maxOutputTokens, calls);
    validate(generated.parsed);
    await publishRevision(this.deps.vault, { schemaVersion: "1", tenantId: input.tenantId,
      artifactId, kind: "StudyPageStage", courseKey: input.courseKey, weekKey: input.weekKey,
      provenance: { state: "derived", method: "one paid study-page stage output, kept so a resumed build never pays for it again (F5)" },
      state: "complete",
      producer: { pluginId: manifest.id, version: manifest.version, runId: input.runId, release: this.deps.release },
      inputRefs: input.members.map(artifactRef), evidenceRefs: [],
      data: { cacheKey, parsed: generated.parsed, model: generated.model, call: calls[calls.length - 1] } }, this.deps.now,
    input.collectionSnapshot ? () => this.checkCollection(input) : undefined);
    return generated;
  }

  private async call(input: BuildStudyPageInput, buildCacheKey: string, task: TaskKind, suffix: string,
    instructions: string, payload: unknown, maxOutputTokens: number,
    calls: StudyGenerationRecord["calls"][number][]): Promise<{ parsed: unknown; model: string }> {
    await this.checkCollection(input);
    const serialized = stageInput(task, instructions, payload);
    const result: ModelResult = await this.deps.model.generate({ tenantId: input.tenantId,
      requestId: await hashValue([input.runId, buildCacheKey, suffix, payload]), task, effort: ROUTES[task], instructions,
      input: serialized, maxOutputTokens });
    await this.checkCollection(input);
    calls.push({ task, effort: result.effort, accountedUSD: result.receipt.accountedUSD, ...(result.settled ? { settled: result.settled } : {}) });
    try { return { parsed: JSON.parse(result.text) as unknown, model: result.model }; }
    catch { throw new Error(`study generation returned invalid JSON for ${task}`); }
  }

  private async checkCollection(input: BuildStudyPageInput): Promise<void> {
    if (input.collectionSnapshot && !await this.deps.verifyCollection?.(input))
      throw new Error("collection evidence changed");
  }

  private async publish(input: BuildStudyPageInput, data: StudyPageDraftData,
    status: "draft" | "failed"): Promise<ArtifactRef> {
    const evidenceRefs = new Map<string, EvidenceRef>();
    for (const unit of data.units) {
      const all = [...unit.body.map(b => b.evidence), ...unit.selfTest.map(s => s.evidence),
        ...unit.checkpoints.map(c => c.evidence), ...unit.markers.map(m => m.evidence)];
      for (const e of all) evidenceRefs.set(JSON.stringify(e), e);
    }
    const published = await publishRevision(this.deps.vault, { schemaVersion: "1",
      tenantId: input.tenantId, artifactId: draftArtifactId(input), kind: "StudyPageDraft",
      courseKey: input.courseKey, weekKey: input.weekKey,
      provenance: { state: "derived", method: "study-page draft generation from a scoped evidence pack (F5)" },
      state: status,
      producer: { pluginId: manifest.id, version: manifest.version, runId: input.runId, release: this.deps.release },
      inputRefs: input.members.map(artifactRef), evidenceRefs: [...evidenceRefs.values()], data }, this.deps.now,
    input.collectionSnapshot ? () => this.checkCollection(input) : undefined);
    return published.ref;
  }
}

function parseProfessorList(data: unknown): ProfessorListData | null {
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const d = data as { coreSentences?: unknown; emphasizedPhrases?: unknown };
  const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every(s => typeof s === "string");
  if (!strings(d.coreSentences) || !strings(d.emphasizedPhrases)) return null;
  return { coreSentences: d.coreSentences, emphasizedPhrases: d.emphasizedPhrases };
}

const record = (v: unknown): Record<string, unknown> | null =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? v as Record<string, unknown> : null;
const isCount = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;

function parseOutline(raw: unknown, byId: ReadonlyMap<string, Artifact<unknown>>): UnitPlan[] {
  const root = record(raw);
  if (!root || !Array.isArray(root.units) || root.units.length === 0)
    throw new Error("study outline is malformed: no units");
  const seenUnits = new Set<string>(), assigned = new Set<string>();
  const plans: UnitPlan[] = [];
  for (const entry of root.units) {
    const u = record(entry);
    const ids: unknown = u?.memberArtifactIds;
    if (!u || typeof u.unitId !== "string" || u.unitId.length === 0 || seenUnits.has(u.unitId)
      || typeof u.header !== "string" || u.header.length === 0
      || !Array.isArray(ids) || ids.length === 0
      || !ids.every(id => typeof id === "string" && byId.has(id))
      || !isCount(u.expectedSelfTest) || !isCount(u.expectedCheckpoints))
      throw new Error("study outline is malformed: bad unit plan");
    seenUnits.add(u.unitId);
    for (const id of ids as string[]) {
      if (assigned.has(id)) throw new Error("study outline assigns one member to two units");
      assigned.add(id);
    }
    plans.push({ unitId: u.unitId, header: u.header, memberIds: ids as string[],
      expectedSelfTest: u.expectedSelfTest, expectedCheckpoints: u.expectedCheckpoints });
  }
  return plans;
}

function parseAnchor(value: unknown): EvidenceRef["anchor"] | null {
  const a = record(value);
  if (!a) return null;
  const keys = Object.keys(a).sort().join(",");
  if (a.kind === "body" && keys === "kind") return { kind: "body" };
  if (a.kind === "page" && keys === "kind,page" && Number.isSafeInteger(a.page) && (a.page as number) >= 1)
    return { kind: "page", page: a.page as number };
  if (a.kind === "span" && keys === "end,kind,start" && Number.isSafeInteger(a.start)
    && Number.isSafeInteger(a.end) && (a.start as number) >= 0 && (a.end as number) > (a.start as number))
    return { kind: "span", start: a.start as number, end: a.end as number };
  if (a.kind === "time" && keys === "endSeconds,kind,startSeconds"
    && typeof a.startSeconds === "number" && typeof a.endSeconds === "number"
    && Number.isFinite(a.startSeconds) && Number.isFinite(a.endSeconds)
    && a.startSeconds >= 0 && a.endSeconds > a.startSeconds)
    return { kind: "time", startSeconds: a.startSeconds, endSeconds: a.endSeconds };
  return null;
}
function parseEvidence(value: unknown, tenantId: string): EvidenceRef | null {
  const e = record(value);
  if (!e || typeof e.artifactId !== "string" || e.artifactId.length === 0
    || typeof e.revisionId !== "string" || e.revisionId.length === 0) return null;
  const anchor = parseAnchor(e.anchor);
  return anchor ? { tenantId, artifactId: e.artifactId, revisionId: e.revisionId, anchor } : null;
}

function parseUnit(raw: unknown): RawUnit {
  const root = record(raw);
  if (!root) throw new Error("study unit output is malformed: not an object");
  const str = (v: unknown): string => typeof v === "string" ? v : "";
  const evidenceList = <T>(v: unknown, pick: (r: Record<string, unknown>, e: EvidenceRef) => T): T[] => {
    if (!Array.isArray(v)) throw new Error("study unit output is malformed: list field");
    return v.map(item => {
      const r = record(item);
      const e = r ? parseEvidence(r.evidence, "") : null;
      if (!r || !e) throw new Error("study unit output is malformed: evidence");
      return pick(r, { ...e, tenantId: "" });
    });
  };
  // Tenant is stamped by the assembler from the request, never trusted
  // from model output; parseEvidence ran with "" and is fixed up there.
  const blocks = evidenceList(root.blocks, (r, e) => {
    if (!BLOCK_KINDS.includes(r.kind as StudyBodyBlock["kind"]))
      throw new Error("study unit output is malformed: block kind");
    return { kind: r.kind as StudyBodyBlock["kind"], text: str(r.text), locator: str(r.locator), evidence: e };
  });
  const selfTest = evidenceList(root.selfTest, (r, e) =>
    ({ question: str(r.question), answer: str(r.answer), evidence: e }));
  const checkpoints = evidenceList(root.checkpoints, (r, e) => ({ text: str(r.text), evidence: e }));
  if (!Array.isArray(root.markers)) throw new Error("study unit output is malformed: markers");
  const markers = root.markers.map(item => {
    const r = record(item);
    const e = r ? parseEvidence(r.evidence, "") : null;
    if (!r || !e || !MARKER_KINDS.includes(r.kind as StudyMarkerKind))
      throw new Error("study unit output is malformed: marker");
    return { kind: r.kind as StudyMarkerKind, text: str(r.text), evidence: e };
  });
  return { cue: str(root.cue), summary: str(root.summary), readCheck: str(root.readCheck),
    blocks, selfTest, checkpoints, markers };
}

function assembleUnit(tenantId: string, plan: UnitPlan,
  sources: readonly Artifact<unknown>[], raw: RawUnit): StudyUnit {
  const stamp = (e: EvidenceRef): EvidenceRef => ({ ...e, tenantId });
  return { unitId: plan.unitId, header: plan.header, cue: raw.cue,
    body: raw.blocks.map(b => ({ ...b, evidence: stamp(b.evidence) })),
    summary: raw.summary, readCheck: { prompt: raw.readCheck },
    selfTest: raw.selfTest.map(s => ({ ...s, evidence: stamp(s.evidence) })),
    checkpoints: raw.checkpoints.map(c => ({ ...c, evidence: stamp(c.evidence) })),
    markers: raw.markers.map(m => ({ ...m, evidence: stamp(m.evidence) })),
    sourceRefs: sources.map(artifactRef) };
}

function parseFinal(raw: unknown): { title: string; overview: string } {
  const root = record(raw);
  if (!root || typeof root.title !== "string" || root.title.length === 0
    || typeof root.overview !== "string" || root.overview.length === 0)
    throw new Error("study final output is malformed");
  return { title: root.title, overview: root.overview };
}

// Deterministic integrity: the model proposes, this decides. Every rule
// names its violation instead of patching the page into compliance —
// markers are never hand-fixed (F5 plan), a bad page is a failed draft.
function checkIntegrity(content: readonly Artifact<unknown>[],
  professorList: ProfessorListData | null, units: readonly StudyUnit[],
  expectedSelfTest: number, expectedCheckpoints: number): string[] {
  const violations: string[] = [];
  const byRef = new Map(content.map(m => [refKey(m), m]));
  for (const unit of units) {
    const assigned = new Set(unit.sourceRefs.map(refKey));
    const checkEvidence = (where: string, e: EvidenceRef): Artifact<unknown> | null => {
      const member = byRef.get(refKey(e));
      if (!member) { violations.push(`${unit.unitId}: ${where} cites evidence outside the pack`); return null; }
      if (!assigned.has(refKey(e))) {
        violations.push(`${unit.unitId}: ${where} cites a member the outline did not assign to this unit`);
        return null;
      }
      return member;
    };
    if (unit.cue.length === 0) violations.push(`${unit.unitId}: missing intro cue (F5-R2)`);
    if (unit.summary.length === 0) violations.push(`${unit.unitId}: missing summary (F5-R2)`);
    if (unit.readCheck.prompt.length === 0) violations.push(`${unit.unitId}: missing read check (F5-R2)`);
    if (unit.body.length === 0) violations.push(`${unit.unitId}: empty body stream (F5-R2)`);
    for (const [i, block] of unit.body.entries()) {
      const member = checkEvidence(`body block ${i}`, block.evidence);
      if (block.locator.length === 0)
        violations.push(`${unit.unitId}: body block ${i} has no source locator (F5-R2)`);
      if (block.text.length === 0) violations.push(`${unit.unitId}: body block ${i} is empty`);
      if (member && (block.kind === "quote" || block.kind === "professor-interpretation")
        && !verifiesVerbatim(member, block.evidence.anchor, block.text))
        violations.push(`${unit.unitId}: body block ${i} is presented as the professor's words but does not match the cited source verbatim (F5-R6)`);
    }
    for (const [i, item] of unit.selfTest.entries()) checkEvidence(`self-test ${i}`, item.evidence);
    for (const [i, cp] of unit.checkpoints.entries()) checkEvidence(`checkpoint ${i}`, cp.evidence);
    const counts = new Map<StudyMarkerKind, number>();
    const memorizationPerChunk = new Map<string, number>();
    for (const marker of unit.markers) {
      counts.set(marker.kind, (counts.get(marker.kind) ?? 0) + 1);
      if (marker.kind === "memorization")
        memorizationPerChunk.set(refKey(marker.evidence),
          (memorizationPerChunk.get(refKey(marker.evidence)) ?? 0) + 1);
      const member = checkEvidence(`marker ${marker.kind}`, marker.evidence);
      if (!member) continue;
      if (!verifiesVerbatim(member, marker.evidence.anchor, marker.text))
        violations.push(`${unit.unitId}: marker ${marker.kind} text does not appear in the cited source`);
      if (marker.kind === "core-sentence"
        && !(professorList && professorList.coreSentences.includes(marker.text)))
        violations.push(`${unit.unitId}: core-sentence marker is not on the professor's core-sentence list (F5-R5)`);
      if (marker.kind === "emphasis"
        && !(professorList && professorList.emphasizedPhrases.includes(marker.text)))
        violations.push(`${unit.unitId}: emphasis marker is not on the professor's emphasis list (F5-R5)`);
    }
    const cap = (kind: StudyMarkerKind, max: number) => {
      if ((counts.get(kind) ?? 0) > max)
        violations.push(`${unit.unitId}: ${kind} markers exceed the per-unit cap of ${max} (F5-R4)`);
    };
    cap("core-sentence", 3); cap("evidence", 3); cap("keyword", 1); cap("exam-point", 2);
    for (const [chunk, n] of memorizationPerChunk)
      if (n > 3) violations.push(`${unit.unitId}: memorization markers exceed the per-chunk cap of 3 (F5-R4)`);
  }
  // F5-R4: total highlighter coverage ≤ 15% of the body text, measured where the page shows the markers (U51.2's
  // placement rule). The spec's "English body text" is measured over all body text: no language split is made here.
  const coverage = units.map(u => placeMarkers(u.body, u.markers).coverage)
    .reduce((sum, c) => ({ marked: sum.marked + c.marked, total: sum.total + c.total }), { marked: 0, total: 0 });
  if (coverage.total && coverage.marked / coverage.total > HIGHLIGHTER_COVERAGE_MAX)
    violations.push(`highlighter coverage ${Math.round(coverage.marked / coverage.total * 100)}% exceeds 15% of the body text (F5-R4)`);
  const actualSelfTest = units.reduce((n, u) => n + u.selfTest.length, 0);
  if (actualSelfTest !== expectedSelfTest)
    violations.push(`self-test count mismatch: expected ${expectedSelfTest}, actual ${actualSelfTest} (F5-R7)`);
  const actualCheckpoints = units.reduce((n, u) => n + u.checkpoints.length, 0);
  if (actualCheckpoints !== expectedCheckpoints)
    violations.push(`checkpoint count mismatch: expected ${expectedCheckpoints}, actual ${actualCheckpoints} (F5-R7)`);
  return violations;
}

const fields = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;
const text = (value: unknown): value is string => typeof value === "string" && value.length > 0;
const hasShape = (value: unknown, keys: ReadonlySet<string>): Record<string, unknown> | null => {
  const input = fields(value);
  return input && Object.keys(input).every(key => keys.has(key)) ? input : null;
};
export function isBuildStudyPageInput(value: unknown): value is BuildStudyPageInput {
  const input = hasShape(value, new Set(["tenantId", "userId", "runId", "courseKey", "weekKey", "members", "collectionSnapshot"]));
  return !!input && text(input.tenantId) && text(input.userId) && text(input.runId)
    && text(input.courseKey) && text(input.weekKey)
    && (input.collectionSnapshot === undefined || sameTenantRef(input.collectionSnapshot, input.tenantId))
    && Array.isArray(input.members) && input.members.length <= 64
    && input.members.every(m => sameTenantRef(m, input.tenantId));
}

const manifest: PluginManifest = {
  id: "study-page-builder", version: "0.1.0", contractVersion: "1",
  inputs: ["EvidencePack"], outputs: ["StudyPageDraft"],
  capabilities: ["read-source", "write-internal"],
  stages: { outline: { kind: "llm", effort: "high" },
    unit: { kind: "llm", effort: "medium" }, final: { kind: "llm", effort: "high" } },
};
export function buildStudyPageAction(store: StudyPageBuildStore):
  ActionRegistration<BuildStudyPageInput, BuildStudyPageOutput> {
  return { id: "study-page-builder.build", manifest, capabilities: manifest.capabilities,
    validateInput: isBuildStudyPageInput, inputTenant: input => input.tenantId, inputUser: input => input.userId,
    execute: input => store.build(input) };
}
