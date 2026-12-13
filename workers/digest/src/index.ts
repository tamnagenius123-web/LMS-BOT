import { createWorkerFetch, healthOnlyHttp, resolveDomainPorts } from "../../../packages/core/src/worker-entrypoint.js";
import type { GatewayResult } from "../../../packages/contracts/src/gateway.js";
import type { ClassifyNoticeOutput } from "../../../packages/contracts/src/notice-classification.js";
import { VaultStore } from "../../../packages/vault/src/vault-store.js";
import { composeDigestActions, type DigestPorts } from "./composition.js";
import { isCurrentNoticeClassification } from "./notice-classification.js";
import type { CompareLectureNoticesOutput } from "../../../packages/contracts/src/lecture-notice-action.js";
import { refKey } from "../../../packages/contracts/src/artifacts.js";
import { readStoredLectureComparison } from "./lecture-notice.js";

const fetchWorker = createWorkerFetch<DigestPorts>({ worker: "digest", compose: composeDigestActions });

export const digestService = {
  async fetch(request: Request, bindings: DigestPorts = {}): Promise<Response> {
    const env = resolveDomainPorts(bindings);
    const envelope = request.method === "POST" && new URL(request.url).pathname === "/actions"
      ? await request.clone().json().catch(() => null) as { actionId?: unknown } | null : null;
    const response = await fetchWorker(request, env);
    if (envelope?.actionId === "lecture-notice.compare" && response.ok) {
      // Completion writes are awaited by dispatch. They may race a source withdrawal.
      try {
        const result = await response.clone().json() as GatewayResult<CompareLectureNoticesOutput>;
        if (result.ok && result.value.status === "compared") {
          const value = result.value;
          const current = env.OBJECTS && await readStoredLectureComparison(env.OBJECTS, new VaultStore(env.OBJECTS),
            { tenantId: value.artifact.tenantId, userId: value.detail.userId }, value.detail.transcript);
          if (!current || refKey(current) !== refKey(value.artifact))
            return Response.json({ ok: false, code: "execution_failed", reason: "comparison evidence changed" }, { status: 403 });
        }
        return response;
      } catch {
        return Response.json({ ok: false, code: "execution_failed", reason: "comparison evidence unavailable" }, { status: 503 });
      }
    }
    if (envelope?.actionId !== "notice-digest.classify" || !response.ok) return response;
    // The shared gateway awaits its audit write after execute(). Recheck this
    // readback after that await; other digest actions retain their own behavior.
    try {
      const result = await response.clone().json() as GatewayResult<ClassifyNoticeOutput>;
      if (result.ok && (!env.OBJECTS || !await isCurrentNoticeClassification(new VaultStore(env.OBJECTS), result.value)))
        return Response.json({ ok: false, code: "execution_failed", reason: "notice evidence changed before readback" }, { status: 403 });
      return response;
    } catch {
      return Response.json({ ok: false, code: "execution_failed", reason: "notice evidence unavailable" }, { status: 503 });
    }
  },
};

export default healthOnlyHttp("digest");
