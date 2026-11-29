// Opt-in rule for tests/live-terra-check.ts, kept separate so it can be tested without running the paid script.
export const LIVE_OPT_IN = "LMS_BOT_LIVE_PAID";
export function liveSpendRefusal(env: Readonly<Record<string, string | undefined>>): string | undefined {
  return env[LIVE_OPT_IN] === "1" ? undefined
    : `refusing to spend: this script makes one paid OpenAI call; set ${LIVE_OPT_IN}=1 to opt in`;
}
