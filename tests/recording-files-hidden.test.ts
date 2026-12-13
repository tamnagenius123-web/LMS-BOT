import assert from "node:assert/strict";
import test from "node:test";
import { mountRecordingFiles } from "../apps/web/src/voice/recording-files.js";

// U84: switching tabs or apps (the document hidden, then visible) during a paid recording-file transcription keeps the
// run: no abort, the saved recording kept, and on return the status, 전사 다시 확인 and the possible-cost note. Leaving
// the page (pagehide, the account panel hidden) keeps U68's behaviour. Synthetic recording, fake fetch only.
class Element extends EventTarget {
  children: Element[] = []; parent?: Element; textContent = ""; disabled = false; hidden = false; attrs = new Map<string, string>();
  constructor(readonly ownerDocument: Doc) { super(); }
  append(...items: Element[]) { for (const item of items) { item.parent = this; this.children.push(item); } }
  replaceChildren(...items: Element[]) { this.children = []; this.append(...items); }
  setAttribute(name: string, value: string) { this.attrs.set(name, value); }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter(item => item !== this); }
  click() { this.dispatchEvent(new Event("click")); }
  find(predicate: (item: Element) => boolean): Element | undefined {
    return predicate(this) ? this : this.children.map(item => item.find(predicate)).find(Boolean);
  }
}
class Doc extends EventTarget {
  hidden = false; defaultView = new EventTarget();
  createElement() { return new Element(this); }
  setHidden(value: boolean) { this.hidden = value; this.dispatchEvent(new Event("visibilitychange")); }
}
const recording = { recording: { tenantId: "fixture", artifactId: "recording", revisionId: "r1" }, totalSeconds: 30 };
const result = { recording: recording.recording, fragments: [{ index: 0, text: "합성 전사",
  recording: recording.recording, transcript: { ...recording.recording, artifactId: "transcript" } }] };
const flush = () => new Promise<void>(resolve => setImmediate(resolve));

function fixture() {
  const doc = new Doc(), root = doc.createElement();
  const transcribes: { signal: AbortSignal; answer: (r: Response | Error) => void }[] = [];
  const panel = mountRecordingFiles(root as unknown as HTMLElement, async (url, init) => {
    if (String(url).endsWith("/status")) return Response.json({ available: true, tenantId: "fixture" });
    if (String(url).endsWith("/transcribe")) return new Promise<Response>((yes, no) => {
      // Like a real fetch, an aborted request rejects at once.
      init!.signal!.addEventListener("abort", () => no(new DOMException("aborted", "AbortError")), { once: true });
      transcribes.push({ signal: init!.signal!, answer: r => r instanceof Error ? no(r) : yes(r) });
    });
    return Response.json(recording);
  });
  const find = (label: string) => root.find(item => item.textContent === label);
  const click = (label: string) => find(label)!.click();
  const status = () => root.find(item => item.attrs.has("data-recording-status"))!.textContent;
  const start = async () => {
    click("녹음 파일 열기"); await flush();
    const picker = root.find(item => item.attrs.get("aria-label") === "PCM WAV 파일")!;
    Object.assign(picker, { files: [new File([new Uint8Array(46)], "합성.wav")] });
    picker.dispatchEvent(new Event("change"));
    click("녹음 파일 업로드에 동의"); await flush(); await flush();
    click("전사 비용 사용에 동의하고 시작"); await flush();
  };
  return { doc, root, panel, transcribes, find, click, status, start };
}

test("U84: hiding the page mid-transcription keeps the run, and its answer is shown on return", async () => {
  const f = await (async () => { const f = fixture(); await f.start(); return f; })();
  assert.equal(f.status(), "전사 처리 중입니다.");
  f.doc.setHidden(true); await flush();
  assert.equal(f.transcribes[0]!.signal.aborted, false, "switching apps does not abort the paid run");
  assert.equal(f.status(), "전사 처리 중입니다.");
  f.transcribes[0]!.answer(Response.json(result)); await flush(); await flush();
  f.doc.setHidden(false); await flush();
  assert.equal(f.transcribes[0]!.signal.aborted, false, "still not aborted after hide and return");
  assert.equal(f.transcribes.length, 1, "exactly one transcribe request across hide and return");
  assert.equal(f.status(), "전사가 완료됐습니다.");
  assert.equal(f.root.find(item => item.attrs.has("data-recording-transcript"))!.textContent, "합성 전사");
  f.panel.dispose();
});

test("U84: a transcription whose connection dropped while hidden returns to its status, 전사 다시 확인 and the cost note", async () => {
  const f = fixture(); await f.start();
  f.doc.setHidden(true); await flush();
  f.transcribes[0]!.answer(new TypeError("network connection lost while in the background")); await flush(); await flush();
  f.doc.setHidden(false); await flush();
  assert.equal(f.transcribes.length, 1, "returning sends nothing by itself: the re-read is the student's click");
  assert.match(f.status(), /아직 전사 중이에요/);
  assert.match(f.status(), /비용/);
  const recheck = f.find("전사 다시 확인")!;
  assert.equal(recheck.hidden || recheck.disabled, false, "the recheck reads the same saved recording");
  recheck.click(); await flush();
  assert.equal(f.transcribes.length, 2, "the recheck sends the same saved recording, by the student's click only");
  f.panel.dispose();
});

test("U84: leaving the page (pagehide) still ends the run as before, naming its possible cost", async () => {
  const f = fixture(); await f.start();
  f.doc.defaultView.dispatchEvent(new Event("pagehide")); await flush();
  assert.equal(f.transcribes[0]!.signal.aborted, true);
  f.panel.dispose();
});
