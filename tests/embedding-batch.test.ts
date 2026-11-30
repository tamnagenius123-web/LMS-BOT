import assert from "node:assert/strict";
import test from "node:test";
import { hostedEmbeddingProfile, prepareEmbeddingBatch, readEmbeddingVectors } from "../packages/providers/src/embedding-batch.js";
import { OPENAI_EMBEDDING_MODEL, QWEN_EMBEDDING_MODEL } from "../packages/contracts/src/provider-connection.js";

const config = { model: QWEN_EMBEDDING_MODEL, modelRevision: "fixture-qwen-r1", tokenizerRevision: "fixture-tokenizer-1",
  payerRef: "fixture-user-connection", priceSnapshot: "fixture-pricing" } as const;
const profile = hostedEmbeddingProfile(config);
const query = "한계효용 체감의 법칙은?";
const passage = "과목: 경제학개론\n주차: 7\n본문: 재화를 추가로 소비하면 한계효용은 감소한다.";
const entries = [{ role: "query", text: query }, { role: "document", text: passage }] as const;
const tokenizer = { revision: config.tokenizerRevision, countInput: (s: string) => [...s].length };

test("the Qwen query instruction is counted once and grounded document bytes survive unchanged", () => {
  const batch = prepareEmbeddingBatch(profile, profile, entries, tokenizer);
  const expected = "Instruct: Given a Korean university course query, retrieve the course-material passage that most directly answers the question. Respect course, semester, week, and topic distinctions.\nQuery: " + query;
  assert.deepEqual(batch.input, [expected, passage]);
  assert.equal(batch.inputTokens, tokenizer.countInput(expected) + tokenizer.countInput(passage));
  assert.throws(() => prepareEmbeddingBatch(profile, profile, [{ role: "query", text: expected }], tokenizer));
  assert.deepEqual(prepareEmbeddingBatch(profile, profile, [{ role: "document", text: expected }], tokenizer).input, [expected]);
});

test("independent 1024-dimensional encoders and changed index pins refuse before tokenization", () => {
  const direct = hostedEmbeddingProfile({ ...config, model: OPENAI_EMBEDDING_MODEL, modelRevision: "fixture-direct-r2" });
  assert.equal(profile.dimensions, 1024);
  assert.equal(direct.dimensions, 1024);
  assert.notEqual(direct.compatibilityGroup, profile.compatibilityGroup);
  assert.deepEqual(prepareEmbeddingBatch(direct, direct, entries, tokenizer).input, [query, passage]);
  const never = { ...tokenizer, countInput: () => assert.fail("incompatible input was measured") };
  for (const changed of [direct, { ...profile, tokenizerRevision: "other" }, { ...profile, queryTemplate: "other" },
    { ...profile, modelRevision: "other" }, { ...profile, payerRef: "other" }, { ...profile, dimensions: 512 }])
    assert.throws(() => prepareEmbeddingBatch(profile, changed, entries, never), /profile/);
  assert.throws(() => prepareEmbeddingBatch(profile, profile, entries, { ...tokenizer, revision: "unrelated" }), /tokenizer/);
});

test("batch admission counts every formatted input and rejects overflow without truncating", () => {
  const doc = { role: "document", text: "a" } as const;
  assert.equal(prepareEmbeddingBatch(profile, profile, [doc, doc], { ...tokenizer, countInput: () => 500 }).inputTokens, 1000);
  for (const n of [501, 0, NaN, Infinity, -2, 1.2])
    assert.throws(() => prepareEmbeddingBatch(profile, profile, [doc, doc], { ...tokenizer, countInput: () => n }));
  for (const items of [[], Array(7).fill(doc), [{ role: "document" as const, text: "   " }]])
    assert.throws(() => prepareEmbeddingBatch(profile, profile, items, tokenizer));
});

const axis = (i: number) => Array.from({ length: 1024 }, (_, n) => Number(n === i));
test("vectors are restored to input order and malformed numerical or index responses cannot be stored", () => {
  const first = { index: 0, embedding: axis(0) };
  const second = { index: 1, embedding: axis(1) };
  assert.deepEqual(readEmbeddingVectors([second, first], 2), [first.embedding, second.embedding]);
  for (const invalid of [[], [first], [first, first], [first, { ...second, index: 2 }], [first, { ...second, index: 0.5 }],
    ...[[1], Array(1024).fill(0), Array(1024).fill(1), Array(1024).fill(NaN), Array(1024).fill(null), Array(1024).fill(Infinity)]
      .map(embedding => [first, { ...second, embedding }])]) assert.equal(readEmbeddingVectors(invalid, 2), null);
});
