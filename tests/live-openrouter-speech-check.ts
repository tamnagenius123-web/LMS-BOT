// Live rehearsal for U38's live form — NOT a test (the npm test glob is
// tests/*.test.ts, so the suite never spends money). Run via
// scripts/run-live-openrouter-speech.py, which injects the stored OpenRouter
// credential's surrogate as OPENROUTER_API_KEY at runtime; the key is never
// written to disk or printed. Exactly one paid transcription is performed,
// and only when LMS_BOT_LIVE_PAID=1 is set: a key in the environment is not
// consent. The counter below is in-memory and starts at $0 on every run, so
// it bounds this single call only — it does NOT enforce the daily cap
// across runs.
//
// The clip is a few seconds of speech synthesized locally with ffmpeg's
// flite voice, stored as one audio chunk in an in-memory vault, and
// transcribed once through the real adapter behind the real gate and the
// real shared counter. The report prints the accounted cost the endpoint
// returned (usage.cost) and whether word timestamps came back.
import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type { ArtifactRef } from "../packages/contracts/src/artifacts.js";
import type { KeyVaultPort } from "../packages/contracts/src/model.js";
import { hashValue } from "../packages/core/src/collection.js";
import { guardedSpeechPort } from "../packages/providers/src/speech-gate.js";
import {
  MAI_TRANSCRIBE_MODEL, MAI_TRANSCRIBE_PRICING, MAI_TRANSCRIBE_PROFILE, MAI_TRANSCRIBE_UPPER_USD_PER_SECOND,
  VERIFIED_SPEECH_PROFILES, OpenRouterSpeechAdapter, VaultSpeechAudio,
} from "../packages/providers/src/openrouter-speech.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { SqlitePaidCounter } from "../packages/vault/src/paid-counter.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";

if (process.env.LMS_BOT_LIVE_PAID !== "1") {
  console.error("refusing to spend: this script makes one paid OpenRouter call; set LMS_BOT_LIVE_PAID=1 to opt in");
  process.exit(2);
}
const key = process.env.OPENROUTER_API_KEY;
if (!key) { console.error("OPENROUTER_API_KEY is not set; run via scripts/run-live-openrouter-speech.py"); process.exit(2); }

const run = promisify(execFile);
const workdir = mkdtempSync(join(tmpdir(), "lms-u38-live-"));
const textPath = join(workdir, "clip.txt");
const clipPath = join(workdir, "clip.mp3");
writeFileSync(textPath, "Hello, this is a short test of the transcription pipeline.");
try {
  await run("ffmpeg", ["-y", "-f", "lavfi", "-i", `flite=textfile=${textPath}:voice=slt`,
    "-ac", "1", "-ar", "16000", "-b:a", "64k", clipPath]);
} catch {
  console.error("ffmpeg with the flite voice is unavailable; cannot synthesize the rehearsal clip");
  process.exit(2);
}
const probe = await run("ffprobe", ["-v", "quiet", "-show_entries", "format=duration", "-of", "json", clipPath]);
const durationSeconds = Number((JSON.parse(probe.stdout) as { format: { duration: string } }).format.duration);
if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
  console.error("could not measure the synthesized clip's duration");
  process.exit(2);
}
const bytes = new Uint8Array(readFileSync(clipPath));

const objects = new MemoryObjectStore();
const vault = new VaultStore(objects);
const objectKey = "audio-chunk/owner-test/item-live/0";
await objects.put(objectKey, bytes);
const chunkData = { itemId: "item-live", courseKey: "live/rehearsal", contentId: "LIVE", index: 0,
  startSeconds: 0, endSeconds: durationSeconds, objectKey, sha256: "live-rehearsal", byteSize: bytes.byteLength };
const chunkHash = await hashValue(chunkData);
const chunkRef: ArtifactRef = { tenantId: "owner-test", artifactId: "audio-chunk/live/item-live/0", revisionId: chunkHash };
await vault.putArtifact({ schemaVersion: "1", ...chunkRef, kind: "AudioChunk", courseKey: "live/rehearsal",
  observedAt: new Date().toISOString(), contentHash: chunkHash,
  provenance: { state: "original", sourceLocator: "locally synthesized rehearsal clip (ffmpeg flite)" }, state: "complete",
  producer: { pluginId: "media-audio", version: "0.1.0", runId: "live-rehearsal", release: "live" },
  inputRefs: [], evidenceRefs: [], data: chunkData });
await vault.commitHead(chunkRef, null);

const bound = durationSeconds * MAI_TRANSCRIBE_UPPER_USD_PER_SECOND;
console.log(`profile: model=${MAI_TRANSCRIBE_MODEL} pricingVerifiedAt=${MAI_TRANSCRIBE_PRICING.verifiedAt} list=$${MAI_TRANSCRIBE_PRICING.usdPer1000Minutes}/1000min (launch through ${MAI_TRANSCRIBE_PRICING.launchThrough})`);
console.log(`clip: ${durationSeconds.toFixed(2)}s synthesized speech; reserved debit bound=$${bound.toFixed(6)} (in-memory counter: per-run bound only, no daily cap across runs)`);

const keyVault: KeyVaultPort = { async resolve() { return key; } };
const { sql } = nodeSqlitePort();
const day = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Seoul" });
const meter = new SqlitePaidCounter(sql, "owner-test", () => day);
const adapter = new OpenRouterSpeechAdapter("owner-test", "owner-openrouter", keyVault, new VaultSpeechAudio(vault, objects));
const speech = guardedSpeechPort(adapter, meter, VERIFIED_SPEECH_PROFILES);
const result = await speech.transcribe(
  { tenantId: "owner-test",
    recording: { tenantId: "owner-test", artifactId: "media-bundle/live", revisionId: "live" },
    index: 0, offsetSeconds: 0, durationSeconds, audio: chunkRef },
  MAI_TRANSCRIBE_PROFILE);
console.log(`response ok: text=${JSON.stringify(result.text)}`);
console.log(`words: ${result.words.length} returned${result.words.length
  ? `; first=${JSON.stringify(result.words[0])}; last=${JSON.stringify(result.words.at(-1))}` : " (none)"}`);
console.log(`receipt: providerRequestId=${result.providerRequestId} accountedUSD=$${result.accountedUSD}`);
const row = sql.rows("SELECT day, used, busy, frozen FROM paid_counter WHERE tenant=?", "owner-test")[0];
console.log(`paid_counter readback: day=${row?.day} used=$${Number(row?.used).toFixed(6)} busy=${row?.busy} frozen=${row?.frozen}`);
