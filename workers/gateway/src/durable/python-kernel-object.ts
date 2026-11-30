import { DurableObject } from "cloudflare:workers";
import { z } from "zod";
import {
  admitPythonCell, parsePythonCellReceipt, pythonKernelScopeSchema,
  PYTHON_CELL_TIMEOUT_SECONDS, PYTHON_MAX_CAPTURED_OUTPUT_BYTES, type PythonKernelState,
} from "../../../../packages/contracts/src/python.js";

interface KernelContainer {
  readonly running: boolean;
  readonly images: { base?: string };
  start(options: { image: string; enableInternet: false }): void;
  monitor(): Promise<void>;
  destroy(): Promise<void>;
  getTcpPort(port: number): { fetch(request: Request): Promise<Response> };
}
interface KernelContext {
  id: { toString(): string };
  storage: { kv: { get(key: string): unknown; put(key: string, value: unknown): void } };
  container?: KernelContainer;
  waitUntil(promise: Promise<void>): void;
}
interface KernelEnv {
  PYTHON_KERNEL?: { idFromName(name: string): { toString(): string } };
}
const fenceSchema = z.strictObject({ epoch: z.number().int().positive(), revoked: z.boolean() });

async function readReceipt(response: Response): Promise<unknown> {
  const reader = response.body?.getReader();
  if (!reader || !response.ok) throw new Error("kernel receipt unavailable");
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0, text = "";
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.byteLength;
      if (bytes > PYTHON_MAX_CAPTURED_OUTPUT_BYTES) throw new Error("kernel receipt too large");
      text += decoder.decode(part.value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } finally {
    void reader.cancel().catch(() => {});
  }
}

// Only this instance's witnessed process can be ready. Durable storage fences
// generations; it never restores a live process, pending cell or its source.
export class PythonKernelDO extends DurableObject {
  #ctx: KernelContext;
  #env: KernelEnv;
  #live?: PythonKernelState;
  #opening = false;
  #destroying?: Promise<void>;
  #needsDestroy = false;

  constructor(ctx: KernelContext, env: KernelEnv) {
    super(ctx, env);
    this.#ctx = ctx;
    this.#env = env;
  }

  async open(value: unknown): Promise<number> {
    const scope = pythonKernelScopeSchema.parse(value);
    const name = JSON.stringify([scope.tenantId, scope.userId, scope.taskId, scope.sessionId, scope.kernelId]);
    if (this.#env.PYTHON_KERNEL?.idFromName(name).toString() !== this.#ctx.id.toString())
      throw new Error("wrong kernel object");
    const container = this.#ctx.container;
    const image = container?.images?.base;
    if (!container || !image || !/@sha256:[0-9a-f]{64}$/.test(image)) throw new Error("kernel image unavailable");
    if (this.#opening || this.#destroying) throw new Error("kernel is transitioning");
    if (this.#live && container.running) return this.#live.kernelEpoch;

    this.#opening = true;
    let state: PythonKernelState | undefined;
    try {
      if (this.#live) this.#retire(this.#live);
      if (container.running || this.#needsDestroy) await this.#destroy(container);
      const last = this.#ctx.storage.kv.get("kernelFence");
      // An unrevoked fence left by eviction is spent too.
      const epoch = last === undefined ? 1 : fenceSchema.parse(last).epoch + 1;
      if (!Number.isSafeInteger(epoch)) throw new Error("kernel epoch exhausted");
      this.#ctx.storage.kv.put("kernelFence", { epoch, revoked: false });
      state = { scope, kernelEpoch: epoch, status: "starting" };
      this.#live = state;
      this.#needsDestroy = true;
      container.start({ image, enableInternet: false });
      const observed = state;
      const exited = () => {
        if (this.#live !== observed) return;
        this.#retire(observed);
        this.#needsDestroy = false;
      };
      this.#ctx.waitUntil(container.monitor().then(exited, exited));
      await this.#waitReady(container, state);
      if (!container.running || this.#live !== state) throw new Error("kernel is not ready");
      state.status = "ready";
      return epoch;
    } catch (error) {
      if (state) {
        this.#retire(state);
        await this.#destroy(container);
      }
      throw error;
    } finally {
      this.#opening = false;
    }
  }

  async cell(cellId: string, input: unknown) {
    const state = this.#live;
    const container = this.#ctx.container;
    if (!state || !container?.running) throw new Error("kernel unavailable");
    const cell = admitPythonCell(state, cellId, input);
    state.status = "busy";
    try {
      const response = await container.getTcpPort(8080).fetch(new Request("http://kernel/cells", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(cell),
        redirect: "error", signal: AbortSignal.timeout(PYTHON_CELL_TIMEOUT_SECONDS * 1000),
      }));
      const receipt = parsePythonCellReceipt(cell, await readReceipt(response));
      // Only the gateway and vault can attest external effects. This private
      // image has no tool bridge from which to resolve those attestations.
      if (receipt.outputRef !== null || receipt.auditIds.length > 0)
        throw new Error("kernel reported an unverified external effect");
      if (this.#live !== state || !container.running) throw new Error("kernel stopped during cell");
      if (receipt.outcome === "completed" || receipt.outcome === "raised") {
        state.status = "ready";
      } else {
        if (receipt.nextKernelEpoch !== state.kernelEpoch + 1) throw new Error("unexpected reset epoch");
        await this.stop(state.kernelEpoch);
      }
      return receipt;
    } catch (error) {
      if (this.#live === state) await this.stop(state.kernelEpoch);
      throw error;
    }
  }

  async stop(epoch: number): Promise<void> {
    const state = this.#live;
    if (!state || state.kernelEpoch !== epoch) throw new Error("stale kernel stop");
    this.#retire(state);
    await this.#destroy(this.#ctx.container!);
  }

  async #waitReady(container: KernelContainer, state: PythonKernelState): Promise<void> {
    const deadline = AbortSignal.timeout(5_000);
    while (this.#live === state && !deadline.aborted) {
      const response = await container.getTcpPort(8080).fetch(new Request("http://kernel/ready", {
        redirect: "error", signal: deadline,
      })).catch(() => null);
      void response?.body?.cancel().catch(() => {});
      if (response?.ok) return;
      if (response && response.status < 500) break;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    throw new Error("kernel is not ready");
  }

  #retire(state: PythonKernelState): void {
    if (this.#live !== state) return;
    this.#live = undefined;
    const fence = fenceSchema.parse(this.#ctx.storage.kv.get("kernelFence"));
    if (fence.epoch === state.kernelEpoch)
      this.#ctx.storage.kv.put("kernelFence", { epoch: fence.epoch, revoked: true });
  }

  #destroy(container: KernelContainer): Promise<void> {
    this.#needsDestroy = true;
    return this.#destroying ??= container.destroy().then(() => { this.#needsDestroy = false; })
      .finally(() => { this.#destroying = undefined; });
  }
}
