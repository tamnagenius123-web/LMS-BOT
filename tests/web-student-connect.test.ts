import assert from "node:assert/strict";
import test from "node:test";
import {
  describeConnection, loadStudentConnection, mountStudentConnection, parseConnectionView,
  requestStudentCollection, requestStudentDisconnect, submitStudentConnection,
  type StudentConnectionView,
} from "../apps/web/src/student-connect.js";

// BE07 web surface: the connection state machine as the live workspace
// renders it. Every scenario feeds the gateway's wire view shape (the
// shape PR #564's handler produces) through the client and the pure
// presentation mapping — the UI must name what was verified, carry the
// server's reasons verbatim, and never dress a sealed-but-unverified
// connection up as a verified one. Synthetic fixtures only.

const BLOCKED_REASON =
  "live LMS login verification is not bound yet: the session-fetch adapter (BA12.1) is blocked on source observation (BA11), so a sealed credential cannot be checked against the school from the server side";

test("a submitted connection rechecks the session even when the gateway changed it before an unreadable response", async t => {
  class Element extends EventTarget {
    children: Element[] = [];
    value = "";
    setAttribute() {}
    append(...nodes: Element[]) { this.children.push(...nodes); }
    replaceChildren(...nodes: Element[]) { this.children = nodes; }
  }
  const elements = new Map<string, Element>();
  const doc = { createElement(tag: string) { const el = new Element(); elements.set(tag, el); return el; } };
  let session = "first", finish!: () => void;
  const reads: string[] = [], events: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string) => {
    if (url === "/api/student/connect") {
      session = "second";
      await new Promise<void>(resolve => { finish = resolve; });
      return new Response("{");
    }
    reads.push(session);
    return Response.json(view({ state: "connected", loginId: session }));
  });
  const flush = () => new Promise<void>(resolve => setImmediate(resolve));
  mountStudentConnection(doc as unknown as Document, new Element() as unknown as HTMLElement,
    () => events.push("read " + session), () => events.push("hide " + session));
  await flush();
  elements.get("form")!.dispatchEvent(new Event("submit"));
  assert.deepEqual(events, ["hide first"]);
  finish(); await flush();
  assert.deepEqual(events, ["hide first", "read second"]);
  assert.deepEqual(reads, ["first", "second"]);
});

function view(overrides: Partial<StudentConnectionView> = {}): StudentConnectionView {
  return {
    state: "unconnected", loginId: null, credential: "absent",
    verification: { status: "unavailable", reason: null },
    collection: { status: "not_started", reason: null },
    updatedAt: null, ...overrides,
  };
}

test("the wire view parses strictly and malformed payloads are not states", () => {
  const good = view({ state: "connected", loginId: "fixture-student", credential: "sealed" });
  assert.deepEqual(parseConnectionView(JSON.parse(JSON.stringify(good))), good);
  assert.equal(parseConnectionView(null), null);
  assert.equal(parseConnectionView({ ...good, state: "banana" }), null);
  assert.equal(parseConnectionView({ ...good, verification: { status: "ok", reason: null } }), null);
  assert.equal(parseConnectionView({ ...good, collection: { status: "done", reason: null } }), null);
  assert.equal(parseConnectionView({ ...good, loginId: 42 }), null);
  assert.equal(parseConnectionView({ ...good, credential: "stored" }), null);
});

test("unconnected offers the account-connection entry and nothing else", () => {
  const presentation = describeConnection(view());
  assert.match(presentation.headline, /연결되어 있지 않아요/);
  assert.deepEqual(presentation.actions, [{ id: "connect", label: "계정 연결" }]);
});

test("a rejected connection fails with the server's reason verbatim and a retry", () => {
  const reason = "아이디 또는 비밀번호가 올바르지 않습니다.";
  const presentation = describeConnection(view({
    state: "failed", loginId: "fixture-student",
    verification: { status: "rejected", reason },
  }));
  assert.deepEqual(presentation.lines, [reason]);
  assert.deepEqual(presentation.actions.map((a) => a.id), ["retry"]);
});

test("needs-user-action is its own state with the verbatim reason and a way out", () => {
  const reason = "학교 로그인 페이지에서 제출이 멈췄어요.";
  const presentation = describeConnection(view({
    state: "needs_user_action", loginId: "fixture-student", credential: "sealed",
    verification: { status: "needs_user_action", reason },
  }));
  assert.deepEqual(presentation.lines, [reason]);
  assert.deepEqual(presentation.actions.map((a) => a.id), ["retry", "disconnect"]);
});

test("a verified connection says the login was verified and offers collection", () => {
  const presentation = describeConnection(view({
    state: "connected", loginId: "fixture-student", credential: "sealed",
    verification: { status: "verified", reason: null },
  }));
  assert.equal(presentation.headline, "fixture-student 계정이 연결되어 있어요.");
  assert.ok(presentation.lines.includes("학교 로그인이 확인됐어요."));
  assert.deepEqual(presentation.actions, [
    { id: "collect", label: "수집 시작" },
    { id: "disconnect", label: "연결 해제" },
  ]);
});

test("a sealed-but-unverified connection never claims verification and keeps the reason verbatim", () => {
  const presentation = describeConnection(view({
    state: "connected", loginId: "fixture-student", credential: "sealed",
    verification: { status: "unavailable", reason: BLOCKED_REASON },
  }));
  assert.ok(!presentation.lines.some((line) => line.includes("확인됐어요")),
    "an unverified connection must not read as verified");
  assert.ok(presentation.lines.some((line) => line.includes("아직 서버에서 확인하지 못했어요")));
  assert.ok(presentation.lines.includes(BLOCKED_REASON));
});

test("a blocked collection shows the collector's reason verbatim and offers a retry", () => {
  const reason = "worker_unavailable";
  const presentation = describeConnection(view({
    state: "connected", loginId: "fixture-student", credential: "sealed",
    verification: { status: "verified", reason: null },
    collection: { status: "blocked", reason },
  }));
  assert.ok(presentation.lines.includes("수집이 막혀 있어요."));
  assert.ok(presentation.lines.includes(reason));
  assert.deepEqual(presentation.actions[0], { id: "collect", label: "수집 다시 시도" });
});

test("a committed collection reads as completed and can run again", () => {
  const presentation = describeConnection(view({
    state: "connected", loginId: "fixture-student", credential: "sealed",
    verification: { status: "verified", reason: null },
    collection: { status: "committed", reason: null },
  }));
  assert.ok(presentation.lines.includes("수집이 완료됐어요."));
  assert.deepEqual(presentation.actions[0], { id: "collect", label: "다시 수집" });
});

test("the connection readback is same-origin and uncached; failures are unavailable, never unconnected", async () => {
  const fetcher: typeof fetch = async (path, options) => {
    assert.equal(path, "/api/student/connection");
    assert.equal(options?.credentials, "same-origin");
    assert.equal(options?.cache, "no-store");
    return Response.json(view());
  };
  assert.deepEqual(await loadStudentConnection(fetcher), { kind: "view", view: view() });
  const down: typeof fetch = async () => new Response("nope", { status: 503 });
  assert.deepEqual(await loadStudentConnection(down), { kind: "unavailable" });
  const malformed: typeof fetch = async () => Response.json({ state: "connected" });
  assert.deepEqual(await loadStudentConnection(malformed), { kind: "unavailable" });
  const offline: typeof fetch = async () => { throw new Error("fixture down"); };
  assert.deepEqual(await loadStudentConnection(offline), { kind: "unavailable" });
});

test("connect posts the credential once and passes the answered view through", async () => {
  const failed = view({
    state: "failed", loginId: "fixture-student",
    verification: { status: "rejected", reason: "아이디 또는 비밀번호가 올바르지 않습니다." },
  });
  const fetcher: typeof fetch = async (path, options) => {
    assert.equal(path, "/api/student/connect");
    assert.equal(options?.method, "POST");
    assert.deepEqual(JSON.parse(String(options?.body)), { loginId: "fixture-student", password: "fixture-password" });
    return Response.json(failed);
  };
  assert.deepEqual(
    await submitStudentConnection(fetcher, "fixture-student", "fixture-password"),
    { kind: "view", view: failed });
  const badInput: typeof fetch = async () => Response.json({ status: "bad_request" }, { status: 400 });
  assert.deepEqual(
    await submitStudentConnection(badInput, "", ""),
    { kind: "invalid_input" });
  const unbound: typeof fetch = async () => Response.json({ status: "unavailable" }, { status: 503 });
  assert.deepEqual(
    await submitStudentConnection(unbound, "fixture-student", "fixture-password"),
    { kind: "unavailable" });
});

test("collect and disconnect post to their routes and pass the view through", async () => {
  const committed = view({
    state: "connected", loginId: "fixture-student", credential: "sealed",
    verification: { status: "verified", reason: null },
    collection: { status: "committed", reason: null },
  });
  const collectFetcher: typeof fetch = async (path, options) => {
    assert.equal(path, "/api/student/collect");
    assert.equal(options?.method, "POST");
    return Response.json(committed);
  };
  assert.deepEqual(await requestStudentCollection(collectFetcher), { kind: "view", view: committed });
  const disconnectFetcher: typeof fetch = async (path, options) => {
    assert.equal(path, "/api/student/disconnect");
    assert.equal(options?.method, "POST");
    return Response.json(view());
  };
  assert.deepEqual(await requestStudentDisconnect(disconnectFetcher), { kind: "view", view: view() });
  const noSession: typeof fetch = async () => Response.json({ status: "sign_in_required" }, { status: 401 });
  assert.deepEqual(await requestStudentCollection(noSession), { kind: "unavailable" });
});
