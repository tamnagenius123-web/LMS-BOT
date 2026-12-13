import { createHash } from "node:crypto";
import { listUnspecified, sk03ProfileHash, type Sk03Profile } from "./slide-profile.js";

// SK03 profile compiler (SK03.4, memo slice D2). Reads DESIGN.md (the normative token contract), lints it with the
// memo's rules, resolves its roles per mode through the SK03.3 profile, and compiles per-target values. tokens.json is
// this module's output, never a source. Values the profile leaves unspecified are not compiled; they are listed.

export type DesignValue = string | number | DesignMap;
export interface DesignMap { readonly [key: string]: DesignValue }
export type LintRule = "absent-frontmatter" | "missing-sections" | "section-order" | "broken-ref" | "missing-primary"
  | "missing-typography" | "orphaned-tokens" | "recipe-ref" | "dark-overlay" | "parse";
export interface LintFinding { rule: LintRule; detail: string }

export const DESIGN_SECTIONS = ["Overview", "Colors", "Typography", "Layout", "Elevation & Depth", "Shapes", "Components", "Do's and Don'ts"] as const;
const PRIMITIVE_GROUPS = ["colors", "typography", "rounded", "spacing"] as const;
const REF = /^\{([A-Za-z0-9.-]+)\}$/;

/** The frontmatter's YAML subset: two-space nested maps, double-quoted strings, numbers, one-line flow maps. */
function parseFrontmatter(lines: readonly string[]): DesignMap {
  const root: Record<string, DesignValue> = {};
  const stack: { indent: number; map: Record<string, DesignValue> }[] = [{ indent: -1, map: root }];
  const scalar = (raw: string, at: number): string | number => {
    const s = raw.trim();
    if (/^"[^"\\]*"$/.test(s)) return s.slice(1, -1);
    if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
    throw new Error(`line ${at}: unsupported value ${s}`);
  };
  lines.forEach((line, i) => {
    if (!line.trim()) return;
    const m = /^( *)([A-Za-z0-9-]+):(?: (.*))?$/.exec(line);
    if (!m || m[1]!.length % 2) throw new Error(`line ${i + 2}: unsupported YAML`);
    const indent = m[1]!.length, key = m[2]!, rest = m[3]?.trim() ?? "";
    while (stack[stack.length - 1]!.indent >= indent) stack.pop();
    const parent = stack[stack.length - 1]!.map;
    if (key in parent) throw new Error(`line ${i + 2}: duplicate key ${key}`);
    if (!rest) { const map: Record<string, DesignValue> = {}; parent[key] = map; stack.push({ indent, map }); return; }
    if (rest.startsWith("{")) {
      if (!rest.endsWith("}")) throw new Error(`line ${i + 2}: unterminated flow map`);
      const map: Record<string, DesignValue> = {};
      for (const part of rest.slice(1, -1).split(/,(?=\s*[A-Za-z0-9-]+:)/)) {
        const pm = /^\s*([A-Za-z0-9-]+):\s*(.+)$/.exec(part);
        if (!pm) throw new Error(`line ${i + 2}: unsupported flow entry`);
        map[pm[1]!] = scalar(pm[2]!, i + 2);
      }
      parent[key] = map;
    } else parent[key] = scalar(rest, i + 2);
  });
  return root;
}

export interface DesignDoc { frontmatter: DesignMap | null; sections: string[] }
export function parseDesign(text: string): DesignDoc {
  const lines = text.split("\n");
  const end = lines[0] === "---" ? lines.indexOf("---", 1) : -1;
  const frontmatter = end > 0 ? parseFrontmatter(lines.slice(1, end)) : null;
  const sections = lines.slice(Math.max(end, 0) + 1).filter(l => /^# /.test(l)).map(l => l.slice(2).trim());
  return { frontmatter, sections };
}

const isMap = (v: DesignValue | undefined): v is DesignMap => typeof v === "object" && v !== null;
function at(root: DesignMap, path: string): DesignValue | undefined {
  let v: DesignValue | undefined = root;
  for (const k of path.split(".")) v = isMap(v) ? v[k] : undefined;
  return v;
}
/** Every string leaf (flow maps included) with its dotted path. */
function leaves(map: DesignMap, prefix: string, out: [string, DesignValue][] = []): [string, DesignValue][] {
  for (const [k, v] of Object.entries(map)) {
    const p = prefix ? `${prefix}.${k}` : k;
    if (isMap(v)) leaves(v, p, out); else out.push([p, v]);
  }
  return out;
}

export function lintDesign(text: string, profile: Sk03Profile): LintFinding[] {
  let doc: DesignDoc;
  try { doc = parseDesign(text); } catch (e) { return [{ rule: "parse", detail: (e as Error).message }]; }
  const out: LintFinding[] = [];
  const fm = doc.frontmatter;
  if (!fm) return [{ rule: "absent-frontmatter", detail: "DESIGN.md must open with a --- frontmatter block" }];
  const missing = DESIGN_SECTIONS.filter(s => !doc.sections.includes(s));
  if (missing.length) out.push({ rule: "missing-sections", detail: missing.join(", ") });
  const order = doc.sections.filter(s => (DESIGN_SECTIONS as readonly string[]).includes(s));
  if (!missing.length && order.join("|") !== DESIGN_SECTIONS.join("|")) out.push({ rule: "section-order", detail: order.join(" → ") });
  const { scale, roles, rolesDark } = profile.serialization.reservedGroups;
  const roleMap = at(fm, roles), darkMap = at(fm, rolesDark);
  if (!isMap(roleMap) || !isMap(darkMap) || !isMap(at(fm, scale))) {
    out.push({ rule: "broken-ref", detail: `reserved groups ${scale}, ${roles} and ${rolesDark} must be maps` });
    return out;
  }
  // References: each resolves to an existing path, without a cycle.
  const all = leaves(fm, "");
  for (const [path, v] of all) {
    const m = typeof v === "string" ? REF.exec(v) : null;
    if (!m) continue;
    const seen = new Set([path]);
    let target = m[1]!, cur = at(fm, target);
    while (typeof cur === "string" && REF.test(cur) && !seen.has(target)) { seen.add(target); target = REF.exec(cur)![1]!; cur = at(fm, target); }
    if (cur === undefined) out.push({ rule: "broken-ref", detail: `${path} → {${target}} does not exist` });
    else if (seen.has(target)) out.push({ rule: "broken-ref", detail: `${path}: reference cycle through {${target}}` });
  }
  if (typeof at(fm, "colors.primary") !== "string" || at(fm, `${roles}.primary`) === undefined) out.push({ rule: "missing-primary", detail: "colors.primary and its role are required" });
  const typeRoles = [...profile.font.scripts.latin, ...profile.font.scripts.ko, profile.font.numeric];
  const noType = typeRoles.filter(r => !isMap(at(fm, r)));
  if (noType.length) out.push({ rule: "missing-typography", detail: noType.join(", ") });
  // Recipes: every other components group references only the role map; the dark map only overrides existing roles.
  const reserved = new Set([scale, roles, rolesDark]);
  for (const [path, v] of all) {
    if (!path.startsWith("components.") || [...reserved].some(r => path.startsWith(`${r}.`))) continue;
    if (typeof v !== "string" || !v.startsWith(`{${roles}.`)) out.push({ rule: "recipe-ref", detail: `${path} must reference ${roles}.*` });
  }
  for (const k of Object.keys(darkMap)) if (!(k in roleMap)) out.push({ rule: "dark-overlay", detail: `${rolesDark}.${k} has no default role` });
  // Orphans: a primitive (a raw value or a typography preset) that neither role map reaches.
  const used = new Set<string>();
  for (const v of [...Object.values(roleMap), ...Object.values(darkMap)]) { const m = typeof v === "string" ? REF.exec(v) : null; if (m) used.add(m[1]!); }
  const primitives = [...PRIMITIVE_GROUPS.flatMap(g => Object.keys(isMap(fm[g]) ? fm[g] : {}).map(k => `${g}.${k}`)),
    ...Object.keys(at(fm, scale) as DesignMap).map(k => `${scale}.${k}`)];
  const orphans = primitives.filter(p => !used.has(p));
  if (orphans.length) out.push({ rule: "orphaned-tokens", detail: orphans.join(", ") });
  return out;
}

// ---------- compile ----------
export interface TargetValues {
  html: Record<string, string>;
  slides: { colors: Record<string, string> };
  pptx: { colors: Record<string, string>; lengthsIn: Record<string, number>; typePt: Record<string, number> };
}
/** The v0.1.0 names kept as generated aliases (memo §1.1: the safe ones; faint, accent-2, surface-raised need use-site
 *  classification first). Key = the SlideTheme color key the renderers read. */
export const COMPAT_ALIASES: Readonly<Record<string, { cssVar: string; role: string }>> = {
  bg: { cssVar: "--slide-bg", role: "canvas" }, text: { cssVar: "--slide-text", role: "ink" },
  textMuted: { cssVar: "--slide-text-muted", role: "ink-muted" }, border: { cssVar: "--slide-border", role: "hairline" },
  accent: { cssVar: "--slide-accent", role: "primary" }, accentForeground: { cssVar: "--slide-accent-foreground", role: "on-primary" },
};
const HEX = /^#[0-9A-Fa-f]{6}$/, PX = /^(\d+(?:\.\d+)?)px$/;

export interface CompiledTokens {
  $meta: { name: string; version: string; generatedBy: string; source: { path: string; sha256: string }; profile: { contractVersion: string; sha256: string };
    note: string; unspecified: string[] };
  modes: Record<"paper" | "ink", TargetValues>;
  themes: Record<"paper" | "ink", { color: Record<string, { cssVar: string; value: string }> }>;
}

export function compileDesign(text: string, profile: Sk03Profile): CompiledTokens {
  const findings = lintDesign(text, profile);
  if (findings.length) throw new Error(`DESIGN.md refused: ${findings.map(f => `${f.rule} (${f.detail})`).join("; ")}`);
  const sha256 = createHash("sha256").update(text).digest("hex");
  if (sha256 !== profile.sources.design.sha256) throw new Error("DESIGN.md does not match the profile's pinned hash");
  const fm = parseDesign(text).frontmatter!;
  const { roles, rolesDark } = profile.serialization.reservedGroups;
  const resolve = (v: DesignValue): DesignValue => { let cur = v; while (typeof cur === "string" && REF.test(cur)) cur = at(fm, REF.exec(cur)![1]!)!; return cur; };
  const { ptPerPx, pxPerInch } = profile.targets.pptx.geometry;
  const modeValues = (mode: "paper" | "ink"): TargetValues => {
    const map = { ...(at(fm, roles) as DesignMap), ...(mode === "ink" ? at(fm, rolesDark) as DesignMap : {}) };
    const t: TargetValues = { html: {}, slides: { colors: {} }, pptx: { colors: {}, lengthsIn: {}, typePt: {} } };
    for (const [role, raw] of Object.entries(map)) {
      const v = resolve(raw);
      if (isMap(v)) {
        const size = PX.exec(String(v.fontSize));
        t.html[`--slide-${role}-font`] = `${v.fontWeight} ${v.fontSize}/${v.lineHeight} ${v.fontFamily}`;
        t.html[`--slide-${role}-tracking`] = String(v.letterSpacing);
        if (size) t.pptx.typePt[role] = Number(size[1]) * ptPerPx;
        continue;
      }
      t.html[`--slide-${role}`] = String(v);
      if (typeof v === "string" && HEX.test(v)) { t.slides.colors[role] = v.toUpperCase(); t.pptx.colors[role] = v.slice(1).toUpperCase(); }
      const px = typeof v === "string" ? PX.exec(v) : null;
      if (px) t.pptx.lengthsIn[role] = Number(px[1]) / pxPerInch;
    }
    for (const a of Object.values(COMPAT_ALIASES)) t.html[a.cssVar] = t.html[`--slide-${a.role}`]!;
    return t;
  };
  const modes = { paper: modeValues("paper"), ink: modeValues("ink") };
  const theme = (mode: "paper" | "ink") => ({ color: Object.fromEntries(Object.entries(COMPAT_ALIASES).map(([k, a]) => [k, { cssVar: a.cssVar, value: modes[mode].html[a.cssVar]! }])) });
  return {
    $meta: { name: "SK03 slide design tokens (generated)", version: profile.contractVersion, generatedBy: "packages/core/src/slide-design.ts (scripts/sk03-tokens.ts)",
      source: { path: profile.sources.design.path, sha256 }, profile: { contractVersion: profile.contractVersion, sha256: sk03ProfileHash(profile) },
      note: "Generated from DESIGN.md through the SK03 profile; do not edit. Slides sizes and positions and the Slides/PPTX font faces are not compiled until the profile specifies them (unspecified). Motion and 3D are HTML-only.",
      unspecified: listUnspecified(profile).map(b => b.path) },
    modes, themes: { paper: theme("paper"), ink: theme("ink") },
  };
}

/** tokens.json's exact bytes: stable key order as compiled, two-space indent, one trailing newline. */
export function serializeTokens(tokens: CompiledTokens): string {
  return `${JSON.stringify(tokens, null, 2)}\n`;
}
