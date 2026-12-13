import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { compileDesign } from "../packages/core/src/slide-design.js";
import { reportSlots, type ReportDeckSpec } from "../packages/core/src/slide-deck.js";
import { SK03_PROFILE } from "../packages/core/src/slide-profile.js";
import { assertNoSilentDrop, deckElements, planSlidesExport, type SlidesRequest } from "../packages/core/src/slides-export-plan.js";
import { courseDeck } from "./slide-deck-fixture.js";

const tokens = () => compileDesign(readFileSync("docs/design/sk03-design/DESIGN.md", "utf8"), SK03_PROFILE);
const op = (r: SlidesRequest) => Object.keys(r)[0]!;
const body = (r: SlidesRequest) => Object.values(r)[0] as Record<string, any>;
// The text a Slides object ends up holding, replayed from its insertText requests.
function textOf(requests: SlidesRequest[], objectId: string): string {
  let text = "";
  for (const r of requests) if (op(r) === "insertText" && body(r).objectId === objectId) {
    const { insertionIndex, text: piece } = body(r);
    text = text.slice(0, insertionIndex) + piece + text.slice(insertionIndex);
  }
  return text;
}

test("every element of the real course deck maps to Slides requests or a named loss, and nothing is dropped", async () => {
  const deck = await courseDeck(), plan = planSlidesExport(deck, tokens());
  assertNoSilentDrop(deck, plan);
  assert.deepEqual(plan.ledger.map(e => e.element).sort(), deckElements(deck).sort());
  for (const slide of deck.slides) {
    const page = plan.requests.find(r => op(r) === "createSlide" && body(r).objectId === `p_${slide.id}`);
    assert.deepEqual(body(page!).slideLayoutReference, { predefinedLayout: "BLANK" });
    for (const slot of reportSlots(slide, deck)) {
      const objectId = `e_${slide.id}_${slot.name}`;
      if (slot.kind === "text") assert.equal(textOf(plan.requests, objectId), slot.text, `${objectId} carries the slot text`);
      if (slot.kind === "bullets") for (const b of slot.bullets) assert.ok(textOf(plan.requests, objectId).includes(`– ${b.text}`));
    }
  }
  // Citation markers are superscript and select exactly "[n]" in the list text.
  const cites = plan.requests.filter(r => op(r) === "updateTextStyle" && body(r).style.baselineOffset === "SUPERSCRIPT");
  assert.equal(cites.length, deckElements(deck).filter(e => e.includes(".cite.")).length);
  for (const c of cites) {
    const { objectId, textRange } = body(c);
    assert.match(textOf(plan.requests, objectId).slice(textRange.startIndex, textRange.endIndex), /^\[\d+\]$/);
  }
  // Geometry stays on the 16:9 page; object ids fit Slides' 5–50 character rule.
  for (const r of plan.requests.filter(r => op(r) === "createShape")) {
    const { size, transform } = body(r).elementProperties;
    assert.ok(transform.translateX + size.width.magnitude <= plan.pageSize.widthEmu + 1);
    assert.ok(transform.translateY + size.height.magnitude <= plan.pageSize.heightEmu + 1);
  }
  for (const r of plan.requests) if (body(r).objectId) assert.match(body(r).objectId, /^[A-Za-z0-9_][A-Za-z0-9_\-:]{4,49}$/);
  // Losses are named and attached to elements; the profile's Slides gaps are disclosed with their handling.
  const textElements = plan.ledger.filter(e => e.losses.includes("font-face-unspecified")).length;
  assert.equal(textElements, deck.slides.flatMap(s => reportSlots(s, deck)).filter(s => s.kind !== "rule").length);
  assert.ok(plan.losses.every(l => ["tracking-dropped", "font-face-unspecified", "korean-line-break-differs", "text-clipping-not-enforced", "bullet-marker-as-text"].includes(l.code)));
  assert.deepEqual(plan.profileGaps.map(g => g.path).sort(), ["font.targets.slides.face", "targets.slides.geometry"]);
  assert.deepEqual(planSlidesExport(deck, tokens()), plan, "planning is deterministic");
});

test("a dropped element, an unknown slide type and foreign tokens are refused", async () => {
  const deck = await courseDeck(), compiled = tokens(), plan = planSlidesExport(deck, compiled);
  const missing = { ...plan, ledger: plan.ledger.filter(e => e.element !== "closing-1.sources.S1") };
  assert.throws(() => assertNoSilentDrop(deck, missing), /closing-1\.sources\.S1 has no Slides mapping/);
  const empty = { ...plan, ledger: plan.ledger.map(e => e.element === "cover.title" ? { ...e, requests: 0, losses: [] } : e) };
  assert.throws(() => assertNoSilentDrop(deck, empty), /cover\.title maps to nothing/);
  const chart = { ...deck, slides: [...deck.slides, { id: "chart-1", type: "chart" }] } as unknown as ReportDeckSpec;
  assert.throws(() => planSlidesExport(chart, compiled), /no composition for slide type chart/);
  const foreign = { ...compiled, $meta: { ...compiled.$meta, profile: { ...compiled.$meta.profile, sha256: "0".repeat(64) } } };
  assert.throws(() => planSlidesExport(deck, foreign), /different profile/);
});
