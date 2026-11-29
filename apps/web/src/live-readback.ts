import { isDemoReadback, type DemoReadback } from "../../../packages/contracts/src/demo-readback.js";

// Live readback (DP03). A gateway response is live only when it says so.
// The U61 fixture is an offline demo and is never relabeled as live.

export async function resolveReadback(
  gateway: string | null,
  synthetic: DemoReadback | null,
  fetchLive: (url: string) => Promise<unknown>,
): Promise<{ source: "live" | "offline-demo"; readback: DemoReadback | null }> {
  if (gateway && gateway.trim()) {
    try {
      const body = await fetchLive(`${gateway.replace(/\/$/, "")}/demo-readback`);
      if (isDemoReadback(body) && body.source === "live") return { source: "live", readback: body };
    } catch { /* offline demo below */ }
  }
  if (synthetic && synthetic.source === "u61-synthetic") return { source: "offline-demo", readback: synthetic };
  return { source: "offline-demo", readback: null };
}
