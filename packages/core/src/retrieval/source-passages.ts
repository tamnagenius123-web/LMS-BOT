import { artifactRef, refKey, type Artifact, type EvidenceRef } from "../../../contracts/src/artifacts.js";
import type { RawItem } from "../../../contracts/src/collection.js";
import { fidelityIssues, verifyDocumentParseResult, type DocumentParseInput,
  type DocumentParseResult, type ParsedBlockKind } from "../../../contracts/src/document-parse.js";
import type { RetrievalCandidate } from "../../../contracts/src/retrieval.js";
import type { TranscriptData } from "../../../contracts/src/speech.js";
import { assertSparseOriginal } from "../../../contracts/src/sparse-retrieval.js";

/** JavaScript UTF-16 offsets address the unchanged body or the verified parser Markdown.
 * A page/body leaf keeps its original file coordinate independently of the Markdown offsets. */
export interface SourcePassage {
  id: string;
  candidate: Extract<RetrievalCandidate, { corpus: "course" }>;
  kind: ParsedBlockKind | "notice" | "assignment" | "transcript";
  representation: "source-body" | "parsed-markdown" | "stitched-text";
  representationHash: string;
  start: number;
  end: number;
  text: string;
  header: string;
  fidelity: readonly string[];
}

function original(source: Artifact<unknown>): void {
  if (source.state !== "complete" || !source.courseKey?.trim() || !source.contentHash || source.kind === "learner-entry") {
    throw new Error("course indexing requires a complete, scoped original");
  }
  assertSparseOriginal({ ...artifactRef(source), anchor: {kind: "body"} }, source);
}

function passage(source: Artifact<unknown>, body: string, start: number, end: number,
  ref: EvidenceRef, kind: SourcePassage["kind"], representation: SourcePassage["representation"],
  representationHash: string, headerParts: readonly (string | undefined)[], fidelity: readonly string[],
  parser?: DocumentParseResult["receipt"]["parser"]): SourcePassage {
  return {
    id: JSON.stringify([ref.tenantId, ref.artifactId, ref.revisionId, representation, representationHash,
      parser?.id, parser?.version, ref.anchor, start, end]),
    candidate: { corpus: "course", ref, contentHash: source.contentHash },
    kind, representation, representationHash, start, end, text: body.slice(start, end),
    header: [source.courseKey, source.weekKey, ...headerParts].filter(Boolean).join(" · "), fidelity,
  };
}

/** A short notice stays whole. Explicit headings start new searchable sections without changing newlines or offsets. */
export function noticePassages(source: Artifact<RawItem>): SourcePassage[] {
  original(source);
  const item = source.data;
  if (source.kind !== "RawItem" || !item.bodyFetched || item.tenantId !== source.tenantId ||
      item.courseKey !== source.courseKey || (item.kind !== "notice" && item.kind !== "assignment")) {
    throw new Error("expected a collected notice or assignment body");
  }
  if (!item.body.trim()) return [];
  const headings = [...item.body.matchAll(/^#{1,6}[ \t]+([^\r\n]+)/gm)];
  const first = { start: 0, label: "" };
  const sections = [first];
  for (const heading of headings) {
    const label = heading[0].replace(/^#{1,6}[ \t]+/, "").trim();
    if (heading.index === 0) first.label = label;
    else sections.push({ start: heading.index, label });
  }
  const kind = item.kind;
  return sections.flatMap(({start, label}, i) => {
    const end = sections[i + 1]?.start ?? item.body.length;
    if (!item.body.slice(start, end).trim()) return [];
    const ref: EvidenceRef = { ...artifactRef(source), anchor: {kind: "span", start, end} };
    return [passage(source, item.body, start, end, ref, kind, "source-body", source.contentHash,
      [item.kind, item.itemId, item.title, label], [])];
  });
}

/** The knowledge owner supplies the same authoritative input (including the digest of the stored file bytes)
 * used by DocumentParseService. A parser-supplied digest cannot stand in for this input. Search text comes
 * from verified Markdown. Only layout-backed pages can serve as page citations. */
export async function documentPassages(source: Artifact<unknown>, input: DocumentParseInput,
  parsed: DocumentParseResult): Promise<SourcePassage[]> {
  original(source);
  if (refKey(source) !== refKey(input.source)) throw new Error("parse belongs to another course source revision");
  await verifyDocumentParseResult(input, parsed);
  const flags = fidelityIssues(parsed.receipt);
  const headings: string[] = [];
  const output: SourcePassage[] = [];
  for (const block of parsed.blocks) {
    const {start, end} = block.markdownSpan;
    const text = parsed.markdown.slice(start, end);
    if (block.kind === "heading" && block.level !== null) {
      headings.length = block.level - 1;
      headings.push(text.replace(/^#{1,6}[ \t]+/, "").trim());
    }
    if (block.kind === "separator" || !text.trim()) continue;
    const leaf = block.leaf.ref.anchor;
    const anchor: EvidenceRef["anchor"] = leaf.kind === "page" && parsed.receipt.fidelity.pageBoundaries === "layout"
      ? { kind: "page", page: leaf.page } : { kind: "body" };
    const ref = { ...artifactRef(source), anchor };
    output.push(passage(source, parsed.markdown, start, end, ref, block.kind, "parsed-markdown",
      parsed.receipt.markdownSha256, [input.fileType, ...headings], flags, parsed.receipt.parser));
  }
  return output;
}

/** The stitcher joins present segments with blank lines, leaving gaps out of text. Resolve the original
 * recording again with the RAG-01 catalog before disclosing any time citation returned by search. */
export function transcriptPassages(source: Artifact<TranscriptData>): SourcePassage[] {
  const transcript = source.data;
  if (source.kind !== "Transcript" || source.provenance.state !== "derived" || !source.courseKey ||
      transcript.courseKey !== source.courseKey || source.state !== transcript.status ||
      (source.state !== "complete" && source.state !== "partial") ||
      transcript.segments.map(s => s.text).join("\n\n") !== transcript.text) throw new Error("invalid stitched transcript");
  let offset = 0, lastEnd = 0, nextGap = 0;
  let endOfGap = 0;
  for (const gap of transcript.gaps) {
    if (!Number.isFinite(gap.startSeconds) || !Number.isFinite(gap.endSeconds) ||
        gap.startSeconds < endOfGap || gap.endSeconds <= gap.startSeconds) throw new Error("invalid transcript gap");
    endOfGap = gap.endSeconds;
  }
  const results = new Set(source.inputRefs.map(refKey));
  const flagged = new Set(transcript.wordTimeFlags.filter(f => f.clamped || f.rejected).map(f => f.index));
  return transcript.segments.map(s => {
    if (!s.text.trim() || !Number.isFinite(s.startSeconds) || !Number.isFinite(s.endSeconds) ||
        s.startSeconds < lastEnd || s.endSeconds <= s.startSeconds || !results.has(refKey(s.result)) ||
        s.chunk.tenantId !== source.tenantId || s.result.tenantId !== source.tenantId) throw new Error("invalid transcript segment");
    while (nextGap < transcript.gaps.length && transcript.gaps[nextGap]!.endSeconds <= s.startSeconds) nextGap++;
    const gap = transcript.gaps[nextGap];
    if (gap && gap.startSeconds < s.endSeconds) throw new Error("transcript segment overlaps a missing range");
    const start = offset, end = start + s.text.length;
    offset = end + 2;
    lastEnd = s.endSeconds;
    const ref: EvidenceRef = { ...artifactRef(source), anchor: { kind: "time", startSeconds: s.startSeconds, endSeconds: s.endSeconds } };
    const flags = source.state === "partial" ? ["partial-transcript"] : [];
    if (flagged.has(s.index)) flags.push("adjusted-word-timing");
    return passage(source, transcript.text, start, end, ref, "transcript", "stitched-text",
      source.contentHash, ["Transcript", transcript.itemId], flags);
  });
}
