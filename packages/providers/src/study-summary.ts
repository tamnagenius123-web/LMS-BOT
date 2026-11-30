import { artifactRef, type Artifact, type EvidenceRef } from "../../contracts/src/artifacts.js";
import type { DocumentParseResult } from "../../contracts/src/document-parse.js";
import { ModelFault, ROUTES, type ModelPort, type ModelResult } from "../../contracts/src/model.js";
import type { TranscriptData } from "../../contracts/src/speech.js";
import type { StudySummary, SummaryPoint } from "../../contracts/src/study-summary.js";

// Unit SK04, document and lecture summaries (contract: contracts/study-summary.ts).
// The model sees numbered source units and must answer a JSON array of
// {text, sources}; each source number is mapped back to that unit's anchor.
// A point with no source, an unknown source number or empty text is
// refused — a summary point is never published without its ground. SK04 is
// the skill surface over the existing pipelines; U49 study pages consume it.

export interface SummaryOptions { model: ModelPort; runId: string; language: string; maxUnitsPerCall?: number }
interface Unit { text: string; anchor: EvidenceRef }

async function summarize(tenantId: string, units: readonly Unit[], opts: SummaryOptions):
  Promise<{ points: SummaryPoint[]; receipts: ModelResult["receipt"][] }> {
  const points: SummaryPoint[] = [];
  const receipts: ModelResult["receipt"][] = [];
  const size = opts.maxUnitsPerCall ?? 40;
  for (let start = 0, call = 0; start < units.length; start += size, call++) {
    const batch = units.slice(start, start + size);
    const result = await opts.model.generate({
      tenantId, requestId: `${opts.runId}/summary-${call}`, task: "summary-notes", effort: ROUTES["summary-notes"],
      instructions: `Write study notes in ${opts.language} from the numbered units. Answer with a JSON array of objects {"text": string, "sources": number[]} and nothing else. Every note must list the unit ids it is based on; do not state anything the units do not support.`,
      input: JSON.stringify({ units: batch.map((u, id) => ({ id, text: u.text })) }), maxOutputTokens: 2000,
    });
    receipts.push(result.receipt);
    let answer: unknown;
    try { answer = JSON.parse(result.text); } catch { answer = null; }
    if (!Array.isArray(answer)) throw new ModelFault("invalid_output", `summary call ${call}: expected a JSON array`);
    for (const item of answer as { text?: unknown; sources?: unknown }[]) {
      const sources = Array.isArray(item?.sources) ? item.sources : [];
      if (typeof item?.text !== "string" || !item.text.trim() || !sources.length
        || sources.some(s => !Number.isSafeInteger(s) || (s as number) < 0 || (s as number) >= batch.length))
        throw new ModelFault("invalid_output", `summary call ${call}: a note without valid sources`);
      points.push({ text: item.text.trim(), anchors: [...new Set(sources as number[])].map(s => batch[s]!.anchor) });
    }
  }
  return { points, receipts };
}

export async function summarizeDocument(parse: Artifact<DocumentParseResult>, opts: SummaryOptions): Promise<StudySummary> {
  if (parse.kind !== "document-parse") throw new ModelFault("invalid_input", "a document summary needs a document-parse artifact");
  const units = parse.data.blocks.filter(b => b.text.trim() && b.kind !== "image" && b.kind !== "separator")
    .map(b => ({ text: b.text, anchor: b.leaf.ref }));
  const { points, receipts } = await summarize(parse.tenantId, units, opts);
  return { source: artifactRef(parse), sourceKind: "document", language: opts.language, points,
    coverage: { complete: !parse.data.receipt.fidelity?.partial, missing: parse.data.receipt.fidelity?.partial ? ["partial parse"] : [] }, receipts };
}

export async function summarizeTranscript(transcript: Artifact<TranscriptData>, opts: SummaryOptions): Promise<StudySummary> {
  const ref = artifactRef(transcript);
  const units = transcript.data.segments.filter(s => s.text.trim()).map(s => ({ text: s.text,
    anchor: { ...ref, anchor: { kind: "time" as const, startSeconds: s.startSeconds, endSeconds: s.endSeconds } } }));
  const { points, receipts } = await summarize(transcript.tenantId, units, opts);
  const missing = transcript.data.gaps.map(g => `${g.startSeconds}-${g.endSeconds}s: ${g.reason}`);
  return { source: ref, sourceKind: "transcript", language: opts.language, points,
    coverage: { complete: transcript.data.status === "complete" && missing.length === 0, missing }, receipts };
}
