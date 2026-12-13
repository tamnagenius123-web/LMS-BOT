import test from "node:test";
import assert from "node:assert/strict";
import { artifactRef, type Artifact, type EvidenceRef } from "../packages/contracts/src/artifacts.js";
import { ModelFault, OwnKeyLimited, PaidCallActive, type ModelPort, type ModelRequest } from "../packages/contracts/src/model.js";
import { hashValue } from "../packages/core/src/collection.js";
import { NotebookSourceSetRepository } from "../packages/vault/src/learner-memory/notebooks.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { ArtifactProjection } from "../packages/vault/src/sqlite-projection.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { answerNotebookQuestion, NOTEBOOK_ANSWER_MAX_OUTPUT_TOKENS } from "../workers/study/src/notebook-answer.js";

// MY07.3 with a fake model only: no network and no paid call in this suite.
const owner = { tenantId: "synthetic-tenant", userId: "synthetic-user" };
const notebookId = "synthetic-notebook";
const BODY = "수업 안내입니다. 기말고사 일정은 목요일 오후 2시로 변경되었습니다. 시험 범위는 1장부터 6장까지입니다. 문의는 게시판에 남겨 주세요.";

async function fixture() {
  const objects = new MemoryObjectStore(), vault = new VaultStore(objects);
  const index = new ArtifactProjection(nodeSqlitePort().sql);
  let granted = true;
  const repo = new NotebookSourceSetRepository(objects, vault, index, owner, { async canRead() { return granted; } });
  async function add(revisionId: string, body: string, parent: string | null = null) {
    const data = { body };
    const a: Artifact<typeof data> = {
      tenantId: owner.tenantId, artifactId: "notice", revisionId, schemaVersion: "1", kind: "RawItem", data,
      contentHash: await hashValue(data), state: "complete", observedAt: "2026-12-13T00:00:00.000Z",
      producer: { pluginId: "synthetic", version: "1", release: "test", runId: "one" },
      provenance: { state: "original", sourceLocator: "fixture://notice" }, inputRefs: [], evidenceRefs: [],
    };
    await vault.putArtifact(a);
    assert.equal((await vault.commitHead(artifactRef(a), parent)).status, "committed");
    await index.projectHead(vault, a.tenantId, a.artifactId);
    return artifactRef(a);
  }
  const ref = await add("r1", BODY);
  const { sourceSet } = await repo.publishSourceSet({ notebookId, tenantId: owner.tenantId, sources: [ref] });
  // The passage the student asked over: everything after the first sentence.
  const passage: EvidenceRef = { ...ref, anchor: { kind: "span", start: 10, end: BODY.length } };
  const question = { tenantId: owner.tenantId, notebookId, sourceSetRevisionId: sourceSet.revisionId,
    requestId: "ask-1", question: "기말고사는 언제이고 범위는 어디까지야?", passages: [passage] };
  return { repo, add, question, passage, revoke: () => { granted = false; } };
}

function fakeModel(reply: string | Error, seen: ModelRequest[] = []): ModelPort {
  return { async generate(request) {
    seen.push(request);
    if (reply instanceof Error) throw reply;
    return { provider: "openrouter", model: "fake/model", effort: request.effort, text: reply,
      receipt: { providerRequestId: "fake", inputTokens: 100, outputTokens: 50, accountedUSD: 0.0001, accounting: "conservative-upper-bound" } };
  } };
}
const sentence = (text: string, ...citations: [string, string][]) =>
  ({ text, citations: citations.map(([passage, quote]) => ({ passage, quote })) });
const reply = (...sentences: ReturnType<typeof sentence>[]) => JSON.stringify({ sentences });

// U88: a stop on the student's own key keeps its own reason (BK11.1), never the daily cap's budget_wait. Credits used up
// carries no wait (no retry until the credits change); the rate limit and another tab's generation carry a bounded one.
test("an answer stopped on the student's own key says which, with a bounded wait where waiting works", async () => {
  const f = await fixture();
  for (const [fault, expected] of [
    [new OwnKeyLimited("credits_exhausted"), { reason: "credits_exhausted" }],
    [new OwnKeyLimited("rate_limited"), { reason: "rate_limited", retryAfterSeconds: 60 }],
    [new PaidCallActive(), { reason: "busy_elsewhere", retryAfterSeconds: 20 }],
    [new ModelFault("budget_wait", "cap reached"), { reason: "budget_wait" }],
  ] as const) {
    const result = await answerNotebookQuestion(f.repo, f.question, fakeModel(fault));
    assert.equal(result.status, "passages_only");
    const { passages, ...rest } = result as Extract<typeof result, { status: "passages_only" }>;
    assert.deepEqual(rest, { status: "passages_only", ...expected });
    assert.equal(passages[0]!.quote, BODY.slice(10), "the verified passages are still shown");
  }
});

test("every shown sentence cites an exact, verified span of the pinned revision", async () => {
  const f = await fixture(), seen: ModelRequest[] = [];
  const result = await answerNotebookQuestion(f.repo, f.question, fakeModel(reply(
    sentence("기말고사는 목요일 오후 2시예요.", ["P1", "기말고사 일정은 목요일 오후 2시로 변경되었습니다."]),
    sentence("범위는 1장부터 6장까지예요.", ["P1", "시험 범위는 1장부터 6장까지입니다."]),
  ), seen));
  assert.equal(result.status, "generated");
  if (result.status !== "generated") return;
  assert.equal(result.answer.sentences.length, 2);
  assert.equal(result.answer.dropped, 0);
  assert.deepEqual(result.answer.provenance, { state: "derived", method: "notebook-answer" });
  assert.equal(result.answer.model, "fake/model");
  for (const s of result.answer.sentences) for (const c of s.citations) {
    assert.equal(c.evidence.anchor.kind, "span");
    if (c.evidence.anchor.kind !== "span") continue;
    assert.equal(BODY.slice(c.evidence.anchor.start, c.evidence.anchor.end), c.quote, "the chip opens exactly the quoted span");
    assert.equal(c.stale, false);
  }
  assert.equal(result.passages.length, 1);
  // The request is bounded and passages travel as data, not as instructions.
  assert.equal(seen.length, 1);
  assert.equal(seen[0]!.task, "notebook-answer");
  assert.equal(seen[0]!.maxOutputTokens, NOTEBOOK_ANSWER_MAX_OUTPUT_TOKENS);
  assert.deepEqual(JSON.parse(seen[0]!.input).passages, [{ id: "P1", text: BODY.slice(10) }]);
  assert.ok(!seen[0]!.instructions.includes(BODY.slice(10)));
});

test("sentences with a paraphrased, fabricated, foreign-passage or missing citation are dropped", async () => {
  const f = await fixture();
  const result = await answerNotebookQuestion(f.repo, f.question, fakeModel(reply(
    sentence("기말고사는 목요일이에요.", ["P1", "기말고사 일정은 목요일 오후 2시로 변경되었습니다."]),
    sentence("시험은 금요일이에요.", ["P1", "기말고사는 금요일입니다."]),
    sentence("범위는 6장까지예요.", ["P2", "시험 범위는 1장부터 6장까지입니다."]),
    sentence("문의는 게시판이에요.", ["P1", "문의는 게시판에 남겨 주세요."], ["P1", "전화로 문의하세요."]),
  )));
  assert.equal(result.status, "generated");
  if (result.status !== "generated") return;
  assert.deepEqual(result.answer.sentences.map(s => s.text), ["기말고사는 목요일이에요."]);
  assert.equal(result.answer.dropped, 3);
  // A sentence with no citation at all is not valid output, so the whole reply falls back.
  const uncited = await answerNotebookQuestion(f.repo, f.question, fakeModel(JSON.stringify({ sentences: [{ text: "근거 없는 문장", citations: [] }] })));
  assert.equal(uncited.status, "passages_only");
});

test("nothing verified, no route, budget, reauth, provider failure and bad output fall back to verified passages with a reason", async () => {
  const f = await fixture();
  const cases: [ModelPort | null, string][] = [
    [null, "no_route"],
    [fakeModel(new ModelFault("budget_wait", "cap reached")), "budget_wait"],
    [fakeModel(new ModelFault("reauth_required", "key revoked")), "reauth_required"],
    [fakeModel(new ModelFault("provider_failed", "502")), "provider_failed"],
    [fakeModel(new Error("socket hang up")), "provider_failed"],
    [fakeModel("기말고사는 목요일입니다."), "invalid_output"],
    [fakeModel(reply()), "no_verified_sentence"],
    [fakeModel(reply(sentence("지어낸 답", ["P1", "존재하지 않는 문장입니다."]))), "no_verified_sentence"],
  ];
  for (const [model, reason] of cases) {
    const result = await answerNotebookQuestion(f.repo, f.question, model);
    assert.equal(result.status, "passages_only", reason);
    if (result.status !== "passages_only") continue;
    assert.equal(result.reason, reason);
    assert.equal(result.passages[0]!.quote, BODY.slice(10));
  }
  const fenced = await answerNotebookQuestion(f.repo, f.question, fakeModel("```json\n" +
    reply(sentence("범위는 1장부터 6장까지예요.", ["P1", "시험 범위는 1장부터 6장까지입니다."])) + "\n```"));
  assert.equal(fenced.status, "generated");
});

test("a newer original keeps the answer on the pinned revision and marks it stale", async () => {
  const f = await fixture();
  await f.add("r2", "변경 공지: 기말고사는 금요일입니다.", "r1");
  const result = await answerNotebookQuestion(f.repo, f.question, fakeModel(reply(
    sentence("기말고사는 목요일 오후 2시예요.", ["P1", "기말고사 일정은 목요일 오후 2시로 변경되었습니다."]))));
  assert.equal(result.status, "generated");
  if (result.status !== "generated") return;
  const cited = result.answer.sentences[0]!.citations[0]!;
  assert.equal(cited.stale, true);
  assert.equal(cited.evidence.revisionId, "r1");
  assert.equal(result.passages[0]!.stale, true);
});

test("passages outside the pinned set or withdrawn access never reach the model or the student", async () => {
  const f = await fixture(), seen: ModelRequest[] = [];
  const foreign = { ...f.question, passages: [{ ...f.passage, artifactId: "other" }] };
  assert.deepEqual(await answerNotebookQuestion(f.repo, foreign, fakeModel(reply(), seen)), { status: "unavailable" });
  assert.deepEqual(await answerNotebookQuestion(f.repo, { ...f.question, question: " " }, fakeModel(reply(), seen)), { status: "unavailable" });
  assert.equal(seen.length, 0);
  // Access withdrawn while the call is in flight: nothing read before the call is returned.
  const revoking: ModelPort = { async generate(request) {
    f.revoke();
    return fakeModel(reply(sentence("기말고사는 목요일이에요.", ["P1", "기말고사 일정은 목요일 오후 2시로 변경되었습니다."]))).generate(request);
  } };
  assert.deepEqual(await answerNotebookQuestion(f.repo, f.question, revoking), { status: "unavailable" });
});
