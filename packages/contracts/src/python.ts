import { z } from "zod";
import { browserRefSchema } from "./browser.js";
import { artifactRefSchema } from "./tool-artifact.js";

// Python cell contracts (PK01).
// Design source: LMS_BOT_PRIME_FOUNDRY_FEEDBACK_RESEARCH §2.2 (persistence,
// bounds, recovery) and §3 (the one model-facing tool,
// `python.exec(cell, expectedKernelEpoch)`).
//
// The model supplies only the cell and the epoch it believes is live. Tenant,
// user, task and kernel identity come from trusted kernel state
// (PythonKernelDO, PK02); a cell cannot name its own authority.

const ref = browserRefSchema;
const epoch = z.number().int().nonnegative();

// PRIME §2.2 inferred starting limits, tunable after measurement.
export const PYTHON_CELL_TIMEOUT_SECONDS = 60;
export const PYTHON_MAX_CAPTURED_OUTPUT_BYTES = 1_048_576;
// Boundary bounds chosen by this contract, not design values: the cell source
// may not exceed the captured-output ceiling, and the prompt-facing summary is
// a short handle (§2.2: "normally a bounded summary/handle").
export const PYTHON_MAX_CELL_SOURCE_BYTES = PYTHON_MAX_CAPTURED_OUTPUT_BYTES;
export const PYTHON_MAX_SUMMARY_CHARS = 4_000;
const utf8Bytes = (s: string): number => new TextEncoder().encode(s).length;

export const pythonKernelScopeSchema = z.strictObject({
  tenantId: ref, userId: ref, taskId: ref, sessionId: ref, kernelId: ref,
});
export type PythonKernelScope = z.infer<typeof pythonKernelScopeSchema>;

// Trusted state held by the kernel owner. One cell at a time: a busy kernel
// admits nothing, and a destroyed one never comes back under the same epoch.
export interface PythonKernelState {
  scope: PythonKernelScope;
  kernelEpoch: number;
  status: "starting" | "ready" | "busy" | "destroyed";
}

export const pythonExecInputSchema = z.strictObject({
  cell: z.string().min(1).refine(s => utf8Bytes(s) <= PYTHON_MAX_CELL_SOURCE_BYTES),
  expectedKernelEpoch: epoch,
});
export type PythonExecInput = z.infer<typeof pythonExecInputSchema>;

export const pythonCellRequestSchema = pythonKernelScopeSchema.extend({
  cellId: ref, kernelEpoch: epoch, source: pythonExecInputSchema.shape.cell,
});
export type PythonCellRequest = z.infer<typeof pythonCellRequestSchema>;

// `cellId` is minted by the trusted caller. A cell written for an earlier
// (or a not-yet-existing) kernel is refused rather than run against
// variables it never saw.
export function admitPythonCell(kernel: PythonKernelState, cellId: string, input: unknown): PythonCellRequest {
  const { cell, expectedKernelEpoch } = pythonExecInputSchema.parse(input);
  if (kernel.status !== "ready") throw new Error(`kernel is not ready: ${kernel.status}`);
  if (expectedKernelEpoch !== kernel.kernelEpoch)
    throw new Error(`stale kernel epoch: expected ${kernel.kernelEpoch}, got ${expectedKernelEpoch}`);
  return pythonCellRequestSchema.parse({ ...kernel.scope, cellId, kernelEpoch: kernel.kernelEpoch, source: cell });
}

// completed / raised: the kernel lives on with its variables.
// timed_out / cancelled / kernel_reset: interruption is not proof of
// termination (§2.2), so the epoch is revoked and the reset is visible.
const SURVIVING_OUTCOMES = ["completed", "raised"] as const;
const outcome = z.enum([...SURVIVING_OUTCOMES, "timed_out", "cancelled", "kernel_reset"]);

export const pythonCellReceiptSchema = pythonKernelScopeSchema.extend({
  cellId: ref, kernelEpoch: epoch, nextKernelEpoch: epoch, outcome,
  summary: z.string().max(PYTHON_MAX_SUMMARY_CHARS),
  capturedBytes: z.number().int().min(0).max(PYTHON_MAX_CAPTURED_OUTPUT_BYTES),
  // Output beyond the capture ceiling was dropped, not silently summarized.
  truncated: z.boolean(),
  // Large output stays an artifact; the prompt sees the summary and this ref.
  outputRef: artifactRefSchema.nullable(),
  // Gateway audit rows of effects the bridge dispatched for this cell.
  auditIds: z.array(ref).max(512).refine(ids => new Set(ids).size === ids.length),
}).refine(r => (SURVIVING_OUTCOMES as readonly string[]).includes(r.outcome)
  ? r.nextKernelEpoch === r.kernelEpoch : r.nextKernelEpoch > r.kernelEpoch,
{ message: "epoch transition does not match the outcome" });
export type PythonCellReceipt = z.infer<typeof pythonCellReceiptSchema>;

// A receipt answers exactly one admitted cell; any other scope, cell or
// epoch is refused, as is an output artifact in another tenant.
export function parsePythonCellReceipt(request: PythonCellRequest, value: unknown): PythonCellReceipt {
  const receipt = pythonCellReceiptSchema.parse(value);
  for (const key of [...pythonKernelScopeSchema.keyof().options, "cellId", "kernelEpoch"] as const)
    if (receipt[key] !== request[key]) throw new Error(`receipt belongs to another cell: ${key}`);
  if (receipt.outputRef && receipt.outputRef.tenantId !== request.tenantId)
    throw new Error("output ref belongs to another tenant");
  return receipt;
}
