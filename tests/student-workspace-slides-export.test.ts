import assert from "node:assert/strict";
import test from "node:test";
import { WORKSPACE_SCOPE_URIS } from "../packages/contracts/src/workspace-connection.js";
import { courseDeck } from "./slide-deck-fixture.js";
import { fakeSlides } from "./slides-fake.js";
import { origin, setup, tokenA } from "./workspace-gateway-fixture.js";

const PATH = "/api/student/workspace/slides-export";
const post = (body: unknown, headers: Record<string, string> = { origin, "content-type": "application/json" }) =>
  ({ method: "POST", headers, body: JSON.stringify(body) });
const slidesCalls = (google: { url: string }[]) => google.filter(c => c.url.startsWith("https://slides.googleapis.com/"));

test("SK03.7 route: a signed-in owner's deck becomes a new Slides presentation with its losses and a passing readback", async () => {
  const slides = fakeSlides();
  const s = await setup({ api: (url, init) => slides.fetch(url.toString(), init) });
  try {
    await s.connected();
    const deck = await courseDeck();
    const response = await s.call(PATH, tokenA, post({ deck }));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    const body = await response.json();
    assert.equal(body.status, "ok");
    assert.equal(body.url, "https://docs.google.com/presentation/d/pres-1/edit");
    assert.deepEqual(body.readback, { result: "PASSED", mismatches: [] });
    assert.ok(body.losses.length > 0 && body.losses.every((l: { code: string; element: string }) => l.code && l.element), "named losses travel");
    assert.deepEqual(slides.slides.map(p => p.objectId), deck.slides.map(p => `p_${p.id}`));
  } finally { s.close(); }
});

test("SK03.7 route: a target that drops text answers readback FAILED with the mismatch, never a clean export", async () => {
  const slides = fakeSlides({ dropTextFor: "e_cover_title" });
  const s = await setup({ api: (url, init) => slides.fetch(url.toString(), init) });
  try {
    await s.connected();
    const body = await (await s.call(PATH, tokenA, post({ deck: await courseDeck() }))).json();
    assert.equal(body.status, "ok");
    assert.deepEqual(body.readback, { result: "FAILED", mismatches: ["e_cover_title text differs"] });
  } finally { s.close(); }
});

test("SK03.7 route: without a Drive grant, or without a connection, Slides is never called", async () => {
  const slides = fakeSlides();
  const gmailOnly = await setup({ api: (url, init) => slides.fetch(url.toString(), init), granted: () => WORKSPACE_SCOPE_URIS["gmail-read"] });
  try {
    await gmailOnly.connected();
    const response = await gmailOnly.call(PATH, tokenA, post({ deck: await courseDeck() }));
    assert.equal(response.status, 409);
    assert.deepEqual(await response.json(), { status: "refused", code: "scope_not_granted" });
    assert.equal(slidesCalls(gmailOnly.google).length, 0);
  } finally { gmailOnly.close(); }
  const never = await setup({ api: (url, init) => slides.fetch(url.toString(), init) });
  try {
    const response = await never.call(PATH, tokenA, post({ deck: await courseDeck() }));
    assert.equal(response.status, 409);
    assert.equal((await response.json()).status, "refused");
    assert.equal(slidesCalls(never.google).length, 0);
  } finally { never.close(); }
});

test("SK03.7 route: bad input, cross-origin, signed-out and unconfigured requests are refused before any Google call", async () => {
  const slides = fakeSlides();
  const s = await setup({ api: (url, init) => slides.fetch(url.toString(), init) });
  try {
    await s.connected();
    const deck = await courseDeck();
    const before = s.google.length;
    const refused = async (init: RequestInit, token = tokenA) => (await s.call(PATH, token, init)).status;
    assert.equal(await refused(post({ deck: { ...deck, template: "dark-keynote" } })), 400, "an unknown template");
    assert.equal(await refused(post({ deck: { ...deck, slides: [] } })), 400, "an empty deck");
    assert.equal(await refused(post({ deck: "not a deck" })), 400);
    assert.equal(await refused(post({ deck, extra: 1 })), 400, "unknown keys");
    assert.equal(await refused(post({ deck }, { origin: "https://evil.example", "content-type": "application/json" })), 403);
    assert.equal(await refused(post({ deck }, { origin, "content-type": "text/plain" })), 415);
    assert.equal(await refused({ method: "GET" }), 405);
    assert.equal(await refused(post({ deck }), "e".repeat(32) + "_" + "f".repeat(64)), 401);
    assert.equal(s.google.length, before, "no refused request reached Google");
  } finally { s.close(); }
  const off = await setup({ configured: false });
  try {
    const response = await off.call(PATH, tokenA, post({ deck: await courseDeck() }));
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { status: "unavailable", reason: "oauth_app_not_configured" });
  } finally { off.close(); }
});

// A large study page outlines to a deck well past the old 64 KiB body cap (SK03.14 measured ~155 KB for 20 units × 12
// bullets). Such a deck exports whole; only a body past the named limit is refused, by name, before any Google call.
async function bigDeck(slidesCount: number) {
  const deck = await courseDeck();
  const key = deck.sources[0]!.key;
  const long = "그래프 탐색에서 너비 우선 탐색은 시작 정점에서 가까운 정점부터 차례로 방문하며 큐를 사용하고, 깊이 우선 탐색은 한 경로를 끝까지 따라간 뒤 되돌아오며 스택이나 재귀를 사용한다는 점을 강의 자료 근거와 함께 정리한다";
  const extra = Array.from({ length: slidesCount }, (_, i) => ({ id: `extra-${i + 1}`, type: "content" as const, kicker: "자료구조",
    title: `추가 정리 ${i + 1}`, bullets: Array.from({ length: 6 }, (_, j) => ({ text: `${i + 1}.${j + 1} ${long}`, sources: [key] })) }));
  const closing = deck.slides.findIndex(s => s.type === "closing");
  return { ...deck, slides: [...deck.slides.slice(0, closing), ...extra, ...deck.slides.slice(closing)] };
}

test("SK03.7 route: a realistic large study deck (>155 KB) exports whole; a body past 1 MiB is refused by name", async () => {
  const slides = fakeSlides();
  const s = await setup({ api: (url, init) => slides.fetch(url.toString(), init) });
  try {
    await s.connected();
    const large = await bigDeck(80), body = JSON.stringify({ deck: large });
    assert.ok(Buffer.byteLength(body) > 155_000, `the fixture is a large deck (${Buffer.byteLength(body)} bytes)`);
    const response = await s.call(PATH, tokenA, { method: "POST", headers: { origin, "content-type": "application/json" }, body });
    assert.equal(response.status, 200);
    const answer = await response.json();
    assert.deepEqual(answer.readback, { result: "PASSED", mismatches: [] });
    assert.equal(slides.slides.length, large.slides.length, "every slide of the large deck was created");
    const before = slidesCalls(s.google).length;
    const huge = JSON.stringify({ deck: await bigDeck(1300) });
    assert.ok(huge.length > 1024 * 1024);
    const refused = await s.call(PATH, tokenA, { method: "POST", headers: { origin, "content-type": "application/json" }, body: huge });
    assert.equal(refused.status, 413);
    assert.deepEqual(await refused.json(), { status: "bad_request", reason: "deck_too_large" });
    assert.equal(slidesCalls(s.google).length, before, "a refused deck reaches no Google API");
  } finally { s.close(); }
});
