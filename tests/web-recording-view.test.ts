import assert from "node:assert/strict";
import test from "node:test";
import { mountRecordingView, type RecordingAdapter } from "../apps/web/src/voice/recording-view.js";

class ElementDouble {
  children: ElementDouble[] = [];
  textContent = "";
  disabled = false;
  removed = false;
  attrs = new Map<string, string>();
  clickHandler?: () => void;
  constructor(readonly ownerDocument: { createElement(): ElementDouble }) {}
  append(...children: ElementDouble[]) { this.children.push(...children); }
  setAttribute(name: string, value: string) { this.attrs.set(name, value); }
  addEventListener(name: string, handler: () => void) {
    if (name === "click") this.clickHandler = handler;
  }
  click() { this.clickHandler?.(); }
  remove() { this.removed = true; }
}

function fixture(enabled = true, failRelease = false) {
  const document = { createElement: () => new ElementDouble(document) };
  const root = new ElementDouble(document);
  const callbacks: Array<(text: string) => void> = [];
  let releases = 0;
  const adapter: RecordingAdapter = {
    start(callback) {
      callbacks.push(callback);
      return () => {
        releases++;
        callback("late at release");
        if (failRelease) throw new Error("synthetic release error");
      };
    },
  };
  const dispose = mountRecordingView(root as unknown as HTMLElement,
    enabled ? { enabled, adapter } : { adapter });
  const panel = root.children[0]!;
  const button = (name: string) => panel.children.find(c => c.textContent === name)!;
  const transcript = panel.children.find(c => c.attrs.get("data-recording-transcript") === "")!;
  const status = panel.children.find(c => c.attrs.get("role") === "status")!;
  return { panel, button, transcript, status, callbacks, dispose, releases: () => releases };
}

test("recording is disabled by default and cannot start before explicit consent", () => {
  const off = fixture(false);
  off.button("녹음에 동의합니다").click();
  off.button("녹음 시작").click();
  assert.equal(off.callbacks.length, 0);
  const f = fixture();
  f.button("녹음 시작").click();
  assert.equal(f.callbacks.length, 0);
  f.button("녹음에 동의합니다").click();
  f.button("녹음 시작").click();
  assert.equal(f.callbacks.length, 1);
});

test("pause and resume fence prior events; transcript text is not markup", () => {
  const f = fixture();
  f.button("녹음에 동의합니다").click();
  f.button("녹음 시작").click();
  f.callbacks[0]!("<b>합성 전사</b>");
  assert.equal(f.transcript.textContent, "<b>합성 전사</b>");
  f.button("일시 중지").click();
  assert.equal(f.releases(), 1);
  assert.equal(f.transcript.textContent, "<b>합성 전사</b>");
  f.button("녹음 시작").click();
  f.callbacks[0]!("obsolete");
  assert.equal(f.transcript.textContent, "<b>합성 전사</b>");
  f.callbacks[1]!("new");
  assert.equal(f.transcript.textContent, "<b>합성 전사</b>\nnew");
  f.button("녹음 중단").click();
  f.callbacks[1]!("late");
  assert.equal(f.transcript.textContent, "");
});

test("stop and disposal remain stable even when adapter release fails", () => {
  const f = fixture(true, true);
  f.button("녹음에 동의합니다").click();
  f.button("녹음 시작").click();
  f.callbacks[0]!("first");
  f.button("녹음 중지").click();
  assert.match(f.status.textContent, /정리 실패/);
  assert.equal(f.releases(), 1);
  f.callbacks[0]!("obsolete");
  assert.equal(f.transcript.textContent, "first");
  f.dispose();
  f.dispose();
  assert.equal(f.releases(), 1);
  assert.equal(f.panel.removed, true);
});
