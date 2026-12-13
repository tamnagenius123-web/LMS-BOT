import assert from "node:assert/strict";
import test from "node:test";
import { createGateMemory } from "../apps/web/src/core/onboarding/gate-sheet.js";
import { createStage, type StageDeps } from "../apps/web/src/core/onboarding/stage.js";

// DP03.3 repair r2 (R1-stage-keys-leak): options a, c and d bind their shortcuts (⌘K, /, ⌘J, g-chords, [) on window or
// document in the capture phase when they mount, so a guard the stage adds when it opens runs after them. The stage's
// key guard is a window capture listener made with the stage (context.ts boot() makes the stage before createSwitcher
// mounts any option); listeners on one target and phase run in the order they were added, so it runs first. The browser
// half (no key reaches the hidden option; Esc, Enter, Space and typing in the gate's form still work) is check-onboarding K1.

interface Added { type: string; capture: boolean; fn: (e: unknown) => void }
function fakeDoc() {
  const onWindow: Added[] = [], onDocument: Added[] = [];
  const add = (into: Added[]) => (type: string, fn: (e: unknown) => void, opts?: boolean | AddEventListenerOptions) => {
    into.push({ type, fn, capture: opts === true || (typeof opts === "object" && !!opts.capture) });
  };
  const doc = { defaultView: { addEventListener: add(onWindow) }, addEventListener: add(onDocument), querySelector: () => null };
  return { doc: doc as unknown as Document, onWindow, onDocument };
}
const deps = (doc: Document): StageDeps => ({
  doc, art: {} as StageDeps["art"], mode: "live", record: () => null, command: () => assert.fail("a closed stage runs no command"), announce: () => {},
  live: null, gateMemory: createGateMemory(null), slot: () => () => {}, previewNotice: () => { throw new Error("unused"); }, landing: {} as StageDeps["landing"],
});

test("the stage's key guard is on window in the capture phase as soon as the stage is made, before any option mounts", () => {
  const f = fakeDoc();
  createStage(deps(f.doc));
  const keys = f.onWindow.filter(l => l.type === "keydown");
  assert.equal(keys.length, 1);
  assert.equal(keys[0]!.capture, true);
  // nothing on document: a document capture listener runs after every window capture listener (options a and c)
  assert.equal(f.onDocument.filter(l => l.type === "keydown").length, 0);
});

test("while the stage is closed the guard leaves every key to the page", () => {
  const f = fakeDoc();
  createStage(deps(f.doc));
  const guard = f.onWindow.find(l => l.type === "keydown")!;
  for (const key of ["k", "/", "g", "Escape", "Enter", " "]) {
    let stopped = false, prevented = false;
    guard.fn({ key, ctrlKey: key === "k", target: null, stopImmediatePropagation: () => { stopped = true; }, stopPropagation: () => { stopped = true; }, preventDefault: () => { prevented = true; } });
    assert.equal(stopped, false, key);
    assert.equal(prevented, false, key);
  }
});
