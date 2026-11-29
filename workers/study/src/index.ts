// Study worker (README: 스터디 페이지 생성). Skeleton scope: the package is
// wired into the workspace and the root typecheck, and exposes its health
// surface only. Product behavior lands with this worker's own units.

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

export default {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/health")
      return json({ worker: "study", status: "ok" });
    return json({ worker: "study", status: "not_found" }, 404);
  },
};
