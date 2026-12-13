// DP04.10: every recording request has a bound, so a request that never answers cannot leave a spinner forever.
// The bound aborts only this request's signal; the caller's own signal (cancel, close, page leave) still means "stop
// quietly", and timedOut() tells the two apart so the surface can name what happened. setTimeout-based on purpose: it is
// the timer a page (and a test clock) controls.

// Values agreed between DP04.9 and DP04.10 (2026-12-13): policy values, not measurements.
export const RECORDING_LIMITS = {
  statusMs: 10_000, attributeMs: 15_000, uploadMs: 60_000, transcribeMs: 180_000,
  /** Rechecks of a pending transcription before the surface stops asking and says the result is unknown. */
  rechecks: 3,
  /** U107: how long a live input may deliver no sound (interrupted or muted) before the recording stops and saves. */
  stallMs: 10_000,
} as const;

export function bounded(parent: AbortSignal, ms: number) {
  const own = new AbortController();
  let timed = false;
  const timer = setTimeout(() => { timed = true; own.abort(); }, ms);
  const follow = () => own.abort();
  if (parent.aborted) own.abort(); else parent.addEventListener("abort", follow, { once: true });
  return {
    signal: own.signal,
    timedOut: () => timed && !parent.aborted,
    done() { clearTimeout(timer); parent.removeEventListener("abort", follow); },
  };
}
