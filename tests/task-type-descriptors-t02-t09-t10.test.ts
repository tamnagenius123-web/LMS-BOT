import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import { validateTaskTypeManifest, TRANSCRIPTION_SHAPES } from "../packages/contracts/src/task-type-manifest.js";
import { TRANSCRIPTION, PROFESSOR_EMAIL_DRAFT, RECORDING_ROLLING } from "../packages/contracts/src/task-type-descriptors-t02-t09-t10.js";

test("the three static descriptors use the existing contract", () => {
  for (const m of [TRANSCRIPTION, PROFESSOR_EMAIL_DRAFT, RECORDING_ROLLING]) assert.deepEqual(validateTaskTypeManifest(m), []);
  assert.deepEqual(TRANSCRIPTION.subShapes, TRANSCRIPTION_SHAPES);
  assert.deepEqual([TRANSCRIPTION.effortProfile, PROFESSOR_EMAIL_DRAFT.effortProfile, RECORDING_ROLLING.effortProfile], ["Low", "Medium", "Low"]);
});
test("transcription keeps lecture and general evidence, pipelines and completion distinct", () => {
  assert.deepEqual(TRANSCRIPTION.stages.find(s => s.stageId === "lecture-readback")?.dependsOn, ["lecture-verify"]);
  assert.deepEqual(TRANSCRIPTION.stages.find(s => s.stageId === "general-readback")?.dependsOn, ["general-stitch"]);
  assert.match(TRANSCRIPTION.observableCompletion.join(" "), /word timestamps.*diarization/);
  assert.match(TRANSCRIPTION.observableCompletion.join(" "), /provider-specific receipt.*reconciled/);
  assert.match(TRANSCRIPTION.retrySemantics.retry, /uncertain paid request.*reconcil/);
  assert.match(TRANSCRIPTION.evidencePrerequisites.join(" "), /exact provider profile/);
  assert.match(TRANSCRIPTION.observableCompletion.join(" "), /alternatives selected by requested subshape/);
  assert.match(TRANSCRIPTION.stages.find(s => s.stageId === "general-stitch")!.description, /optional/);
  for (const s of TRANSCRIPTION.stages) assert.ok(s.dependsOn.every(d => d.split("-")[0] === s.stageId.split("-")[0]));
});
test("email is draft-only with reconciliation and user send", () => {
  assert.match(PROFESSOR_EMAIL_DRAFT.retrySemantics.retry, /draft ID and body hash/);
  assert.match(PROFESSOR_EMAIL_DRAFT.humanGates.join(" "), /user reviews and sends/);
  assert.match(PROFESSOR_EMAIL_DRAFT.observableCompletion.join(" "), /recipient.*body.*read back/);
  assert.match(PROFESSOR_EMAIL_DRAFT.actionGatewayInteraction, /no send capability/);
  assert.ok(!PROFESSOR_EMAIL_DRAFT.stages.some(s => /send/i.test(s.stageId)));
});
test("recording requires consent, committed chunks and provenance", () => {
  assert.deepEqual(RECORDING_ROLLING.stages.find(s => s.stageId === "transcribe")?.dependsOn, ["commit"]);
  assert.match(RECORDING_ROLLING.humanGates.join(" "), /explicit start and stop/);
  assert.match(RECORDING_ROLLING.humanGates.join(" "), /explicit recording consent.*user transcript correction/);
  assert.match(RECORDING_ROLLING.stages.find(s => s.stageId === "capture")!.description, /start and consent.*stop ends further capture/);
  assert.match(RECORDING_ROLLING.stages.find(s => s.stageId === "stitch")!.description, /after explicit user stop.*committed chunks/i);
  assert.equal(RECORDING_ROLLING.stages.find(s => s.stageId === "correct")?.execution, "deterministic");
  assert.match(RECORDING_ROLLING.evidencePrerequisites.join(" "), /recording consent/);
  assert.match(RECORDING_ROLLING.retrySemantics.retry, /uncertain provider settlement.*reconcil/);
  assert.match(RECORDING_ROLLING.observableCompletion.join(" "), /original audio.*chunk manifest.*final transcript.*provenance/);
  assert.match(RECORDING_ROLLING.bk04Interaction, /GPT-Live paid admission remains closed/);
});

test("synthetic receipt is fixture evidence, not live completion", () => {
  const source = readFileSync(new URL("../packages/contracts/src/task-type-descriptors-t02-t09-t10.ts", import.meta.url), "utf8");
  assert.match(source, /synthetic in-app receipt is test fixture evidence only/);
  assert.match(source, /actual settlement, or live completion/);
});
