// TF02 「이 결과 평가」: one rating per generated study draft. Thumbs up or down, reason chips on thumbs-down,
// an optional purpose and a one-line note, sent once with a request id that a retry reuses (idempotent).
// Pane-local state; the run context is attached by the gateway, never sent from here.
import { loadRatableDrafts, sendRating, type RatableDraft, type RatingPurpose, type RatingReason, type SendResult } from "../../live/feedback.js";
import { esc, I } from "./kit.js";
import { ACCOUNT_CHANGED_EVENT } from "../../live/account-signal.js";
import { bindSignIn, EXPIRED_HTML } from "../../live/session-expired.js";

const REASONS: [RatingReason, string][] = [["inaccurate", "부정확해요"], ["format", "형식이 별로예요"], ["length", "길이가 안 맞아요"], ["other", "기타"]];
const PURPOSES: [RatingPurpose, string][] = [["assignment", "과제 제출용"], ["exam-study", "시험 공부용"], ["presentation", "발표용"]];
const DONE: Partial<Record<SendResult, string>> = { stored: "보냈어요. 고마워요!", duplicate: "이미 보낸 평가예요." };
// "signed-out" (a 401) is the shared expired state (live/session-expired.ts), not a line of its own.
const FAIL: Partial<Record<SendResult, string>> = { refused: "이 결과는 평가할 수 없어요.",
  conflict: "이미 다른 평가를 보냈어요.", invalid: "입력을 확인해 주세요.", unavailable: "지금은 보낼 수 없어요. 다시 눌러 주세요." };

interface Draft { rating: "up" | "down" | null; reasons: Set<RatingReason>; purpose: RatingPurpose | null; text: string;
  requestId: string; status: "idle" | "sending" | "done"; message: string; expired: boolean }
// Pane-local and in memory only; an account change drops every unsent rating (DP04.27).
const states = new Map<string, Draft>();
if (typeof document !== "undefined") document.addEventListener(ACCOUNT_CHANGED_EVENT, () => states.clear());
const fresh = (): Draft => ({ rating: null, reasons: new Set(), purpose: null, text: "", requestId: crypto.randomUUID(), status: "idle", message: "", expired: false });
let drafts: RatableDraft[] = [], loadedAt = 0, loading: Promise<void> | null = null, unreadable = false;
// The box the view mounted last: a re-render while the list is still loading mounts a new box, and the finished read
// paints that one, not the detached box it was started from (else the new box stays empty until the next render).
let current: HTMLElement | null = null;
// A refusal or a conflicting earlier rating is final: sending again cannot succeed, so no 보내기 is offered (DP04.9).
const FINAL: ReadonlySet<SendResult> = new Set(["refused", "conflict"]);

function card(d: RatableDraft, i: number): string {
  const s = states.get(d.runId) ?? fresh(); states.set(d.runId, s);
  const done = s.status === "done", id = `c-rate-${i}`;
  const thumb = (v: "up" | "down", label: string, glyph: string) =>
    `<button type="button" class="c-rate-thumb" data-rate-thumb="${v}" aria-pressed="${s.rating === v}" aria-label="${label}"${done ? " disabled" : ""}>${glyph}</button>`;
  const reasons = s.rating === "down" ? `<fieldset class="c-rate-reasons"><legend>어떤 점이 아쉬웠나요?</legend>${REASONS.map(([v, l]) =>
    `<label class="c-rate-chip"><input type="checkbox" data-rate-reason="${v}"${s.reasons.has(v) ? " checked" : ""}${done ? " disabled" : ""}> ${l}</label>`).join("")}</fieldset>` : "";
  const details = s.rating ? `${reasons}
    <label class="c-rate-field" for="${id}-p">이 결과로 하려던 일<select id="${id}-p" data-rate-purpose${done ? " disabled" : ""}><option value="">선택 안 함</option>${PURPOSES.map(([v, l]) =>
      `<option value="${v}"${s.purpose === v ? " selected" : ""}>${l}</option>`).join("")}</select></label>
    <label class="c-rate-field" for="${id}-t">한 줄 의견 (선택)<input id="${id}-t" data-rate-text maxlength="500" value="${esc(s.text)}"${done ? " disabled" : ""}></label>
    ${done ? "" : `<button type="button" class="btn btn-sm" data-rate-send${s.status === "sending" ? " disabled" : ""}>보내기</button>`}` : "";
  return `<section class="c-rate" data-rate-run="${esc(d.runId)}" aria-label="${esc(d.title)} 결과 평가">
    <div class="c-rate-head"><span class="c-rate-title">이 결과 어땠나요? <b>${esc(d.title)}</b></span>${thumb("up", "도움이 됐어요", I.thumb)}${thumb("down", "아쉬워요", I.thumb)}</div>
    ${details}${s.expired ? EXPIRED_HTML : `<p class="c-rate-msg" role="status" tabindex="-1">${esc(s.message)}</p>`}</section>`;
}

function paint(box: HTMLElement): void {
  // A failed list read names the unknown and offers a reload (a read can be retried); never shown as "nothing to rate".
  box.innerHTML = unreadable ? `<p class="c-rate-msg" role="status">평가 기록을 불러오지 못했어요. 평가할 결과가 있는지 아직 몰라요.</p>`
    + `<button type="button" class="btn btn-sm" data-rate-reload>평가할 결과 다시 불러오기</button>` : drafts.map(card).join("");
}

function load(read: () => Promise<RatableDraft[] | null>): void {
  loading = read().then(list => {
    loading = null; unreadable = list === null;
    if (list) { drafts = list; loadedAt = Date.now(); }
    if (current?.isConnected) paint(current);
  });
}

export function mountRatings(host: HTMLElement, deps: { load: () => Promise<RatableDraft[] | null>; send: typeof sendRating } = { load: loadRatableDrafts, send: sendRating }): void {
  let box = host.querySelector<HTMLElement>(":scope > .c-rates");
  if (!box) {
    box = document.createElement("div"); box.className = "c-rates"; host.append(box);
    bindSignIn(box);
    box.addEventListener("click", e => {
      if ((e.target as Element).closest("[data-rate-reload]")) { if (!loading) { unreadable = false; paint(box!); load(deps.load); } return; }
      void onClick(e, box!, deps.send);
    });
    box.addEventListener("change", e => onChange(e));
    box.addEventListener("input", e => onChange(e));
  }
  current = box; paint(box);
  if (Date.now() - loadedAt < 30_000 || loading) return;
  load(deps.load);
}

function stateOf(e: Event): Draft | null {
  const run = (e.target as Element | null)?.closest<HTMLElement>("[data-rate-run]")?.dataset.rateRun;
  return run ? states.get(run) ?? null : null;
}

function onChange(e: Event): void {
  const s = stateOf(e), t = e.target as HTMLInputElement | HTMLSelectElement;
  if (!s || s.status === "done") return;
  if (t.dataset.rateReason) { const r = t.dataset.rateReason as RatingReason; (t as HTMLInputElement).checked ? s.reasons.add(r) : s.reasons.delete(r); }
  else if ("ratePurpose" in t.dataset) s.purpose = (t.value || null) as RatingPurpose | null;
  else if ("rateText" in t.dataset) s.text = t.value;
}

async function onClick(e: Event, box: HTMLElement, send: typeof sendRating): Promise<void> {
  const t = (e.target as Element).closest<HTMLButtonElement>("button"), s = stateOf(e);
  const run = t?.closest<HTMLElement>("[data-rate-run]")?.dataset.rateRun;
  if (!t || !s || !run || s.status !== "idle") return;
  if (t.dataset.rateThumb) {
    s.rating = t.dataset.rateThumb as "up" | "down";
    if (s.rating === "up") s.reasons.clear();
    paint(box); box.querySelector<HTMLElement>(`[data-rate-run="${CSS.escape(run)}"] [data-rate-thumb="${s.rating}"]`)?.focus();
    return;
  }
  if (!("rateSend" in t.dataset) || !s.rating) return;
  s.status = "sending"; s.message = "보내는 중…"; paint(box);
  const result = await send({ requestId: s.requestId, runId: run, rating: s.rating, reasons: s.rating === "down" ? [...s.reasons] : [],
    freeText: s.text.trim() ? s.text.trim() : null, purposeContext: s.purpose, inputFormat: "none" });
  s.status = DONE[result] || FINAL.has(result) ? "done" : "idle"; s.expired = result === "signed-out";
  s.message = s.expired ? "" : DONE[result] ?? FAIL[result] ?? FAIL.unavailable!;
  if (box.isConnected) { paint(box); box.querySelector<HTMLElement>(`[data-rate-run="${CSS.escape(run)}"] [role="status"]`)?.focus?.(); }
}
