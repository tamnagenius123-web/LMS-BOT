import { isDeepStrictEqual } from "node:util";
import { buildGraph, TrackerGraphError } from "./graph.js";
import type { Board } from "./types.js";
import { canonicalJson, sha256Hex } from "./util.js";

// Authorized board writer (orchestration G6-A, enabled by the owner on
// 2026-11-30). The board file stays the only authority for work; this
// module is the single code path that may change it, and only through
// typed operations against an expected revision:
//
//   claim                 unclaimed, unblocked, ready unit -> claimed by owner
//   release               a claim the named owner holds -> unclaimed
//   add_split_children    register committed split children; the parent
//                         gains them as predecessors (it finishes after them)
//
// A patch applies all of its operations or none, advances the revision by
// exactly one, and is rejected if the result breaks the board's own rules
// (unique IDs, ID syntax, known predecessors, no cycle, non-empty owner).
// Rendering rewrites only the touched unit blocks and the revision line, so
// a write never reformats units it did not change; the rendered text is
// re-parsed and must equal the patched document exactly. Landing still
// goes through a PR and the ci + policy gate — nothing here pushes.

export interface BoardUnitRecord {
  readonly unit_id: string;
  readonly version?: string;
  readonly title: string;
  readonly predecessors: readonly string[];
  readonly lane: string;
  readonly state: string;
  readonly claim: { readonly owner: string } | null;
  readonly block: { readonly state?: string; readonly reason: string } | null;
  readonly observation: { readonly sequence: number; readonly pr: unknown };
  readonly [extra: string]: unknown;
}

export interface BoardDocument {
  readonly revision: number;
  readonly units: readonly BoardUnitRecord[];
  readonly [extra: string]: unknown;
}

export interface SplitChildSpec {
  readonly unit_id: string;
  readonly title: string;
  readonly predecessors: readonly string[];
}

export type BoardOp =
  | { readonly op: "claim"; readonly unit_id: string; readonly owner: string }
  | { readonly op: "release"; readonly unit_id: string; readonly owner: string }
  | { readonly op: "add_split_children"; readonly parent: string; readonly negotiationId: string; readonly children: readonly SplitChildSpec[] };

export interface BoardPatch {
  readonly expectedRevision: number;
  readonly reason: string;
  readonly ops: readonly BoardOp[];
}

export type BoardWriteError =
  | "REVISION_CONFLICT" | "EMPTY_PATCH" | "INVALID_OP" | "UNKNOWN_UNIT" | "NOT_CLAIMABLE"
  | "NOT_READY" | "NOT_HOLDER" | "DUPLICATE_UNIT" | "INVALID_UNIT_ID" | "GRAPH_INVALID";

export type WriteResult =
  | { readonly ok: true; readonly doc: BoardDocument; readonly digest: string }
  | { readonly ok: false; readonly code: BoardWriteError; readonly detail: string };

const UNIT_ID = /^[A-Z][A-Za-z0-9-]*(?:\.[0-9]+)*$/;
const OP_KEYS: Readonly<Record<string, readonly string[]>> = {
  claim: ["op", "owner", "unit_id"],
  release: ["op", "owner", "unit_id"],
  add_split_children: ["children", "negotiationId", "op", "parent"],
};

const bad = (code: BoardWriteError, detail: string): WriteResult => ({ ok: false, code, detail });

function typed(op: unknown): op is BoardOp {
  if (typeof op !== "object" || op === null) return false;
  const keys = OP_KEYS[String((op as { op?: unknown }).op)];
  return keys !== undefined && isDeepStrictEqual(Object.keys(op).sort(), keys);
}

export function applyBoardPatch(doc: BoardDocument, patch: BoardPatch): WriteResult {
  if (patch.expectedRevision !== doc.revision) return bad("REVISION_CONFLICT", `expected ${patch.expectedRevision}, board is ${doc.revision}`);
  if (patch.ops.length === 0) return bad("EMPTY_PATCH", "no operations");
  const units = new Map(doc.units.map((u) => [u.unit_id, u] as const));
  const order = doc.units.map((u) => u.unit_id);
  for (const op of patch.ops) {
    if (!typed(op)) return bad("INVALID_OP", canonicalJson(op));
    if (op.op === "claim") {
      const u = units.get(op.unit_id);
      if (!u) return bad("UNKNOWN_UNIT", op.unit_id);
      if (!op.owner.trim()) return bad("INVALID_OP", "empty owner");
      if (u.state !== "unclaimed" || u.claim !== null || u.block !== null) return bad("NOT_CLAIMABLE", `${op.unit_id} is ${u.state}`);
      if (!u.predecessors.every((p) => units.get(p)?.state === "merged")) return bad("NOT_READY", op.unit_id);
      units.set(op.unit_id, { ...u, state: "claimed", claim: { owner: op.owner } });
    } else if (op.op === "release") {
      const u = units.get(op.unit_id);
      if (!u) return bad("UNKNOWN_UNIT", op.unit_id);
      if (u.state !== "claimed" || u.claim?.owner !== op.owner) return bad("NOT_HOLDER", `${op.unit_id} is not claimed by ${op.owner}`);
      units.set(op.unit_id, { ...u, state: "unclaimed", claim: null });
    } else {
      const parent = units.get(op.parent);
      if (!parent) return bad("UNKNOWN_UNIT", op.parent);
      if (parent.state === "merged" || op.children.length < 2) return bad("INVALID_OP", `split of ${op.parent}`);
      const at = order.indexOf(op.parent);
      op.children.forEach((c, i) => {
        order.splice(at + 1 + i, 0, c.unit_id);
      });
      for (const c of op.children) {
        if (!UNIT_ID.test(c.unit_id)) return bad("INVALID_UNIT_ID", c.unit_id);
        if (units.has(c.unit_id)) return bad("DUPLICATE_UNIT", c.unit_id);
        if (!c.title.trim()) return bad("INVALID_OP", `empty title for ${c.unit_id}`);
        units.set(c.unit_id, {
          unit_id: c.unit_id, version: parent.version ?? "0.0.0", title: c.title, predecessors: [...c.predecessors],
          lane: parent.lane, state: "unclaimed", claim: null, block: null, observation: { sequence: 0, pr: null },
          implementationScope: `Split of ${op.parent} by committed claim negotiation ${op.negotiationId}.`, evidence: [], followUps: [],
        });
      }
      units.set(op.parent, { ...parent, predecessors: [...parent.predecessors, ...op.children.map((c) => c.unit_id)] });
    }
  }
  const next: BoardDocument = { ...doc, revision: doc.revision + 1, units: order.map((id) => units.get(id) as BoardUnitRecord) };
  try {
    buildGraph(next as unknown as Board);
  } catch (err) {
    if (err instanceof TrackerGraphError) return bad("GRAPH_INVALID", err.message);
    throw err;
  }
  if (next.units.some((u) => u.claim !== null && !u.claim.owner.trim())) return bad("INVALID_OP", "empty claim owner");
  return { ok: true, doc: next, digest: sha256Hex(canonicalJson(next)) };
}

/** Render `after` into `text` (the file as read for `before`), touching only
 * changed unit blocks, inserted units and the revision line. */
export function renderBoardEdit(text: string, before: BoardDocument, after: BoardDocument): string {
  const lines = text.split("\n");
  const block = (u: BoardUnitRecord): string[] => JSON.stringify(u, null, 1).split("\n").map((l) => "  " + l);
  const span = (id: string): [number, number] => {
    const key = lines.findIndex((l) => l === `   "unit_id": ${JSON.stringify(id)},`);
    let start = key;
    while (start > 0 && lines[start] !== "  {") start--;
    let end = key;
    while (end < lines.length && lines[end] !== "  }" && lines[end] !== "  },") end++;
    if (key < 0 || start < 0 || end >= lines.length) throw new Error(`board text: cannot locate unit ${id}`);
    return [start, end];
  };
  const old = new Map(before.units.map((u) => [u.unit_id, u] as const));
  const ids = after.units.map((u) => u.unit_id);
  // Rewrite changed units bottom-up so earlier line numbers stay valid.
  const edits: { at: number; remove: number; insert: string[]; seq: number }[] = [];
  for (const u of after.units) {
    const prev = old.get(u.unit_id);
    if (prev === undefined || isDeepStrictEqual(prev, u)) continue;
    const [s, e] = span(u.unit_id);
    const comma = (lines[e] ?? "").endsWith(",");
    const body = block(u);
    if (comma) body[body.length - 1] += ",";
    edits.push({ at: s, remove: e - s + 1, insert: body, seq: edits.length });
  }
  // Insert new units after the nearest preceding existing unit.
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i] as string;
    if (old.has(id)) continue;
    let anchor = i - 1;
    while (anchor >= 0 && !old.has(ids[anchor] as string)) anchor--;
    if (anchor < 0) throw new Error("board text: a new unit needs an existing unit before it");
    const [, e] = span(ids[anchor] as string);
    const body = block(after.units[i] as BoardUnitRecord);
    body[body.length - 1] += ",";
    if (!(lines[e] ?? "").endsWith(",")) throw new Error("board text: inserting after the last unit is not supported");
    edits.push({ at: e + 1, remove: 0, insert: body, seq: edits.length });
  }
  // Bottom-up; inserts sharing a position go in reverse so they end in order.
  edits.sort((a, b) => b.at - a.at || b.seq - a.seq);
  for (const ed of edits) lines.splice(ed.at, ed.remove, ...ed.insert);
  const rev = lines.findIndex((l) => l === ` "revision": ${before.revision},`);
  if (rev < 0) throw new Error("board text: revision line not found");
  lines[rev] = ` "revision": ${after.revision},`;
  const out = lines.join("\n");
  if (!isDeepStrictEqual(JSON.parse(out), JSON.parse(JSON.stringify(after)))) throw new Error("board text: rendered board does not equal the patched document");
  return out;
}
