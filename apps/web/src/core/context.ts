// Wires store → state → view model → AppContext, the shared dialogs and the option host.
// main.ts calls boot(); options only ever see the AppContext built here.
import { renderDemo } from "../demo.js";
import { buildProposal, createActions, initialState, resolveOption, resolveReview, resolveRoute, type Effects } from "./actions.js";
import { createDialogs } from "./dialogs.js";
import { MASCOT_ART } from "./mascot/art.js";
import { analyzeRecords, buildViewModel } from "./model.js";
import { applyMotion, cssTokens, isReduced } from "./motion.js";
import { createStore, deleteRecord, loadState, migrateLegacy, persist, saveRecord, syncFromStorage, WARN_BLOCKED, type StorageLike } from "./store.js";
import { createSwitcher } from "./switcher.js";
import type { AppContext, AppState, Change, DemoFixtures, DemoReadback, MaterialAnalysis, OptionUI, Route, Scope, ThemePref, ViewModel } from "./types.js";

export interface BootInput { fixtures: DemoFixtures; options: OptionUI[]; baseCss: string; readback: DemoReadback | null }

function need<T extends Element>(sel: string): T {
  const found = document.querySelector<T>(sel);
  if (!found) throw new Error("Missing element " + sel);
  return found;
}

export function boot({ fixtures, options, baseCss, readback }: BootInput): AppContext {
  const params = new URLSearchParams(location.search);
  const base = document.createElement("style");
  base.id = "lms-core-css"; base.textContent = cssTokens() + baseCss;
  document.head.prepend(base);

  // The warning can be closed (it must not sit on an option's top bar for good); the next failure shows it again.
  const warnEl = need<HTMLElement>("#lms-storage-warning"), warnText = need<HTMLElement>("#lms-storage-warning .lms-warning__text");
  const warn = (message: string) => { warnText.textContent = message; warnEl.hidden = false; };
  need<HTMLButtonElement>("#lms-storage-warning .lms-warning__close").addEventListener("click", () => { warnEl.hidden = true; });
  let storage: StorageLike | null = null;
  try { storage = window.localStorage; migrateLegacy(storage); } catch { storage = null; warn(WARN_BLOCKED); }
  const store = createStore(storage, warn);

  const review = resolveReview(location.search);
  const fresh = () => initialState(fixtures, {}, review);
  let state: AppState = { ...loadState(store, fresh(), warn), review };
  state.prefs.option = resolveOption(location.search, store.get("ui"));
  for (const req of fixtures.initialProposals) {
    const id = `init-${req.kind}-${req.noteId ?? ""}`;
    if (state.decided.includes(id)) continue;
    const p = buildProposal(state, fixtures, req, state.nextTurn, fixtures.today.time, id);
    if (p) state = { ...state, proposals: [...state.proposals, p], nextTurn: state.nextTurn + 1 };
  }

  // URL overrides for review and checks (?theme=dark, ?motion=reduced) apply to this load only.
  const themeOverride = params.get("theme") === "dark" || params.get("theme") === "light" ? params.get("theme") as ThemePref : null;
  const motionOverride = params.get("motion") === "reduced";
  const dark = matchMedia("(prefers-color-scheme: dark)");
  const resolvedTheme = () => { const t = themeOverride ?? state.prefs.theme; return t === "system" ? (dark.matches ? "dark" : "light") : t; };
  const applyPrefs = () => {
    document.documentElement.dataset.theme = resolvedTheme();
    applyMotion(motionOverride ? "reduced" : state.prefs.motion);
  };
  applyPrefs();
  dark.addEventListener("change", applyPrefs);
  matchMedia("(prefers-reduced-motion: reduce)").addEventListener("change", applyPrefs);

  const analyses = new Map<string, MaterialAnalysis>();
  const build = (): ViewModel => buildViewModel({ fixtures, state, analyses: analyzeRecords(state.materials, analyses), readback, art: MASCOT_ART });
  let model = build();
  const listeners = new Set<(m: ViewModel, c: Change) => void>();
  const notify = (change: Change) => { for (const l of [...listeners]) { try { l(model, change); } catch (e) { console.error(e); } } };
  let switcherRef: ReturnType<typeof createSwitcher> | null = null;
  let dialogsRef: ReturnType<typeof createDialogs> | null = null;

  const commit = (next: AppState, scopes: Scope[], source: "action" | "effect" | "sync" = "action") => {
    const prevOption = state.prefs.option;
    state = next;
    if (source !== "sync") persist(store, state, scopes);
    model = build();
    if (scopes.includes("prefs")) {
      applyPrefs();
      if (state.prefs.option !== prevOption) switcherRef?.switchTo(state.prefs.option);
      switcherRef?.refresh();
    }
    if (scopes.includes("review")) switcherRef?.refresh();
    if (scopes.includes("materials")) dialogsRef?.refresh();
    notify({ scopes, source });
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
  };
  const actions = createActions({ get state() { return state; }, fixtures, commit, clock: () => model.clock.time }, effects);
  const dialogs = createDialogs(document, () => model, () => actions);
  dialogsRef = dialogs;

  let route: Route = resolveRoute(location.hash);
  const routeListeners = new Set<(r: Route) => void>();
  addEventListener("hashchange", () => {
    route = resolveRoute(location.hash);
    for (const l of [...routeListeners]) l(route);
  });
  addEventListener("storage", e => {
    const r = syncFromStorage(store, state, e.key, fresh(), warn);
    if (r) commit({ ...r.state, review: state.review }, r.scopes, "sync");
  });

  const ctx: AppContext = {
    get model() { return model; },
    subscribe(l) { listeners.add(l); return () => listeners.delete(l); },
    get route() { return route; },
    go(view, sub = null) {
      const hash = "#" + view + (sub ? "/" + sub : "");
      if (location.hash === hash) { route = resolveRoute(hash); for (const l of [...routeListeners]) l(route); }
      else location.hash = hash;
    },
    onRoute(l) { routeListeners.add(l); return () => routeListeners.delete(l); },
    actions,
    ui: {
      announce,
      renderReadback: host => renderDemo(host, readback),
      theme: resolvedTheme,
      reducedMotion: isReduced,
      openConnections,
    },
  };
  switcherRef = createSwitcher(document, options, ctx, state.prefs.option);
  return ctx;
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
