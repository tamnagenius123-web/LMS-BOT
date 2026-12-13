import assert from "node:assert/strict";
import test from "node:test";

import type { ArtifactRef } from "../packages/contracts/src/artifacts.js";
import type { DocumentParseResult, ParsedDocumentBlock } from "../packages/contracts/src/document-parse.js";
import { cutMaterialAnchors, verifyMaterialAnchor, type MaterialAnchor } from "../packages/contracts/src/material-anchors.js";
import { MaterialAnchorStore } from "../packages/vault/src/material-anchors.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";

// Synthetic parsed textbook; no real course material.
const source: ArtifactRef = { tenantId: "tenant-a", artifactId: "material-ds", revisionId: "rev-1" };

function parsed(ref: ArtifactRef, texts: readonly [number | null, ParsedDocumentBlock["kind"], string][]): DocumentParseResult {
  let markdown = "";
  const blocks = texts.map(([page, kind, text], index): ParsedDocumentBlock => {
    const start = markdown.length;
    markdown += text + "\n\n";
    return {
      index, kind, text, level: kind === "heading" ? 1 : null, markdownSpan: { start, end: start + text.length },
      leaf: { kind: "source", ref: { ...ref, anchor: page === null ? { kind: "body" } : { kind: "page", page } } },
    };
  });
  return {
    markdown, blocks,
    receipt: {
      tenantId: ref.tenantId, source: ref, sourceSha256: "f".repeat(64), fileType: "pdf",
      parser: { id: "fixture", version: "1" }, markdownSha256: "0".repeat(64), blockCount: blocks.length, pageCount: 3,
      fidelity: { tables: "none-present", ocrUsed: false, unsupportedConstructs: [], partial: false, pageBoundaries: "layout" },
      warnings: [], parsedAt: "2026-12-13T00:00:00Z",
    },
  };
}

const textbook = parsed(source, [
  [1, "heading", "3장 스택"],
  [1, "paragraph", "스택은 후입선출 구조이다."],
  [2, "separator", ""],
  [2, "paragraph", "push 연산은 원소를 맨 위에 넣는다."],
  [3, "list", "pop, peek, isEmpty"],
]);

test("each text block becomes an anchor naming edition, page, block and the exact material revision", async () => {
  const anchors = await cutMaterialAnchors({ edition: "3rd edition", parse: textbook });
  assert.deepEqual(anchors.map(a => [a.page, a.block.index, a.block.kind]), [[1, 0, "heading"], [1, 1, "paragraph"], [2, 3, "paragraph"], [3, 4, "list"]]);
  for (const anchor of anchors) {
    assert.equal(anchor.edition, "3rd edition");
    assert.deepEqual(anchor.material, source);
    assert.equal(anchor.pagePrecision, "layout");
    assert.match(anchor.anchorId, /^[a-f0-9]{64}$/);
    await verifyMaterialAnchor(anchor);
  }
  // Deterministic: cutting the same revision again yields identical anchors.
  assert.deepEqual(await cutMaterialAnchors({ edition: "3rd edition", parse: textbook }), anchors);
});

test("an anchor that loses its edition or whose identity drifts is rejected", async () => {
  await assert.rejects(() => cutMaterialAnchors({ edition: " ", parse: textbook }), /edition/);
  const [anchor] = await cutMaterialAnchors({ edition: "3rd edition", parse: textbook });
  await assert.rejects(() => verifyMaterialAnchor({ ...anchor!, edition: "" }), /edition/);
  await assert.rejects(() => verifyMaterialAnchor({ ...anchor!, page: 2 }), /identity/);
  await assert.rejects(() => verifyMaterialAnchor({ ...anchor!, block: { ...anchor!.block, text: "changed" } }), /identity/);
  const foreign = parsed(source, [[1, "paragraph", "x"]]);
  const mixed = { ...foreign, blocks: [{ ...foreign.blocks[0]!, leaf: { kind: "source" as const, ref: { ...source, revisionId: "rev-0", anchor: { kind: "body" as const } } } }] };
  await assert.rejects(() => cutMaterialAnchors({ edition: "3rd edition", parse: mixed }), /revision/);
});

test("anchors survive a projection rebuild from vault objects with the same identity", async () => {
  const objects = new MemoryObjectStore();
  const writer = new MaterialAnchorStore(objects, "tenant-a");
  const anchors = await cutMaterialAnchors({ edition: "3rd edition", parse: textbook });
  await writer.commit(anchors);

  const rebuilt = new MaterialAnchorStore(objects, "tenant-a");
  await rebuilt.rebuild();
  assert.deepEqual(await rebuilt.forMaterial(source), anchors);
  for (const anchor of anchors) assert.deepEqual(await rebuilt.resolve(anchor.anchorId), anchor);
});

test("commit is idempotent and a new material revision keeps the earlier edition resolvable", async () => {
  const objects = new MemoryObjectStore();
  const store = new MaterialAnchorStore(objects, "tenant-a");
  const first = await cutMaterialAnchors({ edition: "3rd edition", parse: textbook });
  await store.commit(first);
  await store.commit(first);
  assert.equal((await objects.list("material-anchors/")).length, first.length);

  const nextRef = { ...source, revisionId: "rev-2" };
  const second = await cutMaterialAnchors({ edition: "4th edition", parse: parsed(nextRef, [[1, "paragraph", "스택은 LIFO 구조이다."]]) });
  await store.commit(second);
  const rebuilt = new MaterialAnchorStore(objects, "tenant-a");
  await rebuilt.rebuild();
  assert.equal((await rebuilt.resolve(first[1]!.anchorId))?.edition, "3rd edition");
  assert.equal((await rebuilt.resolve(second[0]!.anchorId))?.edition, "4th edition");
  assert.deepEqual((await rebuilt.forMaterial(source)).map(a => a.anchorId), first.map(a => a.anchorId));
});

test("the store refuses anchors of another tenant and tampered stored anchors", async () => {
  const objects = new MemoryObjectStore();
  const anchors = await cutMaterialAnchors({ edition: "3rd edition", parse: textbook });
  await assert.rejects(() => new MaterialAnchorStore(objects, "tenant-b").commit(anchors), /tenant/);
  const store = new MaterialAnchorStore(objects, "tenant-a");
  await store.commit(anchors);
  const [key] = await objects.list("material-anchors/");
  const stored = JSON.parse(new TextDecoder().decode((await objects.get(key!))!.body)) as MaterialAnchor;
  await objects.put(key!, new TextEncoder().encode(JSON.stringify({ ...stored, page: 99 })));
  await assert.rejects(() => new MaterialAnchorStore(objects, "tenant-a").rebuild(), /identity/);
});
