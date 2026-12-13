import type { RoutingRoute } from "../../../packages/contracts/src/model-routing.js";
import type { StudyGenerationRecord } from "../../../packages/contracts/src/study.js";

// The cost of one study build, from its calls' settled observations (MR05). A build with no
// paid call says so (유료 호출 없음); a call without a settled receipt makes the total unknown
// (모름), never zero. The upper-bound reservation figures are not costs and are not used here.
export interface StudyCostSummary {
  route: RoutingRoute | null; routeNote: "유료 호출 없음" | "모름" | "여러 경로" | null;
  model: string | null; accountedUSD: number | null; costNote: "유료 호출 없음" | "모름" | null;
}

export function studyCostSummary(generation: StudyGenerationRecord): StudyCostSummary {
  const model = generation.model || null;
  if (generation.calls.length === 0) {
    return { route: null, routeNote: "유료 호출 없음", model: null, accountedUSD: 0, costNote: "유료 호출 없음" };
  }
  const settled = generation.calls.flatMap(call => call.settled ? [call.settled] : []);
  const routes = new Set(settled.map(s => s.route));
  const [only] = routes;
  const route = routes.size === 1 ? only! : null;
  const routeNote = routes.size === 0 ? "모름" : routes.size > 1 ? "여러 경로" : null;
  if (settled.length < generation.calls.length) return { route, routeNote, model, accountedUSD: null, costNote: "모름" };
  const accountedUSD = Math.round(settled.reduce((sum, s) => sum + s.settledUSD, 0) * 1e9) / 1e9;
  return { route, routeNote, model, accountedUSD, costNote: null };
}
