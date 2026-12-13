import assert from "node:assert/strict";
import test from "node:test";
import { exportSlides, parseSlidesExport } from "../apps/web/src/live/workspace.js";

const ok = { status: "ok", presentationId: "pres-1", url: "https://docs.google.com/presentation/d/pres-1/edit",
  losses: [{ code: "tracking-dropped", element: "cover.title", detail: "letter-spacing" }], readback: { result: "PASSED", mismatches: [] } };

test("SK03.7 client: only a well-formed answer with a Google Slides URL and a consistent readback is shown as created", () => {
  assert.equal(parseSlidesExport(ok)?.readback.result, "PASSED");
  const failed = { ...ok, readback: { result: "FAILED", mismatches: ["e_cover_title text differs"] } };
  assert.deepEqual(parseSlidesExport(failed)?.readback, failed.readback);
  for (const bad of [
    { ...ok, url: "https://evil.example/presentation/d/pres-1/edit" }, { ...ok, url: "javascript:alert(1)" },
    { ...ok, readback: { result: "PASSED", mismatches: ["x"] } }, { ...ok, readback: { result: "FAILED", mismatches: [] } },
    { ...ok, readback: { result: "MAYBE", mismatches: [] } }, { ...ok, losses: [{ code: 1 }] }, { ...ok, status: "refused" }, null,
  ]) assert.equal(parseSlidesExport(bad), null, JSON.stringify(bad));
});

test("SK03.7 client: refusals and failures become honest Korean reasons, never a created result", async () => {
  const answer = (status: number, body: unknown): typeof fetch => async () => Response.json(body, { status });
  const reason = async (f: typeof fetch) => { const r = await exportSlides({}, "attempt-1", f); assert.equal(r.status, "failed"); return r.status === "failed" ? r.reason : ""; };
  assert.match(await reason(answer(409, { status: "refused", code: "scope_not_granted" })), /Drive 권한을 허용하지 않아 Slides를 만들지 않았어요/);
  assert.match(await reason(answer(409, { status: "refused", code: "no_connection" })), /Google 계정이 연결되지 않았어요/);
  assert.match(await reason(answer(503, { status: "unavailable", reason: "oauth_app_not_configured" })), /설정되지 않았어요/);
  assert.match(await reason(answer(401, { status: "sign_in_required" })), /로그인/);
  assert.match(await reason(answer(400, { status: "bad_request", reason: "deck_invalid" })), /형식/);
  assert.match(await reason(answer(413, { status: "bad_request", reason: "deck_too_large" })), /너무 커서 Slides로 옮기지 않았어요/);
  assert.match(await reason(answer(502, { status: "failed", googleStatus: 403 })), /HTTP 403/);
  assert.equal(await reason(answer(403, { status: "forbidden" })), "이 계정으로는 이 작업을 할 수 없어요. 학생 계정으로 다시 로그인해 주세요."); // DP04.14
  assert.match(await reason(answer(200, { status: "ok", url: "https://evil.example/" })), /결과를 읽지 못했어요/);
  assert.match(await reason(answer(409, { status: "refused", code: "attempt_conflict" })), /다른 발표 자료/);
  const sent: RequestInit[] = [];
  await exportSlides({ slides: [] }, "attempt-1", async (_u, init) => { sent.push(init!); return Response.json(ok); });
  assert.equal(sent[0]!.method, "POST");
  assert.equal(sent[0]!.credentials, "same-origin");
  assert.equal(sent[0]!.body, JSON.stringify({ deck: { slides: [] }, attemptKey: "attempt-1" }));
});

test("U102 client: a lost answer is unknown, never a network failure that invites a second export", async () => {
  // a thrown fetch (offline, or the client's own timeout after the request reached the gateway) is unknown
  assert.deepEqual(await exportSlides({}, "attempt-1", async () => { throw new TypeError("offline"); }), { status: "unknown", url: null });
  const answer = (body: unknown): typeof fetch => async () => Response.json(body, { status: 409 });
  // a stalled attempt names its presentation only when the link is a real Slides URL
  assert.deepEqual(await exportSlides({}, "attempt-1", answer({ status: "refused", code: "attempt_unknown", url: ok.url })), { status: "unknown", url: ok.url });
  assert.deepEqual(await exportSlides({}, "attempt-1", answer({ status: "refused", code: "attempt_unknown" })), { status: "unknown", url: null });
  assert.deepEqual(await exportSlides({}, "attempt-1", answer({ status: "refused", code: "attempt_unknown", url: "https://evil.example/" })),
    { status: "unknown", url: null });
});
