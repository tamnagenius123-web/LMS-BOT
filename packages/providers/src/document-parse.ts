import { createHash } from "node:crypto";
import { blocksToMarkdown, parse as kordocParse, type IRBlock, type ParseResult, type ParseSuccess } from "kordoc";
import type { Artifact } from "../../contracts/src/artifacts.js";
import {
  verifyDocumentParseResult, type DocumentParseInput, type DocumentParseOutcome, type DocumentParsePort,
  type DocumentParseResult, type ParsedDocumentBlock, type ParseFidelity,
} from "../../contracts/src/document-parse.js";
import type { ObjectStorePort } from "../../vault/src/object-store.js";
import type { VaultStore } from "../../vault/src/vault-store.js";

// Unit SK08.2, kordoc document parsing. Contract: contracts/document-parse.ts
// (SK08.1). kordoc (MIT, chrisryugj/kordoc) parses HWP 3.x/5.x, HWPX, HWPML,
// PDF and Office files into IRBlock[]; this adapter maps its result onto the
// SK08.1 shape and DocumentParseService lands it in the vault.
//
// The workspace installs kordoc without its optional native engines (OCR,
// rasterizing, QR — pnpm-workspace.yaml ignoredOptionalDependencies): text and
// table parsing for HWP/HWPX/PDF/Office does not use them, and none can run in a
// Worker isolate. A document that would need OCR therefore reports it through
// kordoc's warnings, which become fidelity flags, rather than being guessed at.
//
// Markdown is rebuilt per top-level block with kordoc's own blocksToMarkdown,
// so each block's span in the stored markdown is exact by construction.
// Parsing is read-only: the original file is never written.

export const KORDOC_VERSION = "4.25.32";

export interface KordocEngine {
  parse(bytes: ArrayBuffer): Promise<ParseResult>;
  blocksToMarkdown(blocks: IRBlock[]): string;
}
export const kordocEngine: KordocEngine = { parse: bytes => kordocParse(bytes), blocksToMarkdown: blocks => blocksToMarkdown(blocks) };

const sha256 = (data: Uint8Array | string): string => createHash("sha256").update(data).digest("hex");
const UNSUPPORTED = new Set(["SKIPPED_IMAGE", "SKIPPED_OLE", "UNSUPPORTED_ELEMENT", "HIDDEN_TEXT_FILTERED"]);
const OCR = new Set(["OCR_APPLIED", "OCR_FALLBACK", "OCR_LOW_CONF"]);
const PARTIAL = new Set(["PARTIAL_PARSE", "BROKEN_ZIP_RECOVERY", "NEEDS_OCR", "OCR_FAILED"]);

export function mapKordocResult(input: DocumentParseInput, r: ParseSuccess, engine: KordocEngine, parsedAt: string): DocumentParseResult {
  const warnings = (r.warnings ?? []).map(w => ({ code: w.code, page: w.page ?? null, message: w.message }));
  const codes = new Set(warnings.map(w => w.code));
  const pageCount = r.pageCount && r.pageCount > 0 ? r.pageCount : null;
  const paged = pageCount !== null && r.blocks.some(b => b.pageNumber);
  const pageBoundaries: ParseFidelity["pageBoundaries"] = !paged ? "none"
    : r.metadata?.pageMode === "layout" && !codes.has("PAGE_BOUNDARY_APPROXIMATE") ? "layout" : "approximate";
  const parts: string[] = [];
  const blocks: ParsedDocumentBlock[] = [];
  let offset = 0;
  for (const b of r.blocks) {
    const md = engine.blocksToMarkdown([b]).trim();
    if (!md) continue; // nothing in the markdown to anchor
    if (parts.length) offset += 2;
    const page = b.pageNumber;
    blocks.push({
      index: blocks.length, kind: b.type, text: b.text ?? md,
      level: b.type === "heading" ? Math.min(6, Math.max(1, b.level ?? 1)) : null,
      markdownSpan: { start: offset, end: offset + md.length },
      leaf: { kind: "source", ref: { ...input.source,
        anchor: paged && page && page <= pageCount! ? { kind: "page", page } : { kind: "body" } } },
    });
    parts.push(md);
    offset += md.length;
  }
  const markdown = parts.join("\n\n");
  const hasTable = blocks.some(b => b.kind === "table");
  const unsupported = [...new Set([...warnings.map(w => w.code).filter(c => UNSUPPORTED.has(c)),
    ...(r.isImageBased ? ["IMAGE_BASED_DOCUMENT"] : [])])];
  return {
    markdown, blocks,
    receipt: {
      tenantId: input.source.tenantId, source: input.source, sourceSha256: input.sha256, fileType: input.fileType,
      parser: { id: "kordoc", version: KORDOC_VERSION }, markdownSha256: sha256(markdown),
      blockCount: blocks.length, pageCount,
      fidelity: {
        tables: !hasTable ? "none-present" : codes.has("TRUNCATED_TABLE") ? "degraded" : "preserved",
        ocrUsed: warnings.some(w => OCR.has(w.code)), unsupportedConstructs: unsupported,
        partial: warnings.some(w => PARTIAL.has(w.code)) || !!r.isImageBased, pageBoundaries,
      },
      warnings, parsedAt,
    },
  };
}

export class KordocDocumentParser implements DocumentParsePort {
  constructor(private readonly engine: KordocEngine = kordocEngine, private readonly now: () => number = Date.now) {}

  async parse(input: DocumentParseInput, bytes: Uint8Array): Promise<DocumentParseOutcome> {
    const parser = { id: "kordoc", version: KORDOC_VERSION };
    const failed = (reason: string): DocumentParseOutcome => ({ status: "failed", source: input.source, parser, reason });
    let r: ParseResult;
    try {
      r = await this.engine.parse(new Uint8Array(bytes).buffer);
    } catch (e) {
      return failed(`kordoc threw: ${e instanceof Error ? e.message : String(e)}`);
    }
    if (!r.success) return failed(`kordoc could not parse the document: ${r.error}`);
    if (r.fileType !== input.fileType) return failed(`detected ${r.fileType}, but the source is labelled ${input.fileType}`);
    return { status: "parsed", result: mapKordocResult(input, r, this.engine, new Date(this.now()).toISOString()) };
  }
}

export type ParseAndStoreOutput =
  | { status: "stored" | "already-stored"; artifact: Artifact<DocumentParseResult> }
  | { status: "failed"; reason: string };

export class DocumentParseService {
  constructor(private readonly objects: ObjectStorePort, private readonly vault: VaultStore, private readonly parser: DocumentParsePort) {}

  async parseAndStore(input: DocumentParseInput): Promise<ParseAndStoreOutput> {
    const stored = await this.objects.get(input.objectKey);
    if (!stored) throw new Error("the source document's bytes are not stored");
    if (stored.body.length !== input.byteSize || sha256(stored.body) !== input.sha256)
      throw new Error("stored bytes differ from the source revision");
    const outcome = await this.parser.parse(input, stored.body);
    if (outcome.status === "failed") return { status: "failed", reason: outcome.reason };
    const result = outcome.result;
    await verifyDocumentParseResult(input, result);
    const { parser, markdownSha256 } = result.receipt;
    const ref = { tenantId: input.source.tenantId, artifactId: `parses/${input.source.artifactId}`,
      revisionId: `${input.source.revisionId}.${parser.id}-${parser.version}.${markdownSha256.slice(0, 16)}` };
    const prior = await this.vault.readRevision(ref);
    if (prior) return { status: "already-stored", artifact: prior as Artifact<DocumentParseResult> };
    const artifact: Artifact<DocumentParseResult> = {
      ...ref, schemaVersion: "1", kind: "document-parse", observedAt: result.receipt.parsedAt,
      contentHash: sha256(JSON.stringify(result)), provenance: { state: "derived", method: `${parser.id}@${parser.version}` },
      state: result.receipt.fidelity.partial ? "partial" : "complete",
      producer: { pluginId: "sk08-document-parse", version: "1", runId: `parse:${ref.revisionId}`, release: "dev" },
      inputRefs: [input.source], evidenceRefs: [], data: result,
    };
    await this.vault.putArtifact(artifact);
    // One head chain per source document: a newer parse of a newer source
    // revision (or parser version) appends to it; it never rewrites history.
    for (let attempt = 0; attempt < 3; attempt++) {
      const head = await this.vault.readHeadEntry(ref.tenantId, ref.artifactId);
      const commit = await this.vault.commitHead(ref, head?.artifact.revisionId ?? null);
      if (commit.status === "committed") return { status: "stored", artifact };
      if (commit.status === "already-committed") return { status: "already-stored", artifact };
    }
    throw new Error("could not commit the parse result: the head kept moving");
  }
}
