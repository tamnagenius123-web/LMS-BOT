// The one composition test every keyboard handler shares (DP04.22, U105). While a Hangul (or any IME) syllable is
// composing, Chromium still dispatches keydown for Enter, Escape, Tab and the arrow keys, with isComposing set (keyCode
// 229 on some platforms). Such a key belongs to the IME: it commits or cancels the syllable, it does not act.

/** True while the key belongs to an IME composition. */
export const composing = (e: KeyboardEvent) => e.isComposing || e.keyCode === 229;
