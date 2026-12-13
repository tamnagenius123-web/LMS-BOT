import assert from "node:assert/strict";
import test from "node:test";
import type { StudentCollectionResult } from "../packages/contracts/src/student-collection.js";
import {
  describeConnection, loadStudentConnection, mountStudentConnection, parseConnectionView,
  requestStudentCollection, requestStudentDisconnect, submitStudentConnection,
  type StudentConnectionView,
} from "../apps/web/src/student-connect.js";

// BE07 web surface: the connection state machine as the live workspace
// renders it. Every scenario feeds the gateway's wire view shape (the
// shape PR #564's handler produces) through the client and the pure
// presentation mapping — the UI must name what was verified, carry the
// school's rejection reasons verbatim, and never dress a sealed-but-unverified
// connection up as a verified one. Synthetic fixtures only.

const BLOCKED_REASON =
  "live LMS login verification is not bound yet: the session-fetch adapter (BA12.1) is blocked on source observation (BA11), so a sealed credential cannot be checked against the school from the server side";

test("a submitted connection rechecks the session even when the gateway changed it before an unreadable response", async t => {
  class Element extends EventTarget {
    children: Element[] = [];
    value = "";
    setAttribute() {}
    removeAttribute() {}
    setCustomValidity() {}
    dataset: Record<string, string> = {};
    hidden = false;
    append(...nodes: Element[]) { this.children.push(...nodes); }
    replaceChildren(...nodes: Element[]) { this.children = nodes; }
  }
  const elements = new Map<string, Element>();
  const inputs: Element[] = [];
  const doc = { createElement(tag: string) { const el = new Element(); elements.set(tag, el); if (tag === "input") inputs.push(el); return el; } };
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
  for (const input of inputs) input.value = "fixture-value";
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

test("an unavailable submission offers retry without claiming its credential was saved", () => {
  const presentation = describeConnection(view({
    verification: { status: "unavailable", reason: BLOCKED_REASON },
  }), "submission");
  assert.match(presentation.headline, /확인할 수 없어요/);
  assert.deepEqual(presentation.actions.map(action => action.id), ["retry"]);
  assert.doesNotMatch(presentation.lines.join(" "), /저장됐|BA12|adapter/);
  assert.match(presentation.lines.join(" "), /다시 입력/);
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
  assert.equal(presentation.lines[0], reason);
  assert.match(presentation.lines.slice(1).join(" "), /학교 LMS 사이트에 직접 로그인.*마친 뒤/);
  assert.deepEqual(presentation.actions.map((a) => a.id), ["retry", "handoff", "disconnect"], "#833: the handoff is offered");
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

test("a sealed-but-unverified connection offers verification recovery without collection or internal details", () => {
  const presentation = describeConnection(view({
    state: "connected", loginId: "fixture-student", credential: "sealed",
    verification: { status: "unavailable", reason: BLOCKED_REASON },
  }));
  assert.ok(!presentation.lines.some((line) => line.includes("확인됐어요")),
    "an unverified connection must not read as verified");
  assert.match(presentation.headline, /로그인 확인.*기다/);
  assert.ok(presentation.lines.some((line) => line.includes("안전하게 저장")));
  assert.ok(!presentation.lines.includes(BLOCKED_REASON));
  assert.deepEqual(presentation.actions.map(action => action.id), ["retry", "reload", "disconnect"]);
});

test("a blocked collection offers recovery without exposing internal collector details", () => {
  const reason = "worker_unavailable";
  const presentation = describeConnection(view({
    state: "connected", loginId: "fixture-student", credential: "sealed",
    verification: { status: "verified", reason: null },
    collection: { status: "blocked", reason },
  }));
  assert.ok(presentation.lines.some(line => line.includes("수집을 마치지 못했어요")));
  assert.ok(!presentation.lines.includes(reason));
  assert.deepEqual(presentation.actions[0], { id: "collect", label: "수집 다시 시도" });
  assert.ok(presentation.actions.some(action => action.id === "retry"));
});

function roundResult(status: StudentCollectionResult["status"], courses: StudentCollectionResult["courses"]): StudentCollectionResult {
  return { roundId: "synthetic-round", snapshotRef: { tenantId: "synthetic-tenant", artifactId: "snapshot", revisionId: "1" }, status, courses };
}
/** These fixtures key courses by their names; the timetable names them so (DP04.5: a key is never shown itself). */
const named = (key: string) => ["수학", "미술", "과학"].includes(key) ? key : undefined;
function collectedView(result: StudentCollectionResult): StudentConnectionView {
  return view({ state: "connected", loginId: "fixture-student", credential: "sealed",
    verification: { status: "verified", reason: null },
    collection: { status: result.status === "collected" ? "committed" : "blocked", reason: null, result } });
}

test("stored round results survive wire parsing and malformed results never become successful views", () => {
  const good = collectedView(roundResult("collected", [{ courseKey: "수학", status: "collected" }]));
  assert.deepEqual(parseConnectionView(JSON.parse(JSON.stringify(good))), good);
  assert.equal(parseConnectionView({ ...good, collection: { ...good.collection, result: { status: "collected" } } }), null);
  assert.equal(parseConnectionView({ ...good, collection: { ...good.collection, result: null } }), null);
  assert.equal(parseConnectionView({ ...good, collection: { ...good.collection, status: "blocked" } }), null);
});

test("stored round status and each course outcome are shown separately with appropriate recovery", () => {
  for (const [status, courses, headline, actionIds] of [
    ["collected", [{ courseKey: "수학", status: "collected" }], /수집이 완료/, ["collect", "disconnect"]],
    ["partial", [{ courseKey: "수학", status: "collected" }, { courseKey: "미술", status: "failed", fault: "source_unavailable" }], /일부 과목.*수집/, ["collect", "disconnect"]],
    ["awaiting-auth", [{ courseKey: "미술", status: "awaiting-auth", fault: "reauth_required" }], /로그인 확인.*필요/, ["retry", "handoff", "reload", "disconnect"]],
    ["failed", [{ courseKey: "미술", status: "failed", fault: "source_unavailable" }], /수집을 마치지 못/, ["collect", "disconnect"]],
  ] as const) {
    const presentation = describeConnection(collectedView(roundResult(status, courses)), "session", named);
    assert.match(presentation.headline, headline);
    assert.deepEqual(presentation.actions.map(action => action.id), actionIds);
    assert.ok(presentation.lines.some(line => line.includes(courses[0]!.courseKey)));
    assert.doesNotMatch(presentation.lines.join(" "), /source_unavailable|reauth_required/);
  }
  const mixed = describeConnection(collectedView(roundResult("partial", [
    { courseKey: "수학", status: "collected" }, { courseKey: "미술", status: "awaiting-auth", fault: "reauth_required" },
    { courseKey: "과학", status: "failed", fault: "request_budget_exhausted" },
  ])), "session", named);
  assert.match(mixed.lines.join(" "), /수학: 수집 완료/);
  assert.match(mixed.lines.join(" "), /미술: 로그인 확인 필요/);
  assert.match(mixed.lines.join(" "), /과학: 수집 실패/);
  assert.ok(mixed.actions.some(action => action.id === "collect"));
  assert.ok(mixed.actions.some(action => action.id === "retry"));
});

test("a partial snapshot with saved artifacts does not claim any failed course finished", () => {
  const presentation = describeConnection(collectedView(roundResult("partial", [
    { courseKey: "수학", status: "failed", fault: "page_limit_reached" },
  ])), "session", named);
  assert.match(presentation.headline, /일부/);
  assert.doesNotMatch(presentation.headline, /마쳤|완료/);
  assert.match(presentation.lines.join(" "), /수학: 수집 실패/);
  assert.match(presentation.lines.join(" "), /다음 수집에서 이어서/);
});

test("a failed new attempt shows failure before the retained previous completed round", async () => {
  const previous = { ...roundResult("collected", [{ courseKey: "수학", status: "collected" }]), sequence: 2 };
  const failed = collectedView(previous);
  failed.collection = { status: "blocked", reason: "source_unavailable", result: previous };
  const read = await requestStudentCollection(async () => Response.json(failed));
  assert.deepEqual(read, { kind: "view", view: failed });
  const presentation = describeConnection(failed, "session", named);
  assert.match(presentation.headline, /수집을 마치지 못/);
  assert.doesNotMatch(presentation.headline, /완료/);
  assert.match(presentation.lines[0]!, /학교 자료에 접근하지 못/);
  assert.ok(presentation.lines.findIndex(line => /이전에 저장된/.test(line))
    < presentation.lines.findIndex(line => /수학: 수집 완료/.test(line)));
  assert.doesNotMatch(presentation.lines.join(" "), /source_unavailable/);
  assert.deepEqual(presentation.actions[0], { id: "collect", label: "수집 다시 시도" });
});

test("a committed collection without a result stays uncertain and can be retried", () => {
  const presentation = describeConnection(view({
    state: "connected", loginId: "fixture-student", credential: "sealed",
    verification: { status: "verified", reason: null },
    collection: { status: "committed", reason: null },
  }));
  assert.ok(!presentation.lines.includes("수집이 완료됐어요."));
  assert.ok(presentation.lines.includes("이전 수집 결과를 확인할 수 없어요. 다시 수집해 주세요."));
  assert.deepEqual(presentation.actions[0], { id: "collect", label: "다시 수집" });
});

test("the mounted connection panel keeps a receipt-less committed response uncertain", async t => {
  const uncertain = view({ state: "connected", loginId: "fixture-student", credential: "sealed",
    verification: { status: "verified", reason: null },
    collection: { status: "committed", reason: null } });
  t.mock.method(globalThis, "fetch", async (path: string) => {
    assert.equal(path, "/api/student/connection");
    return Response.json(uncertain);
  });
  const ui = mountUi([]);
  await flushUi();
  assert.match(ui.text(), /이전 수집 결과를 확인할 수 없어요/);
  assert.doesNotMatch(ui.text(), /수집이 완료됐어요/);
  assert.deepEqual(ui.actions().map(button => button.textContent), ["다시 수집", "연결 해제"]);
});

test("the connection readback is same-origin and uncached; failures are unavailable, never unconnected", async () => {
  const fetcher: typeof fetch = async (path, options) => {
    assert.equal(path, "/api/student/connection");
    assert.equal(options?.credentials, "same-origin");
    assert.equal(options?.cache, "no-store");
    assert.equal(options?.redirect, "error");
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
    assert.equal(options?.redirect, "error");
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
    assert.equal(options?.redirect, "error");
    return Response.json(committed);
  };
  assert.deepEqual(await requestStudentCollection(collectFetcher), { kind: "view", view: committed });
  const disconnectFetcher: typeof fetch = async (path, options) => {
    assert.equal(path, "/api/student/disconnect");
    assert.equal(options?.method, "POST");
    assert.equal(options?.redirect, "error");
    return Response.json(view());
  };
  assert.deepEqual(await requestStudentDisconnect(disconnectFetcher), { kind: "view", view: view() });
  const noSession: typeof fetch = async () => Response.json({ status: "sign_in_required" }, { status: 401 });
  assert.deepEqual(await requestStudentCollection(noSession), { kind: "sign_in_required" });
});

test("only the exact known HTTP status and error code pair offers account recovery", async () => {
  const readers = [loadStudentConnection, requestStudentCollection, requestStudentDisconnect,
    (fetcher: typeof fetch) => submitStudentConnection(fetcher, "fixture-student", "fixture-password")];
  for (const [status, kind] of [[401, "sign_in_required"], [403, "verification_required"],
    [409, "identity_mapping_required"]] as const) {
    for (const read of readers) {
      assert.deepEqual(await read(async () => Response.json({ status: kind }, { status })), { kind });
      assert.deepEqual(await read(async () => Response.json({ status: "unknown" }, { status })), { kind: "unavailable" });
      assert.deepEqual(await read(async () => Response.json({ status: kind }, { status: 503 })), { kind: "unavailable" });
    }
  }
});

class UiElement extends EventTarget {
  static focused: UiElement | null = null;
  /** The options of the last focus() call (DP03.3 repair r5: the gate's own focus does not scroll). */
  static focusOptions: FocusOptions | undefined = undefined;
  children: UiElement[] = [];
  attributes = new Map<string, string>();
  value = "";
  name = "";
  id = "";
  textContent = "";
  hidden = false;
  noValidate = false;
  validity = "";
  dataset: Record<string, string> = {};
  constructor(readonly tag: string) { super(); }
  setAttribute(name: string, value: string) { this.attributes.set(name, value); }
  removeAttribute(name: string) { this.attributes.delete(name); }
  setCustomValidity(message: string) { this.validity = message; }
  focus(options?: FocusOptions) { UiElement.focused = this; UiElement.focusOptions = options; }
  append(...nodes: UiElement[]) { this.children.push(...nodes); }
  replaceChildren(...nodes: UiElement[]) { this.children = nodes; }
}

const flushUi = () => new Promise<void>(resolve => setImmediate(resolve));
function mountUi(events: string[], onChanged: () => void = () => {}, onChanging: () => void = () => {}) {
  const elements: UiElement[] = [], section = new UiElement("section");
  const doc = { createElement(tag: string) { const element = new UiElement(tag); elements.push(element); return element; } };
  const handle = mountStudentConnection(doc as unknown as Document, section as unknown as HTMLElement,
    () => { events.push("changed"); onChanged(); }, () => { events.push("changing"); onChanging(); });
  return {
    handle, section,
    form: () => elements.find(element => element.tag === "form")!,
    input: (name: string) => elements.find(element => element.name === name)!,
    byId: (id: string) => elements.find(element => element.id === id),
    formAlert: () => elements.find(element => element.tag === "p" && element.attributes.get("role") === "alert"
      && element.id === "live-connect-error")!,
    actions: () => section.children[1]!.children,
    text: () => section.children[0]!.children.map(element => element.textContent).join(" "),
    click(label: RegExp) {
      const button = section.children[1]!.children.find(element => label.test(element.textContent));
      assert.ok(button, "recovery action must be visible");
      button.dispatchEvent(new Event("click"));
    },
  };
}

test("pending students retry verification with the current login and cookie, clearing the password without disconnecting", async t => {
  const events: string[] = [], paths: string[] = [];
  const pending = view({ state: "connected", loginId: "fixture-student", credential: "sealed",
    verification: { status: "unavailable", reason: BLOCKED_REASON } });
  t.mock.method(globalThis, "fetch", async (path: string, options?: RequestInit) => {
    paths.push(path);
    if (path === "/api/student/connect") {
      assert.equal(options?.credentials, "same-origin");
      assert.deepEqual(JSON.parse(String(options?.body)), { loginId: "fixture-student", password: "fixture-password" });
    }
    return Response.json(pending);
  });
  const ui = mountUi(events);
  await flushUi();
  assert.deepEqual(ui.actions().map(button => button.textContent), ["로그인 다시 확인", "상태 다시 확인", "연결 해제"]);
  ui.click(/로그인 다시 확인/);
  assert.equal(ui.form().hidden, false);
  assert.equal(ui.input("loginId").value, "fixture-student");
  ui.input("password").value = "fixture-password";
  ui.form().dispatchEvent(new Event("submit"));
  assert.equal(ui.input("password").value, "");
  assert.deepEqual(events, ["changing"]);
  await flushUi();
  assert.deepEqual(events, ["changing", "changed"]);
  assert.deepEqual(paths, ["/api/student/connection", "/api/student/connect"]);
  assert.equal(ui.form().hidden, true);
  assert.match(ui.text(), /로그인 확인.*기다/);
  assert.deepEqual(ui.actions().map(button => button.textContent), ["로그인 다시 확인"]);
});

for (const status of ["unavailable", "needs_user_action"] as const) {
  test(`a fresh ${status} submission offers only retry, including after invalid input`, async t => {
    const reason = status === "needs_user_action" ? "학교에서 추가 확인을 마쳐 주세요." : BLOCKED_REASON;
    const pending = view({ state: status === "needs_user_action" ? status : "connected",
      loginId: "fixture-student", credential: "sealed", verification: { status, reason } });
    t.mock.method(globalThis, "fetch", async (path: string, init?: RequestInit) => {
      if (path === "/api/student/connection") return Response.json(view());
      assert.equal(path, "/api/student/connect");
      const { loginId } = JSON.parse(String(init?.body));
      return loginId === "fixture-student" ? Response.json(pending) : Response.json({ status: "bad_request" }, { status: 400 });
    });
    const ui = mountUi([]);
    await flushUi();
    ui.click(/계정 연결/);
    const submit = async (loginId: string) => {
      ui.input("loginId").value = loginId;
      ui.input("password").value = "fixture-password";
      ui.form().dispatchEvent(new Event("submit"));
      await flushUi();
    };
    await submit("fixture-student");
    const firstActions = ui.actions().map(button => button.textContent);
    if (status === "needs_user_action") assert.ok(ui.text().includes(reason));
    const retry = status === "needs_user_action" ? "다시 연결하기" : "로그인 다시 확인";
    ui.click(new RegExp(retry));
    await submit("invalid fixture id");
    assert.equal(ui.form().hidden, false);
    // #833: a needs_user_action answer also offers the school-login handoff.
    const expected = status === "needs_user_action" ? [retry, "학교 사이트에서 로그인 마치기"] : [retry];
    assert.deepEqual({ first: firstActions, afterInvalid: ui.actions().map(button => button.textContent) },
      { first: expected, afterInvalid: expected });
  });
}

test("disconnect immediately closes a pending retry form and clears its password while the request is in flight", async t => {
  const events: string[] = [];
  let finish!: () => void;
  t.mock.method(globalThis, "fetch", async (path: string) => {
    if (path === "/api/student/disconnect") {
      await new Promise<void>(resolve => { finish = resolve; });
      return Response.json(view());
    }
    return Response.json(view({ state: "connected", loginId: "fixture-student", credential: "sealed" }));
  });
  const ui = mountUi(events);
  await flushUi();
  ui.click(/로그인 다시 확인/);
  ui.input("password").value = "fixture-password";
  ui.formAlert().textContent = "이전 입력을 확인해 주세요.";
  ui.click(/연결 해제/);
  assert.equal(ui.form().hidden, true);
  assert.equal(ui.input("password").value, "");
  assert.equal(ui.formAlert().textContent, "");
  assert.deepEqual(events, ["changing"]);
  finish();
  await flushUi();
  assert.equal(ui.form().hidden, true);
  assert.equal(ui.input("password").value, "");
  assert.match(ui.text(), /연결되어 있지 않아요/);
  assert.deepEqual(events, ["changing", "changed"]);
});

test("an identity mismatch explains account recovery without retrying credentials or replacing the current login", async t => {
  const paths: string[] = [], events: string[] = [];
  t.mock.method(globalThis, "fetch", async (path: string) => {
    paths.push(path);
    return path === "/api/student/connect"
      ? Response.json({ status: "identity_mapping_required" }, { status: 409 })
      : Response.json(view({ state: "connected", loginId: "existing-student", credential: "sealed",
        verification: { status: "verified", reason: null } }));
  });
  const ui = mountUi(events);
  await flushUi();
  ui.input("loginId").value = "another-student";
  ui.input("password").value = "fixture-password";
  ui.form().dispatchEvent(new Event("submit"));
  await flushUi();
  assert.match(ui.text(), /현재 연결된 계정.*달라/);
  assert.match(ui.text(), /연결을 해제/);
  assert.equal(ui.input("password").value, "");
  assert.equal(paths.filter(path => path === "/api/student/connect").length, 1);
  ui.click(/현재 계정으로 다시 연결/);
  assert.equal(ui.input("loginId").value, "existing-student");
  assert.equal(ui.input("password").value, "");
  assert.deepEqual(events, ["changing", "changed"]);
});

test("collection refusals offer sign-in or verification recovery instead of another collection attempt", async t => {
  let code = "verification_required";
  t.mock.method(globalThis, "fetch", async (path: string) => path === "/api/student/collect"
    ? Response.json({ status: code }, { status: code === "sign_in_required" ? 401 : 403 })
    : Response.json(view({ state: "connected", loginId: "fixture-student", credential: "sealed",
      verification: { status: "verified", reason: null } })));
  const ui = mountUi([]);
  await flushUi();
  ui.click(/수집 시작/);
  await flushUi();
  assert.match(ui.text(), /학교 로그인 확인이 필요/);
  assert.ok(!ui.actions().some(button => /수집/.test(button.textContent)));
  ui.click(/상태 다시 확인/);
  await flushUi();
  code = "sign_in_required";
  ui.click(/수집 시작/);
  await flushUi();
  assert.match(ui.text(), /다시 로그인/);
  ui.click(/계정 연결/);
  assert.equal(ui.form().hidden, false);
});

test("collection buttons show the returned round and auth recovery never automatically resumes collection", async t => {
  const paths: string[] = [], events: string[] = [];
  let attempts = 0;
  const verified = view({ state: "connected", loginId: "fixture-student", credential: "sealed",
    verification: { status: "verified", reason: null } });
  t.mock.method(globalThis, "fetch", async (path: string, options?: RequestInit) => {
    paths.push(path);
    if (path === "/api/student/collect") {
      assert.equal(options?.body, undefined, "the student cannot supply an auth-resume mode or stored result");
      attempts++;
      return Response.json(collectedView(attempts === 1 ? roundResult("partial", [
        { courseKey: "수학", status: "collected" }, { courseKey: "미술", status: "awaiting-auth", fault: "reauth_required" },
        { courseKey: "과학", status: "failed", fault: "source_unavailable" },
      ]) : roundResult("awaiting-auth", [{ courseKey: "미술", status: "awaiting-auth", fault: "reauth_required" }])));
    }
    if (path === "/api/student/connect")
      assert.deepEqual(JSON.parse(String(options?.body)), { loginId: "fixture-student", password: "fixture-password" });
    return Response.json(verified);
  });
  const ui = mountUi(events); await flushUi();
  ui.handle.setCourseNames?.(new Map(["수학", "미술", "과학"].map(name => [name, name])));
  ui.click(/수집 시작/); await flushUi();
  assert.match(ui.text(), /일부 과목.*수집/);
  assert.match(ui.text(), /수학: 수집 완료/);
  assert.match(ui.text(), /미술: 로그인 확인 필요/);
  ui.click(/실패한 과목 다시 수집/); await flushUi();
  assert.match(ui.text(), /로그인 확인이 필요/);
  assert.ok(!ui.actions().some(button => /수집/.test(button.textContent)));
  ui.click(/로그인 다시 확인/);
  assert.equal(ui.input("loginId").value, "fixture-student");
  ui.input("password").value = "fixture-password";
  ui.form().dispatchEvent(new Event("submit"));
  assert.equal(ui.input("password").value, "");
  await flushUi();
  assert.deepEqual(paths, ["/api/student/connection", "/api/student/collect", "/api/student/collect", "/api/student/connect"]);
  assert.equal(ui.form().hidden, true);
  assert.match(ui.text(), /아직 수집을 시작하지 않았어요/);
  assert.deepEqual(events, ["changed", "changed", "changing", "changed"]);
});

// ---------- DP03.3: the handle the onboarding gate drives (ConnectionHandle) ----------
test("handle.openForm opens the form like 계정 연결: id focused, password empty, and leaves an already open form alone", async t => {
  t.mock.method(globalThis, "fetch", async () => Response.json(view()));
  const ui = mountUi([]);
  await flushUi();
  assert.equal(ui.handle.section, ui.section as unknown as HTMLElement, "the handle's section is the one the form lives in");
  assert.equal(ui.form().hidden, true);
  UiElement.focused = null;
  ui.input("password").value = "left-over";
  ui.handle.openForm();
  assert.equal(ui.form().hidden, false);
  assert.equal(ui.input("password").value, "", "the password field opens empty");
  assert.equal(UiElement.focused, ui.input("loginId"), "the id field has focus");
  // a second call (the gate re-rendering) never wipes what the student is typing or an error the form shows
  ui.input("loginId").value = "test-student";
  ui.input("password").value = "typed-secret";
  ui.formAlert().textContent = "아이디와 비밀번호를 확인해 주세요.";
  UiElement.focused = ui.input("password");
  ui.handle.openForm();
  assert.deepEqual([ui.input("loginId").value, ui.input("password").value, ui.formAlert().textContent, UiElement.focused],
    ["test-student", "typed-secret", "아이디와 비밀번호를 확인해 주세요.", ui.input("password")]);
});

test("handle.closeForm does what 취소 does: the form hides and the password and its error are emptied; a submit in flight is left alone", async t => {
  let finish!: () => void;
  t.mock.method(globalThis, "fetch", async (path: string) => {
    if (path === "/api/student/connect") {
      await new Promise<void>(resolve => { finish = resolve; });
      return Response.json({ status: "bad_request" }, { status: 400 });
    }
    return Response.json(view());
  });
  const ui = mountUi([]);
  await flushUi();
  const error = () => ui.formAlert().textContent;
  ui.handle.openForm();
  ui.input("loginId").value = "test-student";
  ui.input("password").value = "typed-secret";
  ui.formAlert().textContent = "아이디와 비밀번호를 확인해 주세요.";
  ui.handle.closeForm();
  assert.deepEqual([ui.form().hidden, ui.input("password").value, error()], [true, "", ""],
    "a gate that closes leaves no typed password waiting for its next opening");
  ui.handle.openForm();
  assert.deepEqual([ui.form().hidden, ui.input("password").value], [false, ""], "the next opening starts with an empty password");
  // While a submit is in flight the field is already empty, and the answer decides what the form shows.
  ui.input("loginId").value = "test-student";
  ui.input("password").value = "typed-secret";
  ui.form().dispatchEvent(new Event("submit"));
  ui.handle.closeForm();
  assert.deepEqual([ui.form().hidden, ui.input("password").value], [false, ""]);
  finish(); await flushUi();
  assert.deepEqual([ui.form().hidden, error()], [false, "아이디와 비밀번호를 확인해 주세요."], "the answer's own error still shows");
  ui.handle.closeForm();
  assert.deepEqual([ui.form().hidden, ui.input("password").value, error()], [true, "", ""]);
});

for (const [name, answer] of [
  ["unavailable (network)", () => { throw new TypeError("synthetic network failure"); }],
  ["invalid_input (400)", () => Response.json({ status: "bad_request" }, { status: 400 })],
  ["refused view (200)", () => Response.json(view({ state: "failed", loginId: "test-student", verification: { status: "rejected", reason: "synthetic" } }))],
] as const) {
  test(`handle.closeForm during an in-flight submit empties a password retyped while it waits (answer: ${name})`, async t => {
    let finish!: () => void;
    t.mock.method(globalThis, "fetch", async (path: string) => {
      if (path === "/api/student/connect") { await new Promise<void>(resolve => { finish = resolve; }); return answer(); }
      return Response.json(view());
    });
    const ui = mountUi([]);
    await flushUi();
    ui.handle.openForm();
    ui.input("loginId").value = "test-student";
    ui.input("password").value = "first-try-secret";
    ui.form().dispatchEvent(new Event("submit"));
    assert.equal(ui.form().hidden, false, "the form stays visible and editable while the submit runs");
    ui.input("password").value = "second-try-secret";  // retyped during '연결 중이에요.'
    ui.handle.closeForm();                              // the gate closes: Esc, ×, 나중에, scrim or a route change
    assert.equal(ui.input("password").value, "", "closing the gate leaves no typed password behind");
    finish(); await flushUi(); await flushUi();
    assert.equal(ui.input("password").value, "", "nor after the answer");
    ui.handle.openForm();
    assert.equal(ui.input("password").value, "", "nor on the next opening, so one click cannot send it again");
  });
}

test("handle.collect sends exactly one POST /api/student/collect, and nothing more while it is in flight", async t => {
  const calls: string[] = [];
  let finish!: () => void;
  t.mock.method(globalThis, "fetch", async (path: string, init?: RequestInit) => {
    calls.push(`${init?.method ?? "GET"} ${path}`);
    if (path === "/api/student/collect") {
      assert.equal(init?.body, undefined, "the collect request carries no body");
      await new Promise<void>(resolve => { finish = resolve; });
      return Response.json(view({ state: "connected", loginId: "test-student", credential: "sealed",
        verification: { status: "verified", reason: null }, collection: { status: "committed", reason: null } }));
    }
    return Response.json(view({ state: "connected", loginId: "test-student", credential: "sealed", verification: { status: "verified", reason: null } }));
  });
  const events: string[] = [];
  const ui = mountUi(events);
  await flushUi();
  assert.equal(ui.handle.collect(), true, "sent");
  assert.equal(ui.handle.collect(), false, "nothing sent while the first is in flight");
  await flushUi();
  assert.deepEqual(calls, ["GET /api/student/connection", "POST /api/student/collect"]);
  finish(); await flushUi();
  assert.deepEqual(calls.filter(c => c.endsWith("/collect")), ["POST /api/student/collect"]);
  // #843 (BE07): a committed answer without a result round is no longer called complete; the section says so instead.
  assert.match(ui.text(), /이전 수집 결과를 확인할 수 없어요/, "the section repaints itself from the answer as its own button would");
  assert.doesNotMatch(ui.text(), /아직 수집을 시작하지 않았어요/, "the pre-collect line is gone");
  assert.deepEqual(events, ["changed"]);
});

test("handle.collecting() is true while a collect of the section is in flight, from its own 수집 시작 or from collect(), and only then", async t => {
  const verified = view({ state: "connected", loginId: "test-student", credential: "sealed", verification: { status: "verified", reason: null } });
  const pending: (() => void)[] = [];
  const hold = () => new Promise<void>(resolve => { pending.push(resolve); });
  t.mock.method(globalThis, "fetch", async (path: string) => {
    if (path === "/api/student/collect") { await hold(); return Response.json({ ...verified, collection: { status: "committed", reason: null } }); }
    if (path === "/api/student/disconnect") { await hold(); return Response.json(view()); }
    return Response.json(verified);
  });
  const ui = mountUi([]);
  await flushUi();
  assert.equal(ui.handle.collecting(), false, "nothing in flight");
  assert.equal(ui.handle.collectsSent(), 0);
  ui.click(/수집 시작/);
  assert.equal(ui.handle.collecting(), true, "the section's own button sends the same request as the gate's [첫 읽기 시작]");
  assert.equal(ui.handle.collectsSent(), 1, "counted as it goes out, whichever button sent it");
  assert.equal(ui.handle.collect(), false, "and the gate's button sends nothing more");
  assert.equal(ui.handle.collectsSent(), 1, "a refused collect() sends nothing and counts nothing");
  pending.shift()!(); await flushUi();
  assert.equal(ui.handle.collecting(), false, "settled");
  assert.equal(ui.handle.collectsSent(), 1, "the count outlives the request: a gate that never saw it in flight still knows it was sent");
  assert.equal(ui.handle.collect(), true);
  assert.equal(ui.handle.collecting(), true);
  assert.equal(ui.handle.collectsSent(), 2);
  pending.shift()!(); await flushUi();
  assert.equal(ui.handle.collecting(), false);
  ui.click(/연결 해제/);
  assert.equal(ui.handle.collecting(), false, "another request of the section is not a collect");
  assert.equal(ui.handle.collectsSent(), 2, "nor counted as one");
  pending.shift()!(); await flushUi();
  assert.equal(ui.handle.collecting(), false);
});

test("handle.reload reads the connection again and redraws the section like 다시 확인 — no new request, nothing while busy, no callback (DP03.3 R15)", async t => {
  const calls: string[] = [];
  let connected = false, finish: (() => void) | null = null;
  t.mock.method(globalThis, "fetch", async (path: string, init?: RequestInit) => {
    calls.push(`${init?.method ?? "GET"} ${path}`);
    if (path === "/api/student/collect") { await new Promise<void>(resolve => { finish = resolve; }); return Response.json(view()); }
    return Response.json(connected ? view({ state: "connected", loginId: "test-student", credential: "sealed", verification: { status: "verified", reason: null } }) : view());
  });
  const events: string[] = [];
  const ui = mountUi(events);
  await flushUi();
  assert.match(ui.text(), /연결되어 있지 않아요/);
  connected = true; // connected in another tab: the session cookie is shared
  ui.handle.reload();
  await flushUi();
  assert.deepEqual(calls, ["GET /api/student/connection", "GET /api/student/connection"], "the section's own read, nothing new");
  assert.match(ui.text(), /계정이 연결되어 있어요/, "the section redraws from the answer");
  assert.deepEqual(events, [], "a re-read is not an account change: no callback");
  assert.equal(ui.handle.collect(), true);
  ui.handle.reload();
  await flushUi();
  assert.equal(calls.filter(c => c === "GET /api/student/connection").length, 2, "nothing while another request of the section is in flight");
  finish!(); await flushUi();
});

test("the handle never exposes what was typed: submission() is the attempt's state and verification, set before each callback", async t => {
  const answer = view({ state: "connected", loginId: "test-student", credential: "sealed",
    verification: { status: "unavailable", reason: BLOCKED_REASON } });
  let finish!: () => void;
  t.mock.method(globalThis, "fetch", async (path: string) => {
    if (path === "/api/student/connect") { await new Promise<void>(resolve => { finish = resolve; }); return Response.json(answer); }
    return Response.json(view());
  });
  const seen: unknown[] = [];
  let handle: ReturnType<typeof mountUi>["handle"] | null = null;
  const ui = mountUi([], () => seen.push(["changed", handle!.submission()]), () => seen.push(["changing", handle!.submission()]));
  handle = ui.handle;
  await flushUi();
  assert.equal(ui.handle.submission(), null, "no submit yet");
  ui.handle.openForm();
  ui.input("loginId").value = "test-student";
  ui.input("password").value = "typed-secret";
  ui.form().dispatchEvent(new Event("submit"));
  assert.deepEqual(ui.handle.submission(), { pending: true, answer: null });
  finish(); await flushUi();
  const settled = { pending: false, answer: { state: "connected", verification: { status: "unavailable", reason: BLOCKED_REASON }, sameAccount: false } };
  assert.deepEqual(ui.handle.submission(), settled);
  assert.deepEqual(seen, [["changing", { pending: true, answer: null }], ["changed", settled]],
    "the gate reads the pending attempt at 'changing' and its answer at 'changed'");
  assert.deepEqual(Object.keys(ui.handle).sort(), ["closeForm", "collect", "collecting", "collectsSent", "openForm", "reload", "section", "setCourseNames", "submission"]);
  const exposed = JSON.stringify([ui.handle.submission(), Object.entries(ui.handle).filter(([k]) => k !== "section")]);
  assert.doesNotMatch(exposed, /test-student|typed-secret|loginId|password/);
  const copy = ui.handle.submission()!;
  (copy.answer as { state: string }).state = "failed";
  assert.equal(ui.handle.submission()!.answer!.state, "connected", "a caller cannot change what the handle reports");
});

// U72: whether a verified sign-in is the account this page last read connected, so a course note held across an
// expired session comes back only to its own student. The login id itself never crosses the handle.
test("red: sameAccount is true only for a verified answer by the account this page last read connected", async t => {
  let session: "live" | "expired" = "live", answerId = "test-student", answerStatus: "verified" | "unavailable" = "verified";
  t.mock.method(globalThis, "fetch", async (path: string) => {
    if (path === "/api/student/connect") {
      session = "live";
      return Response.json(view({ state: "connected", loginId: answerId, credential: "sealed", verification: { status: answerStatus, reason: answerStatus === "verified" ? null : BLOCKED_REASON } }));
    }
    if (session === "expired") return Response.json({ status: "sign_in_required" }, { status: 401 });
    return Response.json(view({ state: "connected", loginId: "test-student", credential: "sealed", verification: { status: "verified", reason: null } }));
  });
  const ui = mountUi([]);
  await flushUi();
  const signIn = async (loginId: string) => {
    session = "expired";
    ui.handle.reload(); await flushUi(); // the expired session's read forgets the connected view
    ui.handle.openForm();
    answerId = loginId;
    ui.input("loginId").value = loginId; ui.input("password").value = "typed-secret";
    ui.form().dispatchEvent(new Event("submit"));
    await flushUi();
    return ui.handle.submission()?.answer?.sameAccount;
  };
  assert.equal(await signIn("test-student"), true, "the same student signing in again");
  assert.equal(await signIn("test-other-student"), false, "another account");
  assert.equal(await signIn("test-other-student"), true, "the account read last is now the other one");
  answerStatus = "unavailable";
  assert.equal(await signIn("test-other-student"), false, "an unverified answer is never the same account");
  const exposed = JSON.stringify(ui.handle.submission());
  assert.doesNotMatch(exposed, /test-student|test-other-student|loginId|typed-secret/);
});

test("red: with no connected account read on this page, a verified sign-in is not the same account", async t => {
  t.mock.method(globalThis, "fetch", async (path: string) => path === "/api/student/connect"
    ? Response.json(view({ state: "connected", loginId: "test-student", credential: "sealed", verification: { status: "verified", reason: null } }))
    : Response.json({ status: "sign_in_required" }, { status: 401 }));
  const ui = mountUi([]);
  await flushUi();
  ui.handle.openForm();
  ui.input("loginId").value = "test-student"; ui.input("password").value = "typed-secret";
  ui.form().dispatchEvent(new Event("submit"));
  await flushUi();
  assert.equal(ui.handle.submission()?.answer?.sameAccount, false);
});

test("연결 해제 drops the last submit's answer before it tells core: submission() is null from 'changing' on", async t => {
  const verified = view({ state: "connected", loginId: "test-student", credential: "sealed", verification: { status: "verified", reason: null } });
  let finish!: () => void;
  t.mock.method(globalThis, "fetch", async (path: string) => {
    if (path === "/api/student/connect") return Response.json(verified);
    if (path === "/api/student/disconnect") { await new Promise<void>(resolve => { finish = resolve; }); return Response.json(view()); }
    return Response.json(view());
  });
  const seen: unknown[] = [];
  let handle: ReturnType<typeof mountUi>["handle"] | null = null;
  const ui = mountUi([], () => seen.push(["changed", handle!.submission()]), () => seen.push(["changing", handle!.submission()]));
  handle = ui.handle;
  await flushUi();
  ui.handle.openForm();
  ui.input("loginId").value = "test-student";
  ui.input("password").value = "typed-secret";
  ui.form().dispatchEvent(new Event("submit"));
  await flushUi();
  assert.equal(ui.handle.submission()?.answer?.verification.status, "verified");
  seen.length = 0;
  ui.click(/연결 해제/);
  assert.deepEqual(seen, [["changing", null]], "the account it answered for is being removed: the gate never reads it again");
  finish(); await flushUi();
  assert.deepEqual(seen, [["changing", null], ["changed", null]]);
  assert.match(ui.text(), /연결되어 있지 않아요/);
});

test("a submit whose answer is not a view (invalid input, unreadable) settles with no answer", async t => {
  t.mock.method(globalThis, "fetch", async (path: string) => path === "/api/student/connect"
    ? Response.json({ status: "bad_request" }, { status: 400 }) : Response.json(view()));
  const ui = mountUi([]);
  await flushUi();
  ui.handle.openForm();
  ui.input("loginId").value = "x"; ui.input("password").value = "y";
  ui.form().dispatchEvent(new Event("submit"));
  await flushUi();
  assert.deepEqual(ui.handle.submission(), { pending: false, answer: null });
  assert.equal(ui.form().hidden, false, "the form stays open with its error");
});

// ---------- DP03.3 repair r5 M2: the status element names its presentation (an additive, invisible hook) ----------
test("the status element names the presentation it shows (data-presentation), for every state and every request in flight", async t => {
  const replies: Record<string, StudentConnectionView | null> = { "/api/student/connection": view() };
  let hold: (() => void) | null = null;
  t.mock.method(globalThis, "fetch", async (path: string) => {
    if (path === "/api/student/collect" || path === "/api/student/connect") await new Promise<void>(resolve => { hold = resolve; });
    const reply = replies[path] ?? null;
    return reply ? Response.json(reply) : Response.json({ status: "sign_in_required" }, { status: 401 });
  });
  const ui = mountUi([]);
  const named = () => ui.section.children[0]!.attributes.get("data-presentation");
  await flushUi();
  assert.equal(named(), "unconnected", "signed out");
  // a refused submit: the gateway's real answer carries no reason
  replies["/api/student/connect"] = view({ state: "failed", loginId: "test-student", verification: { status: "rejected", reason: null } });
  ui.handle.openForm();
  ui.input("loginId").value = "test-student"; ui.input("password").value = "fixture-password";
  ui.form().dispatchEvent(new Event("submit"));
  assert.equal(named(), "connecting", "while the submit runs");
  hold!(); await flushUi();
  assert.equal(named(), "rejected", "refused without a reason: the gate's own words say all of it");
  assert.match(ui.text(), /학교 로그인이 거부되어 연결에 실패했어요\. 거부 사유가 전달되지 않았어요\./, "the section's words are unchanged (BE07)");
  replies["/api/student/connect"] = view({ state: "failed", loginId: "test-student", verification: { status: "rejected", reason: "아이디 또는 비밀번호가 올바르지 않습니다." } });
  ui.handle.openForm();
  ui.input("loginId").value = "test-student"; ui.input("password").value = "fixture-password";
  ui.form().dispatchEvent(new Event("submit"));
  hold!(); await flushUi();
  assert.equal(named(), "rejected-reason", "a school's reason is its own presentation: a gate keeps it");
  // a session: verified, then a collect in flight, then the recovery answers
  replies["/api/student/connection"] = view({ state: "connected", loginId: "test-student", credential: "sealed", verification: { status: "verified", reason: null } });
  ui.handle.reload(); await flushUi();
  assert.equal(named(), "verified");
  replies["/api/student/collect"] = null; // 401 sign_in_required
  assert.equal(ui.handle.collect(), true);
  assert.equal(named(), "collecting", "while the collect runs");
  hold!(); await flushUi();
  assert.equal(named(), "sign-in-required");
  const kinds = new Set<string>();
  for (const v of [view({ state: "connected", loginId: "x", credential: "sealed", verification: { status: "unavailable", reason: BLOCKED_REASON } }),
    view({ state: "needs_user_action", loginId: "x", credential: "sealed", verification: { status: "needs_user_action", reason: null } })]) kinds.add(describeConnection(v).kind);
  kinds.add(describeConnection(view({ verification: { status: "unavailable", reason: BLOCKED_REASON } }), "submission").kind);
  assert.deepEqual([...kinds], ["unverified", "needs-user", "unverified-attempt"]);
});

test("handle.openForm({ preventScroll: true }) focuses the id field without scrolling; the section's own 계정 연결 still scrolls it into view", async t => {
  t.mock.method(globalThis, "fetch", async () => Response.json(view()));
  const ui = mountUi([]);
  await flushUi();
  ui.handle.openForm({ preventScroll: true });
  assert.equal(UiElement.focused, ui.input("loginId"));
  assert.deepEqual(UiElement.focusOptions, { preventScroll: true }, "the gate's own focus leaves the scroll to the stage");
  ui.handle.closeForm();
  ui.click(/계정 연결/);
  assert.equal(UiElement.focused, ui.input("loginId"));
  assert.ok(!UiElement.focusOptions?.preventScroll, "the section's button focuses as before");
});

// ---------- DP04.5 (#861, #833): course names, Korean validation, focus after a refusal, school-side guidance ----------
const OPAQUE_NAMES = new Map([["lms-course-8841", "자료구조"]]);

test("round lines name each course by its timetable name and never show the raw course key", () => {
  const presentation = describeConnection(collectedView(roundResult("partial", [
    { courseKey: "lms-course-8841", status: "collected" },
    { courseKey: "lms-course-9902", status: "failed", fault: "source_unavailable" },
    { courseKey: "lms-course-9903", status: "awaiting-auth", fault: "reauth_required" },
  ])), "session", key => OPAQUE_NAMES.get(key));
  const text = presentation.lines.join("\n");
  assert.match(text, /자료구조: 수집 완료/);
  assert.match(text, /이름을 확인하지 못한 과목 1: 수집 실패/);
  assert.match(text, /이름을 확인하지 못한 과목 2: 로그인 확인 필요/);
  assert.doesNotMatch(text, /lms-course-/);
  // No timetable names at all (the overview has not answered): still no raw keys.
  assert.doesNotMatch(describeConnection(collectedView(roundResult("collected", [{ courseKey: "lms-course-8841", status: "collected" }])))
    .lines.join(" "), /lms-course-/);
});

test("the mounted panel redraws its round lines with course names once the timetable names them", async t => {
  t.mock.method(globalThis, "fetch", async () => Response.json(collectedView(roundResult("collected", [
    { courseKey: "lms-course-8841", status: "collected" }]))));
  const ui = mountUi([]);
  await flushUi();
  assert.match(ui.text(), /이름을 확인하지 못한 과목 1: 수집 완료/);
  ui.handle.setCourseNames?.(OPAQUE_NAMES);
  assert.match(ui.text(), /자료구조: 수집 완료/);
  assert.doesNotMatch(ui.text(), /lms-course-/);
});

test("empty fields are refused in Korean next to the field, with no browser bubble and nothing sent", async t => {
  const paths: string[] = [], events: string[] = [];
  t.mock.method(globalThis, "fetch", async (path: string) => { paths.push(path); return Response.json(view()); });
  const ui = mountUi(events);
  await flushUi();
  ui.click(/계정 연결/);
  assert.equal(ui.form().noValidate, true, "the browser's own (English) required bubble never shows");
  const id = ui.input("loginId"), password = ui.input("password");
  UiElement.focused = null;
  ui.form().dispatchEvent(new Event("submit"));
  await flushUi();
  assert.deepEqual(paths, ["/api/student/connection"], "nothing is sent");
  assert.deepEqual(events, []);
  const describedBy = (input: UiElement) => (input.attributes.get("aria-describedby") ?? "").split(" ")
    .map(ref => ui.byId(ref)?.textContent ?? "").join(" ");
  assert.equal(id.attributes.get("aria-invalid"), "true");
  assert.match(describedBy(id), /LMS 아이디를 입력해 주세요/);
  assert.match(describedBy(password), /비밀번호를 입력해 주세요/);
  assert.equal(UiElement.focused, id, "focus goes to the first empty field");
  id.value = "fixture-student";
  id.dispatchEvent(new Event("input"));
  assert.equal(id.attributes.get("aria-invalid"), undefined, "typing clears the field's error");
  assert.doesNotMatch(describedBy(id), /입력해 주세요/);
  ui.form().dispatchEvent(new Event("submit"));
  await flushUi();
  assert.equal(UiElement.focused, password);
  assert.deepEqual(paths, ["/api/student/connection"]);
  // Whitespace is not an id.
  id.value = "   "; password.value = "fixture-password";
  ui.form().dispatchEvent(new Event("submit"));
  await flushUi();
  assert.equal(UiElement.focused, id);
  assert.deepEqual(paths, ["/api/student/connection"]);
});

for (const reason of ["아이디 또는 비밀번호가 올바르지 않습니다.", null]) {
  test(`a refused submission (${reason ? "with" : "without"} the school's reason) keeps the form open and moves focus to the password field`, async t => {
    t.mock.method(globalThis, "fetch", async (path: string) => path === "/api/student/connect"
      ? Response.json(view({ state: "failed", loginId: "fixture-student", verification: { status: "rejected", reason } }))
      : Response.json(view()));
    const ui = mountUi([]);
    await flushUi();
    ui.click(/계정 연결/);
    ui.input("loginId").value = "fixture-student";
    ui.input("password").value = "wrong-password";
    ui.form().dispatchEvent(new Event("submit"));
    await flushUi();
    assert.equal(ui.form().hidden, false, "the form stays open for the next try");
    assert.equal(ui.input("loginId").value, "fixture-student");
    assert.equal(ui.input("password").value, "", "the refused password is never kept");
    assert.equal(UiElement.focused, ui.input("password"));
    const alert = ui.formAlert();
    assert.match(alert.textContent, /거부/);
    assert.ok((ui.input("password").attributes.get("aria-describedby") ?? "").split(" ").includes(alert.id));
    if (reason) assert.ok(ui.text().includes(reason), "the school's reason is shown verbatim");
    else assert.match(ui.text(), /거부 사유가 전달되지 않았어요/);
    // A retyped password clears the refusal note.
    ui.input("password").value = "x";
    ui.input("password").dispatchEvent(new Event("input"));
    assert.equal(ui.formAlert().textContent, "");
  });
}

test("needs_user_action says exactly what to do on the school site, offers the handoff, and moves focus to it", async t => {
  const reason = "학교 로그인 페이지에서 추가 인증이 필요합니다.";
  t.mock.method(globalThis, "fetch", async (path: string) => path === "/api/student/connect"
    ? Response.json(view({ state: "needs_user_action", loginId: "fixture-student", verification: { status: "needs_user_action", reason } }))
    : Response.json(view()));
  const ui = mountUi([]);
  await flushUi();
  ui.click(/계정 연결/);
  ui.input("loginId").value = "fixture-student";
  ui.input("password").value = "fixture-password";
  ui.form().dispatchEvent(new Event("submit"));
  await flushUi();
  assert.equal(ui.form().hidden, true);
  const text = ui.text();
  assert.ok(text.includes(reason));
  assert.match(text, /학교 LMS 사이트에 직접 로그인/);
  assert.match(text, /마친 뒤/);
  assert.match(text, /대신 마칠 수는 없어요/);
  // #833 (DP04.5 handoff): the way back is the real lease route, not a fake button.
  assert.deepEqual(ui.actions().map(button => button.textContent), ["다시 연결하기", "학교 사이트에서 로그인 마치기"]);
  assert.equal(UiElement.focused, ui.section.children[0]!.children[0], "focus lands on the guidance headline");
  assert.equal(UiElement.focused!.attributes.get("tabindex"), "-1");
});

test("a reauth-required round re-enters through the form with the id kept and focus on the password field", async t => {
  t.mock.method(globalThis, "fetch", async () => Response.json(collectedView(roundResult("awaiting-auth", [
    { courseKey: "lms-course-8841", status: "awaiting-auth", fault: "reauth_required" }]))));
  const ui = mountUi([]);
  await flushUi();
  UiElement.focused = null;
  ui.click(/로그인 다시 확인/);
  assert.equal(ui.form().hidden, false);
  assert.equal(ui.input("loginId").value, "fixture-student");
  assert.equal(UiElement.focused, ui.input("password"), "the id is known, so the password is what is asked");
});

test("while the form is open the row's buttons that only open it are hidden, and 취소 brings them back", async t => {
  t.mock.method(globalThis, "fetch", async () => Response.json(view({ state: "connected", loginId: "fixture-student",
    credential: "sealed", verification: { status: "unavailable", reason: BLOCKED_REASON } })));
  const ui = mountUi([]);
  await flushUi();
  const visible = () => ui.actions().filter(button => !button.hidden).map(button => button.textContent);
  assert.deepEqual(visible(), ["로그인 다시 확인", "상태 다시 확인", "연결 해제"]);
  ui.click(/로그인 다시 확인/);
  assert.deepEqual(visible(), ["상태 다시 확인", "연결 해제"]);
  ui.form().children.at(-1)!.children.find(child => child.textContent === "취소")!.dispatchEvent(new Event("click"));
  assert.equal(ui.form().hidden, true);
  assert.deepEqual(visible(), ["로그인 다시 확인", "상태 다시 확인", "연결 해제"]);
});

// ---------- DP04.5 (#833): the school-login handoff (lease) from the needs_user_action and reauth guidance ----------
const HANDOFF = "학교 사이트에서 로그인 마치기", DONE = "로그인을 마쳤어요", CANCEL_HANDOFF = "인계 취소";
const lease = (patch: Record<string, unknown> = {}) => ({ state: "open", handoffId: "synthetic-handoff", reason: "needs_user_action",
  detail: "학교에서 추가 인증을 요구했어요.", openedAt: "2099-01-05T01:00:00Z", deadline: "2099-01-05T01:30:00Z", browserAttached: false, ...patch });
const NEEDS = view({ state: "needs_user_action", loginId: "fixture-student", verification: { status: "needs_user_action", reason: null } });
type Reply = (path: string, init?: RequestInit) => Response | undefined;
function handoffUi(t: { mock: { method: typeof test.mock.method } }, connection: StudentConnectionView, replies: Reply) {
  const calls: { path: string; method: string; body: unknown }[] = [], events: string[] = [];
  t.mock.method(globalThis, "fetch", async (path: string, init?: RequestInit) => {
    calls.push({ path, method: init?.method ?? "GET", body: init?.body ? JSON.parse(String(init.body)) : undefined });
    return replies(path, init) ?? Response.json(connection);
  });
  const ui = mountUi(events);
  const box = () => ui.section.children[2]!;
  const boxText = () => box().children.map(child => child.textContent).join(" ");
  const boxClick = (label: string) => { const b = box().children.find(child => child.textContent === label); assert.ok(b && !b.hidden, label); b.dispatchEvent(new Event("click")); };
  const submitLabel = () => ui.form().children.at(-1)!.children[0]!.textContent;
  return { ui, calls, events, box, boxText, boxClick, submitLabel };
}

test("needs_user_action offers 학교 사이트에서 로그인 마치기: it reads the lease first and opens one only when none is open", async t => {
  const h = handoffUi(t as never, NEEDS, (path, init) => path === "/api/student/login-handoff" && init?.method === "GET"
    ? Response.json(lease({ state: "none", handoffId: null, reason: null, detail: null, openedAt: null, deadline: null }))
    : path === "/api/student/login-handoff" ? Response.json({ status: "open", handoff: lease() }) : undefined);
  await flushUi();
  assert.deepEqual(h.ui.actions().map(b => b.textContent), ["다시 연결하기", HANDOFF, "연결 해제"]);
  assert.equal(h.box().hidden, true);
  h.ui.click(new RegExp(HANDOFF)); await flushUi();
  assert.deepEqual(h.calls.map(c => `${c.method} ${c.path}`), ["GET /api/student/connection", "GET /api/student/login-handoff", "POST /api/student/login-handoff"]);
  assert.equal(h.box().hidden, false);
  assert.match(h.boxText(), /학교에서 추가 인증을 요구했어요\./, "the school's reason verbatim");
  assert.match(h.boxText(), /1\/5\(월\) 10:30까지/, "the deadline in KST");
  assert.equal(h.ui.form().hidden, false);
  assert.equal(h.ui.input("loginId").value, "fixture-student");
  assert.equal(h.ui.input("password").value, "");
  assert.equal(UiElement.focused, h.ui.input("password"));
  assert.equal(h.submitLabel(), DONE);
  assert.ok(!h.calls.some(c => c.path === "/api/student/connect"), "connect is never sent by the handoff");
});

test("로그인을 마쳤어요 resumes with the typed credentials once; only 'resumed' reads the connection again", async t => {
  const h = handoffUi(t as never, NEEDS, (path, init) => path === "/api/student/login-handoff" && init?.method === "GET" ? Response.json(lease())
    : path === "/api/student/login-handoff/resume" ? Response.json({ status: "resumed", handoff: lease({ state: "resumed" }) }) : undefined);
  await flushUi(); h.ui.click(new RegExp(HANDOFF)); await flushUi();
  assert.ok(!h.calls.some(c => c.method === "POST" && c.path === "/api/student/login-handoff"), "an open lease is reused, not reopened");
  h.ui.input("password").value = "fixture-password";
  h.ui.form().dispatchEvent(new Event("submit"));
  assert.equal(h.ui.input("password").value, "", "the password leaves the field at once");
  await flushUi(); await flushUi();
  const resume = h.calls.find(c => c.path === "/api/student/login-handoff/resume")!;
  assert.deepEqual(resume.body, { kind: "credentials", loginId: "fixture-student", password: "fixture-password" });
  assert.equal(h.calls.at(-1)!.path, "/api/student/connection", "the connection is read again");
  assert.equal(h.box().hidden, true); assert.equal(h.ui.form().hidden, true);
  assert.ok(h.events.includes("changed"));
});

test("not_verified keeps the lease and says so; cancel and expiry end it honestly", async t => {
  let resume = "not_verified";
  const h = handoffUi(t as never, NEEDS, (path, init) => path === "/api/student/login-handoff" && init?.method === "GET" ? Response.json(lease())
    : path === "/api/student/login-handoff/resume" ? Response.json({ status: resume, handoff: lease({ state: resume === "expired" ? "expired" : "open" }) }, { status: 409 })
    : path === "/api/student/login-handoff/cancel" ? Response.json({ status: "cancelled", handoff: lease({ state: "cancelled" }) }) : undefined);
  await flushUi(); h.ui.click(new RegExp(HANDOFF)); await flushUi();
  h.ui.input("password").value = "fixture-password"; h.ui.form().dispatchEvent(new Event("submit")); await flushUi();
  assert.match(h.ui.formAlert().textContent, /학교 로그인이 아직 확인되지 않았어요/);
  assert.equal(h.box().hidden, false); assert.equal(UiElement.focused, h.ui.input("password"));
  assert.ok(!h.calls.slice(2).some(c => c.path === "/api/student/connection"), "not_verified does not pretend a connection changed");
  resume = "expired";
  h.ui.input("password").value = "fixture-password"; h.ui.form().dispatchEvent(new Event("submit")); await flushUi();
  assert.match(h.boxText(), /인계 시간이 지났어요/); assert.equal(h.ui.form().hidden, true);
  assert.equal(h.box().children.some(c => c.textContent === DONE), false, "a terminal lease offers no resume");
  h.ui.click(new RegExp(HANDOFF)); await flushUi();
  h.boxClick(CANCEL_HANDOFF); await flushUi();
  assert.match(h.boxText(), /인계를 취소했어요/); assert.equal(h.ui.form().hidden, true);
});

test("a reauth round offers the handoff and shows the lease the collection already opened; an unavailable service says so", async t => {
  const reauth = collectedView(roundResult("awaiting-auth", [{ courseKey: "수학", status: "awaiting-auth", fault: "reauth_required" }]));
  let up = true;
  const h = handoffUi(t as never, reauth, (path, init) => path === "/api/student/login-handoff" && init?.method === "GET"
    ? (up ? Response.json(lease({ reason: "reauth_required", detail: "" })) : new Response(null, { status: 503 }))
    : path === "/api/student/login-handoff" ? Response.json({ status: "unavailable" }, { status: 503 }) : undefined);
  await flushUi();
  assert.ok(h.ui.actions().some(b => b.textContent === HANDOFF));
  h.ui.click(new RegExp(HANDOFF)); await flushUi();
  assert.match(h.boxText(), /학교 로그인이 만료됐어요/);
  h.boxClick(CANCEL_HANDOFF); await flushUi();
  up = false; h.ui.click(new RegExp(HANDOFF)); await flushUi();
  assert.match(h.boxText(), /지금은 학교 로그인 인계를 시작할 수 없어요/);
  assert.equal(h.ui.form().hidden, true);
});

// U53: the collector's refusal is a sentence written for the student (unresolved course links, a running round, an
// unread timetable). The panel prints that sentence, not a generic "try again later" that hides why; internal codes
// such as worker_unavailable or source_unavailable stay hidden (the tests above).
test("a blocked collection prints the collector's own sentence, with and without a retained round", () => {
  const told = "시간표의 1개 과목에서 정확한 학교 자료 연결을 확인하지 못했어요.";
  const previous = { ...roundResult("collected", [{ courseKey: "수학", status: "collected" }]), sequence: 2 };
  const withRound = collectedView(previous);
  withRound.collection = { status: "blocked", reason: told, result: previous };
  const shown = describeConnection(withRound, "session", named);
  assert.equal(shown.lines[0], told);
  assert.doesNotMatch(shown.lines.join(" "), /새 수집 결과를 확인하지 못했어요/);
  assert.ok(shown.lines.findIndex(line => /이전에 저장된/.test(line)) > 0);
  const first = describeConnection(view({ state: "connected", loginId: "fixture-student", credential: "sealed",
    verification: { status: "verified", reason: null }, collection: { status: "blocked", reason: told } }));
  assert.ok(first.lines.includes(told), first.lines.join(" | "));
  assert.doesNotMatch(first.lines.join(" "), /잠시 후 다시 시도해 주세요/);
});

// U55: the browser stops waiting for a collect answer after 30 s while the gateway keeps awaiting a long round. A
// timeout is not a failure: the round may still be running. The section re-reads the connection a bounded number of
// times until the round's outcome is recorded, and otherwise says the round may still be running.
function collectTimesOut(reads: StudentConnectionView[]) {
  const calls: string[] = [];
  const fetcher = (async (path: string) => {
    calls.push(String(path));
    if (path === "/api/student/collect") throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
    return Response.json(reads[Math.min(calls.filter(c => c === "/api/student/connection").length - 1, reads.length - 1)]);
  }) as typeof fetch;
  return { fetcher, rereads: () => calls.filter(c => c === "/api/student/connection").length };
}
async function settle(t: import("node:test").TestContext, promise: Promise<unknown>) {
  let done = false; void promise.finally(() => { done = true; });
  for (let i = 0; i < 50 && !done; i++) { await new Promise(resolve => setImmediate(resolve)); t.mock.timers.tick(10_000); }
}

test("a collect that times out re-reads the connection until the round's outcome is recorded", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const before = collectedView({ ...roundResult("collected", [{ courseKey: "수학", status: "collected" }]), sequence: 1 });
  before.updatedAt = "2026-12-13T21:00:00.000Z";
  const after = collectedView({ ...roundResult("collected", [{ courseKey: "수학", status: "collected" }]), sequence: 2 });
  after.updatedAt = "2026-12-13T21:01:10.000Z";
  const { fetcher, rereads } = collectTimesOut([before, before, after]);
  const pending = requestStudentCollection(fetcher, before);
  await settle(t, pending);
  assert.deepEqual(await pending, { kind: "view", view: after });
  assert.equal(rereads(), 3);
});

test("a collect that times out and is still not recorded says the round may still be running, after a bounded wait", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const before = collectedView({ ...roundResult("collected", [{ courseKey: "수학", status: "collected" }]), sequence: 1 });
  before.updatedAt = "2026-12-13T21:00:00.000Z";
  const { fetcher, rereads } = collectTimesOut([before]);
  const pending = requestStudentCollection(fetcher, before);
  await settle(t, pending);
  const read = await pending;
  assert.equal(read.kind, "collect_pending");
  assert.ok(rereads() >= 1 && rereads() <= 6, `bounded re-reads: ${rereads()}`);
});
