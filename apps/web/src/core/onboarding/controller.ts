// DP03.3 U3: the first-run stage's controller (docs/design/ui/v3/ONBOARDING.md §6–§7, §10 건너뛰기·재개). DOM-free: it
// decides with shouldOnboard, writes the record with reduceOnboarding, and drives a StageHost (core/onboarding/stage.ts)
// plus a few page effects that context.ts boot() provides (html[data-lms-onb], the today lock, the gate sheet).
//
// - Decide before the option mounts (start), draw after (mounted): every option's morning drop reads html[data-lms-onb]
//   synchronously at mount, and the option mounts on today when the stage will cover it.
// - Write first, then move: each command writes the target step before the stage animates toward it, so a reload in the
//   middle of a transition lands on the result, drawn statically.
// - Live: while the phase is still checking, wait (html[data-lms-onb]="wait") until LIVE_WAIT_MS after boot(); a late
//   connection answer closes a stage that opened on the deadline (returning).
// - While the stage is up the route stays on today; another view (back, a typed hash) closes it as 건너뛰기 and is
//   respected. Another tab completing closes it statically. actions.onboarding.replay reopens it from 00.
// - The gate step: until U5 draws the gate inside the stage, the stage closes and the standalone gate sheet
//   (ctx.ui.openConnect, core/onboarding/gate-sheet.ts) stands in; its close lands (나중에, or the submit made here).
import { reduceOnboarding, shouldOnboard, type OnboardingDecision, type OnboardingEvent } from "./flow.js";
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
  /** "exit": the student left (a short fade); "static": a route change, another tab, a returning student, the gate. */
  close(how: "static" | "exit"): void;
  /** The resume toast ('지난번 보던 곳부터 이어서 보여 줘요 [처음부터]'); any step change takes it away. */
  toast(on: boolean): void;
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
  /** U3 stand-in for the stage's own gate (U5): opens the standalone gate sheet; `closed` runs once when it closes. */
  openGate(closed: () => void): void;
}

/** The stage's buttons and keys: advance ([예시로 먼저 보기], [다음] …), connect-now ([바로 학교 계정 연결]),
 *  skip ([건너뛰기], Esc in 00–03), restart (the resume toast's [처음부터]), and the example's own choices (U4), which
 *  write the record and never move the step: pick-* (02's candidate chips), unpick ([다시 고르기]), board ([보드에],
 *  [휴강 카드 보드에 올려 보기]), unboard (the toast's [되돌리기]). None of them reaches ctx.actions. */
export type StageCommand = "advance" | "connect-now" | "skip" | "restart" | "pick-this-week" | "pick-next-week" | "unpick" | "board" | "unboard";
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
  /** The connection section's form was submitted while the gate is this flow's. */
  submitted(): void;
  /** idle: nothing up; wait: live waiting for the first answer; stage: the stage is up; gate: the gate sheet stands in. */
  readonly state: "idle" | "wait" | "stage" | "gate";
}

const NEXT: Partial<Record<OnboardingStep, "body" | "video" | "board" | "gate">> = { arrive: "body", body: "video", video: "board", board: "gate" };

export function createOnboardingFlow(d: FlowDeps): OnboardingFlow {
  let state: OnboardingFlow["state"] = "idle", mounted = false;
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
      // U5 draws the landing statically here; until then the record only completes.
      case "land": state = "idle"; d.attr(null); dispatch({ type: "land" }); return;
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
    if (step === "gate") { toGate(); return; }
    d.stage.show(step, { resume: p.resume, from: null });
    d.stage.toast(p.resume && step !== "arrive");
  }

  function finish(how: "static" | "exit"): void {
    state = "idle";
    d.stage.close(how);
    d.attr(null);
  }

  /** U3: the standalone sheet stands in for the stage gate (U5 replaces this with the gate drawn in the stage). */
  function toGate(): void {
    if (d.stage.open) d.stage.close("static");
    d.attr(null);
    state = "gate";
    d.openGate(() => {
      if (state !== "gate") return;
      state = "idle";
      const r = record();
      if (r && !r.completed) dispatch(r.exit === "connect" ? { type: "land" } : { type: "later" });
    });
  }

  function move(e: OnboardingEvent): void {
    const from = record()?.step ?? null, r = dispatch(e);
    if (!r || r.step === from) return;
    if (r.step === "done") { finish("exit"); return; }
    if (r.step === "gate") { toGate(); return; }
    d.stage.show(r.step, { resume: false, from });
    d.stage.toast(false);
  }

  return {
    start() { settle(decide()); },
    mounted() { mounted = true; if (pending) draw(); },
    command(c) {
      if (state !== "stage") return;
      const step = record()?.step;
      const choice = CHOICE[c];
      // An example choice: the reducer keeps it to its own step (pick in 02, board in 03); the stage redraws from the record.
      if (choice) { dispatch(choice); return; }
      if (c === "advance") { const to = step ? NEXT[step] : undefined; if (to) move({ type: "advance", to }); }
      else if (c === "connect-now") move({ type: "connect-now" });
      else if (c === "skip") move({ type: "skip" });
      else if (c === "restart") move({ type: "replay" });
    },
    route(view) {
      if (state === "wait") { stopWaiting(); state = "idle"; d.attr(null); return; }
      if (state !== "stage" || view === "today") return;
      dispatch({ type: "skip" });
      finish("static");
    },
    changed(change) {
      if (!change.scopes.includes("onboarding")) return;
      const r = record();
      if (change.source === "sync") { if (state === "stage" && r?.completed) finish("static"); return; }
      if (change.source !== "action" || state === "stage" || state === "gate" || r?.step !== "arrive") return;
      // actions.onboarding.replay: the record is already at 00 (the action wrote it).
      stopWaiting();
      state = "stage"; d.attr("stage"); d.lockToday();
      d.stage.show("arrive", { resume: false, from: null });
      d.stage.toast(false);
    },
    live() {
      if (state === "wait") { settle(decide()); return; }
      // A stage opened on the deadline before any answer: a connected student arriving late never sees it.
      if (state === "stage" && decide().kind === "returning") { dispatch({ type: "returning" }); finish("static"); }
    },
    submitted() {
      const r = record();
      if (state === "gate" && r?.step === "gate" && !r.completed) dispatch({ type: "submitted" });
    },
    get state() { return state; },
  };
}
