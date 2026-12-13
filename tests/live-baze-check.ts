// BK11 live acceptance for a student's own SSU gateway key — NOT a test
// (the suite glob is tests/*.test.ts, so CI never spends credits). Opt in
// with LMS_BOT_LIVE_PAID=1. No key is read here: run where the egress
// proxy injects one for factchat-cloud.mindlogic.ai, with
// NODE_USE_ENV_PROXY=1 so Node's fetch uses that proxy; the student's
// "typed" key is the placeholder "proxy-injected".
//
// The run drives the committed student path: the Secret DO's key
// registration (free /credits/ probe, vault, route selection), the
// settings view with its credit readback, and ONE paid proposal
// generation on the student's own key (summary-notes -> deepseek at
// reasoning_effort high, caller budget 900 tokens). It prints tokens,
// the settled credits and the 4-place /credits/ delta. No key is printed.
import { BAZE_CREDITS_URL } from "../packages/providers/src/baze-credits.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { UserSecretAuthority } from "../workers/gateway/src/durable/user-secret.js";
import { LIVE_OPT_IN } from "./live-terra-opt-in.js";
import { unwrapped } from "./secret-rpc.js";

if (process.env[LIVE_OPT_IN] !== "1") {
  console.error(`refusing to spend: this script makes one paid BAZE call; set ${LIVE_OPT_IN}=1 to opt in`);
  process.exit(2);
}
const used = async (): Promise<number> => {
  const r = await fetch(BAZE_CREDITS_URL);
  if (!r.ok) throw new Error(`credits read failed: HTTP ${r.status}`);
  return ((await r.json()) as { monthly_allocated: { used: number } }).monthly_allocated.used; // 4-place
};
let usage: unknown = null;
const http: typeof fetch = async (input, init) => {
  const response = await fetch(input, init);
  if (String(input).includes("/chat/completions")) usage = ((await response.clone().json()) as { usage?: unknown }).usage ?? null;
  return response;
};
const owner = "app:" + "c".repeat(32);
const { sql, close } = nodeSqlitePort();
try {
  const secret = new UserSecretAuthority(sql, { LMS_BOT_MASTER_KEY: Buffer.alloc(32, 13).toString("base64") }, async t => t === owner, http);
  const registered = await secret.studentAiKeyConnect(owner, owner, "proxy-injected");
  console.log(JSON.stringify({ step: "register", view: registered }));
  if (registered.status !== "connected") process.exit(1);
  const before = await used();
  const result = await unwrapped(secret.generateStudentProposal(owner, owner, {
    tenantId: owner, requestId: `bk11-live-${Date.now()}`, task: "summary-notes", effort: "medium", maxOutputTokens: 900,
    instructions: "You write concise Korean study notes for a university student. Output 5 bullet points.",
    input: "Lecture excerpt: A process is a program in execution. The OS keeps a process control block (PCB) per process with its state, "
      + "program counter, registers, scheduling and memory information. A context switch saves the running process's PCB and loads another's. "
      + "Threads share the process's address space but have their own registers and stack, so switching threads is cheaper than switching processes.",
  }));
  await new Promise(resolve => setTimeout(resolve, 5_000));
  const delta = Math.round((await used() - before) * 10_000) / 10_000;
  const [receipt] = sql.rows("SELECT status,connection_id,native_amount,accounted_usd,bound_usd FROM paid_receipts");
  console.log(JSON.stringify({ step: "generate", model: result.model, textChars: result.text.length, usage,
    receipt: { ...receipt }, creditDelta: delta, matches: Number(receipt?.native_amount) === delta }));
  console.log(JSON.stringify({ step: "view", view: await secret.studentAiKeyView(owner, owner) }));
} finally { close(); }
