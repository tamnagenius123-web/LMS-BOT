// U74: the live model is rebuilt every minute so the clock-dependent parts (the KST stamp, today's classes, the next
// class, a confirmed date that has passed) follow the clock. A rebuild makes fresh objects for every part, and readers
// such as the date elements redraw when a part is a new object, so the minute's model keeps the previous object for
// every part whose content did not change. Pure: no DOM (tests/web-option-c-today.test.ts).
import type { ViewModel } from "./types.js";

/** The model a minute's rebuild gives: `prev` itself when nothing changed, else `next` with each unchanged part
 *  carried over from `prev` as the same object. */
export function minuteModel(prev: ViewModel, next: ViewModel): ViewModel {
  const out: Record<string, unknown> = { ...next }, was = prev as unknown as Record<string, unknown>;
  let changed = Object.keys(was).some(k => !(k in out));
  for (const k of Object.keys(out)) {
    if (k in was && JSON.stringify(was[k]) === JSON.stringify(out[k])) out[k] = was[k];
    else changed = true;
  }
  return changed ? out as unknown as ViewModel : prev;
}
