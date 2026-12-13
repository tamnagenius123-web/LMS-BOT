// Minimal local declaration of the "cloudflare:workers" module surface the
// gateway's deployed Durable Object and WorkerEntrypoint classes use, so worker
// code typechecks without the Workers type package (same convention as the
// structural storage types in do-sql.ts). Node wrapper tests replace this
// runtime-only module with a small constructor shim.
declare module "cloudflare:workers" {
  export class DurableObject {
    constructor(ctx: unknown, env: unknown);
  }
  export class WorkerEntrypoint<Env = unknown> {
    constructor(ctx: unknown, env: Env);
    protected env: Env;
  }
}
