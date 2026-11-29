import { refKey, type ArtifactRef } from "./artifacts.js";
import type { SparseLeaf } from "./sparse-retrieval.js";

// Document parsing contracts (SK08.1). Contracts only; no parser lands here.
// Design source: units.json SK08.1 scope (registered by PR #150 from
// STUDENT_SKILL_LISTUP.md §5 and §7), binding to SR01's sparse-retrieval
// leaf shape (packages/contracts/src/sparse-retrieval.ts).
//
// The port takes one user-supplied document (an upload or a collected
// course file) and returns Markdown plus structured blocks. The block
// fields are adapted at this boundary from kordoc's IRBlock (MIT,
// chrisryugj/kordoc src/types.ts at a5e11c9: type, text, level,
// pageNumber). There is no second canonical block model: each block's
// location is an SR01 `source` leaf that cites the original document
// revision, so retrieval consumes parsed text exactly like any other
// source leaf. The receipt records what was parsed (source hash), by what
// (parser id and version), and how well (fidelity flags), so a downstream
// skill can refuse or warn instead of silently using a degraded parse.

export const DOCUMENT_FILE_TYPES = ["hwpx", "hwp", "hwp3", "hwpml", "pdf", "docx", "xlsx", "xls", "pptx", "image"] as const;
export type DocumentFileType = typeof DOCUMENT_FILE_TYPES[number];
export type ParsedBlockKind = "paragraph" | "table" | "heading" | "list" | "image" | "separator";

export interface DocumentParseInput {
  source: ArtifactRef; // the original document artifact revision
  objectKey: string;
  sha256: string;
  byteSize: number;
  fileType: DocumentFileType;
  origin: "upload" | "collected-course-file";
}

export interface ParsedDocumentBlock {
  index: number; // reading order, 0-based and contiguous
  kind: ParsedBlockKind;
  text: string; // plain text of the block
  level: number | null; // 1–6 for headings, otherwise null
  markdownSpan: { start: number; end: number }; // where the block sits in the result's markdown
  // Page-anchored when the parser knows the page, body-anchored otherwise.
  leaf: Extract<SparseLeaf, { kind: "source" }>;
}

export interface ParseFidelity {
  tables: "preserved" | "degraded" | "none-present";
  ocrUsed: boolean;
  unsupportedConstructs: readonly string[]; // parser-reported constructs it could not represent
  partial: boolean; // some of the document was not parsed
  pageBoundaries: "layout" | "approximate" | "none"; // real pages, section approximation, or no pages
}

export interface DocumentParseReceipt {
  tenantId: string;
  source: ArtifactRef;
  sourceSha256: string;
  fileType: DocumentFileType;
  parser: { id: string; version: string };
  markdownSha256: string;
  blockCount: number;
  pageCount: number | null;
  fidelity: ParseFidelity;
  warnings: readonly { code: string; page: number | null; message: string }[];
  parsedAt: string;
}

export interface DocumentParseResult { markdown: string; blocks: readonly ParsedDocumentBlock[]; receipt: DocumentParseReceipt }

export type DocumentParseOutcome =
  | { status: "parsed"; result: DocumentParseResult }
  | { status: "failed"; source: ArtifactRef; parser: { id: string; version: string }; reason: string };

export interface DocumentParsePort {
  parse(input: DocumentParseInput, bytes: Uint8Array): Promise<DocumentParseOutcome>;
}

const sha256Hex = async (text: string): Promise<string> =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))]
    .map(v => v.toString(16).padStart(2, "0")).join("");
const nonEmpty = (v: unknown): boolean => typeof v === "string" && v.trim().length > 0;
const natural = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;

// Refuses a result that does not bind the exact input document or whose
// blocks and fidelity flags disagree with each other.
export async function verifyDocumentParseResult(input: DocumentParseInput, result: DocumentParseResult): Promise<void> {
  const { receipt, blocks, markdown } = result;
  if (!(DOCUMENT_FILE_TYPES as readonly string[]).includes(input.fileType) || receipt.fileType !== input.fileType)
    throw new Error("file type does not match the input document");
  if (receipt.tenantId !== input.source.tenantId) throw new Error("receipt belongs to another tenant");
  if (refKey(receipt.source) !== refKey(input.source) || receipt.sourceSha256 !== input.sha256)
    throw new Error("receipt does not bind the exact source document");
  if (!nonEmpty(receipt.parser.id) || !nonEmpty(receipt.parser.version)) throw new Error("parser identity is missing");
  if (receipt.markdownSha256 !== await sha256Hex(markdown)) throw new Error("markdown hash does not match the receipt");
  if (receipt.blockCount !== blocks.length) throw new Error("block count does not match the blocks");
  if (receipt.pageCount !== null && !(natural(receipt.pageCount) && receipt.pageCount > 0)) throw new Error("invalid page count");
  const f = receipt.fidelity;
  const unsupported = f.unsupportedConstructs;
  if (unsupported.some(c => !nonEmpty(c)) || new Set(unsupported).size !== unsupported.length)
    throw new Error("unsupported constructs must be distinct, named entries");
  let end = 0;
  for (const [i, b] of blocks.entries()) {
    if (b.index !== i) throw new Error("blocks are not in contiguous reading order");
    const { start, end: stop } = b.markdownSpan;
    if (!natural(start) || !natural(stop) || start < end || stop <= start || stop > markdown.length)
      throw new Error(`block ${i} span is outside the markdown or overlaps the previous block`);
    end = stop;
    if ((b.kind === "heading") !== (b.level !== null) || (b.level !== null && !(Number.isSafeInteger(b.level) && b.level >= 1 && b.level <= 6)))
      throw new Error(`block ${i} heading level is invalid`);
    if (b.leaf.kind !== "source") throw new Error(`block ${i} must carry a source leaf`);
    const ref = b.leaf.ref;
    if (refKey(ref) !== refKey(input.source)) throw new Error(`block ${i} cites another source revision`);
    if (ref.anchor.kind === "page") {
      if (f.pageBoundaries === "none" || receipt.pageCount === null)
        throw new Error(`block ${i} cites a page in a document without page boundaries`);
      if (!Number.isSafeInteger(ref.anchor.page) || ref.anchor.page < 1 || ref.anchor.page > receipt.pageCount)
        throw new Error(`block ${i} cites a page outside the document`);
    } else if (ref.anchor.kind !== "body") throw new Error(`block ${i} anchor must be a page or the body`);
  }
  if ((f.tables === "none-present") !== !blocks.some(b => b.kind === "table"))
    throw new Error("table fidelity does not agree with the blocks");
}

// The degradations a consumer must refuse or warn about; empty means clean.
export function fidelityIssues(receipt: DocumentParseReceipt): string[] {
  const f = receipt.fidelity;
  return [
    ...(f.tables === "degraded" ? ["tables-degraded"] : []),
    ...(f.ocrUsed ? ["ocr-used"] : []),
    ...f.unsupportedConstructs.map(c => `unsupported:${c}`),
    ...(f.partial ? ["partial-parse"] : []),
    ...(f.pageBoundaries === "approximate" ? ["page-boundaries-approximate"] : []),
  ];
}
