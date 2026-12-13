import { renderStudentDrafts } from "../live/study-view.js";
import { mountNextStudy, nextStudyState } from "../live/next-study.js";
// Wires store → state → view model → AppContext, the shared dialogs and the option host.
// main.ts calls boot() for the preview (?mode=preview, file:) and live/boot.ts calls it for the normal URL (DP03.2);
// options only ever see the AppContext built here and tell the two apart by model.source (html[data-source]).
import { renderDemo } from "../demo.js";
import { studentInboxCss, setStudentInboxFilter } from "../live/inbox.js";
import { registerAppliedCalendar } from "../live/applied-calendar-element.js";
import { registerCourseDates } from "../live/course-date-elements.js";
import { buildProposal, createActions, initialState, liveInitialState, resolveOption, resolveReview, resolveRoute, routeHash, type Effects } from "./actions.js";
import { createDialogs } from "./dialogs.js";
import { buildLiveViewModel, liveDefaultView, livePhase, liveReadback } from "./live-model.js";
import { minuteModel } from "./clock-tick.js";
import { MASCOT_ART } from "./mascot/art.js";
import { analyzeRecords, buildViewModel } from "./model.js";
import { applyMotion, cssTokens, isReduced } from "./motion.js";
import { createOnboardingFlow, type OnboardingFlow } from "./onboarding/controller.js";
import { createGateMemory, createGateSheet, createSectionSlot, type SectionSlot } from "./onboarding/gate-sheet.js";
import { createLanding, type Landing } from "./onboarding/landing.js";
import { createStage, type Stage } from "./onboarding/stage.js";
import {
  accountPrefix, accountTag, adoptUnboundLive, createStore, deleteRecord, importLegacyPassed, LIVE_PREFIX, liveAccount, loadState, migrateLegacy, persist, saveRecord, syncFromStorage, tieredStorage,
  WARN_BLOCKED, type StorageLike,
} from "./store.js";
import { createSwitcher } from "./switcher.js";
import type {
  AppContext, AppState, Change, ConnectionHandle, DemoFixtures, DemoReadback, LiveSource, MaterialAnalysis, OptionUI, ReviewState, Route, Scope, ViewId,
  ViewModel,
} from "./types.js";

/** preview: the synthetic story and its readback. live: the student's real data through a LiveSource; ?state= is
 *  ignored (review pinned), no scripted proposals, user data under lms-bot.v1.live., readback null. */
export type BootInput = { options: OptionUI[]; baseCss: string } & (
  | { mode: "preview"; fixtures: DemoFixtures; readback: DemoReadback | null }
  | { mode: "live"; source: LiveSource; now?: () => Date });

/** What a live snapshot change can touch (options repaint by scope). */
const LIVE_SCOPES: Scope[] = ["run", "inbox", "calendar", "plan", "todos", "study", "notes", "board", "agent"];

/** The page's theme: a ?theme=dark|light override for this load, else the stored choice, with 시스템 following the OS. */
function themeFor(search: string, stored: string | null, systemDark: boolean): "light" | "dark" {
  const q = new URLSearchParams(search).get("theme");
  const t = q === "dark" || q === "light" ? q : stored;
  return t === "dark" || t === "light" ? t : systemDark ? "dark" : "light";
}

/** Applies the stored theme before boot(): live waits for its first connection read before boot() runs, and the page
 *  must not show the other theme meanwhile (DP04.15). boot() applies the same choice again and follows it after. */
export function applyStoredTheme(doc: Document): void {
  const win = doc.defaultView;
  if (!win) return;
  let stored: string | null = null;
  try { stored = createStore(win.localStorage, () => {}).get("theme"); } catch { stored = null; }
  doc.documentElement.dataset.theme = themeFor(win.location.search, stored, win.matchMedia("(prefers-color-scheme: dark)").matches);
}

function need<T extends Element>(sel: string): T {
  const found = document.querySelector<T>(sel);
  if (!found) throw new Error("Missing element " + sel);
  return found;
}

export function boot(input: BootInput): AppContext {
  const { options, baseCss } = input;
  const live = input.mode === "live" ? input.source : null;
  const fixtures = input.mode === "preview" ? input.fixtures : null;
  const readback = input.mode === "preview" ? input.readback : null;
  const now = (input.mode === "live" && input.now) || (() => new Date());
  // The first-run stage's live wait counts from here (live/boot.ts has already waited up to 800 ms).
  const bootAt = performance.now();
  document.documentElement.dataset.source = input.mode;
  const params = new URLSearchParams(location.search);
  const base = document.createElement("style");
  base.id = "lms-core-css"; base.textContent = cssTokens() + baseCss + studentInboxCss;
  document.head.prepend(base);

  // The warning can be closed (it must not sit on an option's top bar for good); the next failure shows it again.
  const warnEl = need<HTMLElement>("#lms-storage-warning"), warnText = need<HTMLElement>("#lms-storage-warning .lms-warning__text");
  const warn = (message: string) => { warnText.textContent = message; warnEl.hidden = false; };
  need<HTMLButtonElement>("#lms-storage-warning .lms-warning__close").addEventListener("click", () => { warnEl.hidden = true; });
  let storage: StorageLike | null = null;
  try { storage = window.localStorage; migrateLegacy(storage); } catch { storage = null; warn(WARN_BLOCKED); }
  let session: StorageLike | null = null;
  try { session = window.sessionStorage; } catch { session = null; }
  // Live keeps the student's own data apart from the preview's; option, theme and motion stay shared.
  const prefsStore = createStore(storage, warn);
  // U111: live data belongs to one verified account (core/store.ts accountTag). Until the connection read says which,
  // nothing kept is read or written: a memory-only store, so a shared computer shows the next student none of it.
  const unbound = () => createStore(tieredStorage(), () => {}, LIVE_PREFIX);
  let store = live ? unbound() : prefsStore;
  // The onboarding record (DP03.3) under the same prefix, falling back to sessionStorage, then this page's memory.
  let onbStore = live ? unbound() : createStore(tieredStorage(storage, session), warn, store.prefix);

  const review: ReviewState = fixtures ? resolveReview(location.search) : "live";
  const fresh = () => fixtures ? initialState(fixtures, {}, review) : liveInitialState();
  let state: AppState = { ...loadState(store, fresh(), warn, prefsStore, onbStore), review };
  state.prefs.option = resolveOption(location.search, prefsStore.get("ui"));
  if (fixtures) {
    for (const req of fixtures.initialProposals) {
      const id = `init-${req.kind}-${req.noteId ?? ""}`;
      if (state.decided.includes(id)) continue;
      const p = buildProposal(state, fixtures, req, state.nextTurn, fixtures.today.time, id);
      if (p) state = { ...state, proposals: [...state.proposals, p], nextTurn: state.nextTurn + 1 };
    }
    // Option d kept its passed-on ghost suggestion per tab; bring that choice into the durable list once.
    const imported = importLegacyPassed(session, state);
    if (imported) { state = imported; persist(store, state, ["agent"], prefsStore); }
  }

  // URL overrides for review and checks (?theme=dark, ?motion=reduced) apply to this load only.
  const motionOverride = params.get("motion") === "reduced";
  const dark = matchMedia("(prefers-color-scheme: dark)");
  const resolvedTheme = () => themeFor(location.search, state.prefs.theme, dark.matches);
  const applyPrefs = () => {
    document.documentElement.dataset.theme = resolvedTheme();
    applyMotion(motionOverride ? "reduced" : state.prefs.motion);
  };
  applyPrefs();
  dark.addEventListener("change", applyPrefs);
  matchMedia("(prefers-reduced-motion: reduce)").addEventListener("change", applyPrefs);

  const analyses = new Map<string, MaterialAnalysis>();
  const build = (): ViewModel => live
    ? buildLiveViewModel({ ...live.snapshot(), now: now(), state, analyses: analyzeRecords(state.materials, analyses), art: MASCOT_ART })
    : buildViewModel({ fixtures: fixtures!, state, analyses: analyzeRecords(state.materials, analyses), readback, art: MASCOT_ART });
  let model = build();
  const listeners = new Set<(m: ViewModel, c: Change) => void>();
  const notify = (change: Change) => { for (const l of [...listeners]) { try { l(model, change); } catch (e) { console.error(e); } } };
  let switcherRef: ReturnType<typeof createSwitcher> | null = null;
  let dialogsRef: ReturnType<typeof createDialogs> | null = null;
  // The first-run stage and its landing (DP03.3), made below once routing and the gate exist.
  let onb: OnboardingFlow | null = null, stage: Stage | null = null, landing: Landing | null = null;

  const commit = (next: AppState, scopes: Scope[], source: "action" | "effect" | "sync" = "action") => {
    const prevOption = state.prefs.option;
    state = next;
    if (source !== "sync") persist(store, state, scopes, prefsStore, onbStore);
    model = build();
    if (scopes.includes("prefs")) {
      applyPrefs();
      if (state.prefs.option !== prevOption) switcherRef?.switchTo(state.prefs.option);
      switcherRef?.refresh();
    }
    if (scopes.includes("review")) switcherRef?.refresh();
    if (scopes.includes("materials")) dialogsRef?.refresh();
    notify({ scopes, source });
    guardAccount();
  };

  const announceEl = need<HTMLElement>("#lms-announce");
  const announce = (message: string) => { announceEl.textContent = ""; requestAnimationFrame(() => (announceEl.textContent = message)); };
  const effects: Effects = {
    openAddMaterial: () => dialogs.openAdd(),
    openMaterial: id => dialogs.openMaterial(id),
    openSource: ref => dialogs.openSource(ref),
    announce, confirm: m => window.confirm(m),
    later: (ms, run) => { setTimeout(run, ms); },
    reducedMotion: isReduced,
    setReviewUrl(r) {
      const url = new URL(location.href);
      if (r === "live") url.searchParams.delete("state"); else url.searchParams.set("state", r);
      history.replaceState(history.state, "", url);
    },
    newId: () => [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, "0")).join(""),
    persistRecord: r => saveRecord(store, r),
    removeRecord: id => deleteRecord(store, id),
    navigate: view => go(view),
  };
  const actions = createActions({ get state() { return state; }, fixtures, commit, clock: () => model.clock.time, studyState: () => model.study.state }, effects);
  const dialogs = createDialogs(document, () => model, () => actions, fetch, pin => {
    const onSettings = (next: Route) => {
      routeListeners.delete(onSettings);
      if (next.view === "settings") queueMicrotask(() => {
        if (route.view === "settings" && !document.hidden)
          document.dispatchEvent(new CustomEvent("student-open-saved-note", { detail: pin }));
      });
    };
    routeListeners.add(onSettings);
    go("settings");
  }, live?.continuity ? epoch => live.continuity!(epoch) : undefined); // U110: 원문 보기 held across a hide
  dialogsRef = dialogs;
  if (live) document.addEventListener("click", event => {
    const target = event.target instanceof Element ? event.target.closest<HTMLButtonElement>("[data-student-inbox-source], [data-student-inbox-next], [data-student-inbox-filter]") : null;
    if (!target || target.disabled) return;
    if (target.dataset.studentInboxFilter === "all" || target.dataset.studentInboxFilter === "video")
      setStudentInboxFilter(document, model, target.dataset.studentInboxFilter);
    else if (target.dataset.studentInboxSource) actions.openSource({ sourceId: target.dataset.studentInboxSource, inboxEvidence: target.dataset.inboxEvidence });
    else void live.loadMoreInbox?.(target.dataset.studentInboxNext === "comparisons" ? "comparisons" : undefined);
  });

  // ---------- routing ----------
  let route: Route = resolveRoute(location.hash);
  const routeListeners = new Set<(r: Route) => void>();
  // One listener's error must not stop the others or the account guard (the same isolation notify() gives).
  const emitRoute = () => { for (const l of [...routeListeners]) { try { l(route); } catch (e) { console.error(e); } } guardAccount(); };
  // Live default for an empty hash: settings while the student is not connected, else today. Decided once, on the
  // first answer; a student who already navigated keeps their view.
  let pendingDefault = live !== null && !location.hash.replace(/^#/, "");
  const applyDefault = (announce: boolean) => {
    if (!pendingDefault || !live) return;
    const view = liveDefaultView(live.snapshot());
    if (!view) return;
    pendingDefault = false;
    if (view === route.view) return;
    history.replaceState(history.state, "", "#" + view);
    route = resolveRoute("#" + view);
    if (announce) emitRoute();
  };
  applyDefault(false);
  addEventListener("hashchange", () => {
    pendingDefault = false;
    route = resolveRoute(location.hash);
    // Another view while the first-run stage is up closes it as 건너뛰기; the route is respected.
    onb?.route(route.view);
    emitRoute();
  });
  /** The first-run stage keeps the route on today (replaceState: no hashchange, so it never reads as a skip). */
  function lockToday() {
    pendingDefault = false;
    if (route.view === "today" && !route.sub) return;
    history.replaceState(history.state, "", routeHash("today"));
    route = resolveRoute(routeHash("today"));
    emitRoute();
  }
  function go(view: ViewId, sub: string | null = null) {
    const hash = routeHash(view, sub);
    pendingDefault = false;
    if (location.hash === hash) { route = resolveRoute(hash); emitRoute(); }
    else location.hash = hash;
  }
  addEventListener("storage", e => {
    const r = syncFromStorage(store, state, e.key, fresh(), warn, prefsStore, onbStore);
    if (r) commit({ ...r.state, review: state.review }, r.scopes, "sync");
  });

  // ---------- account panel portal (ctx.ui.accountSlot) ----------
  const park = need<HTMLElement>("#lms-account-park");
  const accountHost = live ? live.accountHost : need<HTMLElement>("#lms-account");
  accountHost.classList.add("lms-account");
  accountHost.dataset.source = input.mode;
  if (!live) fillPreviewAccount(accountHost);
  let slotToken = 0;
  /** The live connection section while the gate borrows it (connectSlot below). */
  let borrowed: { handle: ConnectionHandle; slot: SectionSlot } | null = null;
  function parkAccount() {
    slotToken++;
    accountHost.hidden = true;
    if (accountHost.parentElement !== park) park.append(accountHost);
  }
  /** A slot that left the document (an option re-rendered or unmounted without parking) must not take the panel along,
   *  nor the connection section the gate borrowed from it. The stage keeps #app inert; the live today's example slot
   *  follows the record and the phase (DP03.3). */
  function guardAccount() { if (!accountHost.isConnected) parkAccount(); borrowed?.slot.guard(); stage?.guard(); landing?.guard(); }
  parkAccount();
  const accountSlot = (el: HTMLElement) => {
    const token = ++slotToken;
    el.append(accountHost);
    accountHost.hidden = false;
    return () => { if (token === slotToken) parkAccount(); };
  };

  // ---------- the connection gate (ctx.ui.openConnect, DP03.3) ----------
  // connectSlot borrows only the live #live-connection section (the form, the app's only password field) out of the
  // account panel into the gate — a DOM move, never a re-mount — and gives it back where it was (accountSlot's token
  // rule: only the latest slot holds it; a slot that left the document gives it back at the next guard). Not on ctx:
  // only core's gate uses it, so the timetable, memory and recording never follow the form.
  function connectSlot(el: HTMLElement): () => void {
    const handle = live?.connection ?? null;
    if (!handle) return () => {};
    if (borrowed?.handle !== handle) borrowed = { handle, slot: createSectionSlot(handle.section) };
    return borrowed.slot.slot(el);
  }
  // One gate memory for the page (repair r4): the sheet and the stage's 04 tell the same first read and the same answer.
  // Made before the source's other listeners (below), so every live change reaches it before anything repaints.
  const gateMemory = createGateMemory(live);
  const gate = createGateSheet({ doc: document, live, memory: gateMemory, slot: connectSlot, previewNotice, go, announce });

  // ---------- the first-run stage (DP03.3; core/onboarding/controller.ts, stage.ts, gate.ts, landing.ts) ----------
  // Decided before the option mounts (html[data-lms-onb] is what every option's morning drop reads at mount), drawn
  // after. The record is committed as an effect (persisted, never reacted to by the flow itself); another tab's
  // completion (sync), actions.onboarding.replay and .tour (action) reach the flow through the same listeners as options.
  // The stage's gate (04) borrows the section through connectSlot like the sheet; the landing (05) uncovers today, and
  // its example slot's buttons are the standalone gate, the paste dialog and the replay. The sheet and the stage are both
  // made before createSwitcher: each adds its window capture keydown guard when made, so it runs before every option's
  // shortcut listener (repair r2, R1-stage-keys-leak).
  landing = createLanding({
    doc: document, mode: input.mode, live, record: () => state.onboarding, announce,
    openConnect: from => gate.open(from), openAdd: () => actions.materials.openAdd(), replay: () => actions.onboarding.replay(),
  });
  stage = createStage({ doc: document, art: MASCOT_ART, mode: input.mode, record: () => state.onboarding, command: c => onb?.command(c), announce,
    live, gateMemory, slot: connectSlot, previewNotice, landing });
  const flow = createOnboardingFlow({
    mode: input.mode, search: location.search,
    record: () => state.onboarding,
    write: next => commit({ ...state, onboarding: next }, ["onboarding"], "effect"),
    phase: () => live ? livePhase(live.snapshot()) : null,
    waited: () => performance.now() - bootAt,
    now: () => Date.now(),
    later: (ms, run) => { const t = setTimeout(run, ms); return () => clearTimeout(t); },
    attr: v => { if (v) document.documentElement.dataset.lmsOnb = v; else delete document.documentElement.dataset.lmsOnb; },
    lockToday, stage,
  });
  onb = flow;
  listeners.add((_m, c) => flow.changed(c));
  // The stage gate's "submitted" fact: the section's own form submitting (seen on the way down; no field is read).
  document.addEventListener("submit", e => { if (e.target instanceof Element && e.target.closest("#live-connection")) flow.submitted(); }, true);

  if (live) {
    // U111: a verified account reads its own kept data; any other definite answer shows none. The tag is computed
    // asynchronously, so a later answer wins over an earlier one still hashing.
    let boundTag: string | null = null, bindSeq = 0;
    const tagStorage = tieredStorage(storage, session);
    const rebind = (tag: string | null) => {
      if (tag === boundTag) return;
      const carried = state.onboarding;
      boundTag = tag;
      if (tag) {
        adoptUnboundLive([storage, session].filter((x): x is StorageLike => x !== null), tag);
        store = createStore(storage, warn, accountPrefix(tag));
        onbStore = createStore(tieredStorage(storage, session), warn, accountPrefix(tag));
      } else { store = unbound(); onbStore = unbound(); }
      const next: AppState = { ...loadState(store, fresh(), warn, prefsStore, onbStore), review: state.review, prefs: state.prefs };
      // the first-run stage a signed-out student walked through to sign in carries into that account's first record
      if (tag && !next.onboarding && carried) { next.onboarding = carried; persist(store, next, ["onboarding"], prefsStore, onbStore); }
      commit(next, ["materials", "board", "notes", "inbox", "todos", "calendar", "plan", "study", "agent", "onboarding"], "sync");
    };
    const syncAccount = () => {
      const who = liveAccount(live.snapshot().connection);
      if (who.kind === "keep") return;
      const seq = ++bindSeq;
      if (who.kind === "unbind") rebind(null);
      else void accountTag(tagStorage, who.loginId).then(tag => { if (seq === bindSeq) rebind(tag); }, () => {});
    };
    syncAccount();
    live.subscribe(syncAccount);
    live.subscribe(() => {
      model = build();
      dialogs.refresh();
      // Hidden note layouts skip their render callback. Drop their cached article when the read clears.
      if (model.availability.study.state === "unavailable")
        document.querySelectorAll(".lms-study-drafts").forEach(article => article.remove());
      applyDefault(true);
      notify({ scopes: LIVE_SCOPES, source: "effect" });
      guardAccount();
      flow.live();
    });
    // U74: the clock is read at every rebuild. Each minute the stamp, the next class and the now-line move ("clock",
    // which views repaint in place); a new KST day also moves today's classes and the week ("calendar", "run").
    // Unchanged parts stay the same objects, so nothing else redraws, loses focus or drops what is typed.
    setInterval(() => {
      const next = minuteModel(model, build());
      if (next === model) return;
      const newDay = next.clock.iso.slice(0, 10) !== model.clock.iso.slice(0, 10);
      model = next;
      notify({ scopes: newDay ? ["clock", "calendar", "run"] : ["clock"], source: "effect" });
    }, 60_000);
  }

  const ctx: AppContext = {
    get model() { return model; },
    subscribe(l) { listeners.add(l); return () => listeners.delete(l); },
    get route() { return route; },
    go,
    onRoute(l) { routeListeners.add(l); return () => routeListeners.delete(l); },
    actions,
    ui: {
      announce,
      renderStudyDrafts(host) {
        if (!live || route.view !== "notes" || (route.sub !== "study" &&
          (route.sub || model.notes.defaultId || !live.snapshot().studyDrafts))) return false;
        renderStudentDrafts(host, live, announce, model.availability.study.state !== "unavailable"); return true;
      },
      // SK06.1: the next-study list over the overview, study drafts and applied calendar the web already reads.
      renderNextStudy(host) {
        if (!live) return false;
        const s = live.snapshot();
        if (!s.appliedCalendar) live.calendarPage?.("first");
        const names = new Map(s.overview?.status === "ready" ? s.overview.courses.map(c => [c.id, c.name]) : []);
        return mountNextStudy(host, nextStudyState({ overview: s.overview, drafts: s.studyDrafts, calendar: s.appliedCalendar },
          model.clock.iso.slice(0, 10)), key => names.get(key) ?? key);
      },
      renderReadback: host => live ? renderLiveReadback(host, model) : renderDemo(host, readback),
      ...(live && { retryReads: () => live.retry?.() }),
      theme: resolvedTheme,
      reducedMotion: isReduced,
      // Live has no synthetic Connections dialog: the real account panel lives on the settings view.
      openConnections: live ? () => go("settings") : openConnections,
      // DP03.3: the connection gate on its own, in place (core/onboarding/gate-sheet.ts); never by way of 설정.
      openConnect: returnFocus => gate.open(returnFocus),
      accountSlot,
    },
  };
  if (live) { registerCourseDates(ctx); registerAppliedCalendar(ctx, live); }
  flow.start();
  switcherRef = createSwitcher(document, options, ctx, state.prefs.option, { source: input.mode, beforeSwap: parkAccount });
  flow.mounted();
  landing.guard();
  return ctx;
}

/** Preview's account panel: says plainly that nothing here is a real account, and opens the synthetic Connections
 *  dialog under the words the options' palette uses for it (연결 · LMS 세션 · 경로) and the 예시 chip's word: it is the
 *  developer's route dialog, never a student's connection screen (repair r3 D1). */
function fillPreviewAccount(host: HTMLElement): void {
  const title = document.createElement("h2");
  title.className = "lms-account__title"; title.textContent = "학생 계정";
  const notice = previewNotice();
  const open = document.createElement("button");
  open.type = "button"; open.className = "lms-btn lms-btn--ghost lms-account__open";
  open.textContent = "연결 · LMS 세션 · 경로 · 예시";
  open.addEventListener("click", () => openConnections(open));
  notice.append(open);
  host.replaceChildren(title, ...notice.childNodes);
}

/** The preview's not-connected notice: the account panel's body, and what the preview's connection gate holds where the
 *  live form would be (DP03.3). No button here: at the gate a button would open the synthetic developer dialog under a
 *  student-connection label (r3 D1). Never '연결됨'. */
function previewNotice(): HTMLElement {
  const box = document.createElement("div");
  box.className = "lms-account__notice";
  const note = document.createElement("p");
  note.className = "lms-account__note";
  note.textContent = "미리보기는 실제 학생 계정과 연결되지 않아요. 여기 보이는 과목과 공지는 모두 예시예요. 실제 계정은 일반 주소에서 연결해요.";
  box.append(note);
  return box;
}

/** Live: the stored round (collection.result) per course, or why there is none (live-model.ts liveReadback), in the
 *  readback panel's own hooks. Never the synthetic DemoReadback. */
function renderLiveReadback(root: HTMLElement, m: ViewModel): void {
  const el = (tag: "header" | "h2" | "p" | "ul" | "li", text: string, css: string) => {
    const node = document.createElement(tag); node.textContent = text; node.className = css; return node;
  };
  const rb = liveReadback(m), intro = el("header", "", "section-intro");
  intro.append(el("h2", "수집 기록", "section-title"));
  root.classList.add("lms-readback");
  root.replaceChildren(intro);
  if (rb.headline) {
    const list = el("ul", "", "lms-rb-live");
    list.append(...rb.lines.map(line => el("li", line, "lms-rb-row")));
    root.append(el("p", rb.headline, "trace-summary"), list);
  }
  root.append(el("p", rb.note, rb.headline ? "subtle" : "empty"));
}

/** Opens main's Connections dialog through its own '연결' button, so connections-shell.ts stays the only owner of
 *  the dialog and repaints it as usual (the click works while the button is docked away by display:none). The shell
 *  returns focus to that button on close; when the call came from inside an option, focus goes back to the caller. */
function openConnections(returnFocus?: HTMLElement): void {
  const button = document.querySelector<HTMLButtonElement>("#lms-open-connections");
  const dialog = document.querySelector<HTMLDialogElement>("#lms-connections-dialog");
  if (!button || !dialog || button.hidden) { console.error("openConnections: the Connections shell is not mounted"); return; }
  if (dialog.open) return;
  const active = document.activeElement;
  const caller = returnFocus ?? (active instanceof HTMLElement && active !== document.body && active !== button ? active : null);
  button.click();
  if (dialog.open && caller) dialog.addEventListener("close", () => { if (caller.isConnected) caller.focus(); }, { once: true });
}

/** The build inlines the DemoReadback as JSON in #demo-readback. */
export function readReadback(doc: Document): DemoReadback | null {
  try {
    const d = JSON.parse(doc.querySelector("#demo-readback")?.textContent || "null") as DemoReadback | null;
    return d?.schemaVersion === 1 && (d.source === "u61-synthetic" || d.source === "live") ? d : null;
  } catch { return null; }
}
