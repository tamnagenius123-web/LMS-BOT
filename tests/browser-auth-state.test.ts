import assert from "node:assert/strict";
import test from "node:test";
import { AUTH_STATE_FORMAT, parsePortableAuthState, type AuthStateSlot } from "../packages/contracts/src/browser-auth-state.js";
import type { CredentialRef } from "../packages/contracts/src/credentials.js";
import { BrowserAuthStateStore } from "../packages/vault/src/browser-auth-state.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import type { MasterKeyPort } from "../packages/vault/src/credentials.js";

// BA06 — encrypted, owner-bound portable browser auth state. Every value below is obviously synthetic.
const SECRET = "SYNTHETIC-NOT-A-REAL-COOKIE";
const state = () => ({
  cookies: [{ name: "synthetic_session", value: SECRET, domain: "127.0.0.1", path: "/", expires: -1, size: 44,
    httpOnly: true, secure: false, session: true }],
  origins: [{ origin: "http://127.0.0.1:8080", localStorage: [{ name: "synthetic_key", value: "SYNTHETIC-LOCAL" }],
    sessionStorage: [{ name: "synthetic_tab", value: "SYNTHETIC-SESSION" }] }],
});
const keys: MasterKeyPort = { keyVersion: "test-1", masterKey: () => new Uint8Array(32).fill(7) };
const alice: AuthStateSlot = { tenantId: "tenant-a", userId: "alice", service: "canvas", credentialId: "cred-a" };
const bob: AuthStateSlot = { tenantId: "tenant-a", userId: "bob", service: "canvas", credentialId: "cred-a" };
const DRIVER = "agent-browser@0.45.0";

function setup() {
  const sql = nodeSqlitePort().sql;
  const fingerprints = new Map<string, string | null>([["alice", "fp-1"], ["bob", "fp-b"]]);
  let now = "2026-12-13T12:00:00.000Z";
  const store = new BrowserAuthStateStore(sql, keys,
    { fingerprint: (ref: CredentialRef) => fingerprints.get(ref.userId) ?? null }, () => now);
  const commit = (slot = alice, o: Record<string, unknown> = {}) => store.commit(slot, { expectedFingerprint: fingerprints.get(slot.userId)!,
    previousAuthRevision: null, state: state(), format: AUTH_STATE_FORMAT, driverRevision: DRIVER, expiresAt: "2026-12-14T12:00:00.000Z", ...o });
  const restore = (slot = alice, o: Record<string, unknown> = {}) => store.restore(slot, { format: AUTH_STATE_FORMAT, driverRevision: DRIVER, ...o });
  return { sql, store, fingerprints, commit, restore, setNow: (t: string) => { now = t; } };
}

test("the parser accepts exactly the observed driver format and refuses anything else", () => {
  assert.deepEqual(parsePortableAuthState(state()), state());
  assert.equal(parsePortableAuthState({ ...state(), indexedDB: [] }), null, "a new top-level field is a format change");
  assert.equal(parsePortableAuthState({ ...state(), cookies: [{ ...state().cookies[0], partitionKey: "x" }] }), null);
  assert.equal(parsePortableAuthState({ ...state(), origins: [{ ...state().origins[0], origin: "http://127.0.0.1:8080/path" }] }), null);
});

test("a committed state restores exactly, and nothing plaintext is at rest", () => {
  const { sql, commit, restore } = setup();
  const c = commit();
  assert.equal(c.status, "committed");
  const r = restore();
  assert.equal(r.status, "restored");
  if (r.status !== "restored" || c.status !== "committed") return;
  assert.deepEqual(r.state, state());
  assert.deepEqual([r.authRevision, r.credentialFingerprint], [c.authRevision, "fp-1"]);
  const rows = JSON.stringify(sql.rows("SELECT * FROM browser_auth_states"));
  for (const plain of [SECRET, "SYNTHETIC-LOCAL", "SYNTHETIC-SESSION", "synthetic_session"]) assert.ok(!rows.includes(plain), plain);
});

test("commits are compare-and-swap on the previous auth revision: an old browser cannot overwrite a later login", () => {
  const { commit } = setup();
  const first = commit();
  assert.equal(first.status, "committed");
  if (first.status !== "committed") return;
  const second = commit(alice, { previousAuthRevision: first.authRevision });
  assert.equal(second.status, "committed");
  assert.deepEqual(commit(alice, { previousAuthRevision: first.authRevision }), { status: "refused", reason: "revision_conflict" });
  assert.deepEqual(commit(alice, { previousAuthRevision: null }), { status: "refused", reason: "revision_conflict" });
});

test("a replaced or revoked credential invalidates the state; commits must name the current credential", () => {
  const { commit, restore, fingerprints } = setup();
  commit();
  fingerprints.set("alice", "fp-2"); // the school password was replaced
  assert.deepEqual(restore(), { status: "refused", reason: "credential_changed" });
  assert.deepEqual(restore(), { status: "absent" }, "the stale revision is gone, not kept for later");
  assert.deepEqual(commit(alice, { expectedFingerprint: "fp-1" }), { status: "refused", reason: "credential_changed" });
  fingerprints.set("alice", null); // revoked
  assert.deepEqual(commit(alice, { expectedFingerprint: "fp-2" }), { status: "refused", reason: "credential_absent" });
});

test("another student can never read, import or replay the state", () => {
  const { sql, commit, restore } = setup();
  commit();
  assert.deepEqual(restore(bob), { status: "absent" });
  // Replay: transplant alice's stored row into bob's slot.
  const row = sql.rows("SELECT * FROM browser_auth_states WHERE user_id = 'alice'")[0]!;
  sql.run(`INSERT INTO browser_auth_states(tenant_id, user_id, service, credential_id, record) VALUES(?,?,?,?,?)`,
    "tenant-a", "bob", "canvas", "cred-a", String(row.record));
  assert.deepEqual(restore(bob), { status: "refused", reason: "tampered" });
});

test("tampering with the ciphertext or the bound metadata fails closed", () => {
  const { sql, commit, restore } = setup();
  commit();
  const record = JSON.parse(String(sql.rows("SELECT record FROM browser_auth_states")[0]!.record));
  const put = (r: unknown) => sql.run("UPDATE browser_auth_states SET record = ?", JSON.stringify(r));
  const body = Buffer.from(record.ciphertext, "base64"); body[0] = body[0]! ^ 1;
  put({ ...record, ciphertext: body.toString("base64") });
  assert.deepEqual(restore(), { status: "refused", reason: "tampered" });
  put({ ...record, expiresAt: "2099-01-01T00:00:00.000Z" }); // extend its own lifetime
  assert.deepEqual(restore(), { status: "refused", reason: "tampered" });
  put({ ...record, credentialFingerprint: "fp-9" });
  assert.deepEqual(restore(), { status: "refused", reason: "tampered" });
  sql.run("UPDATE browser_auth_states SET record = 'not json'");
  assert.deepEqual(restore(), { status: "refused", reason: "tampered" });
});

test("a changed state format or driver revision, or an expired state, is refused", () => {
  const { commit, restore, setNow } = setup();
  commit();
  assert.deepEqual(restore(alice, { format: "agent-browser-state/0.46.0" }), { status: "refused", reason: "format_changed" });
  assert.deepEqual(restore(alice, { driverRevision: "agent-browser@0.46.0" }), { status: "refused", reason: "format_changed" });
  setNow("2026-12-14T12:00:00.000Z");
  assert.deepEqual(restore(), { status: "refused", reason: "expired" });
});

test("invalid input is refused before anything is stored, and refusals never echo state values", () => {
  const { sql, commit, store } = setup();
  const bad = commit(alice, { state: { ...state(), indexedDB: [{ secret: SECRET }] } });
  assert.deepEqual(bad, { status: "refused", reason: "state_invalid" });
  assert.deepEqual(commit(alice, { expiresAt: "2026-12-13T11:00:00.000Z" }), { status: "refused", reason: "expiry_invalid" });
  assert.equal(sql.rows("SELECT * FROM browser_auth_states").length, 0);
  assert.ok(!JSON.stringify(bad).includes(SECRET));
  commit();
  assert.equal(store.invalidate(alice), true);
  assert.equal(store.invalidate(alice), false);
});
