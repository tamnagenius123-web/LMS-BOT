import { WorkerEntrypoint } from "cloudflare:workers";
import { domainPaidGateway } from "./domain-paid.js";
import type { StudentCollectionAuthorityEnv } from "./student-collection-authority.js";
import type { DomainModelBinding, DomainSpeechBinding } from "../../../packages/contracts/src/domain-paid.js";

export class DomainModelEntrypoint extends WorkerEntrypoint<StudentCollectionAuthorityEnv> implements DomainModelBinding {
  generate(...args: Parameters<DomainModelBinding["generate"]>) { return domainPaidGateway(this.env).generate(...args); }
  fetch() { return Response.json({ error: "rpc_only" }, { status: 404 }); }
}
export class DomainSpeechEntrypoint extends WorkerEntrypoint<StudentCollectionAuthorityEnv> implements DomainSpeechBinding {
  transcribe(...args: Parameters<DomainSpeechBinding["transcribe"]>) { return domainPaidGateway(this.env).transcribe(...args); }
  fetch() { return Response.json({ error: "rpc_only" }, { status: 404 }); }
}
