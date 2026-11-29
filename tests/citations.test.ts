import assert from "node:assert/strict";
import test from "node:test";
import { citationFromCard, formatCitation } from "../packages/core/src/citations.js";

const paper = {
  url: "https://arxiv.org/abs/1",
  title: "Attention Is All You Need",
  year: 2017 as number | null,
  authors: ["Vaswani", "Shazeer"] as readonly string[] | null,
};

test("APA, MLA, Chicago, and the school form use only the supplied metadata", () => {
  assert.equal(formatCitation(paper, "apa").text, "Vaswani & Shazeer. (2017). Attention Is All You Need. https://arxiv.org/abs/1");
  assert.equal(formatCitation(paper, "mla").text, "Vaswani & Shazeer. \"Attention Is All You Need.\" 2017. https://arxiv.org/abs/1");
  assert.equal(formatCitation(paper, "chicago").text, "Vaswani & Shazeer. 2017. \"Attention Is All You Need.\" https://arxiv.org/abs/1");
  assert.equal(formatCitation(paper, "school").text, "Vaswani & Shazeer. 「Attention Is All You Need」. 2017. https://arxiv.org/abs/1");
  assert.deepEqual(formatCitation(paper, "apa").gaps, []);
});

test("a missing author or year is a marked gap, and a card does not invent authors", () => {
  const missing = formatCitation({ ...paper, authors: null, year: null }, "apa");
  assert.equal(missing.text.includes("[author missing]"), true);
  assert.equal(missing.text.includes("[year missing]"), true);
  assert.deepEqual(missing.gaps, ["authors", "year"]);
  assert.equal(missing.text.includes("Vaswani"), false);
  const card = citationFromCard({
    url: paper.url, title: paper.title, year: 2017, highlights: ["Vaswani proposed transformers"],
  }, "mla");
  assert.deepEqual(card.gaps, ["authors"]);
  assert.equal(card.text.includes("Vaswani"), false);
  assert.throws(() => formatCitation({ ...paper, url: "  " }, "apa"), /retrieved url/);
});
