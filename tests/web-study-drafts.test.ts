import assert from "node:assert/strict";
import test from "node:test";
import { createLiveSource } from "../apps/web/src/live/source.js";
import type { StudentConnectionView } from "../apps/web/src/core/types.js";
import type { DraftPage } from "../apps/web/src/live/study-drafts.js";

const connection: StudentConnectionView = { state: "connected", loginId: "synthetic", credential: "sealed",
  verification: { status: "verified", reason: null }, collection: { status: "not_started", reason: null }, updatedAt: null };
const pin = { artifactId: "study-page/test/1", revisionId: "r1" };
const row: DraftPage["drafts"][number] = { draft: pin, title: "Synthetic", overview: "", courseKey: "test", weekKey: "1",
  state: "draft", observedAt: "2026-09-01T00:00:00Z", publication: null, units: [], violations: [] };
const page = (drafts: DraftPage["drafts"]) => Response.json({ drafts, cursor: null });
const controller = (fetcher: typeof fetch) => createLiveSource({} as HTMLElement, async () => ({ kind: "view", view: connection }), undefined, undefined, fetcher);

test("an account change discards a pending list and prevents a stale confirm", async () => {
  let reply!: (response: Response) => void;
  const source = controller(() => new Promise(resolve => { reply = resolve; }));
  const loaded = source.load();
  await Promise.resolve();
  source.account("changing");
  reply(page([row]));
  await loaded;
  assert.equal(source.snapshot().studyDrafts, undefined);
  assert.equal(await source.confirmStudy!(pin), false);
});

test("the published pin must appear on the same reviewed draft revision on readback", async () => {
  const publication = { artifactId: "study-pub/test/1", revisionId: "p1" };
  const replies = [page([row]), Response.json({ publication }), page([{ ...row, publication, draft: { ...pin, revisionId: "r2" } }])];
  const source = controller(async () => replies.shift()!);
  await source.load();
  assert.equal(await source.confirmStudy!(pin), false);
  assert.equal(source.snapshot().studyDrafts?.drafts[0]?.draft.revisionId, "r2");
  assert.equal(replies.length, 0);
});

test("forbidden overview clears visible drafts and disables manual reload", async () => {
  let calls = 0;
  const source = controller(async () => { calls++; return page([row]); });
  await source.load();
  source.overview({ status: "forbidden" });
  assert.equal(source.snapshot().studyDrafts, undefined);
  await source.pageStudy!();
  assert.equal(await source.confirmStudy!(pin), false);
  assert.equal(calls, 1);
});
