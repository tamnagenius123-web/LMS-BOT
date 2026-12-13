import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import type { Artifact } from "../packages/contracts/src/artifacts.js";
import type { CollectionSnapshot } from "../packages/contracts/src/collection.js";
import { NoticeClassificationStore } from "../workers/digest/src/notice-classification.js";
import { NoticeDigestStore } from "../workers/digest/src/notice-digest.js";
import { studentCollectionFixture, COLLECTION_TERM } from "./student-collection-fixture.js";

// U91: a notice whose body is only an image is never judged from markup: no paid call, no date from its alt text.
const POSTER = '<p><img src="https://school.synthetic.invalid/files/9/preview" alt="중간고사는 2099년 3월 10일 18시 시험"></p>';
const MIXED = '<p>보강은 2099년 3월 12일 18시입니다.</p><p><img src="https://school.synthetic.invalid/p.png" alt="2099년 3월 20일 행사"></p>';

async function collected(t: TestContext, body: string) {
  t.mock.method(globalThis, "fetch", async () => { throw new Error("external network forbidden"); });
  const f = studentCollectionFixture({ courses: 2, bodies: { "101": body } }); t.after(f.close);
  const cookie = await f.connect(), owner = await f.owner(cookie);
  const result = await (await f.request("/api/student/collect", cookie, {})).json();
  const snapshot = await f.vault.readRevision(result.collection.result.snapshotRef) as Artifact<CollectionSnapshot>;
  return { f, cookie, owner, source: snapshot.data.results[0]!.snapshot.newRevisionRefs[0]! };
}
const counting = () => {
  const calls: string[] = [];
  return { calls, model: { async generate(request: { input: string; effort: "medium" }) {
    calls.push(request.input);
    return { provider: "openai", model: "synthetic", effort: request.effort,
      text: JSON.stringify({ categories: [{ kind: "general", start: 0, end: 1 }], urgency: { level: "unspecified", spans: [] } }),
      receipt: { providerRequestId: "synthetic", inputTokens: 3, outputTokens: 5, accountedUSD: 0.001, accounting: "conservative-upper-bound" as const } };
  } } };
};

test("an image-only notice is refused with a named reason before any paid model call", async t => {
  const { f, owner, source } = await collected(t, POSTER), paid = counting();
  const store = new NoticeClassificationStore({ vault: f.vault, modelProfileRevision: "synthetic", release: "test",
    now: () => "2099-01-02T00:00:00Z", model: paid.model as never });
  const result = await store.classify({ ...owner, source, runId: "u91" });
  assert.equal(paid.calls.length, 0, "no paid call for a body with no readable text");
  assert.deepEqual(result, { status: "refused", reason: "the body has no readable text: it is only an image or embedded media" });
});

test("dates are read only from text the student can read, never from an image's alt text", async t => {
  for (const [body, expected] of [[POSTER, []], [MIXED, ["2099년 3월 12일 18시"]]] as const) {
    const { f, cookie, owner, source } = await collected(t, body);
    const extracted = await new NoticeDigestStore({ vault: f.vault, now: () => "2099-01-02T00:00:00Z", release: "test" } as never)
      .extract({ ...owner, source, runId: "u91" });
    assert.equal(extracted.status, "extracted");
    assert.deepEqual(extracted.status === "extracted" && extracted.detail.candidates.map(c => c.text), [...expected], "digest candidates");
    const dates = await (await f.request("/api/student/course-notices", cookie, { action: "dates", requestId: crypto.randomUUID(),
      courseKey: COLLECTION_TERM + "/SYN-101/01" })).json();
    assert.deepEqual(dates.sources.flatMap((s: { dates: { text: string }[] }) => s.dates.map(d => d.text)), [...expected], "course date candidates");
  }
});

test("the inbox says an image-only notice is an image to check in the LMS, and a text notice says nothing of the kind", async t => {
  const { f, cookie } = await collected(t, POSTER);
  const response = await f.request("/api/student/inbox", cookie, { requestId: crypto.randomUUID() });
  assert.equal(response.status, 200);
  const view = await response.json();
  const rows = view.courses.flatMap((c: { items: { title: string; unreadable?: string; classification: unknown }[] }) => c.items);
  const poster = rows.find((row: { unreadable?: string }) => row.unreadable);
  assert.equal(poster?.unreadable, "image");
  assert.equal(poster?.classification, null);
  assert.ok(rows.some((row: { unreadable?: string }) => !("unreadable" in row)), "the course's other, text notices carry no mark");
});
