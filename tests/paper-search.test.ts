import assert from "node:assert/strict";
import test from "node:test";
import { searchPapers, type ExaHit, type PaperQuery } from "../packages/providers/src/paper-search.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { SqlitePaidCounter } from "../packages/vault/src/paid-counter.js";
import { ModelFault } from "../packages/contracts/src/model.js";

const query: PaperQuery = {
  query: "attention", category: "research paper",
  domains: ["arxiv.org", "evil.example"], yearFrom: 2020, yearTo: 2024,
};
const hits: ExaHit[] = [
  { url: "https://arxiv.org/abs/1", title: "Attention", year: 2023, highlights: ["transformers"] },
  { url: "https://arxiv.org/abs/2", title: "Other", year: 2021, highlights: ["survey"] },
];

function counter() {
  return new SqlitePaidCounter(nodeSqlitePort().sql, "tenant-a", () => "2026-11-30", { capUSD: 5, now: () => 1_000 });
}

test("cards cite only URLs Exa returned, and a bad domain never reaches search", async () => {
  const seen: PaperQuery[] = [];
  const meter = counter();
  const result = await searchPapers("최근 논문", {
    async interpret() { return query; },
    async search(next) { seen.push(next); return hits; },
    async rerank() {
      return {
        order: ["https://arxiv.org/abs/2", "https://evil.example/fake", "https://arxiv.org/abs/1"],
        rejected: [{ url: "https://arxiv.org/abs/1", reason: "off topic" }],
      };
    },
  }, meter, 0.01, 0.007);
  assert.deepEqual(seen[0]?.domains, ["arxiv.org"]);
  assert.equal(seen[0]?.category, "research paper");
  assert.deepEqual(result.cards.map(card => card.url), ["https://arxiv.org/abs/2"]);
  assert.deepEqual(result.cards[0]?.highlights, ["survey"]);
  assert.deepEqual(result.rejected.find(item => item.url === "https://evil.example/fake")?.reason, "not returned by search");
  assert.equal(meter.receipts()[0]?.status, "settled");
  assert.equal(meter.receipts()[0]?.accountedUSD, 0.007);
});

test("a failed search keeps the reservation and returns no card", async () => {
  const meter = counter();
  await assert.rejects(searchPapers("논문", {
    async interpret() { return { ...query, domains: ["arxiv.org"] }; },
    async search() { throw new Error("exa down"); },
    async rerank() { throw new Error("unused"); },
  }, meter, 0.01, 0.007), /exa down/);
  assert.equal(meter.receipts()[0]?.status, "unknown");
  assert.equal(meter.receipts().length, 1);
});

test("an exhausted shared budget stops paper interpretation and every external stage", async () => {
  const meter = counter();
  await meter.run(5, async () => ({ value: null, accountedUSD: 5 }));
  const calls = { interpret: 0, search: 0, rerank: 0 };
  await assert.rejects(searchPapers("public fixture paper", {
    async interpret() { calls.interpret++; return query; },
    async search() { calls.search++; return hits; },
    async rerank() { calls.rerank++; return { order: [], rejected: [] }; },
  }, meter, 0.01, 0.007), (error: unknown) => error instanceof ModelFault && error.code === "budget_wait");
  assert.deepEqual(calls, { interpret: 0, search: 0, rerank: 0 });
  assert.equal(meter.receipts().length, 1);
});
