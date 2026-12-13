import { parseStudentUsage, type StudentUsage } from "../../../../packages/contracts/src/student-usage.js";
import type { Availability, ViewModel } from "../core/types.js";
import type { RouteCapability } from "../../../../packages/contracts/src/provider-connection.js";

export type UsageRead = { status: "ready"; value: StudentUsage }
  | { status: "loading" | "signed-out" | "forbidden" | "unavailable" };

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
  const { day, metered, spentUSD, heldUSD, capUSD, byRoute } = read.value;
  const date = day + " (한국 시간)";
  if (!metered) {
    return { usage: { ...usage, spent: "유료 호출 없음" }, availability: { state: "ok", reason: date + " · 유료 호출 없음" } };
  }
  const spent = currency(spentUSD), limit = capUSD === null ? "—" : currency(capUSD);
  const fraction = (amount: number) => capUSD && capUSD > 0 ? Math.min(1, amount / capUSD) : 0;
  const parts = Object.entries(byRoute).map(([route, amount]) => ({
    label: labels[route as RouteCapability], amount: currency(amount), fraction: fraction(amount),
  }));
  const summary = [date, "정산 " + spent, "오늘 접수분 예약 " + currency(heldUSD),
    capUSD === null ? "일일 한도 정보 없음" : "일일 한도 " + limit, ...parts.map(p => p.label + " " + p.amount)];
  return { usage: { spent, limit, fraction: fraction(spentUSD), parts, held: currency(heldUSD), heldFraction: fraction(heldUSD) }, availability: { state: "ok", reason: summary.join(" · ") } };
}
