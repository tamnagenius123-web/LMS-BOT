import type { ModelPort } from "../../../packages/contracts/src/model.js";
import type { StudentCollectionAuthority } from "../../../packages/contracts/src/student-collection.js";
import { studentCollectionAuthority } from "../../../workers/gateway/src/student-collection-authority.js";
import { studyService } from "../../../workers/study/src/index.js";
import type { studentCollectionFixture } from "../../student-collection-fixture.js";

// Shared BE05 scenario harness pieces. Deterministic fixtures only; no live provider is called.

type Fixture = ReturnType<typeof studentCollectionFixture>;

/** Deterministic study model: outlines every member and cites the first source of each unit. */
export const studyModel: ModelPort = { async generate(request) {
  const payload = JSON.parse(request.input);
  let value: unknown = { title: "Study draft", overview: "Summary" };
  if (request.task === "study-outline") value = { units: [{ unitId: "one", header: "Evidence",
    memberArtifactIds: payload.members.map((m: { artifactId: string }) => m.artifactId), expectedSelfTest: 0, expectedCheckpoints: 0 }] };
  if (request.task === "study-unit") {
    const source = payload.sources[0];
    value = { cue: "Review", blocks: [{ kind: "body", text: "Review the reading", locator: source.locator,
      evidence: { artifactId: source.artifactId, revisionId: source.revisionId, anchor: { kind: "body" } } }],
      summary: "Summary", readCheck: "Ready?", selfTest: [], checkpoints: [], markers: [] };
  }
  return { provider: "openai", model: "be05-fixture", effort: request.effort, text: JSON.stringify(value),
    receipt: { providerRequestId: request.requestId, inputTokens: 1, outputTokens: 1, accountedUSD: 0, accounting: "conservative-upper-bound" } };
} };

/**
 * Binds STUDY to the real study service and makes the study-build generation grant available (the payer is a
 * fixture). The gateway still checks the session authority on every round. `gate` may refuse one build request
 * (returning true fails it with 503), standing in for a failed study stage. Returns the per-request log.
 */
export function bindStudy(f: Fixture, gate: (body: string) => boolean = () => false) {
  const secrets = f.env.USER_SECRET!;
  f.env.USER_SECRET = { ...secrets, get(id) {
    const secret = secrets.get(id);
    return new Proxy(secret, { get(target, key) {
      if (key === "domainPaidReady") return async (a: StudentCollectionAuthority, action: string) =>
        action === "study-page-builder.build" && await studentCollectionAuthority(f.env).current(a);
      const value = Reflect.get(target, key, target);
      return typeof value === "function" ? value.bind(target) : value;
    } });
  } };
  const log = { built: 0, refused: 0 };
  f.env.STUDY = { async fetch(request) {
    if (gate(await request.clone().text())) { log.refused++; return new Response(null, { status: 503 }); }
    log.built++;
    return studyService.fetch(request, { VAULT: f.env.VAULT, MODEL: studyModel });
  } };
  return log;
}
