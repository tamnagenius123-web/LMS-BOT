import { refKey, type ArtifactRef } from "./artifacts.js";
import type { DocumentParseResult, ParsedBlockKind, ParseFidelity } from "./document-parse.js";

// Material edition/page/block anchors (U46; DESIGN section 4 MappingResult,
// PRODUCTION_PLAN section 5 U46). An anchor names the edition, the page (when
// the parser knows it) and the block of the exact material revision it was cut
// from. Its identity is derived from that content alone, so rebuilding any
// projection from stored anchors yields the same identities, and a new
// material revision yields new anchors without disturbing the old edition's.
//
// Segmentation rule: one anchor per SK08.2 canonical block that carries text
// (paragraph, heading, list, table); separators and text-less blocks are not
// anchors. Block indexes are the parser's reading order, so gaps are allowed.

export const ANCHOR_BLOCK_KINDS = ["paragraph", "heading", "list", "table"] as const satisfies readonly ParsedBlockKind[];
export type AnchorBlockKind = (typeof ANCHOR_BLOCK_KINDS)[number];

export interface MaterialAnchor {
  anchorId: string; // sha256 over the identity fields below
  material: ArtifactRef; // exact material revision the anchor was cut from
  edition: string; // edition label of that material (e.g. "3rd edition")
  page: number | null; // 1-based page; null when the parser has no page boundaries
  pagePrecision: ParseFidelity["pageBoundaries"];
  block: { index: number; kind: AnchorBlockKind; text: string };
}

const encoder = new TextEncoder();
async function sha256(value: unknown): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(JSON.stringify(value)));
  return [...new Uint8Array(digest)].map(v => v.toString(16).padStart(2, "0")).join("");
}

function identity(a: Omit<MaterialAnchor, "anchorId">): unknown {
  return ["material-anchor/v1", a.material.tenantId, a.material.artifactId, a.material.revisionId,
    a.edition, a.page, a.pagePrecision, a.block.index, a.block.kind, a.block.text];
}

function assertShape(a: Omit<MaterialAnchor, "anchorId">): void {
  if (typeof a.edition !== "string" || !a.edition.trim()) throw new Error("anchor must name its material edition");
  const m = a.material;
  if (!m || ![m.tenantId, m.artifactId, m.revisionId].every(v => typeof v === "string" && v.length > 0)) {
    throw new Error("anchor must reference an exact material revision");
  }
  if (a.page !== null && !(Number.isSafeInteger(a.page) && a.page >= 1)) throw new Error("invalid anchor page");
  if (a.page !== null && a.pagePrecision === "none") throw new Error("a page anchor needs page boundaries");
  if (!Number.isSafeInteger(a.block?.index) || a.block.index < 0) throw new Error("invalid anchor block index");
  if (!(ANCHOR_BLOCK_KINDS as readonly string[]).includes(a.block.kind) || !a.block.text.trim()) {
    throw new Error("anchor block must be a text block");
  }
}

export async function cutMaterialAnchors(input: { edition: string; parse: DocumentParseResult }): Promise<MaterialAnchor[]> {
  const { receipt, blocks } = input.parse;
  const material: ArtifactRef = { tenantId: receipt.source.tenantId, artifactId: receipt.source.artifactId, revisionId: receipt.source.revisionId };
  const anchors: MaterialAnchor[] = [];
  for (const [position, block] of blocks.entries()) {
    if (block.index !== position) throw new Error("blocks are not in contiguous reading order");
    if (block.leaf.kind !== "source" || refKey(block.leaf.ref) !== refKey(material)) {
      throw new Error(`block ${position} cites another material revision`);
    }
    if (!(ANCHOR_BLOCK_KINDS as readonly string[]).includes(block.kind) || !block.text.trim()) continue;
    const at = block.leaf.ref.anchor;
    const fields: Omit<MaterialAnchor, "anchorId"> = {
      material, edition: input.edition,
      page: at.kind === "page" ? at.page : null,
      pagePrecision: receipt.fidelity.pageBoundaries,
      block: { index: block.index, kind: block.kind as AnchorBlockKind, text: block.text },
    };
    assertShape(fields);
    anchors.push({ anchorId: await sha256(identity(fields)), ...fields });
  }
  return anchors;
}

// Refuses an anchor that lost its edition or whose identity no longer matches its content.
export async function verifyMaterialAnchor(anchor: MaterialAnchor): Promise<void> {
  const { anchorId, ...fields } = anchor;
  assertShape(fields);
  if (anchorId !== await sha256(identity(fields))) throw new Error("anchor identity does not match its content");
}
