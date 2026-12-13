import test from "node:test";
import assert from "node:assert/strict";
import type { Artifact } from "../packages/contracts/src/artifacts.js";
import type { PortableCookie } from "../packages/contracts/src/browser-auth-state.js";
import type { CollectionSnapshot, RawItem } from "../packages/contracts/src/collection.js";
import { resolveCollectorEnv } from "../workers/collector/src/index.js";
import { ssuStudentCollectionSources, type HttpFetch, type SchoolAuthStatePort } from "../workers/collector/src/session-fetch.js";
import { studentCollectionFixture } from "./student-collection-fixture.js";

// BA12.1 slice 3: the session adapter composed into the existing student
// collection flow. Only SSU responses are synthetic (shaped like the BA11
// register); the gateway, collector, timetable and vault paths are the real ones.
const CANVAS = "https://canvas.ssu.ac.kr";
const cookie = (name: string, domain: string): PortableCookie =>
  ({ name, value: `fixture-${name}`, domain, path: "/", expires: -1, size: 0, httpOnly: true, secure: true, session: true });
const JAR = [cookie("_normandy_session", "canvas.ssu.ac.kr"), cookie("laravel_token", "lms.ssu.ac.kr")];
const JSON_TYPE = { "content-type": "application/json" };

function ssu(courseIds: readonly string[]) {
  const calls: string[] = [];
  const routes = new Map<string, unknown>([["https://lms.ssu.ac.kr/session/status", { authenticated: true, ttl: 7200 }]]);
  for (const id of courseIds) {
    routes.set(`${CANVAS}/api/v1/courses/${id}/discussion_topics?only_announcements=true&per_page=50`, [{ id: Number(id) * 10,
      title: `Notice ${id}`, message: `<p>Synthetic notice for ${id}</p>`, posted_at: "2099-01-02T00:00:00Z", attachments: [],
      html_url: `${CANVAS}/courses/${id}/discussion_topics/${Number(id) * 10}` }]);
    routes.set(`${CANVAS}/api/v1/courses/${id}/assignments?per_page=50`, []);
  }
  const fetch: HttpFetch = async url => {
    calls.push(url);
    return routes.has(url) ? Response.json(routes.get(url), { headers: JSON_TYPE })
      : new Response("", { status: 404, headers: { "content-type": "text/plain" } });
  };
  return { fetch, calls };
}
const authState = (jar: readonly PortableCookie[] | null): SchoolAuthStatePort =>
  ({ open: async owner => jar && { owner, cookies: jar } });

test("opening the session sources yields the Canvas source and LMS probe, and no timetable capture", async () => {
  const s = ssu(["1001"]), owner = { tenantId: "t1", userId: "u1" };
  assert.equal(await ssuStudentCollectionSources({ fetch: s.fetch, authState: authState(null) }).open(owner), null);
  const opened = await ssuStudentCollectionSources({ fetch: s.fetch, authState: authState(JAR) }).open(owner);
  assert.ok(opened);
  assert.deepEqual(opened.owner, owner);
  // No join key from a u-Saint cell to a Canvas course was observed: no capture is offered.
  assert.equal(opened.timetable, undefined);
  assert.equal(await opened.current(), true);
  const page = await opened.source.list({ tenantId: "t1", courseKey: "k", sourceId: "1001", service: "canvas" }, null);
  assert.deepEqual(page.items.map(item => item.itemId), ["announcement:10010"]);
});

test("resolveCollectorEnv composes the session sources only from a bound auth-state port, and an injected source wins", () => {
  const s = ssu([]);
  assert.equal(resolveCollectorEnv({}).STUDENT_COLLECTION_SOURCE, undefined);
  assert.ok(resolveCollectorEnv({ SCHOOL_AUTH_STATE: authState(JAR), SCHOOL_FETCH: s.fetch }).STUDENT_COLLECTION_SOURCE);
  const injected = { open: async () => null };
  assert.equal(resolveCollectorEnv({ SCHOOL_AUTH_STATE: authState(JAR), STUDENT_COLLECTION_SOURCE: injected })
    .STUDENT_COLLECTION_SOURCE, injected);
});

test("with only the session adapter bound, the student path still reports the school connection unready", async t => {
  const f = studentCollectionFixture(); t.after(f.close);
  const s = ssu([]);
  const cookie = await f.connect();
  delete f.collectorEnv.STUDENT_COLLECTION_SOURCE;
  f.collectorEnv.SCHOOL_AUTH_STATE = authState(JAR);
  f.collectorEnv.SCHOOL_FETCH = s.fetch;
  const binding = f.env.COLLECTOR!;
  let answered: Response | undefined;
  f.env.COLLECTOR = { async fetch(request) { const result = await binding.fetch(request); answered = result.clone(); return result; } };
  const body = await (await f.request("/api/student/collect", cookie, {})).json();
  assert.notEqual(body.collection.status, "collected");
  assert.equal(body.collection.result, undefined);
  assert.equal(answered!.status, 503);
  assert.match((await answered!.json()).reason, /학교 시간표와 자료를 읽는 연결이 아직 준비되지 않았어요/);
  assert.deepEqual(s.calls, []);
});

test("given a timetable capture, the session adapter collects real-shaped Canvas notices through the student flow", async t => {
  const f = studentCollectionFixture(); t.after(f.close);
  const s = ssu(["1001", "1002"]);
  const cookie = await f.connect(), owner = await f.owner(cookie);
  const sources = ssuStudentCollectionSources({ fetch: s.fetch, authState: authState(JAR) });
  f.collectorEnv.STUDENT_COLLECTION_SOURCE = { async open(who) {
    const opened = await sources.open(who);
    // Test stand-in for the unobserved timetable join: the fixture capture with
    // its mappings pointed at Canvas course ids. Production has no such mapping.
    return opened && { ...opened, async timetable() {
      const value = f.capture(who.tenantId, who.userId);
      return { term: value.term, capture: value.capture,
        mappings: value.mappings.map((m, i) => ({ ...m, sourceId: ["1001", "1002"][i]! })) };
    } };
  } };
  const body = await (await f.request("/api/student/collect", cookie, {})).json();
  assert.equal(body.collection.result.status, "collected");
  const snapshot = await f.vault.readHead(owner.tenantId, body.collection.result.snapshotRef.artifactId) as Artifact<CollectionSnapshot>;
  const refs = snapshot.data.results.flatMap(result => result.snapshot.artifactRefs);
  assert.equal(refs.length, 2);
  const originals = await Promise.all(refs.map(ref => f.vault.readHead(ref.tenantId, ref.artifactId) as Promise<Artifact<RawItem>>));
  assert.deepEqual(originals.map(raw => [raw.data.sourceId, raw.data.body, raw.data.sourceLocator]).sort(), [
    ["1001", "<p>Synthetic notice for 1001</p>", `${CANVAS}/courses/1001/discussion_topics/10010`],
    ["1002", "<p>Synthetic notice for 1002</p>", `${CANVAS}/courses/1002/discussion_topics/10020`],
  ]);
  assert.ok(s.calls.includes("https://lms.ssu.ac.kr/session/status"));
});
