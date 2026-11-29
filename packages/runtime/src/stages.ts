import { createHash } from "node:crypto";
import type { Artifact } from "../../contracts/src/artifacts.js";
import type { VaultStore } from "../../vault/src/vault-store.js";

// Stage-reference persistence (B02.5, DESIGN §2): a stage's durable state is a
// vault artifact; the container disk (workdir, step processes) is ephemeral.
// Each completed step advances the artifact head with a new revision whose
// data carries the step cursor and outputs, so a restarted runner resumes
// from the persisted head reference and never re-executes a completed step.
export interface StageStepContext { tenantId: string; workdir: string; outputs: Record<string, string> }
export interface StageStep { id: string; run(ctx: StageStepContext): Promise<Record<string, string>> }
export interface StageDefinition { stageId: string; steps: readonly StageStep[] }
export interface StageStateData {
  stageId: string; status: "running" | "stopped" | "complete"; cursor: number; seq: number;
  stepIds: readonly string[]; log: readonly { stepId: string; outputs: Record<string, string> }[];
  outputs: Record<string, string>;
}

const artifactIdOf = (stageId: string): string => `stage/${stageId}`;

export class StageRunner {
  readonly executionLog: string[] = [];
  constructor(private readonly vault: VaultStore, private readonly now: () => string) {}

  async state(tenantId: string, stageId: string): Promise<StageStateData | null> {
    const head = await this.vault.readHead(tenantId, artifactIdOf(stageId));
    return head ? (head.data as StageStateData) : null;
  }

  async run(def: StageDefinition, tenantId: string, workdir: string,
            opts?: { stopAfter?: number }): Promise<StageStateData> {
    let data = await this.state(tenantId, def.stageId);
    if (!data) {
      data = { stageId: def.stageId, status: "running", cursor: 0, seq: 0,
               stepIds: def.steps.map(s => s.id), log: [], outputs: {} };
      data = await this.persist(tenantId, data, null);
    }
    if (data.stepIds.join("\0") !== def.steps.map(s => s.id).join("\0")) {
      throw new Error(`stage definition does not match persisted reference: ${def.stageId}`);
    }
    let executed = 0;
    while (data.cursor < def.steps.length && (opts?.stopAfter === undefined || executed < opts.stopAfter)) {
      const step = def.steps[data.cursor]!;
      const outputs = await step.run({ tenantId, workdir, outputs: { ...data.outputs } });
      this.executionLog.push(step.id);
      executed += 1;
      data = { ...data, cursor: data.cursor + 1, outputs: { ...data.outputs, ...outputs },
               log: [...data.log, { stepId: step.id, outputs }] };
      data = { ...data, status: data.cursor === def.steps.length ? "complete" : "running" };
      data = await this.persist(tenantId, data, `rev-${data.seq}`);
    }
    if (data.status === "running") {
      data = { ...data, status: "stopped" };
      data = await this.persist(tenantId, data, `rev-${data.seq}`);
    }
    return data;
  }

  private async persist(tenantId: string, data: StageStateData, expectedRevisionId: string | null): Promise<StageStateData> {
    const seq = data.seq + 1;
    const next: StageStateData = { ...data, seq };
    const artifact: Artifact<StageStateData> = {
      tenantId, artifactId: artifactIdOf(data.stageId), revisionId: `rev-${seq}`,
      schemaVersion: "1", kind: "stage-state", observedAt: this.now(),
      contentHash: createHash("sha256").update(JSON.stringify(next)).digest("hex"),
      provenance: { state: "derived", method: "stage-runner" },
      state: next.status === "complete" ? "complete" : "partial",
      producer: { pluginId: "runtime", version: "0.1.0", runId: data.stageId, release: "b02.5" },
      inputRefs: [], evidenceRefs: [], data: next,
    };
    await this.vault.putArtifact(artifact);
    const result = await this.vault.commitHead(
      { tenantId, artifactId: artifact.artifactId, revisionId: artifact.revisionId }, expectedRevisionId);
    if (result.status === "conflict") {
      throw new Error(`stage head moved by another writer: ${data.stageId} (current ${result.currentRevisionId})`);
    }
    return next;
  }
}
