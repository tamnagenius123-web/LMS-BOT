import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import test from "node:test";
import { QWEN_EMBEDDING_MODEL, OPENAI_EMBEDDING_MODEL } from "../packages/contracts/src/provider-connection.js";
import { hostedEmbeddingProfile, prepareEmbeddingBatch, type EmbeddingInput } from "../packages/providers/src/embedding-batch.js";
import { loadEmbeddingTokenizer } from "../packages/runtime/src/embedding-tokenizers.js";

// Tokenizers 0.22.2 (Rust) and tiktoken 0.12.0 (Python) measured the same six public strings independently.
const design = readFileSync(new URL("../docs/design/ASTRA_ROUND3_DELTA.md", import.meta.url), "utf8");
const probe = JSON.parse(/4\.3 Request parameters\s*(\{[\s\S]*?\n\})/.exec(design)![1]!) as {input: string[]};
const query = probe.input[0]!.split("\nQuery: ")[1]!;
const items: EmbeddingInput[] = [{ role: "query", text: query }, ...probe.input.slice(1).map(text => ({ role: "document" as const, text }))];

test("the actual Korean conformance inputs fit the metered batch on both pinned tokenizers", async () => {
  for (const [model, expected] of [[QWEN_EMBEDDING_MODEL, [75, 118, 74, 61, 82, 89]],
    [OPENAI_EMBEDDING_MODEL, [50, 150, 93, 66, 102, 107]]] as const) {
    const tokenizer = await loadEmbeddingTokenizer(model);
    const profile = hostedEmbeddingProfile({ model, modelRevision: "fixture-model", tokenizerRevision: tokenizer.revision,
      payerRef: "fixture-owner", priceSnapshot: "fixture-price" });
    const batch = prepareEmbeddingBatch(profile, profile, items, tokenizer);
    assert.deepEqual(batch.input.map(tokenizer.countInput), [...expected]);
    assert.equal(batch.inputTokens, model === QWEN_EMBEDDING_MODEL ? 499 : 568);
    assert.deepEqual(batch.input.slice(1), probe.input.slice(1));
    assert.equal(batch.input[0], model === QWEN_EMBEDDING_MODEL ? probe.input[0] : query);
    assert.equal(await loadEmbeddingTokenizer(model), tokenizer);
  }
});

test("Korean, decomposed Unicode, special-token-looking text and EOS match independent reference counts", async () => {
  const phrases = ["한계효용 체감 🧪\n수업 7주차: GDP 2.3%", "e\u0301 가가 <|endoftext|>", "𐐷㍿\u00a0\t1234567890", "① 1️⃣ ½ ⏰", "  ", ""];
  const qwen = await loadEmbeddingTokenizer(QWEN_EMBEDDING_MODEL), openai = await loadEmbeddingTokenizer(OPENAI_EMBEDDING_MODEL);
  assert.notEqual(qwen.revision, openai.revision);
  assert.deepEqual(phrases.map(qwen.countInput), [25, 6, 18, 14, 2, 1]);
  assert.deepEqual(phrases.map(openai.countInput), [30, 15, 13, 13, 1, 0]);
});

test("the per-tenant executable returns only counts and the pinned revision, and rejects an unknown model", async () => {
  const tokenizer = await loadEmbeddingTokenizer(QWEN_EMBEDDING_MODEL);
  const run = (input: unknown) => spawnSync(process.execPath, ["--import", "tsx", "packages/runtime/src/main.ts", "--embedding-tokens"], {
    input: JSON.stringify(input), encoding: "utf8", timeout: 20000 });
  const input = ["한계효용 체감 🧪\n수업 7주차: GDP 2.3%"];
  const ok = run({ model: QWEN_EMBEDDING_MODEL, input });
  assert.equal(ok.status, 0, ok.stderr);
  assert.deepEqual(JSON.parse(ok.stdout), { revision: tokenizer.revision, counts: [25] });
  for (const invalid of [{ model: "wrong", input }, { model: QWEN_EMBEDDING_MODEL, input, url: "unexpected" }]) {
    const rejected = run(invalid);
    assert.equal(rejected.status, 2);
    assert.equal(rejected.stdout, "");
    assert.ok(!rejected.stderr.includes(input[0]!));
  }
});
