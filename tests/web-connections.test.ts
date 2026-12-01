import assert from "node:assert/strict";
import test from "node:test";
import {
  resolveRoute, type ProviderConnection,
} from "../packages/contracts/src/provider-connection.js";
import type { ProviderCredentialPayload } from "../packages/contracts/src/provider-credentials.js";
import { masterKeyFromBase64 } from "../packages/vault/src/credentials.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { ProviderCredentialVault } from "../packages/vault/src/provider-credentials.js";
import {
  ConnectionService, documentedValidationChecks,
} from "../packages/providers/src/connection-service.js";
import {
  applyLocalSwitch, connectionsView, demoConnectionReadback, renderConnections, withRo, type UiRouteId,
} from "../apps/web/src/connections.js";

// BK05.2 — Connections UI view model. The UI consumes BK05.1's status
// readback exactly as the service produces it: every scenario below is
// built through the real ConnectionService (in-memory SQLite, fake
// fetch), so the view model is tested against the service's actual
// output shape, not a hand-copied DTO. Synthetic fixtures only.

const KEY = Buffer.alloc(32, 7).toString("base64");
const TENANT = "tenant-a";
const USER = "user-a";
const SECRET = "synthetic-openrouter-key-2001";

const OPENAI_KEY: ProviderCredentialPayload = { kind: "openai-api-key", apiKey: "synthetic-openai-key-2002" };
const OPENROUTER_KEY: ProviderCredentialPayload = { kind: "openrouter-api-key", apiKey: SECRET };
const CHATGPT: ProviderCredentialPayload = {
  kind: "chatgpt-sign-in", accessToken: "oauth-access-synthetic-2003", refreshToken: "oauth-refresh-synthetic-2004",
};

function connection(overrides: Partial<ProviderConnection> = {}): ProviderConnection {
  return {
    connectionId: "conn-openai-1", tenantId: TENANT, userId: USER,
    provider: "openai", credentialKind: "api-key", secretRef: "conn-openai-1",
    credentialVersion: 1, status: "active", capabilityObservations: {},
    pricingRevision: null, routeRevision: 0, ...overrides,
  };
}

function setup(http?: typeof fetch) {
  const { sql, close } = nodeSqlitePort();
  const vault = new ProviderCredentialVault(sql, masterKeyFromBase64(KEY, "test-v1"));
  const service = new ConnectionService(sql, {
    credentials: vault,
    checks: documentedValidationChecks(http ?? (async () => new Response("{}", { status: 200 }))),
  });
  return { close, vault, service };
}

const refOf = (c: ProviderConnection) => ({ tenantId: c.tenantId, userId: c.userId, connectionId: c.connectionId });
const route = (view: ReturnType<typeof connectionsView>, id: string) => {
  const found = view.routes.find(r => r.id === id);
  assert.ok(found, `route ${id} present`);
  return found;
};

test("with no connections every UI route is a visible gap, voice inheriting the transcription gap", () => {
  const s = setup();
  try {
    const view = connectionsView(s.service.statusReadback(TENANT, USER));
    assert.deepEqual(view.routes.map(r => r.id), ["generation", "decision", "transcription", "voice", "embedding"]);
    for (const r of view.routes) {
      assert.equal(r.state, "gap");
      assert.equal(r.gap?.code, "no_connection");
      assert.equal(r.selectedConnectionId, null);
      assert.deepEqual(r.candidates, []);
    }
    assert.equal(route(view, "voice").gap?.reason, route(view, "transcription").gap?.reason);
    assert.equal(route(view, "voice").switchable, false);
  } finally { s.close(); }
});

test("an OpenAI-only user sees generation and transcription ready and the decision gap before any work starts", () => {
  const s = setup();
  try {
    const conn = connection();
    s.vault.store(refOf(conn), OPENAI_KEY);
    s.service.registerConnection(conn);
    const view = connectionsView(s.service.statusReadback(TENANT, USER));
    const generation = route(view, "generation");
    assert.equal(generation.state, "ready");
    assert.equal(generation.candidates[0]?.selectable, true);
    const decision = route(view, "decision");
    assert.equal(decision.state, "gap");
    assert.equal(decision.gap?.code, "missing_route");
    assert.match(decision.gap?.reason ?? "", /cannot serve decider/);
    assert.equal(decision.candidates[0]?.selectable, false);
    assert.equal(decision.candidates[0]?.effective, "unsupported");
    // Since the BK01 split, an OpenAI key serves general transcription
    // on its own surface: the 전사 route (and voice, its mirror) is
    // ready. Only the decision route still gaps.
    assert.equal(route(view, "transcription").state, "ready");
    assert.equal(route(view, "voice").state, "ready");
    // The gap list names routes, not just capabilities: voice would be
    // listed too if it gapped — it no longer does.
    assert.deepEqual(view.gaps.map(g => g.route), ["decision"]);
  } finally { s.close(); }
});

test("a validated OpenRouter connection makes every route ready and voice mirrors the transcription selection", async () => {
  const http = (async (input: unknown) => {
    const url = String(input);
    if (url.endsWith("/auth/key")) return new Response(JSON.stringify({ data: { usage: 1, limit: null } }), { status: 200 });
    if (url.endsWith("/models")) return new Response(JSON.stringify({
      data: [{ id: "perplexity/pplx-decider-v1.3" }, { id: "microsoft/mai-transcribe-2" }],
    }), { status: 200 });
    return new Response("{}", { status: 404 });
  }) as unknown as typeof fetch;
  const s = setup(http);
  try {
    const conn = connection({
      connectionId: "conn-openrouter-1", provider: "openrouter", secretRef: "conn-openrouter-1",
    });
    s.vault.store(refOf(conn), OPENROUTER_KEY);
    s.service.registerConnection(conn);
    await s.service.validateConnection(TENANT, USER, conn.connectionId);
    s.service.switchRoute(TENANT, USER, "transcription", conn.connectionId);
    const view = connectionsView(s.service.statusReadback(TENANT, USER));
    for (const r of view.routes) assert.equal(r.state, "ready", `${r.id} ready`);
    const voice = route(view, "voice");
    assert.equal(voice.selectedConnectionId, conn.connectionId);
    assert.equal(voice.selectedConnectionId, route(view, "transcription").selectedConnectionId);
    const card = view.connections.find(c => c.connectionId === conn.connectionId);
    assert.ok(card);
    assert.equal(card.label, "OpenRouter · API 키");
    assert.deepEqual(card.capabilities.map(c => [c.capability, c.effective]),
      [["generation", "ready"], ["decider", "ready"], ["lecture-stt", "ready"], ["transcription", "ready"], ["image", "unsupported"], ["embedding", "ready"]]);
  } finally { s.close(); }
});

test("a ChatGPT sign-in connection is shown as an unverified, non-selectable generation candidate", () => {
  const s = setup();
  try {
    const conn = connection({ connectionId: "conn-chatgpt-1", credentialKind: "chatgpt-sign-in", secretRef: "conn-chatgpt-1" });
    s.vault.store(refOf(conn), CHATGPT);
    s.service.registerConnection(conn);
    const view = connectionsView(s.service.statusReadback(TENANT, USER));
    const candidate = route(view, "generation").candidates[0];
    assert.equal(candidate?.effective, "unverified");
    assert.equal(candidate?.selectable, false);
    assert.equal(candidate?.label, "OpenAI · ChatGPT 로그인");
  } finally { s.close(); }
});

test("a local switch matches the service's own switch readback, revisions included", () => {
  const s = setup();
  try {
    const openai = connection();
    const openrouter = connection({
      connectionId: "conn-openrouter-1", provider: "openrouter", secretRef: "conn-openrouter-1",
    });
    s.vault.store(refOf(openai), OPENAI_KEY);
    s.vault.store(refOf(openrouter), OPENROUTER_KEY);
    s.service.registerConnection(openai);
    s.service.registerConnection(openrouter);
    const before = s.service.statusReadback(TENANT, USER);
    const local = applyLocalSwitch(before, "generation", openai.connectionId);
    assert.equal(local.status, "switched");
    if (local.status !== "switched") return;
    const serviceResult = s.service.switchRoute(TENANT, USER, "generation", openai.connectionId);
    assert.equal(serviceResult.status, "switched");
    const after = s.service.statusReadback(TENANT, USER);
    assert.deepEqual(local.readback.routes, after.routes);
    assert.deepEqual(local.readback.gaps, after.gaps);
    assert.deepEqual(
      local.readback.connections.map(c => [c.connection.connectionId, c.connection.routeRevision]),
      after.connections.map(c => [c.connection.connectionId, c.connection.routeRevision]));
    // The switch applies to the next call: the resolved route revision moved.
    const resolved = local.readback.routes.find(r => r.capability === "generation")?.resolution;
    assert.equal(resolved?.status, "resolved");
    if (resolved?.status === "resolved") assert.equal(resolved.routeRevision, 1);
  } finally { s.close(); }
});

test("the selected embedding connection pins its own model independently of the generation route", () => {
  const s = setup();
  try {
    const router = connection({ connectionId: "router", provider: "openrouter" });
    const openai = connection({ connectionId: "direct", provider: "openai" });
    const login = connection({ connectionId: "login", credentialKind: "chatgpt-sign-in" });
    for (const row of [router, openai, login]) s.service.registerConnection(row);
    s.service.switchRoute(TENANT, USER, "generation", openai.connectionId);
    const read = () => s.service.statusReadback(TENANT, USER);
    const before = read();
    assert.equal(route(connectionsView(before), "embedding").selectedConnectionId, null);
    const local = applyLocalSwitch(before, "embedding", router.connectionId);
    assert.equal(local.status, "switched");
    assert.equal(s.service.switchRoute(TENANT, USER, "embedding", router.connectionId).status, "switched");
    if (local.status === "switched") assert.deepEqual(local.readback.routes, read().routes);
    function selected(capability: "embedding" | "generation") {
      const entry = read().routes.find(row => row.capability === capability);
      assert.equal(entry?.resolution?.status, "resolved");
      return [entry.selectedConnectionId, entry.resolution.modelPin];
    }
    assert.deepEqual(selected("embedding"), ["router", "qwen/qwen3-embedding-8b"]);
    assert.deepEqual(selected("generation"), ["direct", null]);
    assert.equal(s.service.switchRoute(TENANT, USER, "embedding", login.connectionId).status, "refused");
    assert.deepEqual(selected("embedding"), ["router", "qwen/qwen3-embedding-8b"]);
    const snapshot = read();
    const previousVersion = { ...snapshot, routes: snapshot.routes.filter(r => r.capability !== "embedding") };
    const direct = applyLocalSwitch(previousVersion, "embedding", openai.connectionId);
    assert.equal(s.service.switchRoute(TENANT, USER, "embedding", openai.connectionId).status, "switched");
    assert.equal(direct.status, "switched");
    if (direct.status === "switched") assert.deepEqual(direct.readback.routes, read().routes);
    assert.deepEqual(selected("embedding"), ["direct", "text-embedding-3-small"]);
    assert.equal(s.service.switchRoute(TENANT, "other-student", "embedding", openai.connectionId).status, "refused");
    assert.equal(s.service.statusReadback(TENANT, "other-student").routes.find(r => r.capability === "embedding")?.selectedConnectionId, null);
  } finally { s.close(); }
});

test("a refused local switch returns the typed refusal and leaves the readback untouched", () => {
  const s = setup();
  try {
    const conn = connection();
    s.vault.store(refOf(conn), OPENAI_KEY);
    s.service.registerConnection(conn);
    const before = s.service.statusReadback(TENANT, USER);
    const snapshot = JSON.parse(JSON.stringify(before)) as unknown;
    const refused = applyLocalSwitch(before, "decision", conn.connectionId);
    assert.equal(refused.status, "refused");
    if (refused.status === "refused") assert.equal(refused.code, "missing_route");
    assert.deepEqual(before, snapshot);
    const unknown = applyLocalSwitch(before, "generation", "conn-absent");
    assert.equal(unknown.status, "refused");
    if (unknown.status === "refused") assert.equal(unknown.code, "unknown_connection");
  } finally { s.close(); }
});

test("switching the voice route is the transcription switch — one shared transcription selection", () => {
  const s = setup();
  try {
    const conn = connection({
      connectionId: "conn-openrouter-1", provider: "openrouter", secretRef: "conn-openrouter-1",
    });
    s.vault.store(refOf(conn), OPENROUTER_KEY);
    s.service.registerConnection(conn);
    const before = s.service.statusReadback(TENANT, USER);
    const viaVoice = applyLocalSwitch(before, "voice", conn.connectionId);
    const viaTranscription = applyLocalSwitch(before, "transcription", conn.connectionId);
    assert.deepEqual(viaVoice, viaTranscription);
    assert.equal(viaVoice.status, "switched");
    if (viaVoice.status === "switched") {
      const view = connectionsView(viaVoice.readback);
      assert.equal(route(view, "voice").selectedConnectionId, conn.connectionId);
    }
  } finally { s.close(); }
});

test("a Google Workspace connection (GW01) is listed but never offered as a model route", () => {
  const s = setup();
  try {
    const conn = connection({
      connectionId: "conn-google-1", provider: "google", credentialKind: "google-oauth", secretRef: "conn-google-1",
    });
    s.service.registerConnection(conn);
    const view = connectionsView(s.service.statusReadback(TENANT, USER));
    const card = view.connections.find(c => c.connectionId === conn.connectionId);
    assert.equal(card?.label, "Google · Google 로그인");
    assert.deepEqual(card?.capabilities.map(c => c.effective), ["unsupported", "unsupported", "unsupported", "unsupported", "unsupported", "unsupported"]);
    for (const r of view.routes) {
      assert.equal(r.candidates.find(c => c.connectionId === conn.connectionId)?.selectable, false);
    }
  } finally { s.close(); }
});

test("the view model never carries secret material, even when the vault holds the key", async () => {
  const s = setup();
  try {
    const conn = connection({
      connectionId: "conn-openrouter-1", provider: "openrouter", secretRef: "conn-openrouter-1",
    });
    s.vault.store(refOf(conn), OPENROUTER_KEY);
    s.service.registerConnection(conn);
    await s.service.validateConnection(TENANT, USER, conn.connectionId);
    const view = connectionsView(s.service.statusReadback(TENANT, USER));
    const serialized = JSON.stringify(view);
    assert.ok(!serialized.includes(SECRET), "no API key in the view model");
    assert.ok(!serialized.includes("apiKey"), "no key field in the view model");
  } finally { s.close(); }
});

test("the bundled demo readback is internally consistent with the route registry", () => {
  const readback = demoConnectionReadback();
  for (const entry of readback.routes) {
    const target = readback.connections.find(c => c.connection.connectionId === entry.selectedConnectionId);
    assert.ok(target, `route ${entry.capability} names a listed connection`);
    assert.deepEqual(entry.resolution, resolveRoute(target.connection, entry.capability));
  }
  const view = connectionsView(readback);
  assert.equal(view.routes.length, 5);
  assert.equal(route(view, "generation").selectedLabel, "OpenRouter · API 키");
  assert.equal(route(view, "generation").state, "ready");
});

// DP03.3 repair r5 T: the switch button's particle follows the label's last syllable ('API 키로', never '키으로').
test("switch label: 로 after a vowel or ㄹ, 으로 after another final consonant, (으)로 after a non-Hangul end", () => {
  assert.equal(withRo("OpenAI · API 키"), "OpenAI · API 키로");
  assert.equal(withRo("로컬 모델"), "로컬 모델로", "final ㄹ takes 로");
  assert.equal(withRo("Anthropic · 구독 연결"), "Anthropic · 구독 연결로", "final ㄹ takes 로");
  assert.equal(withRo("OpenAI · 구독 계정"), "OpenAI · 구독 계정으로", "final ㅇ takes 으로");
  assert.equal(withRo("Whisper 서버"), "Whisper 서버로");
  assert.equal(withRo("OpenAI"), "OpenAI(으)로", "a non-Hangul end keeps the safe form");
  assert.equal(withRo("모델 2"), "모델 2(으)로");
});

/** The few element members renderConnections uses: text, class, type, click listeners and appended children. */
interface Drawn { tag: string; textContent: string; className: string; type: string; kids: Drawn[]; clicks: (() => void)[] }
const drawn = (tag: string): Drawn => {
  const n = { tag, textContent: "", className: "", type: "", kids: [] as Drawn[], clicks: [] as (() => void)[],
    append(...xs: Drawn[]) { n.kids.push(...xs); }, addEventListener(_: string, f: () => void) { n.clicks.push(f); } };
  return n;
};
const walk = (n: Drawn): Drawn[] => [n, ...n.kids.flatMap(walk)];

// DP03.3 repair r8 checks-3: the particle as the panel draws it. The helper test above cannot see renderConnections
// going back to `${label}으로 전환` (the original 'API 키으로'); this reads the buttons it really draws.
test("the rendered switch buttons say 'OpenAI · API 키로 전환' on the demo readback, never '키으로'", () => {
  const g = globalThis as { document?: unknown };
  const had = "document" in g, was = g.document;
  g.document = { createElement: drawn };
  try {
    const root = drawn("div"), switched: [UiRouteId, string][] = [];
    renderConnections(root as unknown as HTMLElement, connectionsView(demoConnectionReadback()), (r, id) => { switched.push([r, id]); });
    const buttons = walk(root).filter(n => n.tag === "button" && n.className.split(" ").includes("lms-conn__switch"));
    assert.deepEqual(buttons.map(b => b.textContent), ["OpenAI · API 키로 전환", "OpenAI · API 키로 전환", "OpenAI · API 키로 전환"],
      "generation, transcription and embedding offer the OpenAI key");
    assert.ok(walk(root).every(n => !n.textContent.includes("키으로")), "no '키으로' anywhere in the panel");
    for (const b of buttons) assert.equal(b.type, "button");
    buttons[0]!.clicks.forEach(f => f());
    assert.deepEqual(switched, [["generation", "demo-openai"]], "the first button switches generation to the OpenAI key");
  } finally {
    if (had) g.document = was; else delete g.document;
  }
});
