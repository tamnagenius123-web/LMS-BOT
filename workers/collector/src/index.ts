// Collector worker (README: LMS·유세인트 수집 (세션, 병렬 수집)). Skeleton scope: the package is
// wired into the workspace and the root typecheck, and exposes its health
// surface only. Product behavior lands with this worker's own units.

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

export default {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/health")
      return json({ worker: "collector", status: "ok" });
    return json({ worker: "collector", status: "not_found" }, 404);
  },
};
