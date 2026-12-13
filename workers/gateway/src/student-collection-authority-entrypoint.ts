import { WorkerEntrypoint } from "cloudflare:workers";
import type { StudentCollectionAuthority, StudentCollectionAuthorityPort } from "../../../packages/contracts/src/student-collection.js";
import { studentCollectionAuthority, type StudentCollectionAuthorityEnv } from "./student-collection-authority.js";

/** Dedicated service binding: collection validity only, no general authority RPCs. */
export class StudentCollectionAuthorityEntrypoint extends WorkerEntrypoint<StudentCollectionAuthorityEnv>
  implements StudentCollectionAuthorityPort {
  current(input: StudentCollectionAuthority): Promise<boolean> {
    return studentCollectionAuthority(this.env).current(input);
  }
  fetch(): Response { return Response.json({ error: "rpc_only" }, { status: 404 }); }
}
