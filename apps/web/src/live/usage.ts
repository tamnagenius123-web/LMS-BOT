import { parseStudentUsage, type StudentUsage } from "../../../../packages/contracts/src/student-usage.js";
import type { Availability, ViewModel } from "../core/types.js";
import type { RouteCapability } from "../../../../packages/contracts/src/provider-connection.js";

/** stale (U75): a later re-read failed, so this is the last reading kept, said to be possibly out of date. */
export type UsageRead = { status: "ready"; value: StudentUsage; stale?: true }
  | { status: "loading" | "signed-out" | "forbidden" | "unavailable" };

/** U75: a paid call (assignment draft, ask) has answered or failed; live/boot.ts reads usage again on it. The summary and
 *  quiz paths already say so with 'student-proposal-finished', which boot.ts also hears. */
export const PAID_ACTION_FINISHED_EVENT = "student-paid-action-finished";
export function paidActionFinished(target: EventTarget | undefined = globalThis.document): void {
  // the hook never breaks the paid flow it follows (a target without events, e.g. a partial document, is skipped)
  target?.dispatchEvent?.(new Event(PAID_ACTION_FINISHED_EVENT));
}

export async function loadStudentUsage(fetcher: typeof fetch = fetch): Promise<UsageRead> {
  try {
    const response = await fetcher("/api/student/usage", {
      method: "GET", credentials: "same-origin", cache: "no-store", redirect: "error",
      headers: { accept: "application/json" }, signal: AbortSignal.timeout(10_000),
    });
    if (response.status === 401) return { status: "signed-out" };
    if (response.status === 403) return { status: "forbidden" };
    const value = response.ok ? parseStudentUsage(await response.json()) : null;
    return value ? { status: "ready", value } : { status: "unavailable" };
  } catch { return { status: "unavailable" }; }
}

const labels: Record<RouteCapability, string> = {
  generation: "텍스트 생성", decider: "판단", "lecture-stt": "강의 음성 인식", transcription: "전사",
  image: "이미지", embedding: "임베딩",
};

export const currency = (n: number) => "US$" + (Number.isInteger(n * 100) ? n.toFixed(2) : String(n));

export function usageView(read?: UsageRead): { availability: Availability; usage: ViewModel["usage"] } {
  const usage: ViewModel["usage"] = { spent: "모름", limit: "—", fraction: 0, parts: [] };
  if (read?.status !== "ready") {
    const messages = { loading: "오늘 사용량을 확인하고 있어요.", "signed-out": "로그인하면 오늘 사용량을 확인할 수 있어요.",
      forbidden: "이 계정은 사용량을 조회할 수 없어요.", unavailable: "지금은 사용량을 확인할 수 없어요." };
    return { usage, availability: { state: read?.status === "loading" ? "loading" : "unavailable", reason: messages[read?.status ?? "unavailable"] } };
  }
  const { day, metered, spentUSD, heldUSD, capUSD, capSource, capReached, byRoute } = read.value;
  const date = day + " (한국 시간)";
  // BK04.1: the cap the counter enforces today, and whether it is the default or a configured one.
  const limit = currency(capUSD), capLabel = capSource === "default" ? "기본 한도" : "설정된 한도";
  const cap = "일일 한도 " + limit + " (" + capLabel + ")";
  // U75: never a zero or a blank after a failed re-read; the last reading stays, saying it may be out of date
  const stale = read.stale ? `최신 사용량을 다시 읽지 못했어요 · 아래 값은 마지막으로 읽은 ${day} 기준이라 최신이 아닐 수 있어요` : undefined;
  const note = stale ? [stale] : [];
  if (!metered) {
    return { usage: { ...usage, spent: "유료 호출 없음", limit, capLabel, ...(stale && { stale }) },
      availability: { state: "ok", reason: [date, "유료 호출 없음", cap, ...note].join(" · ") } };
  }
  const spent = currency(spentUSD);
  const fraction = (amount: number) => Math.min(1, amount / capUSD);
  const parts = Object.entries(byRoute).map(([route, amount]) => ({
    label: labels[route as RouteCapability], amount: currency(amount), fraction: fraction(amount),
  }));
  // A paid call refused at the cap today: say why it stopped and when the counter's Seoul day boundary refills the cap.
  const stopped = capReached ? `일일 한도에 닿아 유료 호출이 멈췄어요 · 한도는 ${nextDay(day)} 0시(한국 시간)에 다시 채워져요` : undefined;
  const summary = [date, "정산 " + spent, "오늘 접수분 예약 " + currency(heldUSD), cap, ...parts.map(p => p.label + " " + p.amount), ...note];
  return { usage: { spent, limit, fraction: fraction(spentUSD), parts, held: currency(heldUSD), heldFraction: fraction(heldUSD),
    capLabel, ...(stopped && { capReached: stopped }), ...(stale && { stale }) }, availability: { state: "ok", reason: summary.join(" · ") } };
}

/** The calendar day after a YYYY-MM-DD Seoul day (the counter's day boundary). */
function nextDay(day: string): string {
  const d = new Date(day + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
