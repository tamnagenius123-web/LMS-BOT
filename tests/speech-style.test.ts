import assert from "node:assert/strict";
import test from "node:test";
import { proposeSpeechStyle, type StyleSample } from "../packages/core/src/speech-style.js";

const sample = (text: string, over: Partial<StyleSample> = {}): StyleSample => ({
  kind: "selected-text", optedIn: true, text, ...over,
});

test("an opted-in text proposes form, endings, connectors and hedges with examples", () => {
  const profile = proposeSpeechStyle([
    sample("과제는 금요일까지입니다. 그리고 발표는 다음 주입니다."),
    sample("아마 초안은 괜찮을 것 같다.", { kind: "draft-correction" }),
    sample("회의록을 정리했습니다.", { kind: "opted-in-transcript" }),
  ]);
  assert.equal(profile.status, "proposed");
  assert.equal(profile.formality, "honorific");
  assert.ok(profile.sentenceLengths.count >= 3);
  assert.equal(profile.endings.some(row => row.token === "습니다" && row.count === 3 && row.example.includes("입니다")), true);
  assert.equal(profile.connectors.some(row => row.token === "그리고"), true);
  assert.equal(profile.hedging.some(row => row.token === "것 같다" || row.token === "아마"), true);
  const keys = Object.keys(profile);
  for (const forbidden of ["personality", "emotion", "identity", "mentalHealth", "biometric"])
    assert.equal(keys.includes(forbidden), false);
});

test("text the user did not opt in is not analyzed", () => {
  assert.throws(() => proposeSpeechStyle([sample("사적인 문장입니다.", { optedIn: false })]), /opted-in/);
  assert.throws(() => proposeSpeechStyle([sample("문장입니다.", { kind: "scraped" as never })]), /opted-in/);
  assert.throws(() => proposeSpeechStyle([]), /opted-in/);
});
