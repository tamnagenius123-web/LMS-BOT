// Option C 「크롬」 · DP04.20: a view that throws while it builds or renders stays in its own section. The section says so
// in Korean with 다시 그리기, the shell and every other view keep working, the view hears no more model changes until the
// student asks to redraw, and the console gets one line naming the view (never the error's message, which may carry
// whatever the view was drawing). Built with DOM calls, not innerHTML, so the state paints even when markup is the bug.
import type { Change, ViewId, ViewModel } from "../../core/types.js";
import type { ViewMod } from "./app.js";

const EVERY: Change = { scopes: ["run", "inbox", "board", "notes", "calendar", "plan", "todos", "study", "materials", "agent", "prefs",
  "review", "onboarding"], source: "sync" };

/** Wraps each view's factory and hooks; `model()` reads the current view model for the redraw. */
export function guardViews(factories: Record<ViewId, () => ViewMod>, model: () => ViewModel): Partial<Record<ViewId, ViewMod>> {
  const out: Partial<Record<ViewId, ViewMod>> = {};
  for (const id of Object.keys(factories) as ViewId[]) out[id] = guard(id, factories[id], model);
  return out;
}

function guard(id: ViewId, make: () => ViewMod, model: () => ViewModel): ViewMod {
  let mod: ViewMod | null = null, broken = false, logged = false, visible = false, sub: string | null = null;
  const section = () => document.getElementById("v-" + id);

  function fail() {
    broken = true;
    if (!logged) { logged = true; console.error(`option C: ${id} view failed to render`); }
    const host = section();
    if (!host) return;
    const box = document.createElement("div"), line = document.createElement("p"), retry = document.createElement("button");
    box.className = "c-view-failed"; box.setAttribute("role", "status");
    line.className = "tray-state"; line.dataset.state = "unavailable";
    line.textContent = "이 화면을 그리지 못했어요 · 다른 화면은 그대로 쓸 수 있어요";
    retry.type = "button"; retry.className = "btn btn-sm"; retry.textContent = "다시 그리기";
    retry.addEventListener("click", redraw);
    box.append(line, retry);
    host.replaceChildren(box);
  }
  /** Same view object (its listeners stay bound to the section); only one that never built is built again. */
  function redraw() {
    broken = false;
    section()?.replaceChildren();
    if (!run(() => { mod ??= make(); })) return;
    if (visible) run(() => mod?.show(sub, true));
    if (!broken) run(() => mod?.onChange(model(), EVERY));
    if (!broken) (section()?.querySelector<HTMLElement>("button, a[href], [tabindex]") ?? section())?.focus?.();
  }
  const run = (fn: () => void): boolean => { try { fn(); return true; } catch { fail(); return false; } };

  run(() => { mod = make(); });
  return {
    show(s, first) { visible = true; sub = s; if (!broken) run(() => mod?.show(s, first)); },
    hide() { visible = false; if (!broken) run(() => mod?.hide?.()); },
    onChange(m, c) { if (!broken) run(() => mod?.onChange(m, c)); },
    dispose() { mod?.dispose?.(); },
  };
}
