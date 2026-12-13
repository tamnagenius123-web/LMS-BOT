import { unwrapDomainReply, type DomainReply } from "../packages/contracts/src/domain-paid.js";
import type { ModelResult } from "../packages/contracts/src/model.js";
import { paidReply } from "../workers/gateway/src/durable/domain-paid-funding.js";

/** A mocked secret-DO generation RPC answers with the real typed reply, as the Durable Object does. */
export const asRpc = <A extends unknown[]>(body: (...args: A) => Promise<Partial<ModelResult>> | Partial<ModelResult>) =>
  (...args: A) => paidReply(async () => await body(...args) as ModelResult);
/** A direct call to the secret authority's typed reply, unwrapped the way the gateway unwraps it. */
export const unwrapped = async <T>(reply: Promise<DomainReply<T>>): Promise<T> => unwrapDomainReply(await reply);
