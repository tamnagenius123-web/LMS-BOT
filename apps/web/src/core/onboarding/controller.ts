// DP03.3 U3: the first-run stage's controller (docs/design/ui/v3/ONBOARDING.md §6–§7, §10 건너뛰기·재개). DOM-free: it
// decides with shouldOnboard, writes the record with reduceOnboarding, and drives a StageHost (core/onboarding/stage.ts)
// plus a few page effects that context.ts boot() provides (html[data-lms-onb], the today lock).
//
// - Decide before the option mounts (start), draw after (mounted): every option's morning drop reads html[data-lms-onb]
//   synchronously at mount, and the option mounts on today when the stage will cover it.
// - Write first, then move: each command writes the target step before the stage animates toward it, so a reload in the
//   middle of a transition lands on the result, drawn statically.
// - Live: while the phase is still checking, wait (html[data-lms-onb]="wait") until LIVE_WAIT_MS after boot(); a late
//   connection answer closes a stage that opened on the deadline (returning).
// - While the stage is up the route stays on today; another view (back, a typed hash) closes it as 건너뛰기 and is
//   respected. Another tab completing closes it statically. actions.onboarding.replay reopens it from 00.
// - U5: the gate is the stage's own step (04, core/onboarding/gate.ts). Every exit from the stage's steps — 건너뛰기 / Esc
//   in 00–03, 나중에 연결 or Esc at the gate, the gate's landing (오늘로 가기, 예시 워크스페이스로 계속, landing A by
//   itself) — writes done first and then lands (05, core/onboarding/landing.ts): html[data-lms-onb] goes when the landing
//   reveals today. A submit made in the gate is recorded as exit "connect", never its outcome. The landing's dock offers
//   the tour, so landing spends the offer (tour "done"); actions.onboarding.tour (settings' '이 화면 둘러보기') asks
//   again: the flow opens the tour on today and spends the request at once, so a reload never leaves it stuck.
// - Repair round 1: another tab moving the record (sync) re-shows this stage at the record's step, statically, so the
//   buttons this tab shows always match the record (R13); a run that ends while the student has a connection records
//   'returning', never 'later' (R16); a stage at its gate is not closed as 'returning' when the gate's re-read finds a
//   connection — the gate shows it, and lands A by itself when the timetable is there (R15).
import { hasConnection, reduceOnboarding, shouldOnboard, type OnboardingDecision, type OnboardingEvent } from "./flow.js";
import type { Change, DataSource, LivePhase, OnboardingRecord, OnboardingStep, ViewId } from "../types.js";

/** The steps the stage draws (done is the landing, after the stage). */
export type StageStep = Exclude<OnboardingStep, "done">;
/** html[data-lms-onb]: "stage" while the stage is up, "wait" while live still waits for the first answer. */
export type OnbAttr = "wait" | "stage" | null;

/** What the controller drives; core/onboarding/stage.ts draws it. */
export interface StageHost {
  /** Draws `step`, opening the stage if it is closed. `resume`: the step's end state, static (no build-up replays).
   *  `from`: the step the stage is moving from (null when it opens). */
  show(step: StageStep, how: { resume: boolean; from: OnboardingStep | null }): void;
  /** Closes at once, with no landing: a route change, another tab completing, a returning student. */
  close(): void;
  /** The resume toast ('지난번 보던 곳부터 이어서 보여 줘요 [처음부터]'); any step change takes it away. */
  toast(on: boolean): void;
  /** The record is done: land on the option's today (examples leave first, the stage's cells move into the option's
   *  regions, the mascot flies to the option's), then the landing's dock. `still`: draw the end state (a reload after a
   *  submit made here, reduced motion). `reveal` runs once, when today is uncovered (html[data-lms-onb] goes). */
  land(how: { still: boolean }, reveal: () => void): void;
  /** actions.onboarding.tour on a finished record: the landing's tour, on today. */
  tour(): void;
  readonly open: boolean;
}

export interface FlowDeps {
  mode: DataSource;
  /** location.search of this load. */
  search: string;
  record(): OnboardingRecord | null;
  /** Commits the record (scope "onboarding", source "effect"): persisted, never reacted to here. */
  write(next: OnboardingRecord): void;
  /** Live: livePhase(source.snapshot()); preview: null. */
  phase(): LivePhase | null;
  /** ms since boot(). */
  waited(): number;
  /** Date.now() for the record's updatedAt. */
  now(): number;
  /** A timer; the returned function cancels it. */
  later(ms: number, run: () => void): () => void;
  attr(value: OnbAttr): void;
  /** Puts the route on today (replaceState, no hashchange) unless it is already there. */
  lockToday(): void;
  stage: StageHost;
}

/** The stage's buttons and keys: advance ([예시로 먼저 보기], [다음] …, 03's [내 수업으로 채우기 →]), connect-now ([바로
 *  학교 계정 연결]), skip ([건너뛰기], Esc in 00–03; at the gate it is 나중에 연결), restart (the resume toast's
 *  [처음부터]), the example's own choices (U4), which write the record and never move the step: pick-* (02's candidate
 *  chips), unpick ([다시 고르기]), board ([보드에], [휴강 카드 보드에 올려 보기]), unboard (the toast's [되돌리기]); and
 *  U5's: later (the gate dock's [나중에 연결]) and land (the gate's landing: [오늘로 가기], [예시 워크스페이스로 계속],
 *  landing A by itself). None of them reaches ctx.actions. */
export type StageCommand = "advance" | "connect-now" | "skip" | "restart" | "pick-this-week" | "pick-next-week" | "unpick" | "board" | "unboard"
  | "later" | "land";
const CHOICE: Partial<Record<StageCommand, OnboardingEvent>> = {
  "pick-this-week": { type: "pick", pick: "this-week" }, "pick-next-week": { type: "pick", pick: "next-week" }, unpick: { type: "pick", pick: null },
  board: { type: "board", boarded: true }, unboard: { type: "board", boarded: false },
};
/** Whether `c` is one of the example's own choices (it writes the record and never moves the step). */
export function isChoice(c: StageCommand): boolean { return c in CHOICE; }

export interface OnboardingFlow {
  /** boot(), before createSwitcher: decide, set html[data-lms-onb], lock the route. */
  start(): void;
  /** boot(), after the option mounted: draw what start() decided. */
  mounted(): void;
  command(c: StageCommand): void;
  /** The hash moved to `view` (hashchange). */
  route(view: ViewId): void;
  /** Every committed change (context.ts notify). */
  changed(change: Change): void;
  /** Every live snapshot. */
  live(): void;
  /** The connection section's form was submitted (a document submit capture on #live-connection). Only the stage's own
   *  gate records it. */
  submitted(): void;
  /** idle: nothing up (or the landing's dock, which the flow no longer drives); wait: live waiting for the first answer;
   *  stage: the stage is up (00–04). */
  readonly state: "idle" | "wait" | "stage";
}

const NEXT: Partial<Record<OnboardingStep, "body" | "video" | "board" | "gate">> = { arrive: "body", body: "video", video: "board", board: "gate" };

export function createOnboardingFlow(d: FlowDeps): OnboardingFlow {
  let state: OnboardingFlow["state"] = "idle", mounted = false, landPending = false;
  /** What the stage shows now (the step and the example's choices), to tell another tab's write from this tab's own. */
  let shown: { step: StageStep; example: string } | null = null;
  const showing = (step: StageStep) => { shown = { step, example: JSON.stringify(record()?.example ?? null) }; };
  const connected = () => d.mode === "live" && hasConnection(d.phase());
  let pending: Extract<OnboardingDecision, { kind: "show" }> | null = null, cancelWait: (() => void) | null = null;

  const record = () => d.record();
  /** Writes only when the event changes the record (the reducer returns the very same object otherwise). */
  function dispatch(e: OnboardingEvent): OnboardingRecord | null {
    const prev = record(), next = reduceOnboarding(prev, e, d.now());
    if (next && next !== prev) d.write(next);
    return next;
  }
  const decide = () => shouldOnboard({ mode: d.mode, record: record(), search: d.search, phase: d.mode === "live" ? d.phase() : null, waited: d.waited() });
  function stopWaiting() { cancelWait?.(); cancelWait = null; }

  function settle(decision: OnboardingDecision): void {
    stopWaiting();
    switch (decision.kind) {
      case "wait":
        state = "wait"; d.attr("wait");
        cancelWait = d.later(decision.ms, () => { cancelWait = null; if (state === "wait") settle(decide()); });
        return;
      case "show":
        state = "stage"; d.attr("stage"); d.lockToday();
        pending = decision;
        if (mounted) draw();
        return;
      case "returning": state = "idle"; d.attr(null); dispatch({ type: "returning" }); return;
      // A submit made here and now connected: the record completes and the landing is drawn still once the option mounted.
      case "land":
        state = "idle"; d.attr(null); dispatch({ type: "land" });
        landPending = true;
        if (mounted) drawLand();
        return;
      case "none": state = "idle"; d.attr(null); return;
    }
  }

  /** Opens the decided step: a resume keeps the stored record; a fresh start or ?onboarding=1 plays from 00. */
  function draw(): void {
    const p = pending;
    pending = null;
    if (!p) return;
    const r = dispatch(p.resume ? { type: "open" } : record() ? { type: "replay" } : { type: "open" });
    const step = p.resume ? p.step : "arrive";
    if (!r) return;
    showing(step);
    d.stage.show(step, { resume: p.resume, from: null });
    d.stage.toast(p.resume && step !== "arrive");
  }

  /** No landing: a route change, another tab, a returning student. */
  function finish(): void {
    state = "idle"; shown = null;
    d.stage.close();
    d.attr(null);
  }

  /** The record is done: the stage lands; html[data-lms-onb] goes when the landing reveals today. The landing's dock
   *  offers the tour, so the offer is spent first (write first, then move). */
  function land(still: boolean): void {
    state = "idle"; shown = null;
    dispatch({ type: "tour", state: "done" });
    d.stage.land({ still }, () => d.attr(null));
  }
  function drawLand(): void { landPending = false; land(true); }

  function move(e: OnboardingEvent): void {
    const from = record()?.step ?? null, r = dispatch(e);
    if (!r || r.step === from) return;
    if (r.step === "done") { land(false); return; }
    showing(r.step);
    d.stage.show(r.step, { resume: false, from });
    d.stage.toast(false);
  }

  return {
    start() { settle(decide()); },
    mounted() { mounted = true; if (pending) draw(); else if (landPending) drawLand(); },
    command(c) {
      if (state !== "stage") return;
      const step = record()?.step;
      const choice = CHOICE[c];
      // An example choice: the reducer keeps it to its own step (pick in 02, board in 03); the stage redraws from the record.
      if (choice) { dispatch(choice); if (shown) showing(shown.step); return; }
      if (c === "advance") { const to = step ? NEXT[step] : undefined; if (to) move({ type: "advance", to }); }
      else if (c === "connect-now") move({ type: "connect-now" });
      else if (c === "skip") move({ type: "skip", connected: connected() });
      else if (c === "restart") move({ type: "replay" });
      // The gate's two exits; the reducer keeps both to the gate step.
      else if (c === "later") move({ type: "later", connected: connected() });
      else if (c === "land") move({ type: "land", connected: connected() });
    },
    route(view) {
      if (state === "wait") { stopWaiting(); state = "idle"; d.attr(null); return; }
      if (state !== "stage" || view === "today") return;
      dispatch({ type: "skip", connected: connected() });
      finish();
    },
    changed(change) {
      if (!change.scopes.includes("onboarding")) return;
      const r = record();
      if (change.source === "sync") {
        if (state !== "stage") return;
        if (r?.completed) { finish(); return; }
        // Another tab moved the record (a step, or the example's choices): draw it here too, statically, so this tab's
        // buttons act on what it shows. Nothing is written.
        if (r && r.step !== "done" && (r.step !== shown?.step || JSON.stringify(r.example) !== shown.example)) {
          showing(r.step);
          d.stage.show(r.step, { resume: true, from: null });
          d.stage.toast(false);
        }
        return;
      }
      if (change.source !== "action" || state === "stage") return;
      if (r?.step === "arrive") {
        // actions.onboarding.replay: the record is already at 00 (the action wrote it).
        stopWaiting();
        state = "stage"; d.attr("stage"); d.lockToday();
        showing("arrive");
        d.stage.show("arrive", { resume: false, from: null });
        d.stage.toast(false);
      } else if (r?.step === "done" && r.completed && r.tour === "pending" && state === "idle") {
        // actions.onboarding.tour: the tour, on today; the request is spent at once.
        d.lockToday();
        d.stage.tour();
        dispatch({ type: "tour", state: "done" });
      }
    },
    live() {
      if (state === "wait") { settle(decide()); return; }
      // A stage opened on the deadline before any answer: a connected student arriving late never sees it. At the gate
      // the gate itself shows the connection it found (its re-read when 04 opens), so the stage stays.
      if (state === "stage" && record()?.step !== "gate" && decide().kind === "returning") { dispatch({ type: "returning" }); finish(); }
    },
    submitted() {
      const r = record();
      if (state === "stage" && r?.step === "gate" && !r.completed) dispatch({ type: "submitted" });
    },
    get state() { return state; },
  };
}
