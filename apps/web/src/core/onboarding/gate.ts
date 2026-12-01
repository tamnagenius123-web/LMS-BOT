// DP03.3 U5: 04, the connection gate inside the first-run stage (docs/design/ui/v3/ONBOARDING.md §9, §10 '04 게이트').
// The stage's '필요해요' cell opens under the summary band (stage-beats.ts) and holds:
// - the words: gateView(livePhase(snapshot), …) and nothing else (flow.ts) — the preview: previewGateView, with the
//   preview's own not-connected notice in the form's place, never '연결됨';
// - the real #live-connection section, borrowed by a DOM move through context.ts connectSlot (never re-mounted) and given
//   back when the gate closes; its form opens by itself where the view asks (signed-out, a refused attempt, reauth) —
//   handle.openForm() focuses the id field, which the cell's trust line describes while it holds the section
//   (describeIdField, repair r6). Nothing here reads, keeps or redraws what the student types.
// - the gate's body button: [첫 읽기 시작] calls handle.collect() on the student's click only (never by itself), or
//   [다시 연결하기] reopens the form. The dock (stage.ts) holds the gate's one other button: 나중에 연결, or the landing
//   (오늘로 가기 · 예시 워크스페이스로 계속); stageGateButtons says which goes where.
// After a submit the cell follows the live phase and this page's own answer (ConnectionHandle.submission) through the
// same gateView; a step cell changes only when a real answer arrives. The flow records only that a submit happened
// (context.ts submit capture → flow.submitted), never its outcome. What the cell remembers between paints (the first
// read, the answer spent) is the standalone sheet's own GateMemory (gate-sheet.ts createGateMemory, repair r2), so the
// section's own 수집 시작 is the first read here too (truth-4 / ux-1) and a verified answer never outlives the server's
// own later answer (code-1). Since repair r4 that memory is the page's one (context.ts makes it and hands it to both
// gates), so a first read the stage sent is known to the sheet opened after it, and the other way round.
import { animate, SPRING } from "../motion.js";
import type { GateView } from "./flow.js";
import { describeIdField, shouldOpenForm, TRUST_LINE_ID, type GateMemory } from "./gate-sheet.js";
import type { DockWords } from "./stage-beats.js";
import type { StageMotion } from "./stage.js";
import type { DataSource, LiveSource } from "../types.js";

// ---------- DOM-free ----------
export const GATE_WORDS = {
  /** The cell's tag, the needs band's own word. */
  tag: "필요해요",
  dock: {
    title: "학교 계정 연결",
    live: "예시는 여기까지예요. 연결하면 예시를 모두 치우고 내 수업만 보여 줘요.",
    preview: "예시는 여기까지예요. 실제 학생 계정은 일반 주소에서 연결해요.",
  },
  why: "자세히",
} as const;
/** Every visible string the stage gate adds beyond gateView's (the marker check). */
export function gateStrings(): string[] {
  return [GATE_WORDS.tag, GATE_WORDS.dock.title, GATE_WORDS.dock.live, GATE_WORDS.dock.preview, GATE_WORDS.why];
}

export interface StageGateButtons {
  /** Next to the form and the steps: [첫 읽기 시작] (the only caller of handle.collect) or [다시 연결하기]. */
  body: { action: "first-read" | "open-form"; label: string } | null;
  /** The dock's one button. quiet: the form or the body's button is the main action, so the way out stays quiet. */
  dock: { command: "later" | "land"; label: string; quiet: boolean } | null;
}
const TO_TODAY = "오늘로 가기";
/** Where the gate's buttons go in the stage: the landing is always the dock's (the stage lands from there), the rest
 *  stays in the gate body; the dock holds exactly one, so 나중에 연결 can never appear twice. */
export function stageGateButtons(v: GateView): StageGateButtons {
  const p = v.primary;
  const body = p && p.action !== "land" ? { action: p.action, label: p.label } : null;
  if (p?.action === "land") return { body, dock: { command: "land", label: p.label, quiet: false } };
  if (v.exit) return { body, dock: { command: v.exit.action === "later" ? "later" : "land", label: v.exit.label, quiet: true } };
  // Landing A starts by itself; the button only hurries it.
  if (v.canLand === "auto") return { body, dock: { command: "land", label: TO_TODAY, quiet: false } };
  return { body, dock: null };
}
/** The dock at 04: the step is 연결 (the progress chip says so), the status word and pose are the gate's own. On the way
 *  in (no attempt answered yet: ① is still todo) the dock frames the step ('학교 계정 연결 · 예시는 여기까지예요'); once an
 *  answer drives the gate it says what the gate says — its title and first line — while the gate's title is off screen
 *  (390, scrolled to the form), so the dock never keeps the entry words beside a refused or unverified answer (repair
 *  R10); while that title is on screen (`titleSeen`) it names the step and says no more, never the same words twice
 *  (repair r5 M2). */
export function gateDockWords(v: GateView, mode: DataSource, titleSeen = false): DockWords {
  const b = stageGateButtons(v).dock;
  const entry = mode === "preview" || v.steps[0]?.state === "todo", echo = !entry && !titleSeen;
  const first = v.lines.find(l => !l.aux && !l.trust)?.text ?? "";
  return { pose: v.pose, word: v.word,
    title: echo ? v.title : GATE_WORDS.dock.title,
    desc: mode === "preview" ? GATE_WORDS.dock.preview : entry ? GATE_WORDS.dock.live : echo ? first : "",
    primary: b?.label ?? "", command: b?.command ?? "later", quiet: b?.quiet ?? true };
}

// ---------- the cell ----------
export interface StageGateDeps {
  doc: Document;
  /** Live: the source (snapshot, the connection handle). Null in the preview. */
  live: LiveSource | null;
  /** The page's one gate memory (context.ts, shared with the standalone sheet): the view comes from it. */
  memory: GateMemory;
  motion: StageMotion;
  /** context.ts connectSlot: borrows the live section into the slot; the returned function gives it back. */
  slot(el: HTMLElement): () => void;
  /** The preview's not-connected notice for the form's place (context.ts previewNotice). */
  previewNotice(): HTMLElement;
  announce(message: string): void;
  /** Every new view: the dock follows its word, pose and button; canLand "auto" lands. */
  changed(v: GateView, prev: GateView | null): void;
}
export interface StageGate {
  /** section.lms-onb-needs: the stage's '필요해요' cell. */
  readonly el: HTMLElement;
  readonly heading: HTMLElement;
  /** Borrows the section and paints, once the cell is in the stage (it may still be hidden). `still`: no entrance. */
  start(how: { still: boolean }): void;
  /** The cell shows: opens the form when the view asks (the id field takes focus) and says where focus went. */
  enter(): "form" | "heading";
  /** The last view painted (null before start). */
  readonly view: GateView | null;
  /** Gives the section back and stops following the live source. */
  close(): void;
}

const NARROW = "(max-width: 640px)";
const DOT: Record<GateView["steps"][number]["state"], string> = { done: "✓", fail: "!", todo: "", run: "", later: "", unknown: "?" };

export function createStageGate(d: StageGateDeps): StageGate {
  const { doc, live, motion, memory } = d;
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, css: string, text = ""): HTMLElementTagNameMap[K] => {
    const e = doc.createElement(tag); e.className = css; if (text) e.textContent = text; return e;
  };
  // The cell: tag + chip, the gate's h2, its lines (the server's own words behind 자세히), ① → ② → ③, the body button
  // (next to the steps it moves on: it never sits below the form), then the section.
  const el = make("section", "lms-onb-needs lms-onb-gate");
  el.setAttribute("aria-labelledby", "lms-onb-gate-title");
  const head = make("p", "lms-onb-needs__head");
  const chip = make("span", "lms-gate__chip");
  head.append(make("span", "lms-onb-needs__tag", GATE_WORDS.tag), chip);
  const title = make("h2", "lms-gate__title lms-onb-gate__title");
  title.id = "lms-onb-gate-title"; title.tabIndex = -1;
  const lines = make("div", "lms-gate__lines");
  const why = make("details", "lms-gate__why"), whyBody = make("div", "lms-gate__why-body");
  why.append(make("summary", "", GATE_WORDS.why), whyBody);
  const steps = make("ol", "lms-gate__steps");
  const slot = make("div", "lms-gate__slot");
  const acts = make("div", "lms-gate__acts lms-onb-gate__acts");
  acts.addEventListener("click", e => {
    const b = (e.target as Element).closest<HTMLButtonElement>("button[data-action]");
    if (b) run(b.dataset.action as "first-read" | "open-form");
  });
  // The section's own buttons change what runs (its 수집 시작 sets collecting() before any live change): repaint after
  // the click, once the section's own handler has run (as the sheet does).
  slot.addEventListener("click", e => { if ((e.target as Element | null)?.closest?.("button")) schedule(); });
  el.append(head, title, lines, why, steps, acts, slot);

  let shown: GateView | null = null, started = false, scheduled = false, formWanted = false;
  let restore: (() => void) | null = null, undescribe: (() => void) | null = null, unsubscribe: (() => void) | null = null;
  const off: (() => void)[] = [];

  const showsNow = () => el.isConnected && !el.closest("[hidden]");
  /** The gate opening the form itself: the id field takes focus without any scroll (preventScroll, repair r5: the stage
   *  places the gate, its title and trust block first); a field the student taps scrolls to the centre. */
  let opening = false;
  function openForm(): boolean {
    const handle = live?.connection;
    formWanted = false;
    if (!handle) return false;
    opening = true;
    try { handle.openForm({ preventScroll: true }); } finally { opening = false; }
    return el.contains(doc.activeElement);
  }

  function paint(entrance: boolean): void {
    const v = memory.view(), prev = shown;
    shown = v;
    el.dataset.pose = v.pose;
    chip.textContent = v.chip;
    title.textContent = v.title;
    lines.replaceChildren(...v.lines.filter(l => !l.aux).map(l => {
      const line = make("p", l.trust ? "lms-gate__trust" : "", l.text);
      if (l.trust) line.id = TRUST_LINE_ID.stage; // the id field's description while this cell holds it
      return line;
    }));
    // The server's own words (verbatim, may be English) are secondary detail, behind 자세히, never the status.
    const aux = v.lines.filter(l => l.aux);
    why.hidden = !aux.length;
    whyBody.replaceChildren(...aux.map(l => make("p", "", l.text)));
    const before = prev?.steps.map(s => s.state) ?? null;
    steps.replaceChildren(...v.steps.map((s, i) => {
      const li = make("li", "lms-gate__step");
      li.dataset.state = s.state;
      const dot = make("span", "lms-gate__dot", DOT[s.state] || String(i + 1));
      dot.setAttribute("aria-hidden", "true");
      li.append(dot, make("span", "lms-gate__label", s.label));
      if (s.note) li.append(make("span", "lms-gate__note", s.note));
      // A cell changes only on a real answer; when it does, its dot springs once.
      if (before && before[i] !== s.state) motion.play(animate(dot, [{ transform: "scale(.6)" }, { transform: "none" }], { duration: SPRING.snap.duration, easing: SPRING.snap.easing }));
      return li;
    }));
    const had = acts.contains(doc.activeElement) ? (doc.activeElement as HTMLElement).dataset.action ?? null : null;
    const b = stageGateButtons(v).body;
    acts.replaceChildren(...b ? [(() => {
      const btn = make("button", "lms-onb-btn lms-onb-btn--primary lms-onb-gate__btn", b.label);
      btn.type = "button"; btn.dataset.action = b.action;
      return btn;
    })()] : []);
    if (had) (acts.querySelector<HTMLElement>(`[data-action="${had}"]`) ?? title).focus({ preventScroll: true });
    if (entrance) {
      // The gate's lines come in one after another (50 ms apart, at most six), each a short rise.
      const parts = [head, title, ...lines.children, steps, acts, slot].filter(x => x.getClientRects().length || x === slot).slice(0, 6);
      parts.forEach((x, i) => motion.play(animate(x, [{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], { delay: 120 + i * 50, fill: "backwards" })));
    }
    if (prev && prev.title !== v.title) d.announce(v.title);
    // The stage first (its dock, and the gate back in view on a real answer), then the form: it opens when a form view
    // first shows (a refused attempt reopens it); a repaint of the same view never does.
    d.changed(v, prev);
    if (live?.connection && shouldOpenForm(prev, v)) {
      if (showsNow()) openForm(); else formWanted = true;
    }
  }
  function schedule(): void {
    if (scheduled || !started) return;
    scheduled = true;
    // After the section's own synchronous work (it hides its form right after its callbacks), then once per burst.
    queueMicrotask(() => { scheduled = false; if (started) paint(false); });
  }
  function run(action: "first-read" | "open-form"): void {
    const handle = live?.connection ?? null;
    // The student's click, and only that, asks for the first read (one POST; nothing while the section is busy).
    if (action === "first-read") { memory.firstRead(); schedule(); }
    else handle?.openForm();
  }

  return {
    el, heading: title,
    start(how) {
      if (started) return;
      started = true;
      const handle = live?.connection ?? null;
      if (handle) { restore = d.slot(slot); undescribe = describeIdField(handle.section, TRUST_LINE_ID.stage); }
      else if (!live) slot.append(d.previewNotice());
      else console.error("onboarding gate: the connection section is not mounted");
      // code-2: an answer given before 04 opened (the standalone sheet, a step back and forth) is not replayed as current.
      memory.opened();
      // The memory follows every snapshot itself; the cell repaints after it.
      if (live) unsubscribe = live.subscribe(schedule);
      // A focused field rides above the 390 keyboard (and the dock): when it takes focus, and again when the keyboard
      // opens and the visual viewport shrinks under it (repair R9).
      const win = doc.defaultView, narrow = win?.matchMedia(NARROW);
      const onFocus = (e: Event) => {
        const t = e.target;
        if (!opening && narrow?.matches && t instanceof HTMLElement && t.matches("input, textarea, select")) t.scrollIntoView({ block: "center" });
      };
      const onViewport = () => {
        const f = doc.activeElement;
        if (narrow?.matches && f instanceof HTMLElement && el.contains(f) && f.matches("input, textarea, select")) f.scrollIntoView({ block: "center" });
      };
      el.addEventListener("focusin", onFocus);
      off.push(() => el.removeEventListener("focusin", onFocus));
      const vv = win?.visualViewport;
      if (vv) { vv.addEventListener("resize", onViewport); off.push(() => vv.removeEventListener("resize", onViewport)); }
      // 04 opening reads the connection again (repair R15): a connection made in another tab while the stage was at 01–03
      // is never shown as signed-out. The source clears first, so the gate says 확인하고 있어요 until the answers come.
      live?.refresh();
      paint(!how.still);
    },
    enter() {
      if (formWanted && openForm()) return "form";
      return el.contains(doc.activeElement) && doc.activeElement !== title ? "form" : "heading";
    },
    get view() { return shown; },
    close() {
      if (!started) return;
      started = false;
      unsubscribe?.(); unsubscribe = null;
      undescribe?.(); undescribe = null;
      restore?.(); restore = null;
      for (const f of off.splice(0)) f();
    },
  };
}
