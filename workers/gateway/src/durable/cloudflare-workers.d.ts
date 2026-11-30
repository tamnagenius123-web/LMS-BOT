// Minimal local declaration of the "cloudflare:workers" module surface the
// gateway's deployed Durable Object class uses, declared locally so worker
// code typechecks without the Workers type package (same convention as the
// structural storage types in do-sql.ts). Only the deployed entry module
// (user-runtime-object.ts) imports this module; the Node test suite never
// loads it.
declare module "cloudflare:workers" {
  export class DurableObject {
    constructor(ctx: unknown, env: unknown);
  }
}
