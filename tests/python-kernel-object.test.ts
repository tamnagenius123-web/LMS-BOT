import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import type { PythonCellRequest } from "../packages/contracts/src/python.js";

const shim = registerHooks({ resolve(id, ctx, next) {
  return id === "cloudflare:workers"
    ? { url: "data:text/javascript,export class DurableObject {}", shortCircuit: true }
    : next(id, ctx);
} });
const { PythonKernelDO } = await import("../workers/gateway/src/durable/python-kernel-object.js");
shim.deregister();

const scope = { tenantId: "t", userId: "u", taskId: "a", sessionId: "s", kernelId: "k" };
const objectName = JSON.stringify(["t", "u", "a", "s", "k"]);
const input = (epoch: number) => ({ cell: "1 + 1", expectedKernelEpoch: epoch });

function deferred() {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((ok, fail) => { resolve = ok; reject = fail; });
  return { promise, resolve, reject };
}

function fixture() {
  const kv = new Map<string, unknown>();
  const cells: PythonCellRequest[] = [];
  let exit = deferred();
  let ready = true;
  let cold = false;
  let hold: Promise<void> | undefined;
  let destroyHold: Promise<void> | undefined;
  let customReceipt: Response | undefined;
  const container = {
    images: { base: "registry/kernel@sha256:" + "a".repeat(64) }, running: false,
    start(options: unknown) {
      assert.equal(container.running, false);
      assert.deepEqual(options, { image: container.images.base, enableInternet: false });
      container.running = true;
      exit = deferred();
    },
    monitor: () => exit.promise,
    async destroy() { await destroyHold; container.running = false; exit.resolve(); },
    getTcpPort(port: number) {
      assert.equal(port, 8080);
      return { async fetch(request: Request) {
        if (new URL(request.url).pathname === "/ready") {
          if (cold) { cold = false; throw new Error("port not listening"); }
          return new Response(null, { status: ready ? 204 : 403 });
        }
        assert.equal(new URL(request.url).pathname, "/cells");
        const cell: PythonCellRequest = await request.json();
        cells.push(cell);
        await hold;
        if (customReceipt) return customReceipt;
        const { source: _, ...identity } = cell;
        return Response.json({ ...identity, nextKernelEpoch: cell.kernelEpoch, outcome: "completed",
          summary: "2", capturedBytes: 1, truncated: false, outputRef: null, auditIds: [] });
      } };
    },
  };
  const ctx = { id: objectName, storage: { kv: { get: (k: string) => kv.get(k),
    put: (k: string, v: unknown) => { kv.set(k, v); } } }, container, waitUntil: (_p: Promise<void>) => {} };
  const create = () => new PythonKernelDO(ctx, { PYTHON_KERNEL: { idFromName: (name: string) => name } });
  return { create, cells, container, kv, exit: () => { container.running = false; exit.reject(new Error("exited")); },
    refuseReady: () => { ready = false; }, startCold: () => { cold = true; },
    holdCell: (p: Promise<void>) => { hold = p; },
    holdDestroy: (p: Promise<void>) => { destroyHold = p; },
    respond: (response: Response) => { customReceipt = response; } };
}

test("gateway object fences stopped epochs across eviction and rejects the wrong object scope", async () => {
  const f = fixture();
  const first = f.create();
  await assert.rejects(first.open({ ...scope, userId: "other" }));
  const epoch = await first.open(scope);
  assert.equal((await first.cell("one", input(epoch))).summary, "2");
  await first.stop(epoch);
  const next = f.create();
  await assert.rejects(next.cell("old", input(epoch)));
  const fresh = await next.open(scope);
  assert.ok(fresh > epoch);
  await assert.rejects(next.cell("old", input(epoch)));
  await assert.rejects(next.stop(epoch));
  assert.equal((await next.cell("new", input(fresh))).summary, "2");
  assert.deepEqual(f.cells.map(cell => cell.cellId), ["one", "new"]);
});

test("loss of an object cannot reattach an orphan, and a crashed process cannot dispatch", async () => {
  const f = fixture();
  const epoch = await f.create().open(scope);
  const recreated = f.create();
  await assert.rejects(recreated.cell("lost", input(epoch)));
  const newer = await recreated.open(scope);
  assert.ok(newer > epoch);
  f.exit();
  await assert.rejects(recreated.cell("stopped", input(newer)));
  assert.equal(f.cells.length, 0);
});

test("a cell in flight cannot overlap another or complete after stop; destroy gates replacement", async () => {
  const f = fixture();
  const obj = f.create();
  const epoch = await obj.open(scope);
  const cell = deferred();
  f.holdCell(cell.promise);
  const pending = obj.cell("first", input(epoch));
  await assert.rejects(obj.cell("second", input(epoch)));
  const destroy = deferred();
  f.holdDestroy(destroy.promise);
  const stopping = obj.stop(epoch);
  await assert.rejects(obj.open(scope));
  await assert.rejects(obj.cell("third", input(epoch)));
  destroy.resolve();
  await stopping;
  const newer = await obj.open(scope);
  cell.resolve();
  await assert.rejects(pending);
  await obj.cell("new", input(newer));
  assert.deepEqual(f.cells.map(x => x.cellId), ["first", "new"]);
});

test("readiness failure never opens the cell port for a request", async () => {
  const f = fixture();
  f.refuseReady();
  const obj = f.create();
  await assert.rejects(obj.open(scope));
  await assert.rejects(obj.cell("early", input(1)));
  assert.equal(f.container.running, false);
  assert.equal(f.cells.length, 0);
});

test("cold start retries only its readiness probe until the port listens", async () => {
  const f = fixture();
  f.startCold();
  const obj = f.create();
  const epoch = await obj.open(scope);
  assert.equal(f.cells.length, 0);
  await obj.cell("one", input(epoch));
  assert.equal(f.cells.length, 1);
});

test("corrupt storage and unpinned images cannot start a process", async () => {
  const f = fixture();
  const obj = f.create();
  f.kv.set("kernelFence", NaN);
  await assert.rejects(obj.open(scope));
  f.kv.clear();
  f.container.images.base = "registry/kernel:latest";
  await assert.rejects(obj.open(scope));
  assert.equal(f.container.running, false);
});

test("a wrong-scope or oversized reply retires the process after a single dispatch", async () => {
  for (const response of [Response.json({ ...scope, tenantId: "other", cellId: "one", kernelEpoch: 1,
    nextKernelEpoch: 1, outcome: "completed", summary: "2", capturedBytes: 1, truncated: false,
    outputRef: null, auditIds: [] }), new Response(" ".repeat(1_048_577))]) {
    const f = fixture();
    const obj = f.create();
    const epoch = await obj.open(scope);
    f.respond(response);
    await assert.rejects(obj.cell("one", input(epoch)));
    await assert.rejects(obj.cell("two", input(epoch)));
    assert.equal(f.container.running, false);
    assert.equal(f.cells.length, 1);
  }
});

test("the private kernel cannot issue a vault reference or gateway audit record", async () => {
  for (const claim of [
    { auditIds: ["audit-1"], outputRef: null },
    { auditIds: [], outputRef: { tenantId: scope.tenantId, artifactId: "out", revisionId: "r1" } },
  ]) {
    const f = fixture();
    const obj = f.create();
    const epoch = await obj.open(scope);
    f.respond(Response.json({ ...scope, ...claim, cellId: "one", kernelEpoch: epoch, nextKernelEpoch: epoch,
      outcome: "completed", summary: "2", capturedBytes: 1, truncated: false }));
    await assert.rejects(obj.cell("one", input(epoch)), /unverified external effect/);
    assert.equal(f.container.running, false);
  }
});
