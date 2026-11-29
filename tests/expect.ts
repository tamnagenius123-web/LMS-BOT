// Shared precondition assertions for tests. A test must never narrow a
// result with an early `return` — that turns an unexpected result into a
// silent pass. These fail loudly instead, and keep TypeScript narrowing.
import assert from "node:assert/strict";

/** Fails unless the result is the ok branch; narrows to it. */
export function expectOk<R extends { ok: boolean }>(result: R): asserts result is Extract<R, { ok: true }> {
  assert.equal(result.ok, true, `expected an ok result, got ${JSON.stringify(result)}`);
}

/** Fails unless `value.status` is exactly `status`; narrows to that variant. */
export function expectStatus<V extends { status: string }, S extends V["status"]>(
  value: V, status: S): asserts value is Extract<V, { status: S }> {
  assert.equal(value.status, status);
}

/** Fails when `value.status` is `status`; narrows that variant away. */
export function expectNotStatus<V extends { status: string }, S extends V["status"]>(
  value: V, status: S): asserts value is Exclude<V, { status: S }> {
  assert.notEqual(value.status, status, `unexpected status ${status}: ${JSON.stringify(value)}`);
}
