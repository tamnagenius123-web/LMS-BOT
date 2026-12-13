import assert from "node:assert/strict";
import test from "node:test";
import type { ModelPort } from "../packages/contracts/src/model.js";
import type { StudentCollectionAuthority } from "../packages/contracts/src/student-collection.js";
import { studyService } from "../workers/study/src/index.js";
import { kstCollectionWeek, roundStudyPacks } from "../workers/study/src/round-evidence.js";
import { runStudyDraftsAfterCollection } from "../workers/gateway/src/collection-study-drafts.js";
import { COLLECTION_TERM, studentCollectionFixture } from "./student-collection-fixture.js";
import { studentCollectionAuthority } from "../workers/gateway/src/student-collection-authority.js";
import type { Artifact, ArtifactRef } from "../packages/contracts/src/artifacts.js";
import type { TranscriptData } from "../packages/contracts/src/speech.js";
import type { VaultStore } from "../packages/vault/src/vault-store.js";

// U78: a fake lecture-pipeline writer. It commits a Transcript the way media-stitch stores one (derived, its bundle first in
// inputRefs, at transcript/<course>/<item>); a partial one has a gap where no text was transcribed.
const SPOKEN = "교수: 프로세스와 스레드의 차이는 시험에 나옵니다.";
async function writeTranscript(vault: VaultStore, owner: { tenantId: string }, courseKey: string, opts:
  { status?: "complete" | "partial"; producer?: string; itemId?: string; text?: string } = {}): Promise<ArtifactRef> {
  const itemId = opts.itemId ?? "video-1", status = opts.status ?? "complete", text = opts.text ?? SPOKEN;
  const segments = [{ index: 0, startSeconds: 0, endSeconds: 60, text, chunk: { tenantId: owner.tenantId, artifactId: "chunk", revisionId: "c1" } }];
  const data = { itemId, courseKey, contentId: "content-1", status, text, segments,
    gaps: status === "partial" ? [{ index: 1, startSeconds: 60, endSeconds: 120, reason: "chunk failed" }] : [],
    accountedUSD: 0, completeness: { expected: status === "partial" ? 2 : 1, present: [0], missing: status === "partial" ? [1] : [] },
    occurrence: null, wordTimeFlags: [] } as unknown as TranscriptData;
  const bundle = await writeBundle(vault, owner, courseKey, itemId);
  const artifactId = `transcript/${courseKey}/${itemId}`, previous = await vault.headRevision(owner.tenantId, artifactId);
  const artifact: Artifact<TranscriptData> = { schemaVersion: "1", tenantId: owner.tenantId, artifactId,
    revisionId: "t-" + crypto.randomUUID(), kind: "Transcript", courseKey, observedAt: "2099-01-02T00:00:00Z", contentHash: "h",
    provenance: { state: "derived", method: "transcript stitching and timestamp index (F3-R6)" }, state: status,
    producer: { pluginId: opts.producer ?? "media-stitch", version: "0.1.0", runId: "fake", release: "fixture" },
    inputRefs: [bundle], evidenceRefs: [], data };
  await vault.putArtifact(artifact); await vault.commitHead(artifact, previous);
  return { tenantId: owner.tenantId, artifactId, revisionId: artifact.revisionId };
}
// U89: the lecture's media bundle head, as the download and audio steps commit it (a failed download is a failed record).
async function writeBundle(vault: VaultStore, owner: { tenantId: string }, courseKey: string, itemId = "video-1",
  state: "partial" | "failed" = "partial"): Promise<ArtifactRef> {
  const artifactId = `media-bundle/${courseKey}/${itemId}`, previous = await vault.headRevision(owner.tenantId, artifactId);
  const artifact: Artifact<unknown> = { schemaVersion: "1", tenantId: owner.tenantId, artifactId, revisionId: "b-" + crypto.randomUUID(),
    kind: "MediaBundle", courseKey, observedAt: "2099-01-02T00:00:00Z", contentHash: "b", provenance: { state: "derived", method: "fixture" },
    state, producer: { pluginId: "media-download", version: "0.1.0", runId: "fake", release: "fixture" }, inputRefs: [], evidenceRefs: [],
    data: { itemId, courseKey, failure: state === "failed" ? "transport error" : null } };
  await vault.putArtifact(artifact); await vault.commitHead(artifact, previous);
  return { tenantId: owner.tenantId, artifactId, revisionId: artifact.revisionId };
}
const COURSE_101 = COLLECTION_TERM + "/SYN-101/01";

test("a collection week starts on the Monday in Korea", () => {
  assert.equal(kstCollectionWeek("2026-11-29T14:59:59Z"), "수집주-2026-11-23");
  assert.equal(kstCollectionWeek("2026-11-29T15:00:00Z"), "수집주-2026-11-30");
});

test("private study evidence requires a committed course snapshot and a current personal grant", async t => {
  const f = studentCollectionFixture(); t.after(f.close);
  const cookie = await f.connect(), owner = await f.owner(cookie);
  const receipt = (await (await f.request("/api/student/collect", cookie, {})).json()).collection.result;
  const packs = await roundStudyPacks(f.objects, owner, receipt.snapshotRef);
  assert.equal(packs.length, 2);
  const peer = { tenantId: "app:" + "e".repeat(32), userId: "app:" + "e".repeat(32) };
  assert.deepEqual(await roundStudyPacks(f.objects, peer, receipt.snapshotRef), []);
  assert.deepEqual(await roundStudyPacks(f.objects, owner, { ...receipt.snapshotRef, revisionId: "other" }), []);
  for (const key of await f.objects.list("memory/" + encodeURIComponent(owner.tenantId) + "/observed-originals/")) await f.objects.delete(key);
  assert.deepEqual(await roundStudyPacks(f.objects, owner, receipt.snapshotRef), []);
});

// U78 (F5-R1): a course week's finished lecture transcripts join that week's study pack, beside the collected items.
test("a finished transcript of the course's own lecture joins its week's pack; an unfinished, foreign or other-course one does not", async t => {
  const f = studentCollectionFixture({ videos: ["101"] }); t.after(f.close);
  const cookie = await f.connect(), owner = await f.owner(cookie);
  const receipt = (await (await f.request("/api/student/collect", cookie, {})).json()).collection.result;
  const course = async () => (await roundStudyPacks(f.objects, owner, receipt.snapshotRef)).find(p => p.courseKey === COURSE_101)!;
  const before = await course();
  assert.equal(before.members.length, 1, "the video item itself is not a study source");
  // A transcript by another producer, or for an item this course does not list, never joins.
  await writeTranscript(f.vault, owner, COURSE_101, { producer: "someone-else" });
  await writeTranscript(f.vault, owner, COURSE_101, { itemId: "video-unlisted" });
  assert.deepEqual((await course()).members, before.members);
  const finished = await writeTranscript(f.vault, owner, COURSE_101);
  const pack = await course();
  assert.equal(pack.weekKey, before.weekKey, "the transcript joins the week its lecture item is grouped in");
  assert.deepEqual(pack.members, [...before.members, finished].sort((a, b) => JSON.stringify([a.tenantId, a.artifactId, a.revisionId])
    < JSON.stringify([b.tenantId, b.artifactId, b.revisionId]) ? -1 : 1));
  // A partial transcript (U60) is a finished revision too; its gaps carry no text to cite.
  const partial = await writeTranscript(f.vault, owner, COURSE_101, { status: "partial" });
  assert.ok((await course()).members.some(m => m.revisionId === partial.revisionId));
  const peer = { tenantId: "app:" + "e".repeat(32), userId: "app:" + "e".repeat(32) };
  assert.deepEqual(await roundStudyPacks(f.objects, peer, receipt.snapshotRef), []);
});

test("a newly finished transcript rebuilds its week's draft once, at the next collection, and an unchanged pack never rebuilds", async t => {
  const f = studentCollectionFixture({ videos: ["101"] }); t.after(f.close);
  const cookie = await f.connect(), owner = await f.owner(cookie);
  const authority: StudentCollectionAuthority = { ...owner, generation: 1, sessionDigest: "a".repeat(64) };
  const built: { courseKey: string; members: ArtifactRef[] }[] = [];
  let modelCalls = 0;
  const counted: ModelPort = { generate: request => { modelCalls++; return model.generate(request); } };
  const study = { async fetch(request: Request) {
    const body = await request.clone().json();
    built.push({ courseKey: body.input.courseKey, members: body.input.members });
    return studyService.fetch(request, { VAULT: f.env.VAULT, MODEL: counted });
  } };
  const overview = { async readOverview() { const res = await f.request("/api/student/overview", cookie); return { ...owner, ...await res.json() }; } };
  const run = async (receipt: unknown) => runStudyDraftsAfterCollection({ study, bucket: f.env.VAULT!, overview, owner, authority,
    receipt: receipt as never, authorize: async () => {}, ready: async () => true });
  const collect = async () => { f.reopen(); return (await (await f.request("/api/student/collect", cookie, {})).json()).collection.result; };
  const first = (await (await f.request("/api/student/collect", cookie, {})).json()).collection.result;
  await run(first);
  assert.equal(built.length, 2, "each changed course builds once");
  const transcript = await writeTranscript(f.vault, owner, COURSE_101);
  await run(first);
  assert.equal(built.length, 2, "replaying the same round builds nothing new");
  await run(await collect());
  assert.equal(built.length, 3, "the next collection rebuilds the transcript's week, though no collected item changed");
  assert.equal(built[2]!.courseKey, COURSE_101);
  assert.ok(built[2]!.members.some(m => m.artifactId === transcript.artifactId && m.revisionId === transcript.revisionId));
  const callsAfterRebuild = modelCalls;
  await run(await collect());
  assert.equal(built.length, 3, "an unchanged pack never rebuilds");
  assert.equal(modelCalls, callsAfterRebuild, "and spends no model call (the student's own key pays for each)");
  const { drafts } = await (await f.request("/api/student/study-drafts", cookie, { action: "list", requestId: "read-u78" })).json();
  const draft = drafts.find((d: { courseKey: string }) => d.courseKey === COURSE_101);
  assert.ok(draft.sourceMap.some((ref: ArtifactRef) => ref.artifactId === transcript.artifactId), "the draft cites the transcript");
  const opened = await f.request("/api/student/study-drafts", cookie, { action: "source", requestId: crypto.randomUUID(), draft: draft.draft,
    evidence: { artifactId: transcript.artifactId, revisionId: transcript.revisionId } });
  assert.equal(opened.status, 200);
  assert.equal((await opened.json()).text, SPOKEN);
});

// U89 (ARCHITECTURE §4.4): a transcript is quoted only while it is the transcript of the recording the course serves now,
// as the lecture row already requires (student-lectures.ts): built from the bundle's current head, which is not a failed
// record. A replaced recording (new bundle revision, re-download pending or failed for good) leaves the pack.
test("a transcript of a superseded or failed recording leaves the pack, and its week is rebuilt once without it", async t => {
  const f = studentCollectionFixture({ videos: ["101"] }); t.after(f.close);
  const cookie = await f.connect(), owner = await f.owner(cookie);
  const authority: StudentCollectionAuthority = { ...owner, generation: 1, sessionDigest: "a".repeat(64) };
  const built: ArtifactRef[][] = [];
  const study = { async fetch(request: Request) {
    const body = await request.clone().json();
    if (body.input.courseKey === COURSE_101) built.push(body.input.members);
    return studyService.fetch(request, { VAULT: f.env.VAULT, MODEL: model });
  } };
  const overview = { async readOverview() { const res = await f.request("/api/student/overview", cookie); return { ...owner, ...await res.json() }; } };
  const run = async (receipt: unknown) => runStudyDraftsAfterCollection({ study, bucket: f.env.VAULT!, overview, owner, authority,
    receipt: receipt as never, authorize: async () => {}, ready: async () => true });
  const collect = async () => { f.reopen(); return (await (await f.request("/api/student/collect", cookie, {})).json()).collection.result; };
  const transcript = await writeTranscript(f.vault, owner, COURSE_101);
  const first = (await (await f.request("/api/student/collect", cookie, {})).json()).collection.result;
  const cites = (members: ArtifactRef[] | undefined) => !!members?.some(m => m.artifactId === transcript.artifactId);
  const packOf = async (receipt: { snapshotRef: ArtifactRef }) =>
    (await roundStudyPacks(f.objects, owner, receipt.snapshotRef)).find(p => p.courseKey === COURSE_101)?.members;
  await run(first);
  assert.equal(built.length, 1); assert.ok(cites(built[0]), "the current recording's transcript is quoted");
  // The school replaced the video: a new download is under way (a new bundle head), so the old words are not this lecture's.
  await writeBundle(f.vault, owner, COURSE_101);
  assert.equal(cites(await packOf(first)), false, "a transcript of a superseded bundle revision is not quoted");
  // ...and the new download failed for good: the head is a failed record (download.ts), still no transcript to quote.
  await writeBundle(f.vault, owner, COURSE_101, "video-1", "failed");
  const second = await collect();
  assert.equal(cites(await packOf(second)), false, "a failed recording has no transcript to quote");
  await run(second);
  assert.equal(built.length, 2, "the week is rebuilt once, without the stale quote, though no collected item changed");
  assert.equal(cites(built[1]), false);
  await run(await collect());
  assert.equal(built.length, 2, "and not again while nothing changes");
});

const model: ModelPort = { async generate(request) {
  const payload = JSON.parse(request.input);
  let value: unknown = { title: "Study draft", overview: "Summary" };
  if (request.task === "study-outline") value = { units: [{ unitId: "one", header: "Evidence",
    memberArtifactIds: payload.members.map((m: { artifactId: string }) => m.artifactId), expectedSelfTest: 0, expectedCheckpoints: 0 }] };
  if (request.task === "study-unit") {
    const source = payload.sources[0];
    value = { cue: "Review", blocks: [{ kind: "body", text: "Review the reading", locator: source.locator,
      evidence: { artifactId: source.artifactId, revisionId: source.revisionId, anchor: { kind: "body" } } }],
      summary: "Summary", readCheck: "Ready?", selfTest: [], checkpoints: [],
      // U51.2: one keyword marker, verbatim from its source (the builder re-reads it)
      markers: [{ kind: "keyword", text: String(source.text).slice(0, 2), evidence: { artifactId: source.artifactId, revisionId: source.revisionId, anchor: { kind: "body" } } }] };
  }
  return { provider: "openai", model: "fixture", effort: request.effort, text: JSON.stringify(value),
    receipt: { providerRequestId: request.requestId, inputTokens: 1, outputTokens: 1, accountedUSD: 0, accounting: "conservative-upper-bound" } };
} };

test("student collect dispatches through STUDY with its own current session and an available generation grant", async t => {
  const f = studentCollectionFixture(); t.after(f.close);
  const cookie = await f.connect(), owner = await f.owner(cookie);
  const secrets = f.env.USER_SECRET!;
  let funded = false, sent = 0;
  // The school and the payer are fixtures. The gateway still verifies the issuing session, connection generation,
  // enrollment and actual stored originals on every round; there is no direct call to the post-collection helper.
  f.env.USER_SECRET = { ...secrets, get(id) {
    const secret = secrets.get(id);
    return new Proxy(secret, { get(target, key) {
      if (key === "domainPaidReady") return async (a: StudentCollectionAuthority, action: string) =>
        funded && action === "study-page-builder.build" && await studentCollectionAuthority(f.env).current(a);
      const value = Reflect.get(target, key, target);
      return typeof value === "function" ? value.bind(target) : value;
    } });
  } };
  f.env.STUDY = { async fetch(request) {
    const envelope = await request.clone().json();
    assert.equal(envelope.authority.tenantId, owner.tenantId);
    assert.equal(await studentCollectionAuthority(f.env).current(envelope.authority), true);
    sent++; return studyService.fetch(request, { VAULT: f.env.VAULT, MODEL: model });
  } };
  const collect = async () => (await (await f.request("/api/student/collect", cookie, {})).json()).collection;
  f.faults.set("synthetic-source-102", "unavailable");
  assert.equal((await collect()).status, "blocked"); assert.equal(sent, 0);
  funded = true; f.faults.clear();
  assert.equal((await collect()).status, "committed");
  assert.ok(sent > 0);
  const list = await f.request("/api/student/study-drafts", cookie, { action: "list", requestId: "actual-drafts" });
  assert.equal(list.status, 200);
  const drafts = (await list.json()).drafts;
  assert.equal(drafts.length, sent);
  assert.ok(drafts.every((d: { state: string }) => d.state === "draft"));
  const first = sent;
  assert.equal((await collect()).status, "committed"); assert.equal(sent, first);
});

test("withdrawn source access between model stages prevents further generation and publication", async t => {
  const f = studentCollectionFixture(); t.after(f.close);
  const cookie = await f.connect(), owner = await f.owner(cookie);
  const receipt = (await (await f.request("/api/student/collect", cookie, {})).json()).collection.result;
  const tasks: string[] = [];
  const study = { fetch: (request: Request) => studyService.fetch(request, { VAULT: f.env.VAULT, MODEL: {
    async generate(input) {
      tasks.push(input.task);
      for (const key of await f.objects.list("memory/" + encodeURIComponent(owner.tenantId) + "/observed-originals/")) await f.objects.delete(key);
      return model.generate(input);
    },
  } }) };
  await runStudyDraftsAfterCollection({ owner, receipt, study, bucket: f.env.VAULT!, ready: async () => true,
    authority: { ...owner, generation: 1, sessionDigest: "a".repeat(64) }, authorize: async () => {},
    overview: { readOverview: async () => ({ ...owner, ...await (await f.request("/api/student/overview", cookie)).json() }) } });
  assert.deepEqual(tasks, ["study-outline"]);
  assert.deepEqual((await f.vault.listHeadRefsPage(owner.tenantId, "study-page/", undefined, 10)).refs, []);
});

test("a committed collection builds each changed course once and the student reads and confirms the exact evidence", async t => {
  const f = studentCollectionFixture(); t.after(f.close);
  const cookie = await f.connect(), owner = await f.owner(cookie);
  const receipt = (await (await f.request("/api/student/collect", cookie, {})).json()).collection.result;
  const authority: StudentCollectionAuthority = { ...owner, generation: 1, sessionDigest: "a".repeat(64) };
  const sent: string[] = [];
  const study = { async fetch(request: Request) {
    const body = await request.clone().json();
    assert.deepEqual(body.authority, authority);
    sent.push(body.requestId);
    const response = await studyService.fetch(request, { VAULT: f.env.VAULT, MODEL: model });
    const result = await response.clone().json();
    if (result.ok) assert.equal("detail" in result.value, false);
    return response;
  } };
  const overview = { async readOverview() { const res = await f.request("/api/student/overview", cookie); return { ...owner, ...await res.json() }; } };
  const base = { study, bucket: f.env.VAULT!, overview, owner, authority, receipt, authorize: async () => {} };
  await runStudyDraftsAfterCollection({ ...base, ready: async () => false });
  await runStudyDraftsAfterCollection({ ...base, owner: { ...owner, tenantId: "ssu" }, ready: async () => true });
  assert.equal(sent.length, 0);
  // The next collection contains no new revisions. It still resumes the missed study delivery.
  await runStudyDraftsAfterCollection({ ...base, study: { async fetch() { return new Response(null, { status: 503 }); } },
    ready: async () => true });
  f.reopen();
  const next = (await (await f.request("/api/student/collect", cookie, {})).json()).collection.result;
  await runStudyDraftsAfterCollection({ ...base, receipt: next, ready: async () => true });
  await runStudyDraftsAfterCollection({ ...base, ready: async () => true });
  await runStudyDraftsAfterCollection({ ...base, ready: async () => true });
  assert.equal(new Set(sent).size, 2);
  assert.equal(sent.length, 2);
  const read = await f.request("/api/student/study-drafts", cookie, { action: "list", requestId: "read-built" });
  assert.equal(read.status, 200);
  const { drafts } = await read.json();
  assert.equal(drafts.length, 2);
  for (const draft of drafts) {
    assert.equal(draft.state, "draft");
    assert.equal(draft.weekKey, kstCollectionWeek(receipt.finishedAt));
    assert.equal(draft.sourceMap.length, 1);
    // U51.1: the whole unit reaches the student (cue, labelled body blocks, read check), each block with its evidence,
    // and never a source locator (a collected URL may carry a credential-bearing query).
    const unit = draft.units[0];
    assert.equal(unit.cue, "Review");
    assert.equal(unit.readCheck, "Ready?");
    assert.deepEqual(unit.body, [{ kind: "body", text: "Review the reading",
      evidence: { ...draft.sourceMap[0], anchor: { kind: "body" } } }]);
    assert.equal(JSON.stringify(draft).includes("sourceLocator"), false);
    assert.equal(JSON.stringify(unit).includes("locator"), false);
    // Each block's 원문 resolves: the exact stored original behind that evidence, and nothing outside the draft's sources.
    const source = async (evidence: unknown, pin = draft.draft) => f.request("/api/student/study-drafts", cookie,
      { action: "source", requestId: crypto.randomUUID(), draft: pin, evidence });
    const opened = await source({ artifactId: unit.body[0].evidence.artifactId, revisionId: unit.body[0].evidence.revisionId });
    assert.equal(opened.status, 200);
    const original = await f.originals.readObserved(owner, { tenantId: owner.tenantId, ...draft.sourceMap[0] });
    const shown = await opened.json();
    assert.deepEqual(shown, { kind: original!.data.kind, title: original!.data.title, text: original!.data.body,
      observedAt: original!.observedAt, segments: [] });
    // U51.2: markers reach the page with their evidence
    assert.deepEqual(unit.markers, [{ kind: "keyword", text: original!.data.body.slice(0, 2),
      evidence: { ...draft.sourceMap[0], anchor: { kind: "body" } } }]);
    const other = drafts.find((d: typeof draft) => d !== draft)!;
    assert.equal((await source(other.sourceMap[0])).status, 404, "a source outside this draft's sources is never read through it");
    assert.equal((await source(draft.sourceMap[0], { ...draft.draft, revisionId: "forged" })).status, 404);
    assert.ok(await f.originals.readObserved(owner, { tenantId: owner.tenantId, ...draft.sourceMap[0] }));
    assert.equal((await f.request("/api/student/study-drafts", cookie,
      { action: "confirm", requestId: crypto.randomUUID(), draft: draft.draft })).status, 200);
  }
});
