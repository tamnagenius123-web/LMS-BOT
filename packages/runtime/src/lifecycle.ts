import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { dispatchCommand, type DispatchResult } from "./dispatcher.js";
import { createRuntimeRequestHandler, type RuntimeHttpPorts } from "./server.js";

// BA04.2: the running runtime. It serves the BA04.1 HTTP computer protocol and owns the child work started through
// the fixed dispatcher, so shutdown can stop that work instead of leaving children behind.

export type DispatchRequest = Omit<Parameters<typeof dispatchCommand>[0], "signal">;
export interface RuntimeService {
  readonly url: string;
  /** Runs one fixed command as work owned by this service; after close() it is refused as cancelled. */
  dispatch(request: DispatchRequest): Promise<DispatchResult>;
  /** Aborts running child work, closes the listener and its connections, then waits for both. Idempotent. */
  close(): Promise<void>;
}

/** Rejects (startup failure) when the listener cannot be bound; nothing is left running in that case. */
export async function startRuntimeService(options: { host: string; port: number; ports?: RuntimeHttpPorts }):
  Promise<RuntimeService> {
  const server = createServer(createRuntimeRequestHandler(options.ports ?? {}));
  await new Promise<void>((resolve, reject) => {
    const failed = (error: Error) => { server.off("listening", listening); reject(error); };
    const listening = () => { server.off("error", failed); resolve(); };
    server.once("error", failed).once("listening", listening).listen(options.port, options.host);
  });
  const { address, port } = server.address() as AddressInfo;
  const host = address.includes(":") ? `[${address}]` : address;
  const work = new AbortController(), running = new Set<Promise<DispatchResult>>();
  let closing: Promise<void> | null = null;
  return {
    url: `http://${host}:${port}`,
    dispatch(request) {
      // After close() the signal is aborted, so the dispatcher refuses the command as cancelled without spawning it.
      const run = dispatchCommand({ ...request, signal: work.signal });
      running.add(run);
      void run.finally(() => running.delete(run));
      return run;
    },
    close() {
      closing ??= (async () => {
        work.abort();
        const closed = new Promise<void>(resolve => server.close(() => resolve()));
        server.closeAllConnections();
        await Promise.allSettled([...running]);
        await closed;
      })();
      return closing;
    },
  };
}
