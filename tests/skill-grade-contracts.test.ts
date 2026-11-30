import assert from "node:assert/strict";
import test from "node:test";
import {
  CORE_SKILL_CATEGORIES, INORI_GRADE_CATALOG, UNGRADED_LABEL, gradeLabel, parseGradeId, parseSkillAssessment, skillAssessmentInputSchema,
  type SkillAssessment, type SkillMeasurements,
} from "../packages/contracts/src/skill-grade.js";

// IG01 (ASTRA_ROUND3_DELTA §2.1–2.7, INORI_GRADE_SOURCE.md, LEAN memo §3).
// Synthetic fixtures only.
const H = (c: string): string => c.repeat(64);
const at = (artifactId: string, tenantId = "tenant-a") => ({ tenantId, artifactId, revisionId: "r1" });
const evidence = (category: typeof CORE_SKILL_CATEGORIES[number], ok = true, arm: "mcp" | "cli" | null = null) => ({
  category, arm, path: `skills/x/${category}.md`, anchor: "## binding", evidenceRevision: H("1"),
  fileExists: true, anchorExists: ok, verified: ok,
});
const allCategories = [evidence("mcp_or_cli", true, "mcp"), evidence("harness"), evidence("plugins"),
  evidence("hook"), evidence("tool_and_deterministic_tool")];
const measurements = (over: Partial<SkillMeasurements> = {}): SkillMeasurements => ({
  categoryEvidence: allCategories,
  binding: { ledgerIntegrity: true, boundModules: ["lms_user_tools.week_outline"] },
  closure: { ok: true, written: at("out/1"), readBack: at("out/1") },
  oracles: [{ oracle: at("oracles/study-page"), domain: "study-page", callable: true },
    { oracle: at("oracles/transcript"), domain: "transcript", callable: true }],
  scenes: [
    { inputModality: "notice-text", outputArtifactKind: "study-page", consumer: "student", boundModule: "lms_user_tools.week_outline", domain: "study-page" },
    { inputModality: "lecture-audio", outputArtifactKind: "transcript", consumer: "digest", boundModule: "lms_user_tools.week_outline", domain: "transcript" },
  ],
  ...over,
});
const assessment = (over: Partial<SkillAssessment> = {}): SkillAssessment => ({
  schemaVersion: "1", assessmentId: "as-1", tenantId: "tenant-a", skillId: "weekly-review",
  skillDocHash: H("a"), bundleHash: H("b"), catalogRevision: INORI_GRADE_CATALOG.revision, evaluatorRevision: "ig02-dev",
  measurements: measurements(), computedGrade: "S",
  caps: { structural: null, hook: null, frozenInterface: null }, effectiveGrade: "S",
  declaredGrade: "S", r7: "pass", isCoreSkill: true, ...over,
});
const roundTrip = (v: unknown): unknown => JSON.parse(JSON.stringify(v));

test("the catalog is the filed INORI ladder: S..F best-first, B/D provisional, D never computed", () => {
  assert.deepEqual(INORI_GRADE_CATALOG.grades.map(g => g.id), ["S", "A", "B", "C", "D", "F"]);
  assert.deepEqual(INORI_GRADE_CATALOG.grades.filter(g => g.authority === "seat-interpolation").map(g => g.id), ["B", "D"]);
  assert.deepEqual(INORI_GRADE_CATALOG.grades.filter(g => !g.computable).map(g => g.id), ["D"]);
  assert.deepEqual(INORI_GRADE_CATALOG.source.files.map(f => f.blob),
    ["1808c47809009de9420db5e2a2628256e171c65a", "308bfa7de89b14f9749b01c9e9ac0f259416590c"]);
});

test("unknown grade ids and ids from another catalog revision are refused", () => {
  assert.equal(parseGradeId(INORI_GRADE_CATALOG, "A", INORI_GRADE_CATALOG.revision), "A");
  for (const id of ["G3", "a", "S+", "", null, 1]) assert.throws(() => parseGradeId(INORI_GRADE_CATALOG, id, INORI_GRADE_CATALOG.revision));
  assert.throws(() => parseGradeId(INORI_GRADE_CATALOG, "A", "other-catalog@1"), /catalog revision/);
  assert.throws(() => parseSkillAssessment({ ...assessment(), catalogRevision: "other@1" }, INORI_GRADE_CATALOG), /catalog revision/);
  assert.throws(() => parseSkillAssessment({ ...assessment(), declaredGrade: "G5" }, INORI_GRADE_CATALOG));
});

test("a recorded assessment parses only when its grade follows from its own measurements", () => {
  assert.deepEqual(parseSkillAssessment(roundTrip(assessment()), INORI_GRADE_CATALOG), assessment());
  const oneScene = measurements({ scenes: measurements().scenes.slice(0, 1) });
  assert.equal(parseSkillAssessment(assessment({ measurements: oneScene, computedGrade: "A", effectiveGrade: "A", declaredGrade: "A" }),
    INORI_GRADE_CATALOG).effectiveGrade, "A");
  assert.throws(() => parseSkillAssessment(assessment({ measurements: oneScene }), INORI_GRADE_CATALOG), /computed grade/);
  // Two stages of one input → output → consumer flow are one scene, not two.
  const first = measurements().scenes[0]!;
  const sameFlow = measurements({ scenes: [first, { ...first, domain: "transcript" }] });
  assert.throws(() => parseSkillAssessment(assessment({ measurements: sameFlow }), INORI_GRADE_CATALOG), /computed grade/);
  assert.equal(parseSkillAssessment(assessment({ measurements: sameFlow, computedGrade: "A", effectiveGrade: "A", declaredGrade: "A" }),
    INORI_GRADE_CATALOG).computedGrade, "A");
  // Same-domain scenes without a callable oracle do not count.
  const deadOracle = measurements({ oracles: measurements().oracles.map(o => ({ ...o, callable: false })) });
  const b = parseSkillAssessment(assessment({ measurements: deadOracle, computedGrade: "B", effectiveGrade: "B", declaredGrade: "B" }), INORI_GRADE_CATALOG);
  assert.equal(gradeLabel(b), "B (provisional definition)");
  const unbound = measurements({ binding: { ledgerIntegrity: false, boundModules: ["lms_user_tools.week_outline"] },
    closure: { ok: false, written: null, readBack: null } });
  assert.equal(parseSkillAssessment(assessment({ measurements: unbound, computedGrade: "C", effectiveGrade: "C", declaredGrade: "C", isCoreSkill: true }),
    INORI_GRADE_CATALOG).computedGrade, "C");
  const nothing = measurements({ ...unbound, categoryEvidence: allCategories.map(e => ({ ...e, anchorExists: false })) });
  assert.equal(parseSkillAssessment(assessment({ measurements: nothing, computedGrade: "F", effectiveGrade: "F", declaredGrade: "F", isCoreSkill: false }),
    INORI_GRADE_CATALOG).computedGrade, "F");
  assert.throws(() => parseSkillAssessment(assessment({ computedGrade: "D", effectiveGrade: "D", declaredGrade: "D" }), INORI_GRADE_CATALOG));
});

test("closure needs the written artifact read back exactly; a self-declared binding is not binding", () => {
  const unread = measurements({ closure: { ok: true, written: at("out/1"), readBack: at("out/2") } });
  assert.throws(() => parseSkillAssessment(assessment({ measurements: unread }), INORI_GRADE_CATALOG), /closure/);
  const strayScene = measurements({ scenes: measurements().scenes.map(s => ({ ...s, boundModule: "not_bound" })) });
  assert.throws(() => parseSkillAssessment(assessment({ measurements: strayScene }), INORI_GRADE_CATALOG), /computed grade/);
});

test("effective grade is the worst of computed grade and caps; R7 records a declaration above the computed grade", () => {
  const capped = assessment({ caps: { structural: "C", hook: "A", frozenInterface: null }, effectiveGrade: "C" });
  assert.equal(parseSkillAssessment(capped, INORI_GRADE_CATALOG).effectiveGrade, "C");
  assert.throws(() => parseSkillAssessment({ ...capped, effectiveGrade: "A" }, INORI_GRADE_CATALOG), /effective grade/);
  const oneScene = measurements({ scenes: measurements().scenes.slice(0, 1) });
  const overDeclared = assessment({ measurements: oneScene, computedGrade: "A", effectiveGrade: "A", declaredGrade: "S" });
  assert.throws(() => parseSkillAssessment(overDeclared, INORI_GRADE_CATALOG), /R7/);
  assert.equal(parseSkillAssessment({ ...overDeclared, r7: "violation" }, INORI_GRADE_CATALOG).r7, "violation");
  assert.throws(() => parseSkillAssessment({ ...capped, r7: "violation" }, INORI_GRADE_CATALOG), /R7/);
  assert.equal(parseSkillAssessment({ ...capped, declaredGrade: null }, INORI_GRADE_CATALOG).r7, "pass");
});

test("core-skill status needs all five categories, MCP or CLI suffices, and it does not raise the grade", () => {
  const cliOnly = measurements({ categoryEvidence: [evidence("mcp_or_cli", false, "mcp"), evidence("mcp_or_cli", true, "cli"), ...allCategories.slice(1)] });
  assert.equal(parseSkillAssessment(assessment({ measurements: cliOnly }), INORI_GRADE_CATALOG).isCoreSkill, true);
  const noHook = measurements({ categoryEvidence: allCategories.filter(e => e.category !== "hook") });
  assert.throws(() => parseSkillAssessment(assessment({ measurements: noHook }), INORI_GRADE_CATALOG), /core-skill/);
  assert.equal(parseSkillAssessment(assessment({ measurements: noHook, isCoreSkill: false }), INORI_GRADE_CATALOG).effectiveGrade, "S");
  assert.throws(() => parseSkillAssessment(assessment({ measurements: measurements({ categoryEvidence: [evidence("mcp_or_cli")] }) }), INORI_GRADE_CATALOG));
});

test("lifecycle and grant stay off the assessment, and a candidate cannot hand in its own result", () => {
  for (const field of ["lifecycle", "grant", "capabilities"])
    assert.throws(() => parseSkillAssessment({ ...assessment(), [field]: "active" }, INORI_GRADE_CATALOG), field);
  const input = { tenantId: "tenant-a", skillId: "weekly-review", kind: "active", dependencies: [at("skills/benchmark")],
    skillDocHash: H("a"), bundleHash: null, inputContract: at("schemas/in"), outputContract: at("schemas/out"),
    fixtures: [at("fixtures/1")], evidenceAnchors: [{ ...at("notice/1"), anchor: { kind: "body" } }], oracles: [at("oracles/study-page")],
    candidateGrade: "A" };
  assert.deepEqual(skillAssessmentInputSchema.parse(roundTrip(input)), input);
  for (const field of ["computedGrade", "effectiveGrade", "measurements"])
    assert.equal(skillAssessmentInputSchema.safeParse({ ...input, [field]: "S" }).success, false, field);
  assert.equal(skillAssessmentInputSchema.safeParse({ ...input, kind: "core-skill" }).success, false);
  assert.throws(() => parseSkillAssessment({ ...assessment(), measurements: { ...measurements(), closure: { ok: true, written: { ...at("out/1"), tenantId: "tenant-b" }, readBack: { ...at("out/1"), tenantId: "tenant-b" } } } }, INORI_GRADE_CATALOG), /tenant/);
  assert.equal(gradeLabel(null), UNGRADED_LABEL);
  assert.equal(UNGRADED_LABEL, "Ungraded — INORI definition pending");
});
