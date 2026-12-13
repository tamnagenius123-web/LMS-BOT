// DP04.9: every recording request is bounded, so a request that never answers ends in the caller's honest catch copy
// instead of an unbounded "checking / saving / transcribing" state. The bound aborts the request (as a closed panel
// does); the caller's own controller stays unaborted, so its catch path still paints. setTimeout (not
// AbortSignal.timeout) keeps the bound on the page's clock, which tests can advance.
export const RECORDING_TIMEOUT_MS = {
  status: 10_000, overview: 10_000, attribute: 15_000,
  upload: 60_000,       // one segment or one selected WAV
  transcribe: 180_000,  // rolling windows run in sequence on the server; a stored fragment is reused on retry
} as const;

export function bounded(signal: AbortSignal, ms: number): AbortSignal {
  const bound = new AbortController();
  const timer = setTimeout(() => bound.abort(new DOMException("recording request timed out", "TimeoutError")), ms);
  const stop = () => { clearTimeout(timer); bound.abort(signal.reason); };
  if (signal.aborted) stop(); else signal.addEventListener("abort", stop, { once: true });
  return bound.signal;
}
