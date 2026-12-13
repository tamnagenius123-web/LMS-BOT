// Resource-scope normalization and overlap (Astra blank B06 default:
// whole normalized resources; an uncertain alias rejects admission).
// A scope is a repository-relative path. "dir/" (trailing slash) or
// "dir/**" denotes a directory and covers every descendant; anything
// else denotes exactly one file. Scope intersection uses these resource
// semantics, never raw string equality (P10 reviewer criterion).

import type { Result } from "./canonical.js";
import { compareIds, fail, ok } from "./canonical.js";

export interface NormalScope {
  /** Canonical path without leading "./" or trailing "/". "" is the repository root. */
  readonly path: string;
  readonly directory: boolean;
}

export type ScopeError = "SCOPE_ALIAS_UNCERTAIN" | "SCOPE_ESCAPES_ROOT" | "SCOPE_EMPTY";

const UNCERTAIN = /[*?[\]{}\\%]|^~|\0/;

export function normalizeScope(raw: string): Result<NormalScope, ScopeError> {
  let text = raw.trim();
  if (text === "") return fail("SCOPE_EMPTY");
  let directory = false;
  if (text.endsWith("/**")) {
    text = text.slice(0, -3);
    directory = true;
  }
  if (text.endsWith("/") || text === "." || text === "") directory = true;
  if (UNCERTAIN.test(text)) return fail("SCOPE_ALIAS_UNCERTAIN", raw);
  if (text.startsWith("/")) return fail("SCOPE_ESCAPES_ROOT", raw);
  const parts: string[] = [];
  for (const seg of text.split("/")) {
    if (seg === "" || seg === ".") continue;
    // Trailing dots/spaces alias the trimmed name on some filesystems.
    if (/[. ]$/.test(seg) && seg !== "..") return fail("SCOPE_ALIAS_UNCERTAIN", raw);
    if (seg === "..") {
      if (parts.length === 0) return fail("SCOPE_ESCAPES_ROOT", raw);
      parts.pop();
      continue;
    }
    parts.push(seg);
  }
  const path = parts.join("/");
  return ok({ path, directory: directory || path === "" });
}

/** Does scope `outer` cover every resource in scope `inner`? */
export function covers(outer: NormalScope, inner: NormalScope): boolean {
  if (!outer.directory) return !inner.directory && outer.path === inner.path;
  if (outer.path === "") return true;
  return inner.path === outer.path || inner.path.startsWith(outer.path + "/");
}

/** Do two scopes share at least one resource? */
export function overlaps(a: NormalScope, b: NormalScope): boolean {
  // With file/directory semantics two scopes intersect exactly when one
  // contains the other (two directories nest or are disjoint). Overlap is
  // judged on case- and Unicode-folded paths, because case-insensitive
  // filesystems alias them; coverage (`covers`) stays exact, so authority
  // is never granted through an alias.
  const fa = fold(a);
  const fb = fold(b);
  return covers(fa, fb) || covers(fb, fa);
}

function fold(s: NormalScope): NormalScope {
  return { path: s.path.normalize("NFC").toLowerCase(), directory: s.directory };
}

export function scopeKey(s: NormalScope): string {
  return s.directory ? (s.path === "" ? "/" : s.path + "/") : s.path;
}

/** Normalize a list; any uncertain member fails the whole list. Output is
 * sorted and de-duplicated so equal scope sets have equal encodings. */
export function normalizeScopes(raw: readonly string[]): Result<readonly NormalScope[], ScopeError> {
  const out = new Map<string, NormalScope>();
  for (const r of raw) {
    const n = normalizeScope(r);
    if (!n.ok) return n;
    out.set(scopeKey(n.value), n.value);
  }
  return ok([...out.entries()].sort(([a], [b]) => compareIds(a, b)).map(([, v]) => v));
}

/** Every member of `inner` is covered by some member of `outer`. */
export function setCovers(outer: readonly NormalScope[], inner: readonly NormalScope[]): boolean {
  return inner.every((i) => outer.some((o) => covers(o, i)));
}

export function setsOverlap(a: readonly NormalScope[], b: readonly NormalScope[]): boolean {
  return a.some((x) => b.some((y) => overlaps(x, y)));
}
