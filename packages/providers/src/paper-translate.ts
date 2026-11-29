import { artifactRef, type Artifact } from "../../contracts/src/artifacts.js";
import type { DocumentParseResult, ParsedDocumentBlock } from "../../contracts/src/document-parse.js";
import { ModelFault, ROUTES, type ModelPort, type ModelResult } from "../../contracts/src/model.js";
import type { FigureInterpretation, PaperTranslation, TranslatedBlock } from "../../contracts/src/paper-translation.js";

// Unit SK10, paper translation and interpretation. Input is a committed SK08.2
// parse artifact; output is contracts/paper-translation.ts. The model port is
// whatever the BK01 route registry resolved (metered by the caller's guard).
//
// Section-wise: blocks are grouped from one heading to the next and each
// section is one call whose answer must be a JSON array with exactly one
// translation per sent block, so a short or reordered answer is refused
// rather than shifting translations onto the wrong source anchors.

export interface TranslatePaperOptions {
  model: ModelPort;
  runId: string;
  targetLanguage: string;
  maxBlocksPerCall?: number;
}

const REFERENCES = /^(references|bibliography|works cited|참고\s*문헌|인용\s*문헌)$/i;
const CAPTION = /^(figure|fig\.|그림)\s*\d+/i;

function sections(blocks: readonly ParsedDocumentBlock[], max: number): ParsedDocumentBlock[][] {
  const out: ParsedDocumentBlock[][] = [];
  let current: ParsedDocumentBlock[] = [];
  for (const b of blocks) {
    if ((b.kind === "heading" && current.length) || current.length >= max) { out.push(current); current = []; }
    current.push(b);
  }
  if (current.length) out.push(current);
  return out;
}

export async function translatePaper(parse: Artifact<DocumentParseResult>, opts: TranslatePaperOptions): Promise<PaperTranslation> {
  const { blocks } = parse.data;
  const source = parse.inputRefs[0];
  if (parse.kind !== "document-parse" || !source || parse.inputRefs.length !== 1)
    throw new ModelFault("invalid_input", "translation needs a document-parse artifact with exactly one source");
  const receipts: ModelResult["receipt"][] = [];
  const call = async (task: "paper-translate" | "figure-explain", suffix: string, instructions: string, input: string, maxOutputTokens: number) => {
    const result = await opts.model.generate({ tenantId: parse.tenantId, requestId: `${opts.runId}/${suffix}`, task,
      effort: ROUTES[task], instructions, input, maxOutputTokens });
    receipts.push(result.receipt);
    return result.text;
  };

  const referenceStart = blocks.findIndex(b => b.kind === "heading" && REFERENCES.test(b.text.trim()));
  const translated: TranslatedBlock[] = blocks.map(b => ({
    sourceIndex: b.index, kind: b.kind, sourceText: b.text, translation: null, leaf: b.leaf,
    untranslatedReason: referenceStart >= 0 && b.index >= referenceStart ? "reference-metadata"
      : b.kind === "image" ? "figure" : b.kind === "separator" ? "separator" : null,
  }));
  const pending = blocks.filter(b => translated[b.index]!.untranslatedReason === null);
  for (const [i, section] of sections(pending, opts.maxBlocksPerCall ?? 12).entries()) {
    const text = await call("paper-translate", `translate-${i}`,
      `Translate each string of "blocks" into ${opts.targetLanguage}. Keep Markdown table syntax, numbers, symbols and citation markers like [1] exactly. Answer with a JSON array of strings, one per input string, in the same order, and nothing else.`,
      JSON.stringify({ blocks: section.map(b => b.text) }), 4000);
    let answer: unknown;
    try { answer = JSON.parse(text); } catch { answer = null; }
    if (!Array.isArray(answer) || answer.length !== section.length || answer.some(t => typeof t !== "string" || !t.trim()))
      throw new ModelFault("invalid_output", `section ${i}: expected ${section.length} translations`);
    section.forEach((b, j) => { translated[b.index]!.translation = answer[j] as string; });
  }

  const interpretations: FigureInterpretation[] = [];
  for (const figure of blocks.filter(b => b.kind === "image" && translated[b.index]!.untranslatedReason === "figure")) {
    const caption = [blocks[figure.index + 1], blocks[figure.index - 1]].find(b => b && b.kind === "paragraph" && CAPTION.test(b.text.trim()));
    if (!caption) continue; // no caption to ground an explanation on
    const context = blocks.slice(Math.max(0, figure.index - 2), figure.index + 3).filter(b => b.kind === "paragraph").map(b => b.text);
    const explanation = (await call("figure-explain", `figure-${figure.index}`,
      `Explain in ${opts.targetLanguage}, in two or three sentences, what the figure shows, using only the caption and the surrounding text. Do not invent values that are not stated.`,
      JSON.stringify({ caption: caption.text, context }), 400)).trim();
    if (!explanation) throw new ModelFault("invalid_output", `figure ${figure.index}: empty explanation`);
    interpretations.push({ figureIndex: figure.index, captionIndex: caption.index, label: "interpretation", explanation, leaf: figure.leaf });
  }
  return { source, parse: artifactRef(parse), targetLanguage: opts.targetLanguage, blocks: translated, interpretations, receipts };
}
