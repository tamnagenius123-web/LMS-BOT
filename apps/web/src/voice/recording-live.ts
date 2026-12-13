import { sameTenantRef, type ArtifactRef } from "../../../../packages/contracts/src/artifacts.js";
import { mountRecordingAttribution } from "./recording-attribution.js";
import { transcriptTexts, type CommittedRecording } from "./recording-coordinator.js";
import { createPcm16Segmenter, LIVE_CAP_SECONDS, type Pcm16Segment } from "./pcm16-segments.js";
import type { Microphone } from "./microphone.js";
import { bounded, RECORDING_TIMEOUT_MS } from "./bounded.js";

const path = "/api/student/recordings";
const cost = "이미 요청한 전사는 비용이 발생할 수 있어요.";
const said = {
  checking: "녹음 연결을 확인하고 있어요.",
  unavailable: "녹음 및 전사 연결을 사용할 수 없습니다.",
  ready: "동의할 항목을 고른 뒤 녹음을 시작해 주세요.",
  noUpload: "저장에 동의하지 않아 녹음하지 않았어요. 마이크는 켜지 않았어요.",
  offline: "오프라인이에요. 연결된 뒤 다시 시작해 주세요.",
  prompt: "브라우저의 마이크 권한 요청에 응답해 주세요.",
  recording: "녹음 중이에요. 30초마다 저장합니다.",
  paused: "일시 중지했어요. 마이크를 껐어요.",
  saving: "녹음을 마쳤어요. 남은 구간을 저장하고 있어요.",
  done: "녹음을 마쳤어요. 마이크를 껐어요.",
  cap: "최대 2분에 도달해 녹음을 마쳤어요.",
  denied: "마이크 권한이 거부됐어요. 브라우저 설정에서 허용한 뒤 다시 시작해 주세요.",
  noDevice: "사용할 수 있는 마이크가 없어요.",
  micFailed: "마이크를 열 수 없어요.",
  discarded: "녹음을 버렸어요. 저장 전 구간은 지웠고, 이미 저장된 구간은 남아 있어요. 요청한 전사의 서버 취소는 확인되지 않았어요.",
  offlineCut: "오프라인이 되어 녹음을 멈췄어요. 저장하지 못한 구간은 버렸어요.",
  reauth: "로그인을 다시 확인해 주세요. 녹음을 멈추고 저장하지 못한 구간은 버렸어요.",
  replaced: "새 녹음을 시작해 이전 녹음의 남은 구간은 버렸어요. " + cost,
} as const;
type Phase = "closed" | "checking" | "unavailable" | "ready" | "acquiring" | "recording" | "paused" | "saving" | "done";
interface Run {
  transcribe: boolean; dead: boolean; capped: boolean; release?: () => void; queue: Promise<void>;
  segmenter?: ReturnType<typeof createPcm16Segmenter>; aborts: Set<AbortController>; offset: number;
  /** Originals the server committed for this recording, in segment order (U40 attribution targets). */
  saved: ArtifactRef[];
}
class Fault extends Error { constructor(readonly kind: "reauth" | "unavailable" | "offline") { super(kind); } }
const clock = (seconds: number) => Math.floor(seconds / 60) + ":" + String(Math.floor(seconds % 60)).padStart(2, "0");
const style = "[data-live-dot]{display:inline-block;width:.6em;height:.6em;border-radius:50%;background:#c62828;"
  + "margin-inline-end:.4em;animation:live-dot 1.2s ease-in-out infinite}@keyframes live-dot{50%{opacity:.25}}"
  + "@media (prefers-reduced-motion:reduce){[data-live-dot]{animation:none}}"
  + "[data-live-recording] button,[data-live-recording] label{min-height:44px}[data-live-recording] label{display:flex;gap:.5em;align-items:center}";

/** Live microphone path onto the #902 upload: explicit consent, 30-second PCM16 segments, optional per-segment transcription. */
export function mountLiveRecording(root: HTMLElement, microphone: Microphone, send: typeof fetch = fetch) {
  const doc = root.ownerDocument, win = doc.defaultView;
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = "") => {
    const node = doc.createElement(tag); node.textContent = text; return node;
  };
  const section = el("section"); section.setAttribute("data-live-recording", ""); section.setAttribute("aria-labelledby", "live-recording-title");
  const title = el("h3", "마이크로 녹음"); title.id = "live-recording-title";
  const status = el("p"); status.setAttribute("role", "status"); status.setAttribute("data-live-status", "");
  const timer = el("p"); timer.setAttribute("role", "timer"); timer.setAttribute("data-live-timer", "");
  const dot = el("span"); dot.setAttribute("data-live-dot", ""); dot.setAttribute("aria-hidden", "true");
  const timerText = el("span"); timer.append(dot, timerText);
  const note = el("p"); note.setAttribute("data-live-note", "");
  const consents = el("fieldset"); consents.append(el("legend", "녹음 전 동의"));
  const box = (label: string) => {
    const wrap = el("label"), input = el("input"); input.type = "checkbox";
    wrap.append(input, doc.createTextNode(label)); consents.append(wrap); return input;
  };
  const upload = box("녹음 구간을 내 계정에 저장하는 데 동의해요");
  const transcribe = box("구간마다 전사하는 데 동의해요 (음성 서비스 비용 발생)");
  const controls = el("div");
  const button = (label: string, action: () => void) => {
    const node = el("button", label); node.type = "button";
    node.addEventListener("click", () => { if (!node.hidden && !node.disabled) action(); });
    controls.append(node); return node;
  };
  const open = button("마이크 녹음 준비", () => void check());
  const start = button("녹음 시작", () => begin());
  const pause = button("일시 중지", () => halt());
  const resume = button("이어서 녹음", () => { if (run && phase === "paused") listen(run); });
  const stop = button("녹음 마치기", () => { if (run) finish(run, false); });
  const discard = button("녹음 버리기", () => { if (run) drop(run, said.discarded); });
  const close = button("닫기", () => reset());
  const list = el("ol"); list.setAttribute("role", "log"); list.setAttribute("aria-label", "실시간 전사"); list.setAttribute("data-live-transcript", "");
  const css = el("style", style);
  section.append(css, title, status, timer, note, consents, controls, list);
  root.append(section);
  // After the segments are saved, the student may assign the whole recording to one class meeting (U40).
  const attribution = mountRecordingAttribution(section, send);

  let phase: Phase = "closed", tenant: string | undefined, run: Run | undefined, check0: AbortController | undefined, disposed = false, blocked = false;
  function paint(next: Phase, message: string) {
    phase = next; status.textContent = message;
    const focused = doc.activeElement;
    const live = next === "recording" || next === "paused" || next === "acquiring";
    open.hidden = next !== "closed" && next !== "unavailable"; open.disabled = disposed || blocked;
    consents.hidden = !["ready", "saving", "done"].includes(next);
    start.hidden = consents.hidden; start.textContent = next === "ready" ? "녹음 시작" : "새로 녹음";
    pause.hidden = next !== "recording"; resume.hidden = next !== "paused";
    stop.hidden = !live; discard.hidden = !live && next !== "saving"; close.hidden = next === "closed";
    // A hidden control is never actionable, even by script or assistive technology.
    for (const node of [start, pause, resume, stop, discard, close]) node.disabled = !!node.hidden;
    open.disabled ||= !!open.hidden;
    upload.disabled = transcribe.disabled = !!consents.hidden;
    timer.hidden = !live && next !== "saving" && next !== "done"; dot.hidden = next !== "recording";
    tick();
    if (focused instanceof HTMLElement && controls.contains(focused) && focused.hidden) {
      [pause, resume, stop, start, open, close].find(node => !node.hidden)?.focus();
    }
  }
  function tick() {
    timerText.textContent = (phase === "recording" ? "녹음 중 " : "") + clock(run?.segmenter?.seconds ?? 0) + " / " + clock(LIVE_CAP_SECONDS);
  }
  function reset() {
    check0?.abort(); if (run) kill(run); run = undefined; tenant = undefined;
    upload.checked = false; transcribe.checked = false; list.replaceChildren(); note.textContent = ""; attribution.hide();
    paint("closed", "");
  }
  async function check() {
    reset(); const op = check0 = new AbortController();
    paint("checking", said.checking);
    try {
      const response = await send(path + "/status", { credentials: "same-origin", cache: "no-store", signal: bounded(op.signal, RECORDING_TIMEOUT_MS.status) });
      const body = response.ok ? await response.json() : undefined;
      if (op.signal.aborted) return;
      if (body?.available !== true || typeof body.tenantId !== "string" || !body.tenantId.trim()) throw Error();
      tenant = body.tenantId; paint("ready", said.ready);
    } catch { if (!op.signal.aborted) paint("unavailable", said.unavailable); }
  }
  function begin() {
    if (!tenant || consents.hidden) return;
    if (!upload.checked) { paint(phase, said.noUpload); return; }
    if (win?.navigator.onLine === false) { paint(phase, said.offline); return; }
    note.textContent = "";
    if (run && phase === "saving") { kill(run); note.textContent = said.replaced; }
    list.replaceChildren(); attribution.hide();
    run = { transcribe: transcribe.checked, dead: false, capped: false, queue: Promise.resolve(), aborts: new Set(), offset: 0, saved: [] };
    listen(run);
  }
  function listen(current: Run) {
    paint("acquiring", said.prompt);
    current.release = microphone({
      ready() { if (run === current && !current.dead) paint("recording", said.recording); },
      frame(samples, rate) {
        if (run !== current || current.dead || phase !== "recording") return;
        if (!current.segmenter) current.segmenter = createPcm16Segmenter(rate);
        const before = Math.floor(current.segmenter.seconds);
        for (const segment of current.segmenter.push(samples)) keep(current, segment);
        if (Math.floor(current.segmenter.seconds) !== before) tick();
        if (current.segmenter.capped) { current.capped = true; finish(current, true); }
      },
      failure(error) {
        if (run !== current || current.dead) return;
        const name = (error as { name?: unknown } | undefined)?.name;
        const message = name === "NotAllowedError" || name === "SecurityError" ? said.denied
          : name === "NotFoundError" || name === "OverconstrainedError" ? said.noDevice : said.micFailed;
        current.release = undefined;
        if (current.segmenter?.seconds) finish(current, false, message); else { kill(current); paint("ready", message); }
      },
    });
  }
  function halt() {
    if (!run || phase !== "recording") return;
    const release = run.release; run.release = undefined; release?.();
    paint("paused", said.paused);
  }
  function finish(current: Run, capped: boolean, message?: string) {
    const release = current.release; current.release = undefined; release?.();
    const tail = current.segmenter?.flush();
    if (tail) keep(current, tail);
    paint("saving", message ?? (capped ? said.cap : said.saving));
    const ending = message ?? (capped ? said.cap : said.done);
    void current.queue.then(() => {
      if (run !== current || current.dead) return;
      paint("done", ending);
      if (current.saved.length) attribution.show(current.saved);
    });
  }
  function kill(current: Run) {
    current.dead = true; attribution.hide();
    const release = current.release; current.release = undefined; release?.();
    current.segmenter?.discard();
    for (const op of current.aborts) op.abort();
  }
  function drop(current: Run, message: string) {
    kill(current);
    paint("ready", message);
  }
  function keep(current: Run, segment: Pcm16Segment) {
    current.queue = current.queue.then(() => persist(current, segment)).catch((error: unknown) => {
      if (run !== current || current.dead) return;
      const kind = error instanceof Fault ? error.kind : "unavailable";
      drop(current, kind === "reauth" ? said.reauth : kind === "offline" ? said.offlineCut : said.unavailable);
    });
  }
  async function request(current: Run, url: string, init: RequestInit) {
    const op = new AbortController(); current.aborts.add(op);
    try {
      const response = await send(url, { ...init, credentials: "same-origin", cache: "no-store",
        signal: bounded(op.signal, url.endsWith("/transcribe") ? RECORDING_TIMEOUT_MS.transcribe : RECORDING_TIMEOUT_MS.upload) });
      if (response.status === 401) throw new Fault("reauth");
      if (response.status === 403 || response.status === 503) throw new Fault("unavailable");
      return { response, body: response.ok ? await response.json() : undefined };
    } catch (error) {
      if (error instanceof Fault || current.dead) throw error;
      throw win?.navigator.onLine === false ? new Fault("offline") : error;
    } finally { current.aborts.delete(op); }
  }
  async function persist(current: Run, segment: Pcm16Segment) {
    if (current.dead) return;
    const item = el("li"), range = clock(segment.offsetSeconds) + "–" + clock(segment.offsetSeconds + segment.seconds) + " · ";
    const show = (text: string) => { if (!current.dead) item.textContent = range + text; };
    show("저장 중"); list.append(item);
    let saved: CommittedRecording;
    try {
      const { response, body } = await request(current, path, { method: "POST",
        headers: { "content-type": "audio/wav", "x-recording-expected-tenant": tenant! }, body: segment.wav as BufferSource });
      if (!response.ok || !sameTenantRef(body?.recording, tenant!) || body.totalSeconds !== segment.seconds) { show("저장하지 못했어요"); return; }
      saved = { recording: body.recording, totalSeconds: body.totalSeconds };
      current.saved.push(body.recording);
    } catch (error) { if (error instanceof Fault) throw error; show("저장을 확인하지 못했어요"); return; }
    if (!current.transcribe) { show("저장됨 · 전사하지 않음"); return; }
    show("저장됨 · 전사 중");
    try {
      const { response, body } = await request(current, path + "/transcribe", { method: "POST",
        headers: { "content-type": "application/json" }, body: JSON.stringify(saved) });
      if (response.status === 422) { show("이 길이는 전사를 지원하지 않아 비용이 없어요"); return; }
      if (!response.ok) throw Error();
      show(transcriptTexts(body, saved).join(" "));
    } catch (error) { if (error instanceof Fault) throw error; show("전사 결과를 확인하지 못했어요 · " + cost); }
  }
  const leave = () => { if (phase !== "closed") reset(); };
  const offline = () => { if (run && !run.dead && ["acquiring", "recording", "paused", "saving"].includes(phase)) drop(run, said.offlineCut); };
  win?.addEventListener("offline", offline);
  reset();
  return {
    close: leave,
    /** While the account is invalidated, the microphone cannot be prepared. */
    block(value: boolean) { blocked = value; if (value) reset(); else paint(phase, status.textContent ?? ""); },
    dispose() {
      disposed = true; reset(); win?.removeEventListener("offline", offline); section.remove();
    },
  };
}
