import assert from "node:assert/strict";
import test from "node:test";
import { loadEpisodeHistory } from "../apps/web/src/memory/history.js";

test("History queries only the selected scope and reports session and service state", async () => {
  const scope = { kind: "notebook", notebookId: "fixture-notebook" } as const;
  const page = await loadEpisodeHistory(scope, "recall", async (url, init) => {
    assert.equal(url, "/memory/episodes");
    assert.equal(init?.credentials, "same-origin");
    assert.equal(init?.cache, "no-store");
    const { requestId, ...input } = JSON.parse(String(init?.body));
    assert.ok(requestId);
    assert.deepEqual(input, { action: "search", scope, query: "recall", limit: 20 });
    return Response.json({ status: 200, canErase: false, episodes: [] });
  });
  assert.deepEqual(page, { status: "ready", episodes: [], canErase: false });
  for (const [code, status] of [[401, "signed-out"], [403, "forbidden"], [503, "unavailable"]] as const)
    assert.equal((await loadEpisodeHistory(scope, "recall", async () => new Response(null, { status: code }))).status, status);
  assert.equal((await loadEpisodeHistory(scope, "recall", async () => Response.json({ status: 200, episodes: [{}] }))).status, "unavailable");
});
