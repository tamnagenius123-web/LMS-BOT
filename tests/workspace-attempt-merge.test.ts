import assert from "node:assert/strict";
import test from "node:test";
import { mergeOp } from "../apps/web/src/options/c/workspace.js";
import { readAttempt } from "../apps/web/src/live/workspace.js";

// U80 — what the option C Workspace pane shows for one operation when it re-reads the recorded status. The latest
// receipt may belong to an earlier attempt, so this pane's own answer for its last attempt outranks it.
const older = { phase: "done" as const, text: "Google에서 받은 실행 기록이 있어요.", remoteId: "r-draft-1" };
const lost = { phase: "failed" as const, text: "응답을 받지 못해 Gmail에 초안이 만들어졌는지 알 수 없어요.", remoteId: null };

test("U80: an older receipt never turns this attempt's unknown answer into done", () => {
  assert.deepEqual(mergeOp(older, lost), lost);
});

test("U80: this attempt, once found on the server, shows done with its own Google id", () => {
  const found = { phase: "done" as const, text: "이번 요청이 Google에 반영된 것을 확인했어요.", remoteId: "r-draft-2" };
  assert.deepEqual(mergeOp(older, found), found);
});

test("U80: with no attempt of its own the pane shows the server's record; a lost connection outranks only a held done", () => {
  assert.deepEqual(mergeOp(older, null), older);
  const blocked = { phase: "blocked" as const, text: "Google 연결을 다시 해야 해요.", remoteId: null };
  const found = { phase: "done" as const, text: "이번 요청이 Google에 반영된 것을 확인했어요.", remoteId: "r-draft-2" };
  assert.deepEqual(mergeOp(blocked, found), blocked);
  // a failure keeps its reason (e.g. a Google 401 that now asks for reconnecting) until the next run
  assert.deepEqual(mergeOp(blocked, lost), lost);
  const ready = { phase: "ready" as const, text: "실행할 수 있어요. 아직 실행한 기록은 없어요.", remoteId: null };
  assert.deepEqual(mergeOp(ready, lost), lost);
});

type Fetch = typeof fetch;
test("U80: the attempt read answers found, absent or unreadable, and never guesses", async () => {
  const sent: string[] = [];
  const found = await readAttempt({ operation: "professorDraft", requestKey: "0f1e2d3c-4b5a-4987-8a7b-6c5d4e3f2a1b" },
    (async (url, init) => { sent.push(`${init?.method} ${url} ${init?.body}`); return Response.json({ status: "ok", remoteId: "r-draft-2" }); }) as Fetch);
  assert.deepEqual(found, { status: "found", remoteId: "r-draft-2" });
  assert.deepEqual(sent, ['POST /api/student/workspace/attempt {"operation":"professorDraft","requestKey":"0f1e2d3c-4b5a-4987-8a7b-6c5d4e3f2a1b"}']);
  const answer = (status: number, json: unknown): Fetch => async () => Response.json(json, { status });
  assert.deepEqual(await readAttempt({ operation: "calendarCreate", eventKey: "e" }, answer(200, { status: "ok", remoteId: null })), { status: "absent" });
  for (const bad of [answer(200, { status: "ok" }), answer(200, { status: "ok", remoteId: 7 }), answer(503, { status: "unavailable" }),
    (async () => { throw new TypeError("offline"); }) as Fetch])
    assert.deepEqual(await readAttempt({ operation: "driveUpload", revisionId: "a".repeat(64), folderId: "f1" }, bad), { status: "unreadable" });
});
