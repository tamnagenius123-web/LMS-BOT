// DP04.22 · one composition guard for every option C keyboard handler. While a Hangul (or any IME) syllable is being
// composed, Chromium still dispatches keydown for Enter, Escape, Tab and the arrow keys, with isComposing set (keyCode
// 229 on some platforms). Those keys belong to the IME at that moment: the Enter commits the syllable, it does not
// submit, choose a palette row or split a block. This listener runs first (window, capture phase, installed before
// option C registers anything) and stops such keydowns before any option C handler sees them. It cancels only Tab's
// default: a focus move mid-syllable blurs the field, which commits the syllable early and then lands it twice. Every
// other default stays with the IME, so the committed text is exact. The first key after compositionend reaches the
// handlers as it would for Latin input.
const IME_KEYS = new Set(["Enter", "Escape", "Tab", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]);

import { composing } from "../../core/ime.js";

/** True while the key belongs to an IME composition (core's test, shared with the sign-in sheet; U105). */
export { composing };

/** Installs the guard on `target` (the window) and returns its remover. */
export function guardComposition(target: Window): () => void {
  const guard = (e: KeyboardEvent) => {
    if (!composing(e) || !IME_KEYS.has(e.key)) return;
    e.stopImmediatePropagation();
    if (e.key === "Tab") e.preventDefault();
  };
  target.addEventListener("keydown", guard, true);
  return () => target.removeEventListener("keydown", guard, true);
}
