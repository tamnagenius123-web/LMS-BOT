import { z } from "zod";
import { refKey, type ArtifactRef } from "./artifacts.js";
import { browserRefSchema } from "./browser.js";
import { artifactRefSchema } from "./tool-artifact.js";

// INORI grade catalog and assessment contracts (IG01).
// Design source: ASTRA_ROUND3_DELTA §2.1–2.7 with ROUND3_SUPPLEMENT §1/§10,
// the filed taxonomy INORI_GRADE_SOURCE.md (IG00), and
// LMS_BOT_LEAN_INORI_SPARSE_MEMORY_RESEARCH §3.
//
// Three records stay separate (§2.7): lifecycle lives on the tool/skill
// manifest, the execution grant lives with the gateway, and this module
// holds only the grade assessment. An assessment carries no lifecycle or
// grant field, so a high grade cannot be read as authority.

const ref = browserRefSchema;
const sha256 = z.string().regex(/^[a-f0-9]{64}$/);

export const GRADE_IDS = ["S", "A", "B", "C", "D", "F"] as const; // best-first
export type GradeId = typeof GRADE_IDS[number];
export const SKILL_KINDS = ["core", "active", "passive", "hook"] as const;
// The chair's core-skill categories. Distinct from kind "core" (§2.2).
export const CORE_SKILL_CATEGORIES = ["mcp_or_cli", "harness", "plugins", "hook", "tool_and_deterministic_tool"] as const;
export const UNGRADED_LABEL = "Ungraded — INORI definition pending";

export interface GradeDefinition {
  id: GradeId; meaning: string;
  authority: "chair-defined" | "seat-interpolation";
  // False where the source gives no operational threshold. The evaluator never awards it.
  computable: boolean;
}
export interface GradeCatalog {
  revision: string;
  source: { repository: string; files: readonly { path: string; blob: string }[]; filedAs: string };
  grades: readonly GradeDefinition[];
}

// Transcribed from INORI_GRADE_SOURCE.md. The revision names that filed
// document's blob on main. D has no computed threshold upstream either
// (§2.1), so it stays a visible blank rather than an invented number.
export const INORI_GRADE_CATALOG: GradeCatalog = {
  revision: "inori-grade-source@754a420293170076f7fd36602180021916e923ae",
  source: {
    repository: "tamnagenius123-web/hallaon-ocg",
    files: [
      { path: ".claude/plugins/kimi-implementer/kimi_impl/skill_grade_map.py", blob: "1808c47809009de9420db5e2a2628256e171c65a" },
      { path: ".claude/plugins/kimi-implementer/kimi_impl/core_skill_grade.py", blob: "308bfa7de89b14f9749b01c9e9ac0f259416590c" },
    ],
    filedAs: "docs/design/INORI_GRADE_SOURCE.md",
  },
  grades: [
    { id: "S", meaning: "a multi-dimensional prism showing several scenes", authority: "chair-defined", computable: true },
    { id: "A", meaning: "a puzzle showing one scene", authority: "chair-defined", computable: true },
    { id: "B", meaning: "bound but not closed, or closed but sceneless", authority: "seat-interpolation", computable: true },
    { id: "C", meaning: "a fragment you can recognise the object from", authority: "chair-defined", computable: true },
    { id: "D", meaning: "more than one piece, not yet recognisable", authority: "seat-interpolation", computable: false },
    { id: "F", meaning: "one puzzle piece", authority: "chair-defined", computable: true },
  ],
};

const gradeIdSchema = z.enum(GRADE_IDS);
const rank = (g: GradeId): number => GRADE_IDS.indexOf(g);
const worst = (grades: readonly GradeId[]): GradeId => grades.reduce((a, b) => (rank(b) > rank(a) ? b : a));

// An id is canonical only against the exact catalog revision it was issued under.
export function parseGradeId(catalog: GradeCatalog, value: unknown, catalogRevision: string): GradeId {
  if (catalogRevision !== catalog.revision) throw new Error(`grade from another catalog revision: ${catalogRevision}`);
  const id = gradeIdSchema.parse(value);
  if (!catalog.grades.some(g => g.id === id)) throw new Error(`unknown grade id: ${id}`);
  return id;
}

const evidenceAnchor = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("body") }),
  z.strictObject({ kind: z.literal("time"), startSeconds: z.number().nonnegative(), endSeconds: z.number().positive() }),
  z.strictObject({ kind: z.literal("page"), page: z.number().int().positive() }),
  z.strictObject({ kind: z.literal("span"), start: z.number().int().nonnegative(), end: z.number().int().positive() }),
]);

// §2.5 input. It names what to measure and never what was measured: a
// candidate cannot supply its own successful assessment.
export const skillAssessmentInputSchema = z.strictObject({
  tenantId: ref, skillId: ref, kind: z.enum(SKILL_KINDS),
  dependencies: z.array(artifactRefSchema).max(64),
  skillDocHash: sha256, bundleHash: sha256.nullable(),
  inputContract: artifactRefSchema, outputContract: artifactRefSchema,
  fixtures: z.array(artifactRefSchema).max(64),
  evidenceAnchors: z.array(artifactRefSchema.extend({ anchor: evidenceAnchor })).max(256),
  oracles: z.array(artifactRefSchema).max(64),
  candidateGrade: gradeIdSchema.nullable(),
});
export type SkillAssessmentInput = z.infer<typeof skillAssessmentInputSchema>;

const categoryEvidence = z.strictObject({
  category: z.enum(CORE_SKILL_CATEGORIES),
  // mcp_or_cli is disjunctive; each arm is reported on its own row.
  arm: z.enum(["mcp", "cli"]).nullable(),
  path: z.string().min(1).max(512), anchor: z.string().min(1).max(512), evidenceRevision: sha256,
  fileExists: z.boolean(), anchorExists: z.boolean(), verified: z.boolean(),
}).refine(e => (e.category === "mcp_or_cli") === (e.arm !== null), { message: "only mcp_or_cli rows carry an arm" });

export const skillMeasurementsSchema = z.strictObject({
  categoryEvidence: z.array(categoryEvidence).max(64),
  binding: z.strictObject({ ledgerIntegrity: z.boolean(), boundModules: z.array(ref).max(64) }),
  closure: z.strictObject({ ok: z.boolean(), written: artifactRefSchema.nullable(), readBack: artifactRefSchema.nullable() }),
  oracles: z.array(z.strictObject({ oracle: artifactRefSchema, domain: ref, callable: z.boolean() })).max(64),
  scenes: z.array(z.strictObject({
    inputModality: ref, outputArtifactKind: ref, consumer: ref, boundModule: ref, domain: ref,
  })).max(64),
});
export type SkillMeasurements = z.infer<typeof skillMeasurementsSchema>;

export const skillAssessmentSchema = z.strictObject({
  schemaVersion: z.literal("1"), assessmentId: ref, tenantId: ref, skillId: ref,
  skillDocHash: sha256, bundleHash: sha256.nullable(), catalogRevision: z.string().min(1).max(256), evaluatorRevision: ref,
  measurements: skillMeasurementsSchema,
  computedGrade: gradeIdSchema,
  caps: z.strictObject({ structural: gradeIdSchema.nullable(), hook: gradeIdSchema.nullable(), frozenInterface: gradeIdSchema.nullable() }),
  effectiveGrade: gradeIdSchema,
  declaredGrade: gradeIdSchema.nullable(),
  r7: z.enum(["pass", "violation"]),
  isCoreSkill: z.boolean(),
});
export type SkillAssessment = z.infer<typeof skillAssessmentSchema>;

const validated = (e: SkillMeasurements["categoryEvidence"][number]): boolean => e.fileExists && e.anchorExists && e.verified;

// §2.6, an adaptation of core_skill_grade.compute_grade() to generated
// skills (labelled as such by the source). It never returns D.
export function computeGrade(m: SkillMeasurements): GradeId {
  const bindingOk = m.binding.ledgerIntegrity && m.binding.boundModules.length > 0;
  const { written, readBack } = m.closure;
  const closureOk = m.closure.ok && written !== null && readBack !== null && refKey(written) === refKey(readBack);
  const domains = new Set(m.oracles.filter(o => o.callable).map(o => o.domain));
  // A scene is one input → output → consumer flow; stages of the same flow count once.
  const scenes = new Set(m.scenes
    .filter(s => bindingOk && m.binding.boundModules.includes(s.boundModule) && domains.has(s.domain))
    .map(s => JSON.stringify([s.inputModality, s.outputArtifactKind, s.consumer])));
  if (bindingOk && closureOk && scenes.size >= 2) return "S";
  if (bindingOk && scenes.size >= 1) return "A";
  if (bindingOk || closureOk) return "B";
  return m.categoryEvidence.some(validated) ? "C" : "F";
}

export function isCoreSkill(m: SkillMeasurements): boolean {
  return CORE_SKILL_CATEGORIES.every(c => m.categoryEvidence.some(e => e.category === c && validated(e)));
}

// A stored assessment is accepted only when every derived field follows from
// its own measurements, so no record can claim more than its evidence.
export function parseSkillAssessment(value: unknown, catalog: GradeCatalog): SkillAssessment {
  const a = skillAssessmentSchema.parse(value);
  for (const g of [a.computedGrade, a.effectiveGrade, a.declaredGrade, ...Object.values(a.caps)])
    if (g !== null) parseGradeId(catalog, g, a.catalogRevision);
  const m = a.measurements;
  const refs: ArtifactRef[] = [...m.oracles.map(o => o.oracle),
    ...[m.closure.written, m.closure.readBack].filter((r): r is ArtifactRef => r !== null)];
  if (refs.some(r => r.tenantId !== a.tenantId)) throw new Error("measurement ref belongs to another tenant");
  if (m.closure.ok && (!m.closure.written || !m.closure.readBack || refKey(m.closure.written) !== refKey(m.closure.readBack)))
    throw new Error("closure claimed without reading back the written artifact");
  if (a.computedGrade !== computeGrade(m)) throw new Error(`computed grade does not follow from measurements: ${a.computedGrade}`);
  const caps = Object.values(a.caps).filter((g): g is GradeId => g !== null);
  if (a.effectiveGrade !== worst([a.computedGrade, ...caps]))
    throw new Error("effective grade is not the worst of computed grade and caps");
  const outranks = a.declaredGrade !== null && rank(a.declaredGrade) < rank(a.computedGrade);
  if ((a.r7 === "violation") !== outranks) throw new Error("R7 result does not match declared versus computed grade");
  if (a.isCoreSkill !== isCoreSkill(m)) throw new Error("core-skill status does not follow from category evidence");
  return a;
}

export function gradeLabel(assessment: SkillAssessment | null, catalog: GradeCatalog = INORI_GRADE_CATALOG): string {
  if (!assessment) return UNGRADED_LABEL;
  const def = catalog.grades.find(g => g.id === assessment.effectiveGrade);
  return def?.authority === "seat-interpolation" ? `${def.id} (provisional definition)` : assessment.effectiveGrade;
}
