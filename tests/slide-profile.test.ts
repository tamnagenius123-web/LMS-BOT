import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  SK03_PROFILE,
  SK03_PROFILE_PIN,
  listUnspecified,
  profileReferences,
  resolveDeckProfile,
  sk03ProfileHash,
  type DeckSpec,
  type Sk03Profile,
} from "../packages/core/src/slide-profile.js";

const read = (path: string): Buffer => readFileSync(new URL(`../${path}`, import.meta.url));
const sha256 = (bytes: Buffer): string => createHash("sha256").update(bytes).digest("hex");

// Dotted key paths declared in the DESIGN.md YAML frontmatter (keys only;
// the file nests by two-space indentation and has no lists or anchors).
function designPaths(): Set<string> {
  const text = read("docs/design/sk03-design/DESIGN.md").toString("utf8");
  const frontmatter = text.split(/^---$/m)[1] ?? "";
  const paths = new Set<string>();
  const stack: string[] = [];
  for (const line of frontmatter.split("\n")) {
    const match = /^( *)([A-Za-z0-9-]+):/.exec(line);
    if (!match) continue;
    const depth = match[1]!.length / 2;
    stack.length = depth;
    stack.push(match[2]!);
    paths.add(stack.join("."));
  }
  return paths;
}

const clone = (profile: Sk03Profile): Sk03Profile => JSON.parse(JSON.stringify(profile)) as Sk03Profile;
const deck = (pin = SK03_PROFILE_PIN): DeckSpec => ({
  profile: pin,
  slides: [{ id: "cover", title: "표지", body: "본문", motionRequired: false }],
});

test("the profile hash is stable, key-order independent and pinned", () => {
  assert.match(sk03ProfileHash(SK03_PROFILE), /^[0-9a-f]{64}$/);
  assert.equal(sk03ProfileHash(SK03_PROFILE), sk03ProfileHash(clone(SK03_PROFILE)));
  const reordered = Object.fromEntries(Object.entries(clone(SK03_PROFILE)).reverse()) as unknown as Sk03Profile;
  assert.equal(sk03ProfileHash(reordered), sk03ProfileHash(SK03_PROFILE));
  assert.deepEqual(SK03_PROFILE_PIN, { contractVersion: SK03_PROFILE.contractVersion, sha256: sk03ProfileHash(SK03_PROFILE) });
  const edited = clone(SK03_PROFILE);
  (edited.targets.pptx.geometry as { ptPerPx: number }).ptPerPx = 0.8;
  assert.notEqual(sk03ProfileHash(edited), sk03ProfileHash(SK03_PROFILE));
});

test("the profile pins the filed DESIGN.md and the frozen v0.1.0 tokens.json by content hash", () => {
  const { design, legacyTokens } = SK03_PROFILE.sources;
  assert.equal(sha256(read(design.path)), design.sha256);
  assert.equal(sha256(read(legacyTokens.path)), legacyTokens.sha256);
  const frontmatterVersion = /^version: "([^"]+)"$/m.exec(read(design.path).toString("utf8"))?.[1];
  assert.equal(design.version, frontmatterVersion);
  assert.equal(SK03_PROFILE.contractVersion, frontmatterVersion);
  const tokens = JSON.parse(read(legacyTokens.path).toString("utf8")) as { $meta: { version: string } };
  assert.equal(legacyTokens.version, tokens.$meta.version);
});

test("a DeckSpec naming an unknown or mismatched profile is refused", () => {
  assert.equal(resolveDeckProfile(deck()), SK03_PROFILE);
  assert.throws(() => resolveDeckProfile(deck({ contractVersion: "9.9.9", sha256: SK03_PROFILE_PIN.sha256 })), /unknown SK03 profile/);
  assert.throws(() => resolveDeckProfile(deck({ ...SK03_PROFILE_PIN, sha256: "0".repeat(64) })), /does not match/);
  assert.throws(() => resolveDeckProfile(deck({ ...SK03_PROFILE_PIN, sha256: "not-a-hash" })), /sha256/);
  const drifted = clone(SK03_PROFILE);
  drifted.font.hangul.wordBreak = "normal" as "keep-all";
  assert.throws(() => resolveDeckProfile(deck(), [drifted]), /does not match/);
  assert.throws(() => resolveDeckProfile({ ...deck(), slides: [] }), /needs a slide/);
});

test("every token the profile names exists in the filed DESIGN.md", () => {
  const filed = designPaths();
  const named = profileReferences(SK03_PROFILE);
  assert.ok(named.length >= 20);
  assert.deepEqual(named.filter(path => !filed.has(path)), []);
  assert.equal(filed.has("typography.serif-ko"), false);
});

test("motion and 3D enhance only HTML; Slides and PPTX get a static frame", () => {
  const { html, slides, pptx } = SK03_PROFILE.targets;
  assert.deepEqual([html.motion, html.threeD], ["enhance", "enhance"]);
  for (const target of [slides, pptx]) {
    assert.deepEqual([target.motion, target.threeD], ["static-frame", "poster-frame"]);
  }
  for (const target of [html, slides, pptx]) {
    assert.equal(target.motionDependentMeaning, "refused");
    assert.equal(target.posterRequired, true);
  }
});

test("blanks in DESIGN.md stay typed unspecified markers, never invented values", () => {
  const blanks = listUnspecified(SK03_PROFILE);
  assert.deepEqual(blanks.map(blank => blank.path), [
    "font.targets.slides.face",
    "font.targets.pptx.face",
    "serialization.canonicalCliCompatibility",
    "targets.slides.geometry",
  ]);
  for (const blank of blanks) assert.ok(blank.question.length > 20 && blank.source.includes("DESIGN.md"));
});
