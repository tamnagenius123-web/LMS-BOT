import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { checkVisualReceipt, deckEvidenceRecord, lintDeckHtml, type VisualReceipt } from "../packages/core/src/deck-receipt.js";
import { renderReportDeck } from "../packages/core/src/slide-deck.js";
import { compileDesign } from "../packages/core/src/slide-design.js";
import { deckFontFaceCss, DECK_FONTS } from "../packages/core/src/slide-fonts.js";
import { SK03_PROFILE } from "../packages/core/src/slide-profile.js";
import { courseDeck } from "./slide-deck-fixture.js";

// SK03.6 (memo H2): receipts for the SK03.5 deck. The memo's evidence classes stay distinct (memo §3.1).
const tokens = () => compileDesign(readFileSync("docs/design/sk03-design/DESIGN.md", "utf8"), SK03_PROFILE);
const slot = (name: string, over: Partial<VisualReceipt["slides"][number]["slots"][number]> = {}) =>
  ({ slot: name, inside: true, overflowX: 0, overflowY: 0, ...over });
const receipt = (over: Partial<VisualReceipt> = {}): VisualReceipt => ({
  evidenceClass: "live-demonstration", template: "minimal-report", templateRevision: "minimal-report@h1.2",
  profile: { contractVersion: "0.2.0-draft.1", sha256: "a".repeat(64) }, viewport: { width: 1280, height: 720, deviceScaleFactor: 1 },
  requiredFonts: ["Pretendard", "Inter"], loadedWebFonts: ["Pretendard", "Inter"],
  slides: [{ id: "cover", type: "cover", width: 1280, height: 720, screenshotSha256: "b".repeat(64), slots: [slot("title")] }],
  review: { status: "UNREVIEWED" }, ...over });

test("a visual receipt with no loaded web fonts, a missing family, a clipped or escaped slot is refused", () => {
  const ok = checkVisualReceipt(receipt());
  assert.deepEqual(ok, { result: "UNREVIEWED", reasons: [] }, "a clean live demonstration still waits for a human review");
  assert.deepEqual(checkVisualReceipt(receipt({ review: { status: "REVIEWED", reviewer: "owner" } })), { result: "PASSED", reasons: [] });
  const failed = (r: VisualReceipt, reason: RegExp) => {
    const checked = checkVisualReceipt(r);
    assert.equal(checked.result, "FAILED");
    assert.ok(checked.reasons.some(x => reason.test(x)), checked.reasons.join("; "));
  };
  failed(receipt({ loadedWebFonts: [] }), /no web font loaded/);
  failed(receipt({ loadedWebFonts: ["Inter"] }), /Pretendard was not loaded/);
  failed(receipt({ slides: [{ ...receipt().slides[0]!, slots: [slot("title", { overflowY: 2 })] }] }), /cover\.title clips/);
  failed(receipt({ slides: [{ ...receipt().slides[0]!, slots: [slot("title", { inside: false })] }] }), /cover\.title leaves the canvas/);
  failed(receipt({ slides: [{ ...receipt().slides[0]!, screenshotSha256: "not-a-hash" }] }), /screenshot hash/);
  failed(receipt({ viewport: { width: 1280, height: 720, deviceScaleFactor: 2 } }), /1280×720 at deviceScaleFactor 1/);
  failed(receipt({ slides: [] }), /no slide/);
});

test("the delivery record keeps the four evidence classes apart: none substitutes for another", () => {
  const record = deckEvidenceRecord([{ evidenceClass: "synthetic-regression", result: "PASSED", ref: "tests/slide-deck.test.ts" }]);
  assert.deepEqual(record.map(r => [r.evidenceClass, r.result]), [["synthetic-regression", "PASSED"], ["source-profile-lint", "NOT_RUN"],
    ["target-readback", "NOT_RUN"], ["live-demonstration", "NOT_RUN"]]);
  assert.throws(() => deckEvidenceRecord([{ evidenceClass: "synthetic-regression", result: "PASSED", ref: "a" },
    { evidenceClass: "synthetic-regression", result: "PASSED", ref: "b" }]), /one entry per evidence class/);
  assert.throws(() => deckEvidenceRecord([{ evidenceClass: "screenshot" as never, result: "PASSED", ref: "x" }]), /unknown evidence class/);
  assert.throws(() => deckEvidenceRecord([{ evidenceClass: "live-demonstration", result: "PASSED", ref: "x" }]),
    /live demonstration passes only with a named reviewer/);
});

test("source/profile lint: every role variable the deck uses exists in the compiled profile", async () => {
  const compiled = tokens(), html = renderReportDeck(await courseDeck(), compiled);
  assert.deepEqual(lintDeckHtml(html, compiled), []);
  assert.deepEqual(lintDeckHtml(html.replace("var(--slide-ink)", "var(--slide-ink-ghost)"), compiled), ["--slide-ink-ghost"]);
});

test("vendored OFL faces are declared under the DESIGN.md family names, from local files only", () => {
  assert.deepEqual(DECK_FONTS.map(f => f.family), ["Pretendard", "Inter", "JetBrains Mono"]);
  const css = deckFontFaceCss((pkg, file) => readFileSync(`node_modules/${pkg}/${file}`, "utf8"), (pkg, file) => `fonts/${pkg}/${file}`);
  assert.ok(!/url\(\s*['"]?https?:/.test(css), "no CDN URL: every face is a local file");
  assert.match(css, /SIL Open Font License/, "the OFL notice travels with the faces");
  assert.equal((css.match(/font-family: 'Pretendard';/g) ?? []).length, 92);
  assert.ok(/font-family: 'Inter';/.test(css) && /font-family: 'JetBrains Mono';/.test(css));
  assert.ok(!/Variable'/.test(css), "families are renamed to the DESIGN.md stack names");
  assert.match(css, /src: url\(fonts\/@fontsource-variable\/pretendard\/files\/pretendard-0-wght-normal\.woff2\)/);
});
