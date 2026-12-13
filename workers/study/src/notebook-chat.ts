import { artifactRef, refKey, type Artifact, type EvidenceRef, type Provenance } from "../../../packages/contracts/src/artifacts.js";
import type { NotebookOwner, NotebookSourceSetRepository } from "../../../packages/vault/src/learner-memory/notebooks.js";

import { hashValue } from "../../../packages/core/src/collection.js";
import type { ObjectStorePort } from "../../../packages/vault/src/object-store.js";

export type NotebookSources = Pick<NotebookSourceSetRepository, "readSourceSetRevision" | "retrieveSelected">;
type Citation = { evidence: EvidenceRef; quote: string };
export interface NotebookAnswerInput {
  tenantId: string;
  notebookId: string;
  sourceSetRevisionId: string;
  citations: readonly Citation[];
}
export type GroundedCitation = Citation & { stale: boolean };
type Unavailable = { status: "unavailable" };
type GroundedAnswer = { status: "grounded"; citations: readonly GroundedCitation[] };
type PreparedNote = {
  status: "prepared";
  note: {
    notebookId: string;
    sourceSetRevisionId: string;
    provenance: Extract<Provenance, { state: "derived" }>;
    citations: readonly GroundedCitation[];
    /** Only on a saved generated answer (MY07.3): the model's sentences, each re-grounded on read. */
    answer?: { model: string; sentences: readonly { text: string; citations: readonly GroundedCitation[] }[] };
  };
};
const unavailable = (): Unavailable => ({ status: "unavailable" });
function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function bodyText(source: Artifact<unknown>): string | null {
  const data = source.data;
  if (!record(data)) return null;
  const text = source.kind === "RawItem" ? data.body : source.kind === "Transcript" ? data.text : null;
  return typeof text === "string" ? text : null;
}

// A valid anchor shape is not evidence that this quote occurs at that location.
function verifiedQuote(source: Artifact<unknown>, { evidence, quote }: Citation): boolean {
  const data = source.data;
  if (!record(data) || !quote.trim()) return false;
  const text = bodyText(source);
  if (text === null) return false;
  const a = evidence.anchor;
  switch (a.kind) {
    case "body": return text.includes(quote);
    case "span": return Number.isSafeInteger(a.start) && Number.isSafeInteger(a.end)
      && a.start >= 0 && a.end > a.start && a.end <= text.length && text.slice(a.start, a.end) === quote;
    // The source index provides segment bounds, not quote-level word timings.
    case "time": return source.kind === "Transcript" && Number.isFinite(a.startSeconds)
      && Number.isFinite(a.endSeconds) && a.startSeconds >= 0 && a.endSeconds > a.startSeconds
      && Array.isArray(data.segments) && data.segments.some((s: unknown) =>
        record(s) && typeof s.startSeconds === "number" && typeof s.endSeconds === "number"
        && s.startSeconds === a.startSeconds && s.endSeconds === a.endSeconds
        && typeof s.text === "string" && s.text.includes(quote));
    default: return false; // page and other formats need their own verified locator
  }
}

function canonicalEvidence(ref: EvidenceRef): EvidenceRef {
  const a = ref.anchor;
  const anchor: EvidenceRef["anchor"] = a.kind === "span" ? { kind: "span", start: a.start, end: a.end }
    : a.kind === "time" ? { kind: "time", startSeconds: a.startSeconds, endSeconds: a.endSeconds }
    : { kind: "body" }; // only verified anchor kinds reach this projection
  return { ...artifactRef(ref), anchor };
}

export type NotebookPin = Omit<NotebookAnswerInput, "citations">;
type Candidate = { evidence: EvidenceRef; quote?: string };

async function resolveCitations(repo: NotebookSources, pin: NotebookPin, candidates: readonly Candidate[]):
  Promise<GroundedAnswer | Unavailable> {
  if (!candidates.length || candidates.length > 20) return unavailable();
  try {
    const set = await repo.readSourceSetRevision(pin.tenantId, pin.notebookId, pin.sourceSetRevisionId);
    if (!set || set.tenantId !== pin.tenantId || set.notebookId !== pin.notebookId ||
      set.revisionId !== pin.sourceSetRevisionId) return unavailable();
    const pins = new Set(set.sources.map(refKey));
    if (candidates.some(c => !pins.has(refKey(c.evidence)))) return unavailable();
    const result = await repo.retrieveSelected(set, candidates.map(c => c.evidence));
    if (result.tenantId !== set.tenantId || result.notebookId !== set.notebookId ||
      result.sourceSetRevisionId !== set.revisionId) return unavailable();
    const sources = new Map(result.members.map(m => [refKey(m.ref), m]));
    const citations: GroundedCitation[] = [];
    for (const { evidence, quote: proposed } of candidates) {
      const key = refKey(evidence), member = sources.get(key);
      if (member?.status !== "available" || !member.artifact || refKey(member.artifact) !== key) return unavailable();
      const a = evidence.anchor;
      const quote = proposed ?? (a.kind === "span" && a.end - a.start <= 2000
        ? bodyText(member.artifact)?.slice(a.start, a.end) : undefined);
      if (quote === undefined || quote.length > 2000 || !verifiedQuote(member.artifact, { evidence, quote })) return unavailable();
      citations.push({ evidence: canonicalEvidence(evidence), quote, stale: member.stale });
    }
    return { status: "grounded", citations };
  } catch {
    return unavailable(); // includes withdrawal during repository readback
  }
}

// Ground selected span pins without a proposed quote: the pinned body supplies it.
// The repository must already be bound to the verified owner.
export async function groundNotebookPins(repo: NotebookSources, pin: NotebookPin, evidence: readonly EvidenceRef[]):
  Promise<GroundedAnswer | Unavailable> {
  const input = structuredClone({ pin, evidence });
  return resolveCitations(repo, input.pin, input.evidence.map(e => ({ evidence: e })));
}

// The repository must already be bound to the verified owner.
export async function groundNotebookAnswer(repo: NotebookSources, request: NotebookAnswerInput):
  Promise<GroundedAnswer | Unavailable> {
  const input = structuredClone(request);
  if (input.citations.some(c => typeof c.quote !== "string")) return unavailable();
  return resolveCitations(repo, input, input.citations);
}

// Save preparation re-reads the citations; a former answer is not write authority.
// This slice drafts an artifact payload, not a memory Keep or persistent write.
export async function prepareNotebookNote(repo: NotebookSources, request: NotebookAnswerInput):
  Promise<PreparedNote | Unavailable> {
  const input = structuredClone(request);
  const strong = await groundNotebookAnswer(repo, input);
  if (strong.status !== "grounded") return strong;
  return { status: "prepared", note: {
    notebookId: input.notebookId, sourceSetRevisionId: input.sourceSetRevisionId,
    provenance: { state: "derived", method: "notebook-chat" }, citations: strong.citations,
  } };
}

interface SavedNotePointers {
  version: 1;
  sourceSetRevisionId: string;
  citations: readonly EvidenceRef[];
}
function isSpanEvidence(value: unknown): value is EvidenceRef {
  if (!record(value) || typeof value.tenantId !== "string" || typeof value.artifactId !== "string"
    || typeof value.revisionId !== "string" || !record(value.anchor) || value.anchor.kind !== "span") return false;
  const { start, end } = value.anchor;
  return typeof start === "number" && typeof end === "number" && Number.isSafeInteger(start)
    && Number.isSafeInteger(end) && start >= 0 && end > start && end - start <= 2000;
}
// v2 (MY07.3): a saved generated answer. The prose is a derived artifact kept with
// its sentence boundaries; the evidence is still span pointers only, re-read on open.
interface SavedAnswerPointers {
  version: 2;
  sourceSetRevisionId: string;
  model: string;
  sentences: readonly { text: string; citations: readonly EvidenceRef[] }[];
}
export interface SaveAnswerInput extends NotebookPin {
  model: string;
  sentences: readonly { text: string; citations: readonly EvidenceRef[] }[];
}
function answerSentence(value: unknown): value is { text: string; citations: EvidenceRef[] } {
  return record(value) && typeof value.text === "string" && value.text.trim().length > 0 && value.text.length <= 600
    && Array.isArray(value.citations) && value.citations.length >= 1 && value.citations.length <= 3
    && value.citations.every(isSpanEvidence);
}
function validAnswer(model: unknown, sentences: unknown): sentences is SavedAnswerPointers["sentences"] {
  return typeof model === "string" && model.length > 0 && model.length <= 200 && Array.isArray(sentences)
    && sentences.length >= 1 && sentences.length <= 12 && sentences.every(answerSentence)
    && sentences.reduce((n: number, x: { citations: unknown[] }) => n + x.citations.length, 0) <= 20;
}
function parsePointers(body: Uint8Array): SavedNotePointers | SavedAnswerPointers | null {
  const value: unknown = JSON.parse(new TextDecoder().decode(body));
  if (record(value) && value.version === 2) {
    if (typeof value.sourceSetRevisionId !== "string" || !validAnswer(value.model, value.sentences)) return null;
    return { version: 2, sourceSetRevisionId: value.sourceSetRevisionId, model: value.model as string,
      sentences: value.sentences.map(x => ({ text: x.text, citations: x.citations.map(canonicalEvidence) })) };
  }
  if (!record(value) || value.version !== 1 || typeof value.sourceSetRevisionId !== "string"
    || !Array.isArray(value.citations) || !value.citations.length || value.citations.length > 20
    || !value.citations.every(isSpanEvidence)) return null;
  return { version: 1, sourceSetRevisionId: value.sourceSetRevisionId, citations: value.citations.map(canonicalEvidence) };
}

// Immutable, owner-scoped saved references, not stored excerpts. Reopening
// reconstructs text only through a fresh authorized read at the original pins.
// v1 saves reproducible text spans only; other citation formats can be displayed but not saved here.
export class NotebookNoteStore {
  private readonly owner: Readonly<NotebookOwner>;
  constructor(private readonly objects: ObjectStorePort, private readonly sources: NotebookSources, owner: NotebookOwner) {
    this.owner = Object.freeze({ ...owner });
  }
  private async prefix(notebookId: string): Promise<string> {
    return `notebook-notes/${await hashValue([this.owner.tenantId, this.owner.userId, notebookId])}/`;
  }
  private async key(notebookId: string, noteId: string): Promise<string> {
    return (await this.prefix(notebookId)) + noteId + ".json";
  }
  async list(notebookId: string, cursor?: string): Promise<{ noteIds: string[]; cursor: string | null }> {
    if (!notebookId || !this.objects.listPage) throw new Error("note listing unavailable");
    const prefix = await this.prefix(notebookId);
    const page = await this.objects.listPage(prefix, cursor, 20);
    const noteIds = page.keys.flatMap(key => {
      const match = key.startsWith(prefix) && /^([a-f0-9]{64})\.json$/.exec(key.slice(prefix.length));
      return match ? [match[1]!] : [];
    });
    return { noteIds, cursor: page.cursor };
  }
  async save(request: NotebookAnswerInput): Promise<{ status: "saved"; noteId: string } | Unavailable> {
    const input = structuredClone(request);
    if (input.tenantId !== this.owner.tenantId || !input.notebookId || !input.citations.every(c => isSpanEvidence(c.evidence)))
      return unavailable();
    const draft = await prepareNotebookNote(this.sources, input);
    if (draft.status !== "prepared") return draft;
    return this.persist(input, draft.note.citations.map(c => c.evidence));
  }
  // Search displays a cropped excerpt. Only the committed source may supply the
  // exact persisted span; a former result or pasted excerpt is not proof.
  async saveFromPins(request: NotebookPin & { citations: readonly EvidenceRef[] }, authorize?: () => Promise<void>) {
    const input = structuredClone(request);
    if (input.tenantId !== this.owner.tenantId || !input.notebookId || !input.citations.every(isSpanEvidence))
      return unavailable();
    const result = await resolveCitations(this.sources, input, input.citations.map(evidence => ({ evidence })));
    return result.status === "grounded" ? this.persist(input, result.citations.map(c => c.evidence), authorize) : result;
  }
  // A generated answer is saved only when every sentence's citations re-ground on the pinned revision now.
  async saveAnswer(request: SaveAnswerInput, authorize?: () => Promise<void>) {
    const input = structuredClone(request);
    if (input.tenantId !== this.owner.tenantId || !input.notebookId || !validAnswer(input.model, input.sentences))
      return unavailable();
    const flat = input.sentences.flatMap(x => x.citations);
    const result = await resolveCitations(this.sources, input, flat.map(evidence => ({ evidence })));
    if (result.status !== "grounded") return result;
    let next = 0;
    const sentences = input.sentences.map(x => ({ text: x.text,
      citations: x.citations.map(() => result.citations[next++]!.evidence) }));
    return this.persist(input, flat, authorize, { version: 2, sourceSetRevisionId: input.sourceSetRevisionId,
      model: input.model, sentences });
  }
  private async persist(input: NotebookPin, citations: readonly EvidenceRef[], authorize?: () => Promise<void>,
    answer?: SavedAnswerPointers): Promise<{ status: "saved"; noteId: string } | Unavailable> {
    const pointers: SavedNotePointers | SavedAnswerPointers = answer ?? { version: 1, sourceSetRevisionId: input.sourceSetRevisionId,
      citations };
    const noteId = await hashValue(pointers), key = await this.key(input.notebookId, noteId);
    await authorize?.();
    const stored = await this.objects.putIfMatch(key, new TextEncoder().encode(JSON.stringify(pointers)), null);
    if (!stored) {
      // A CAS loss is a replay only when its persisted record is identical.
      const prior = await this.objects.get(key);
      const priorPointers = prior && parsePointers(prior.body);
      if (!priorPointers || await hashValue(priorPointers) !== noteId) return unavailable();
    }
    return { status: "saved", noteId };
  }
  async read(notebookId: string, noteId: string): Promise<PreparedNote | Unavailable> {
    if (!notebookId || !/^[a-f0-9]{64}$/.test(noteId)) return unavailable();
    try {
      const stored = await this.objects.get(await this.key(notebookId, noteId));
      const pointers = stored && parsePointers(stored.body);
      if (!pointers || await hashValue(pointers) !== noteId) return unavailable();
      const { sourceSetRevisionId } = pointers;
      const flat = pointers.version === 2 ? pointers.sentences.flatMap(x => x.citations) : pointers.citations;
      const result = await resolveCitations(this.sources, { tenantId: this.owner.tenantId, notebookId, sourceSetRevisionId },
        flat.map(evidence => ({ evidence })));
      if (result.status !== "grounded") return result;
      if (pointers.version === 1) return { status: "prepared", note: { notebookId, sourceSetRevisionId,
        citations: result.citations, provenance: { state: "derived", method: "notebook-chat" } } };
      let next = 0;
      const sentences = pointers.sentences.map(x => ({ text: x.text, citations: x.citations.map(() => result.citations[next++]!) }));
      return { status: "prepared", note: { notebookId, sourceSetRevisionId, citations: result.citations,
        provenance: { state: "derived", method: "notebook-answer" }, answer: { model: pointers.model, sentences } } };
    } catch { return unavailable(); }
  }
}
