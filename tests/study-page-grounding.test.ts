import test from "node:test";
import assert from "node:assert/strict";
import { expectOk, expectStatus } from "./expect.js";
import type { ArtifactRef } from "../packages/contracts/src/artifacts.js";
import type { RawItem } from "../packages/contracts/src/collection.js";
import type { AuditRecord, AuthContext } from "../packages/contracts/src/gateway.js";
import type { ModelPort, ModelRequest } from "../packages/contracts/src/model.js";
import type { BuildStudyPageInput } from "../packages/contracts/src/study.js";
import { dispatchAction } from "../packages/core/src/action-gateway.js";
import { hashValue } from "../packages/core/src/collection.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { buildStudyPageAction, StudyPageBuildStore } from "../workers/study/src/build-page.js";
import { GROUNDING_MISSING_NOTE } from "../workers/study/src/page-grounding.js";

// RAG-06 mounted in the F5 build: the real build-page entry over a synthetic corpus, with fixture model output only.
const NOW = "2026-12-13T00:00:00Z";
const AUTH: AuthContext = { tenantId: "tenant-a", userId: "user-a", enabledCapabilities: ["read-source", "write-internal"] };
const COURSE = "2099-1/SYN-201/01", WEEK = "week-07";
const GRADING = "중간고사 반영률은 30%입니다. 범위는 3주차부터 7주차까지입니다.";
const HOMEWORK = "과제는 매주 금요일 자정까지 제출합니다.";
const LAB = "실습 보고서는 조별로 작성합니다.";

async function corpus() {
  const vault = new VaultStore(new MemoryObjectStore());
  const publish = async (itemId: string, body: string): Promise<ArtifactRef> => {
    const data: RawItem = { itemId, modifiedAt: NOW, kind: "material", tenantId: "tenant-a", sourceId: "canvas", courseKey: COURSE,
      title: "Fixture " + itemId, body, sourceLocator: "canvas:" + itemId, bodyFetched: true, weekKey: WEEK, attachments: [] };
    const revisionId = await hashValue(data);
    const ref: ArtifactRef = { tenantId: "tenant-a", artifactId: `raw-item/${COURSE}/${itemId}`, revisionId };
    await vault.commitHead(await vault.putArtifact({ schemaVersion: "1", ...ref, kind: "RawItem", courseKey: COURSE, weekKey: WEEK,
      observedAt: NOW, contentHash: revisionId, provenance: { state: "original", sourceLocator: "canvas:" + itemId }, state: "complete",
      producer: { pluginId: "lms-watch", version: "0.1.0", runId: "fixture", release: "test" }, inputRefs: [], evidenceRefs: [], data }), null);
    return ref;
  };
  return { vault, grading: await publish("grading", GRADING), homework: await publish("homework", HOMEWORK), lab: await publish("lab", LAB) };
}
const ev = (ref: ArtifactRef, anchor: unknown = { kind: "body" }) => ({ artifactId: ref.artifactId, revisionId: ref.revisionId, anchor });
const unitShape = { summary: "요약", readCheck: "확인", selfTest: [], checkpoints: [], markers: [] };

async function build(units: (refs: Awaited<ReturnType<typeof corpus>>) => Record<string, unknown>) {
  const c = await corpus();
  const requests: ModelRequest[] = [];
  const model: ModelPort = { async generate(request) {
    requests.push(request);
    const unitId = (JSON.parse(request.input) as { unitId?: string }).unitId;
    const out = request.task === "study-outline" ? { units: [
      { unitId: "unit-1", header: "성적 반영", memberArtifactIds: [c.grading.artifactId], expectedSelfTest: 0, expectedCheckpoints: 0 },
      { unitId: "unit-2", header: "과제와 실습", memberArtifactIds: [c.homework.artifactId, c.lab.artifactId], expectedSelfTest: 0, expectedCheckpoints: 0 }] }
      : request.task === "study-final" ? { title: "7주차 정리", overview: "생성된 개요입니다." } : units(c)[unitId!];
    return { provider: "openai", model: "fixture-model", effort: request.effort, text: JSON.stringify(out),
      receipt: { providerRequestId: "fx-" + requests.length, inputTokens: 1, outputTokens: 1, accountedUSD: 0, accounting: "conservative-upper-bound" } };
  } };
  const store = new StudyPageBuildStore({ vault: c.vault, model, now: () => NOW, release: "test" });
  const action = buildStudyPageAction(store);
  const audit = { record: async (_: AuditRecord) => null, complete: async () => {} };
  const input: BuildStudyPageInput = { tenantId: "tenant-a", userId: "user-a", runId: "run-1", courseKey: COURSE, weekKey: WEEK,
    members: [c.grading, c.homework, c.lab] };
  const result = await dispatchAction(AUTH, { tenantId: "tenant-a", pluginId: "study-page-builder", actionId: action.id,
    requestId: "req-1", resourceRefs: input.members, input }, action, audit, () => NOW);
  return { c, result, requests };
}

test("the F5 build source-checks generated text: unsupported numbers are removed and lost coverage is shown, not hidden", async () => {
  const { c, result, requests } = await build(c => ({
    "unit-1": { cue: "성적", ...unitShape, blocks: [
      { kind: "quote", text: "중간고사 반영률은 30%입니다.", locator: "canvas:grading", evidence: ev(c.grading, { kind: "span", start: 0, end: 17 }) },
      { kind: "generated-interpretation", text: "중간고사는 성적의 30%를 차지합니다.", locator: "canvas:grading", evidence: ev(c.grading) },
      { kind: "generated-interpretation", text: "기말고사는 50%입니다.", locator: "canvas:grading", evidence: ev(c.grading) }] },
    "unit-2": { cue: "과제", ...unitShape, blocks: [
      { kind: "quote", text: HOMEWORK, locator: "canvas:homework", evidence: ev(c.homework) },
      // The only citation of the lab member states a number the lab source never says.
      { kind: "body", text: "실습 보고서는 2명이 함께 작성합니다.", locator: "canvas:lab", evidence: ev(c.lab) }] },
  }));
  expectOk(result); expectStatus(result.value, "draft");
  const detail = result.value.detail;
  assert.deepEqual(detail.units.map(u => u.body.map(b => b.text)), [
    ["중간고사 반영률은 30%입니다.", "중간고사는 성적의 30%를 차지합니다."], [HOMEWORK]]);
  assert.deepEqual(detail.integrity.grounding, { checked: 3, unchecked: 0,
    removed: [{ unitId: "unit-1", block: 2, reason: "number-not-in-source" }, { unitId: "unit-2", block: 1, reason: "number-not-in-source" }],
    missing: [{ member: c.lab, note: GROUNDING_MISSING_NOTE }] });
  // The writer covered every member; the lab member is now explicitly uncovered rather than silently dropped.
  assert.deepEqual(detail.integrity.chunks, { expected: 3, actual: 3 });
  assert.deepEqual(detail.integrity.violations, []);
  // The removed claim's evidence is not published as support, and nothing extra was generated.
  const stored = await c.vault.readRevision(result.value.draft);
  assert.ok(stored && !stored.evidenceRefs.some(e => e.artifactId === c.lab.artifactId));
  assert.deepEqual(requests.map(r => r.task), ["study-outline", "study-unit", "study-unit", "study-final"]);
});

test("a unit left with no source-supported body fails the draft with a named violation", async () => {
  const { result } = await build(c => ({
    "unit-1": { cue: "성적", ...unitShape, blocks: [
      { kind: "generated-interpretation", text: "중간고사는 45%입니다.", locator: "canvas:grading", evidence: ev(c.grading) }] },
    "unit-2": { cue: "과제", ...unitShape, blocks: [
      { kind: "quote", text: HOMEWORK, locator: "canvas:homework", evidence: ev(c.homework) },
      { kind: "quote", text: LAB, locator: "canvas:lab", evidence: ev(c.lab) }] },
  }));
  expectOk(result); expectStatus(result.value, "failed");
  assert.match(result.value.detail.integrity.violations.join(" "), /unit-1: no body block survived the source check \(RAG-06\)/);
  assert.deepEqual(result.value.detail.units[0]!.body, []);
});

// DP04.55 (F5-R1, F5-R7): a unit writer's block without evidence never becomes a page block. The canon allows only
// evidence-backed claims, so the build refuses the unit rather than showing it as an unlabelled generated block.
test("a block the unit writer sends without evidence is refused: no draft carries an evidence-less block", async () => {
  for (const evidence of [null, undefined]) {
    const { result } = await build(c => ({
      "unit-1": { cue: "성적", ...unitShape, blocks: [
        { kind: "quote", text: "중간고사 반영률은 30%입니다.", locator: "canvas:grading", evidence: ev(c.grading, { kind: "span", start: 0, end: 17 }) },
        { kind: "generated-interpretation", text: "근거 없이 만든 해설입니다.", locator: "canvas:grading", ...(evidence === undefined ? {} : { evidence }) }] },
      "unit-2": { cue: "과제", ...unitShape, blocks: [{ kind: "quote", text: HOMEWORK, locator: "canvas:homework", evidence: ev(c.homework) }] },
    }));
    if (result.ok) {
      assert.notEqual(result.value.status, "draft", "an evidence-less block never yields a usable draft");
      const value = result.value;
      if ("detail" in value) for (const unit of value.detail.units) for (const block of unit.body) assert.ok(block.evidence, "every stored block cites a source");
    }
    assert.ok(!result.ok || result.value.status === "failed", `refused (${evidence === null ? "null" : "missing"} evidence): ${JSON.stringify(result.ok ? result.value.status : result.code)}`);
  }
});
