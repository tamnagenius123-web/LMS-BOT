import type { AppContext, OptionId, OptionUI } from "../core/types.js";

// DP04.18: an option the student is not using is carried in the document as inert text
// (<script type="text/x-lms-option" data-lms-option="x">, written by apps/web/build.mjs) and evaluated only when it is first
// needed: the switcher reads its css right before mounting it. Evaluation inserts an inline <script> element (which runs
// synchronously, so the switcher API stays synchronous) — never eval or new Function, so a future CSP can allow it by
// hash: DP04.24's serve-time CSP hashes every script typed text/x-lms-option, so the inserted text must stay byte-identical
// to the carried text (no wrapping, nothing added). The option bundle registers itself on globalThis.__lmsOptionLoaded and takes shared modules from the main bundle.

declare global { var __lmsOptionLoaded: Partial<Record<OptionId, OptionUI>> | undefined }

/** The options carried inert, with the chooser label shown before each is loaded (it equals the option's own name). */
export const LAZY_OPTIONS: readonly (readonly [OptionId, string])[] = [["a", "드롭"], ["b", "스튜디오"], ["d", "놀이터"]];

/** `name` is the chooser label shown before the option is loaded; it must equal the loaded option's name (tested). */
export function lazyOption(id: OptionId, name: string, doc: Document = document): OptionUI {
  let loaded: OptionUI | undefined;
  const load = (): OptionUI => {
    if (loaded) return loaded;
    const source = doc.querySelector<HTMLScriptElement>(`script[type="text/x-lms-option"][data-lms-option="${id}"]`);
    if (!source?.textContent) throw new Error(`option ${id} is not carried in this document`);
    const run = doc.createElement("script");
    run.dataset.lmsOptionLoaded = id;
    run.textContent = source.textContent;
    doc.head.append(run);
    const option = globalThis.__lmsOptionLoaded?.[id];
    if (!option || option.id !== id) throw new Error(`option ${id} did not register`);
    return loaded = option;
  };
  return {
    id, name,
    get css() { return load().css; },
    get connectionsEntry() { return load().connectionsEntry; },
    mount(root: HTMLElement, ctx: AppContext) { load().mount(root, ctx); },
    unmount() { loaded?.unmount(); },
  };
}
