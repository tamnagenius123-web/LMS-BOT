import { expiredBlock, isSessionExpired } from "../live/session-expired.js";
import { sameTenantRef } from "../../../../packages/contracts/src/artifacts.js";
import { mountRecordingAttribution } from "./recording-attribution.js";
import { transcriptTexts, type CommittedRecording } from "./recording-coordinator.js";
import { browserMicrophone, type Microphone } from "./microphone.js";
import { mountLiveRecording } from "./recording-live.js";
import { bounded, RECORDING_LIMITS } from "./bounded-request.js";
import { paidActionFinished } from "../live/usage.js";

const path = "/api/student/recordings";
const noConnection = "녹음 및 전사 연결을 사용할 수 없습니다.";
const possibleCost = "이미 요청한 전사는 비용이 발생할 수 있어요.";
const unknownResult = "전사 완료를 확인하지 못했어요. " + possibleCost;
const idle = "PCM16 WAV 파일을 선택해 주세요. 최대 120초, 8MiB예요.";
const noAnswer = "연결 확인에 응답이 없어요. 잠시 후 다시 열어 주세요.";
const uploadNoAnswer = "저장 응답이 없어요. 같은 파일로 다시 저장할 수 있어요.";
const uploadRetry = "녹음 파일을 저장하지 못했어요. 잠시 후 같은 파일로 다시 저장해 주세요.";
// Transcription answers in one request; finished windows are stored, so a recheck reads them back instead of paying again.
const pending = "아직 전사 중이에요. 잠시 뒤 [전사 다시 확인]을 눌러 주세요. 이미 끝난 구간은 다시 비용이 들지 않아요.";
const changed = "녹음이 바뀌어 전사하지 못했어요. 녹음 파일을 다시 저장해 주세요.";
type Phase = "closed" | "checking" | "unavailable" | "select" | "uploading" | "committed" | "transcribing" | "pending" | "done";

/** Uploading an existing recording and authorizing its paid transcription are separate student actions. */
export function mountRecordingFiles(root: HTMLElement, send: typeof fetch = fetch, microphone?: Microphone) {
  const doc = root.ownerDocument;
  const title = doc.createElement("h2"); title.textContent = "녹음 및 전사";
  const status = doc.createElement("p"); status.setAttribute("role", "status");
  status.setAttribute("data-recording-status", "");
  const transcript = doc.createElement("pre"); transcript.setAttribute("data-recording-transcript", "");
  const controls = doc.createElement("div");
  const file = doc.createElement("input"); file.type = "file"; file.accept = ".wav,audio/wav";
  file.setAttribute("aria-label", "PCM WAV 파일");
  const button = (label: string, action: () => void) => {
    const node = doc.createElement("button"); node.type = "button"; node.textContent = label;
    node.addEventListener("click", () => { if (!node.disabled && !node.hidden) action(); });
    return node;
  };
  const open = button("녹음 파일 열기", () => void check());
  const upload = button("녹음 파일 업로드에 동의", () => void submit());
  const transcribe = button("전사 비용 사용에 동의하고 시작", () => void convert());
  const cancel = button("취소", () => reset(phase === "transcribing" || phase === "pending"
    ? "결과 표시를 취소했습니다. " + possibleCost : "취소했습니다."));
  const close = button("닫기", () => reset(phase === "transcribing" || phase === "pending" ? unknownResult : ""));
  controls.append(open, file, upload, transcribe, cancel, close);
  // DP04.27: the shared expired state (live/session-expired.ts) sits beside the status line; every paint clears it.
  const expired = doc.createElement("div");
  root.append(title, status, expired, controls);
  // A saved upload can be assigned to one course meeting (U40); transcription consent stays separate.
  const attribution = mountRecordingAttribution(root, send);
  root.append(transcript);
  const win = doc.defaultView as (Window & typeof globalThis) | null;
  const mic = microphone ?? (win?.AudioContext && win.navigator?.mediaDevices ? browserMicrophone(win) : undefined);
  const live = mic ? mountLiveRecording(root, mic, send) : undefined;

  let phase: Phase = "closed", tenant: string | undefined, selected: File | undefined, saved: CommittedRecording | undefined;
  let operation: AbortController | undefined, blocked = false, disposed = false, rechecks = 0;
  function paint(next: Phase, message: string) {
    phase = next;
    status.textContent = message;
    expired.replaceChildren();
    open.hidden = next !== "closed" && next !== "unavailable"; open.disabled = blocked || disposed;
    file.hidden = !["select", "uploading", "committed", "transcribing", "done"].includes(next);
    file.disabled = file.hidden;
    upload.hidden = next !== "select"; upload.disabled = !selected;
    transcribe.hidden = next !== "committed" && next !== "pending";
    transcribe.textContent = next === "pending" ? "전사 다시 확인" : "전사 비용 사용에 동의하고 시작";
    cancel.hidden = next === "closed" || next === "unavailable" || next === "done";
    close.hidden = next === "closed";
    // A hidden control is never actionable, even by script or assistive technology.
    open.disabled ||= open.hidden; upload.disabled ||= upload.hidden;
    transcribe.disabled = transcribe.hidden; cancel.disabled = cancel.hidden; close.disabled = close.hidden;
  }
  function discard() {
    operation?.abort(); operation = undefined; saved = undefined; rechecks = 0; transcript.textContent = ""; attribution.hide();
  }
  function reset(message = "") {
    discard(); tenant = undefined; selected = undefined; file.value = ""; paint("closed", message);
  }
  async function check() {
    reset(); const op = operation = new AbortController();
    paint("checking", "녹음 및 전사 연결을 확인하고 있어요.");
    const bound = bounded(op.signal, RECORDING_LIMITS.statusMs);
    try {
      const response = await send(path + "/status", { credentials: "same-origin", cache: "no-store", signal: bound.signal });
      if (!response.ok) throw Error();
      const capability = await response.json();
      if (op.signal.aborted) return;
      if (capability?.available !== true || typeof capability.tenantId !== "string" || !capability.tenantId.trim()) throw Error();
      tenant = capability.tenantId;
      paint("select", idle);
    } catch { if (!op.signal.aborted) paint("unavailable", bound.timedOut() ? noAnswer : noConnection); }
    finally { bound.done(); }
  }
  file.addEventListener("change", () => {
    if (!tenant || blocked || disposed) return;
    const warning = phase === "transcribing" || phase === "pending" ? possibleCost + " " : "";
    discard(); selected = file.files?.[0];
    if (selected && (selected.size < 44 || selected.size > 8 * 1024 * 1024)) {
      selected = undefined; file.value = "";
      paint("select", warning + "8MiB 이하의 PCM16 WAV 파일을 선택해 주세요."); return;
    }
    paint("select", warning + (selected ? "동의하면 이 녹음 파일을 학생 계정에 저장합니다." : idle));
  });
  function failed(response: Response) {
    if (phase === "transcribing") {
      if (response.status === 503) { wait(); return; } // transient: the saved recording stays, a recheck can work
      // The saved recording stays; transcribing again after sign-in sends the same one.
      if (isSessionExpired(response)) { paint("committed", possibleCost); expired.replaceChildren(expiredBlock(doc)); return; }
      if (response.status === 403) { reset(); paint("unavailable", noConnection + " " + possibleCost); return; }
      reset(response.status === 422 ? "이 길이의 녹음은 전사를 지원하지 않아 비용이 없습니다."
        : response.status === 409 ? changed : unknownResult); return;
    }
    // The chosen file stays; uploading again after sign-in sends the same file (uploads are content-addressed).
    if (isSessionExpired(response)) { paint("select", ""); expired.replaceChildren(expiredBlock(doc)); return; }
    if (response.status === 403) {
      reset(); paint("unavailable", noConnection); return;
    }
    if (response.status === 503) { paint("select", uploadRetry); return; } // the chosen file stays; uploads are content-addressed
    paint("select", response.status === 415 || response.status === 413
      ? "120초·8MiB 이하의 PCM16 WAV 파일을 선택해 주세요." : "녹음 파일을 저장하지 못했어요.");
  }
  async function submit() {
    if (!selected || !tenant || phase !== "select") return;
    const op = operation = new AbortController();
    paint("uploading", "녹음 파일을 저장하고 있어요.");
    const bound = bounded(op.signal, RECORDING_LIMITS.uploadMs);
    try {
      const response = await send(path, { method: "POST", credentials: "same-origin", cache: "no-store",
        headers: { "content-type": "audio/wav", "x-recording-expected-tenant": tenant }, body: selected, signal: bound.signal });
      if (op.signal.aborted) return;
      if (!response.ok) { failed(response); return; }
      const body = await response.json();
      if (op.signal.aborted) return;
      if (!sameTenantRef(body?.recording, tenant) || !Number.isFinite(body.totalSeconds) ||
        body.totalSeconds <= 0 || body.totalSeconds > 120) throw Error();
      saved = { recording: body.recording, totalSeconds: body.totalSeconds };
      attribution.show(body.recording);
      paint("committed", "녹음 파일을 저장했습니다. 전사를 시작하면 연결된 음성 서비스 비용이 발생할 수 있어요.");
    } catch { if (!op.signal.aborted) paint("select", bound.timedOut() ? uploadNoAnswer : "녹음 파일 저장을 확인하지 못했어요."); }
    finally { bound.done(); }
  }
  /** A transcription that has not answered is named as pending, never as done; the saved recording stays. */
  function wait() {
    if (rechecks >= RECORDING_LIMITS.rechecks) { reset(unknownResult); return; }
    paint("pending", pending);
    transcribe.focus?.();
  }
  async function convert() {
    if (!saved || (phase !== "committed" && phase !== "pending")) return;
    if (phase === "pending") rechecks++;
    const input = saved, op = operation = new AbortController();
    paint("transcribing", "전사 처리 중입니다.");
    const bound = bounded(op.signal, RECORDING_LIMITS.transcribeMs);
    try {
      const response = await send(path + "/transcribe", { method: "POST", credentials: "same-origin", cache: "no-store",
        headers: { "content-type": "application/json" }, body: JSON.stringify(input), signal: bound.signal })
        .finally(() => paidActionFinished(doc)); // U81: transcription is paid (lecture-stt); today's usage is read again
      if (op.signal.aborted) return;
      if (!response.ok) { failed(response); return; }
      const result = await response.json();
      if (op.signal.aborted) return;
      const texts = transcriptTexts(result, input);
      transcript.textContent = texts.join("\n");
      paint("done", "전사가 완료됐습니다.");
    } catch (error) {
      if (op.signal.aborted) return;
      // No answer, or the connection dropped: the recording is saved and finished windows are stored, so recheck.
      if (bound.timedOut() || error instanceof TypeError) wait(); else reset(unknownResult);
    } finally { bound.done(); }
  }
  const hide = () => reset();
  // U84: switching tabs or apps (and, on Android, the file picker) only hides the document. A paid transcription in
  // flight keeps running and keeps its saved recording, so on return the panel shows what it knows: the result, 전사 처리
  // 중, or the pending state with 전사 다시 확인 and its possible cost. Nothing is discarded or re-sent here; leaving the
  // page (pagehide, another route, the account panel hidden) still ends the run (U68).
  const visibility = () => { if (!doc.hidden && phase === "pending") transcribe.focus?.(); };
  const account = root.closest?.<HTMLElement>("#lms-account");
  const observer = account ? new MutationObserver(() => { if (account.hidden) { hide(); live?.close(); } }) : undefined;
  if (account) observer?.observe(account, { attributes: true, attributeFilter: ["hidden"] });
  doc.addEventListener?.("visibilitychange", visibility);
  const leave = () => { hide(); live?.close(); };
  doc.defaultView?.addEventListener("pagehide", leave);
  doc.defaultView?.addEventListener("hashchange", leave);
  reset();
  return {
    invalidate() { blocked = true; reset(); live?.block(true); },
    changed() { blocked = false; reset(); live?.block(false); },
    verified() { if (blocked) { blocked = false; reset(); live?.block(false); } },
    dispose() {
      disposed = true; observer?.disconnect(); reset(); live?.dispose();
      doc.removeEventListener?.("visibilitychange", visibility);
      doc.defaultView?.removeEventListener("pagehide", leave);
      doc.defaultView?.removeEventListener("hashchange", leave);
      root.replaceChildren();
    },
  };
}
