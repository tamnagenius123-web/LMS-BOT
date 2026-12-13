import assert from "node:assert/strict";
import test from "node:test";
import { OPENAI_EMBEDDING_MODEL } from "../packages/contracts/src/provider-connection.js";
import { hostedEmbeddingProfile } from "../packages/providers/src/embedding-batch.js";
import { notebookVectorizeOptions } from "../packages/vault/src/retrieval/notebook-vectorize-catalog.js";
import { DelayedVectorize } from "./student-notebook-vectorize-fixture.js";

const profile = hostedEmbeddingProfile({ model: OPENAI_EMBEDDING_MODEL, modelRevision: "model-1",
  tokenizerRevision: "tokenizer-1", priceSnapshot: "price-1", payerRef: "owner-ledger" });

test("only a complete compatible server profile resolves the optional Vectorize binding", () => {
  const active = new DelayedVectorize(), shadow = new DelayedVectorize();
  const next = hostedEmbeddingProfile({ ...profile, model: OPENAI_EMBEDDING_MODEL, modelRevision: "model-2" });
  const options = notebookVectorizeOptions({ VECTORIZE_COURSE: active, VECTORIZE_COURSE_PROFILE: JSON.stringify(profile),
    VECTORIZE_SHADOW: shadow, VECTORIZE_SHADOW_PROFILE: JSON.stringify(next) });
  assert.ok(options);
  assert.equal(options.locate({ id: "owner-generation", profile }), active);
  assert.equal(options.locate({ id: "shadow-generation", profile: next }), shadow);
  for (const changed of [{ dimensions: 512 }, { payerRef: "other-owner" }, { tokenizerRevision: "changed" },
    { modelRevision: "changed" }, { queryTemplate: "client-supplied" }]) {
    assert.equal(options.locate({ id: "owner-generation", profile: { ...profile, ...changed } }), null);
  }
  assert.equal(active.calls.length + shadow.calls.length, 0, "configuration cannot create or query resources");
});

test("missing or malformed optional configuration preserves the existing SQLite route", () => {
  const index = new DelayedVectorize();
  assert.equal(notebookVectorizeOptions({}), undefined);
  assert.equal(notebookVectorizeOptions({ VECTORIZE_COURSE: index }), undefined);
  for (const json of ["null", "{}", "{", JSON.stringify({ ...profile, id: "unregistered" }),
    JSON.stringify({ ...profile, dimensions: 512 }), JSON.stringify({ ...profile, payerRef: "" })]) {
    assert.equal(notebookVectorizeOptions({ VECTORIZE_COURSE: index, VECTORIZE_COURSE_PROFILE: json }), undefined);
  }
  assert.equal(index.calls.length, 0);
});
