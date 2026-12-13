import assert from "node:assert/strict";
import test from "node:test";
import { mountRecordingFiles } from "../apps/web/src/voice/recording-files.js";
import { mountStudentRecording } from "../apps/web/src/voice/recording-mount.js";
import type { CommittedRecording, RecordingPorts } from "../apps/web/src/voice/recording-coordinator.js";

class Element extends EventTarget {
  children: Element[] = [];
  parent?: Element;
  textContent = "";
  disabled = false;
  attrs = new Map<string, string>();
  constructor(readonly ownerDocument: DocumentDouble) { super(); }
  append(...items: Element[]) { for (const item of items) { item.parent = this; this.children.push(item); } }
  replaceChildren(...items: Element[]) { this.children = []; this.append(...items); }
  setAttribute(name: string, value: string) { this.attrs.set(name, value); }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter(item => item !== this); }
  click() { this.dispatchEvent(new Event("click")); }
  find(predicate: (item: Element) => boolean): Element | undefined {
    return predicate(this) ? this : this.children.map(item => item.find(predicate)).find(Boolean);
  }
}
class DocumentDouble {
  defaultView = new EventTarget();
  createElement() { return new Element(this); }
}

const input: CommittedRecording = {
  recording: { tenantId: "fixture", artifactId: "recording", revisionId: "r1" }, totalSeconds: 30,
};
const result = { recording: input.recording, fragments: [{ index: 0, text: "합성 전사",
  recording: input.recording, transcript: { ...input.recording, artifactId: "transcript" } }] };
const flush = () => new Promise<void>(resolve => setImmediate(resolve));

function fixture(synchronousFailure = false, cleanupFailure = false) {
  const doc = new DocumentDouble(), root = doc.createElement();
  let starts = 0, releases = 0;
  let capture!: (input: CommittedRecording) => void;
  let fail!: (error: unknown) => void;
  let resolve!: (value: typeof result) => void;
  const promise = new Promise<typeof result>(yes => { resolve = yes; });
  const pending = { promise, resolve };
  const ports: RecordingPorts = {
    tenantId: "fixture",
    capture: { start(onRecording, onError) {
      starts++; capture = onRecording; fail = onError;
      if (synchronousFailure) onError(new Error("synthetic capture failure"));
      return () => { releases++; if (cleanupFailure) throw new Error("synthetic cleanup failure"); };
    } },
    transcribe: () => pending.promise,
  };
  const mounted = mountStudentRecording(root as unknown as HTMLElement, ports);
  const button = (label: string) => root.find(item => item.textContent === label)!;
  const begin = () => { button("녹음에 동의합니다").click(); button("녹음 시작").click(); };
  const transcript = () => root.find(item => item.attrs.has("data-recording-transcript"))!;
  const status = () => root.find(item => item.attrs.has("data-recording-status"))!;
  return { doc, root, mounted, button, begin, transcript, status, pending,
    capture: () => capture(input), fail: () => fail(new Error("capture lost")),
    starts: () => starts, releases: () => releases };
}

test("unconfigured student recording renders disabled consent controls", () => {
  const root = new DocumentDouble().createElement();
  const mounted = mountStudentRecording(root as unknown as HTMLElement);
  for (const label of ["녹음에 동의합니다", "녹음 시작"])
    assert.equal(root.find(item => item.textContent === label)?.disabled, true);
  assert.ok(root.find(item => item.textContent === "녹음 기능 미연결"));
  mounted.dispose();
  assert.equal(root.children.length, 0);
});

test("capture failures reset the view to consent without automatically restarting", async () => {
  for (const synchronous of [false, true]) {
    const f = fixture(synchronous);
    f.begin();
    if (!synchronous) f.fail();
    await flush();
    assert.equal(f.starts(), 1);
    assert.equal(f.releases(), 1);
    assert.equal(f.button("녹음에 동의합니다").disabled, false);
    assert.equal(f.button("녹음 시작").disabled, true);
    assert.match(f.status().textContent, /실패/);
    assert.equal(f.root.find(item => item.textContent === "녹음 중"), undefined);
    f.mounted.dispose();
    assert.equal(f.releases(), 1);
  }
});

test("account invalidation and pagehide discard late text and permanently disable old ports", async () => {
  for (const hide of [false, true]) {
    const f = fixture();
    f.button("녹음 시작").click();
    assert.equal(f.starts(), 0);
    f.begin(); f.capture();
    await flush();
    if (hide) f.doc.defaultView.dispatchEvent(new Event("pagehide"));
    else f.mounted.invalidate();
    assert.equal(f.releases(), 1);
    f.pending.resolve(result); await flush();
    assert.equal(f.transcript().textContent, "");
    f.doc.defaultView.dispatchEvent(new Event("pageshow"));
    f.begin();
    assert.equal(f.starts(), 1);
    assert.equal(f.button("녹음 시작").disabled, true);
    f.mounted.dispose(); f.mounted.dispose();
    assert.equal(f.releases(), 1);
  }
});

test("completed batch text displays literally and stop reports only local release", async () => {
  const f = fixture();
  f.begin(); f.capture(); await flush();
  assert.match(f.status().textContent, /처리 중/);
  f.pending.resolve({ ...result, fragments: [{ ...result.fragments[0]!, text: "<b>합성</b>" }] });
  await flush();
  assert.equal(f.transcript().textContent, "<b>합성</b>");
  f.button("녹음 중지").click();
  assert.equal(f.releases(), 1);
  assert.equal(f.transcript().textContent, "<b>합성</b>");
  assert.match(f.status().textContent, /서버.*취소.*확인/);
  f.mounted.dispose();
});

test("a queued failure reset cannot restore controls after invalidation or disposal", async () => {
  for (const dispose of [false, true]) {
    const f = fixture();
    f.begin(); f.fail();
    if (dispose) f.mounted.dispose();
    else f.mounted.invalidate();
    await flush();
    assert.equal(f.releases(), 1);
    if (dispose) assert.equal(f.root.children.length, 0);
    else assert.equal(f.button("녹음에 동의합니다").disabled, true);
  }
});

test("an unconfirmed capture release permanently disables restarting with the same ports", async () => {
  for (const synchronous of [false, true]) {
    const f = fixture(synchronous, true);
    f.begin();
    if (!synchronous) f.button("녹음 중지").click();
    await flush();
    assert.equal(f.releases(), 1);
    assert.equal(f.button("녹음에 동의합니다").disabled, true);
    assert.match(f.status().textContent, /정리를 확인할 수 없습니다/);
    f.begin();
    assert.equal(f.starts(), 1);
    f.mounted.dispose();
  }
});

test("file recording requires separate upload and transcription approvals and hides a late result after closing", async () => {
  const root = new DocumentDouble().createElement();
  let resolve!: (response: Response) => void;
  const calls: string[] = [];
  const mounted = mountRecordingFiles(root as unknown as HTMLElement, async (url, init) => {
    // The saved upload's course picker reads the overview; that read is not a recording call.
    if (String(url) === "/api/student/overview") return Response.json({ status: "ready", courses: [] });
    calls.push(String(url));
    if (String(url).endsWith("/status")) return Response.json({ available: true, tenantId: input.recording.tenantId });
    if (String(url).endsWith("/transcribe")) {
      assert.deepEqual(JSON.parse(String(init?.body)), input);
      return new Promise(done => { resolve = done; });
    }
    assert.equal(new Headers(init?.headers).get("x-recording-expected-tenant"), input.recording.tenantId);
    assert.ok(init?.body instanceof File);
    return Response.json(input);
  });
  const button = (label: string) => root.find(item => item.textContent === label)!;
  assert.deepEqual(calls, []);
  button("녹음 파일 열기").click(); await flush();
  const file = root.find(item => item.attrs.get("aria-label") === "PCM WAV 파일")!;
  Object.assign(file, { files: [new File(["RIFF", new Uint8Array(4), "WAVE", new Uint8Array(34)], "합성.wav")] });
  file.dispatchEvent(new Event("change"));
  assert.equal(calls.length, 1);
  button("녹음 파일 업로드에 동의").click(); await flush();
  assert.equal(calls.length, 2);
  button("전사 비용 사용에 동의하고 시작").click();
  assert.equal(calls.length, 3);
  button("닫기").click(); resolve(Response.json(result)); await flush();
  assert.ok(!root.find(item => item.textContent === "합성 전사"));
  mounted.dispose();
});
test("file recording leaves unauthorized status closed and drops an upload on file or student change", async () => {
  const root = new DocumentDouble().createElement();
  let ready = false;
  const uploads: ((response: Response) => void)[] = [];
  const mounted = mountRecordingFiles(root as unknown as HTMLElement, async (url) => {
    if (String(url).endsWith("/status")) return Response.json(ready ? { available: true, tenantId: "fixture" } : { available: false });
    assert.equal(String(url), "/api/student/recordings");
    return new Promise(resolve => uploads.push(resolve));
  });
  const button = (label: string) => root.find(item => item.textContent === label)!;
  const picker = root.find(item => item.attrs.get("aria-label") === "PCM WAV 파일")!;
  const select = (name: string) => {
    Object.assign(picker, { files: [new File([new Uint8Array(48)], name)] });
    picker.dispatchEvent(new Event("change"));
  };
  button("녹음 파일 열기").click(); await flush();
  assert.ok(root.find(item => item.textContent === "녹음 및 전사 연결을 사용할 수 없습니다."));
  select("미허용.wav"); button("녹음 파일 업로드에 동의").click(); assert.equal(uploads.length, 0);
  ready = true; button("녹음 파일 열기").click(); await flush();
  select("합성-1.wav"); button("녹음 파일 업로드에 동의").click();
  select("합성-2.wav"); uploads[0]!(Response.json(input)); await flush();
  button("전사 비용 사용에 동의하고 시작").click();
  button("녹음 파일 업로드에 동의").click();
  assert.equal(uploads.length, 2);
  mounted.invalidate(); uploads[1]!(Response.json(input)); await flush();
  assert.equal(button("녹음 파일 열기").disabled, true);
  assert.equal((picker as unknown as HTMLInputElement).value, "");
  mounted.changed(); assert.equal(button("녹음 파일 열기").disabled, false);
  mounted.dispose();
});
test("closing a dispatched transcription keeps its possible cost visible", async () => {
  const root = new DocumentDouble().createElement();
  let statusCode = 503;
  const panel = mountRecordingFiles(root as unknown as HTMLElement, async url =>
    String(url).endsWith("/status") ? Response.json({ available: true, tenantId: "fixture" })
    : String(url).endsWith("/transcribe") ? new Response(null, { status: statusCode }) : Response.json(input));
  const click = (label: string) => root.find(item => item.textContent === label)!.click();
  const message = () => root.find(item => item.attrs.has("data-recording-status"))!.textContent;
  const picker = root.find(item => item.attrs.get("aria-label") === "PCM WAV 파일")!;
  const select = () => {
    Object.assign(picker, { files: [new File([new Uint8Array(46)], "합성.wav")] });
    picker.dispatchEvent(new Event("change"));
  };
  const begin = async () => {
    click("녹음 파일 열기"); await flush(); select();
    click("녹음 파일 업로드에 동의"); await flush(); click("전사 비용 사용에 동의하고 시작");
  };
  await begin(); click("닫기"); await flush(); assert.match(message(), /비용이 발생할 수/);
  await begin(); select(); await flush(); assert.match(message(), /비용이 발생할 수/);
  click("닫기"); await begin(); await flush(); assert.match(message(), /확인하지 못했어요.*비용이 발생할 수/);
  statusCode = 422;
  await begin(); await flush(); assert.match(message(), /길이.*전사.*비용.*없/);
  panel.dispose();
});

// U40: after an upload is saved, the student assigns it to one course meeting.
function attributionFixture(overview: () => Response | Promise<Response>, attribute?: (body: unknown) => Response) {
  const root = new DocumentDouble().createElement(), sent: unknown[] = [];
  const mounted = mountRecordingFiles(root as unknown as HTMLElement, async (url, init) => {
    if (String(url).endsWith("/status")) return Response.json({ available: true, tenantId: input.recording.tenantId });
    if (String(url) === "/api/student/overview") return overview();
    if (String(url).endsWith("/attribute")) { const body = JSON.parse(String(init?.body)); sent.push(body); return attribute!(body); }
    return Response.json(input);
  });
  const find = (predicate: (item: Element) => boolean) => root.find(predicate)!;
  const named = (label: string) => find(item => item.attrs.get("aria-label") === label) as Element & { value: string };
  const status = () => find(item => item.attrs.has("data-attribution-status")).textContent;
  const submit = () => find(item => item.textContent === "이 수업으로 지정");
  const save = async () => {
    find(item => item.textContent === "녹음 파일 열기").click(); await flush();
    const file = named("PCM WAV 파일");
    Object.assign(file, { files: [new File(["RIFF", new Uint8Array(4), "WAVE", new Uint8Array(34)], "합성.wav")] });
    file.dispatchEvent(new Event("change"));
    find(item => item.textContent === "녹음 파일 업로드에 동의").click(); await flush(); await flush();
  };
  return { root, mounted, sent, named, status, submit, save };
}
const readyOverview = () => Response.json({ status: "ready", courses: [{ id: "2026-2/CSE101/01", name: "자료구조",
  schedule: null, room: null, meetings: [{ dayOfWeek: "mon", periodText: "3-4교시", room: null, start: null, end: null }] }] });

test("U40 UI: the attribution control is disabled until a course and a date are chosen, then sends exactly that selection", async () => {
  const f = attributionFixture(readyOverview, () => Response.json({ attributed: { ...input.recording, artifactId: "offline" },
    replayed: false, recording: input.recording,
    occurrence: { courseKey: "2026-2/CSE101/01", date: "2026-12-14", dayOfWeek: "mon", meetings: [{ periodText: "3-4교시", room: "101" }] } }));
  await f.save();
  assert.equal(f.status(), "녹음한 수업의 과목과 날짜를 골라 주세요.");
  assert.equal(f.submit().disabled, true);
  f.submit().click(); await flush();
  assert.deepEqual(f.sent, []);
  const course = f.named("과목"), date = f.named("수업 날짜");
  course.value = "2026-2/CSE101/01"; course.dispatchEvent(new Event("change"));
  assert.equal(f.submit().disabled, true);
  assert.equal(f.root.find(item => item.attrs.has("data-attribution-days"))!.textContent, "수업: 월 3-4교시");
  date.value = "2026-12-14"; date.dispatchEvent(new Event("change"));
  assert.equal(f.submit().disabled, false);
  f.submit().click(); await flush(); await flush();
  assert.deepEqual(f.sent, [{ recording: input.recording, selection: { courseKey: "2026-2/CSE101/01", date: "2026-12-14" } }]);
  assert.equal(f.status(), "자료구조 2026-12-14 (월) 3-4교시 수업으로 지정했어요.");
  f.mounted.dispose();
});

test("U40 UI: refusals, empty timetable, reauth and load failure are stated plainly", async () => {
  const conflict = attributionFixture(readyOverview, () => Response.json({ reason: "attribution_conflict" }, { status: 409 }));
  await conflict.save();
  conflict.named("과목").value = "2026-2/CSE101/01"; conflict.named("수업 날짜").value = "2026-12-21";
  conflict.named("수업 날짜").dispatchEvent(new Event("change"));
  conflict.submit().click(); await flush(); await flush();
  assert.equal(conflict.status(), "이 녹음은 이미 다른 수업으로 지정돼 있어요.");
  conflict.mounted.dispose();
  for (const [overview, message] of [
    [() => Response.json({ status: "ready", courses: [] }), "시간표에 과목이 없어 수업을 지정할 수 없어요."],
    [() => Response.json({ status: "reauth_required", courses: [] }), "LMS에 다시 로그인해야 과목을 고를 수 있어요."],
    [() => new Response("", { status: 503 }), "과목 목록을 불러오지 못했어요."],
  ] as const) {
    const f = attributionFixture(overview);
    await f.save();
    assert.equal(f.status(), message);
    assert.equal(f.submit().disabled, true);
    assert.equal(f.named("과목").disabled, true);
    f.mounted.dispose();
  }
});

test("U40 UI: offline, the course list is not requested and the student is told why", async () => {
  let reads = 0;
  const f = attributionFixture(() => { reads++; return readyOverview(); });
  Object.assign(f.root.ownerDocument.defaultView, { navigator: { onLine: false } });
  await f.save();
  assert.equal(reads, 0);
  assert.equal(f.status(), "오프라인이에요. 연결되면 다시 열어 주세요.");
  assert.equal(f.submit().disabled, true);
  f.mounted.dispose();
});

// DP04.9: a request that never answers ends at a bound with honest copy (no unbounded spinner). The double rejects only
// when the client's own signal aborts, as fetch does; the clock is mocked so the bounds are reached instantly.
const hang = (init?: RequestInit) => new Promise<Response>((_, reject) =>
  init?.signal?.addEventListener("abort", () => reject(init.signal!.reason ?? new Error("aborted")), { once: true }));
test("DP04.9: a hung status, upload, transcription or course-list request ends at its bound and says what is unknown", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  for (const stuck of ["/status", "upload", "/transcribe", "/overview"] as const) {
    const root = new DocumentDouble().createElement();
    const panel = mountRecordingFiles(root as unknown as HTMLElement, async (url, init) => {
      const path = String(url);
      const which = path === "/api/student/overview" ? "/overview" : path.endsWith("/status") ? "/status"
        : path.endsWith("/transcribe") ? "/transcribe" : "upload";
      if (which === stuck) return hang(init);
      if (which === "/status") return Response.json({ available: true, tenantId: input.recording.tenantId });
      if (which === "/overview") return readyOverview();
      if (which === "/transcribe") return Response.json(result);
      return Response.json(input);
    });
    const click = (label: string) => root.find(item => item.textContent === label)!.click();
    const text = (attr: string) => root.find(item => item.attrs.has(attr))?.textContent ?? "";
    click("녹음 파일 열기"); await flush(); t.mock.timers.tick(10_000); await flush();
    if (stuck === "/status") { assert.match(text("data-recording-status"), /사용할 수 없습니다/, stuck); panel.dispose(); continue; }
    const picker = root.find(item => item.attrs.get("aria-label") === "PCM WAV 파일")!;
    Object.assign(picker, { files: [new File(["RIFF", new Uint8Array(4), "WAVE", new Uint8Array(34)], "합성.wav")] });
    picker.dispatchEvent(new Event("change"));
    click("녹음 파일 업로드에 동의"); await flush(); t.mock.timers.tick(60_000); await flush(); await flush();
    if (stuck === "upload") { assert.match(text("data-recording-status"), /저장을 확인하지 못했어요/, stuck); panel.dispose(); continue; }
    if (stuck === "/overview") {
      t.mock.timers.tick(10_000); await flush();
      assert.match(text("data-attribution-status"), /과목 목록을 불러오지 못했어요/, stuck); panel.dispose(); continue;
    }
    click("전사 비용 사용에 동의하고 시작"); await flush(); t.mock.timers.tick(180_000); await flush(); await flush();
    assert.match(text("data-recording-status"), /확인하지 못했어요.*비용이 발생할 수/, stuck);
    panel.dispose();
  }
});
