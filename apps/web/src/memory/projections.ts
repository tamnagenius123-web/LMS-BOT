import { z } from "zod";
import { postMemory } from "./request.js";

const kindSchema = z.enum(["user", "memory"]);
type Kind = z.infer<typeof kindSchema>;
const projectionSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("generated"), result: z.object({
    body: z.string(), projection: z.object({ kind: kindSchema }),
  }) }),
  z.object({ status: z.literal("compression_proposed"), proposal: z.object({
    kind: kindSchema, currentCodePoints: z.int().nonnegative(), maximumCodePoints: z.int().positive(),
  }) }),
]);

export function mountMemoryProjections(section: HTMLElement, fetcher: typeof fetch = fetch) {
  const doc = section.ownerDocument, group = doc.createElement("div"), body = doc.createElement("p");
  body.setAttribute("role", "status");
  let generation = 0, changingAccount = false;
  function clear() {
    generation++;
    body.textContent = "";
  }
  async function show(kind: Kind) {
    if (changingAccount || doc.hidden) return;
    const own = ++generation;
    body.textContent = "불러오는 중이에요.";
    try {
      const response = await postMemory("/memory/projections", { action: "read-projection", kind }, fetcher);
      if (own !== generation) return;
      if (!response.ok) {
        body.textContent = response.status === 401 ? "학생 계정에 로그인해 주세요."
          : response.status === 403 ? "기억을 읽을 권한이 없어요." : "기억을 불러오지 못했어요.";
        return;
      }
      const result = projectionSchema.parse((await response.json()).projection);
      if (own !== generation) return;
      if (result.status === "compression_proposed" && result.proposal.kind === kind)
        body.textContent = `확정한 내용이 표시 한도(${result.proposal.maximumCodePoints}자)를 넘어 전체 내용을 표시할 수 없어요.`;
      else if (result.status === "generated" && result.result.projection.kind === kind)
        body.textContent = result.result.body || (kind === "user" ? "아직 확정한 목표나 선호가 없어요." : "아직 표시할 확정 기억이 없어요.");
      else body.textContent = "요청한 기억을 확인할 수 없어요.";
    } catch { if (own === generation) body.textContent = "기억을 불러오지 못했어요."; }
  }
  for (const [kind, label] of [["user", "나에 대해"], ["memory", "확정한 기억"]] as const) {
    const button = doc.createElement("button");
    button.type = "button"; button.textContent = label;
    button.addEventListener("click", () => { void show(kind); });
    group.append(button);
  }
  group.append(body);
  section.append(group);
  doc.addEventListener("visibilitychange", () => { if (doc.hidden) clear(); });
  doc.defaultView?.addEventListener("pagehide", clear);
  doc.defaultView?.addEventListener("pageshow", event => { if (event.persisted) clear(); });
  return { clear, changing() { changingAccount = true; clear(); }, changed() { changingAccount = false; clear(); } };
}
