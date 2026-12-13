import { paidOwner, unwrapDomainReply, type DomainModelAction, type DomainModelBinding, type PaidEnvelope } from "../../contracts/src/domain-paid.js";
import type { ModelPort } from "../../contracts/src/model.js";

export function boundDomainModel(binding: DomainModelBinding | undefined, envelope: PaidEnvelope | undefined,
  action: DomainModelAction): ModelPort | undefined {
  const owner = paidOwner(envelope);
  if (!binding || !owner || envelope?.actionId !== action) return undefined;
  const runKey = typeof envelope?.requestId === "string" ? envelope.requestId : undefined;
  return { async generate(request) { return unwrapDomainReply(await binding.generate(owner, action, request, runKey)); } };
}
