// ST01 conformance run — NOT a test (the npm test glob is tests/*.test.ts,
// so the suite never spends money). Run via
// scripts/run-live-st01-conformance.py, which injects the stored OpenRouter
// credential's surrogate as OPENROUTER_API_KEY at runtime; the key is never
// written to disk or printed. Exactly one paid transcription is performed,
// and only when LMS_BOT_LIVE_PAID=1 is set: a key in the environment is not
// consent. The counter below is in-memory and starts at $0 on every run, so
// it bounds this single call only — it does NOT enforce the daily cap
// across runs.
//
// Unlike the U38 rehearsal (a few seconds of synthesized speech), this run
// sends one real 600-second chunk of Korean lecture audio with two speakers
// through the same merged adapter behind the same gate and counter, and
// writes a JSON receipt (LMS_BOT_ST01_RECEIPT) recording the settled cost
// against the reserved bound, the word timestamps, and the chunk-local
// speaker labels the endpoint returned. The audio file itself is named by
// LMS_BOT_ST01_AUDIO and is never committed; its sha256 and byte size are
// recorded in the chunk artifact and the receipt.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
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
if (!key) { console.error("OPENROUTER_API_KEY is not set; run via scripts/run-live-st01-conformance.py"); process.exit(2); }
const audioPath = process.env.LMS_BOT_ST01_AUDIO;
if (!audioPath) { console.error("LMS_BOT_ST01_AUDIO is not set; name the 600-second chunk file to transcribe"); process.exit(2); }
const sourceLabel = process.env.LMS_BOT_ST01_SOURCE ?? "unnamed live chunk";
const offsetSeconds = Number(process.env.LMS_BOT_ST01_OFFSET ?? "0");
const receiptPath = process.env.LMS_BOT_ST01_RECEIPT;

const run = promisify(execFile);
const probe = await run("ffprobe", ["-v", "quiet", "-show_entries", "format=duration", "-of", "json", audioPath]);
const durationSeconds = Number((JSON.parse(probe.stdout) as { format: { duration: string } }).format.duration);
if (!Number.isFinite(durationSeconds) || durationSeconds < 590 || durationSeconds > 610) {
  console.error(`ST01 conformance requires one ~600-second chunk; measured ${durationSeconds}s`);
  process.exit(2);
}
const bytes = new Uint8Array(readFileSync(audioPath));
const sha256 = createHash("sha256").update(bytes).digest("hex");

const objects = new MemoryObjectStore();
const vault = new VaultStore(objects);
const objectKey = "audio-chunk/owner-test/item-st01/0";
await objects.put(objectKey, bytes);
const chunkData = { itemId: "item-st01", courseKey: "live/st01-conformance", contentId: "ST01", index: 0,
  startSeconds: offsetSeconds, endSeconds: offsetSeconds + durationSeconds, objectKey, sha256, byteSize: bytes.byteLength };
const chunkHash = await hashValue(chunkData);
const chunkRef: ArtifactRef = { tenantId: "owner-test", artifactId: "audio-chunk/st01/item-st01/0", revisionId: chunkHash };
await vault.putArtifact({ schemaVersion: "1", ...chunkRef, kind: "AudioChunk", courseKey: "live/st01-conformance",
  observedAt: new Date().toISOString(), contentHash: chunkHash,
  provenance: { state: "original", sourceLocator: sourceLabel }, state: "complete",
  producer: { pluginId: "media-audio", version: "0.1.0", runId: "st01-conformance", release: "live" },
  inputRefs: [], evidenceRefs: [], data: chunkData });
await vault.commitHead(chunkRef, null);

const bound = durationSeconds * MAI_TRANSCRIBE_UPPER_USD_PER_SECOND;
console.log(`profile: model=${MAI_TRANSCRIBE_MODEL} pricingVerifiedAt=${MAI_TRANSCRIBE_PRICING.verifiedAt} list=$${MAI_TRANSCRIBE_PRICING.usdPer1000Minutes}/1000min (launch through ${MAI_TRANSCRIBE_PRICING.launchThrough})`);
console.log(`chunk: ${durationSeconds.toFixed(2)}s real lecture audio, ${bytes.byteLength} bytes, sha256=${sha256}; reserved debit bound=$${bound.toFixed(6)} (in-memory counter: per-run bound only, no daily cap across runs)`);

const keyVault: KeyVaultPort = { async resolve() { return key; } };
const { sql } = nodeSqlitePort();
const day = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Seoul" });
const meter = new SqlitePaidCounter(sql, "owner-test", () => day);
const adapter = new OpenRouterSpeechAdapter("owner-test", "owner-openrouter", keyVault, new VaultSpeechAudio(vault, objects));
const speech = guardedSpeechPort(adapter, meter, VERIFIED_SPEECH_PROFILES);
const startedAt = Date.now();
const result = await speech.transcribe(
  { tenantId: "owner-test",
    recording: { tenantId: "owner-test", artifactId: "media-bundle/st01", revisionId: "st01" },
    index: 0, offsetSeconds, durationSeconds, audio: chunkRef },
  MAI_TRANSCRIBE_PROFILE);
const wallMs = Date.now() - startedAt;

const speakerWords = new Map<string, number>();
for (const word of result.words) {
  const label = word.speaker ?? "(none)";
  speakerWords.set(label, (speakerWords.get(label) ?? 0) + 1);
}
const speakers = [...speakerWords.entries()].map(([label, words]) => ({ label, words }));
console.log(`response ok: ${wallMs}ms, text ${result.text.length} chars`);
console.log(`text excerpt: ${JSON.stringify(result.text.slice(0, 300))}`);
console.log(`words: ${result.words.length} returned; first=${JSON.stringify(result.words[0])}; last=${JSON.stringify(result.words.at(-1))}`);
console.log(`speakers: ${speakers.length} distinct label(s): ${speakers.map(s => `${s.label}=${s.words} words`).join(", ")}`);
console.log(`receipt: providerRequestId=${result.providerRequestId} accountedUSD=$${result.accountedUSD} (bound $${bound.toFixed(6)})`);
const row = sql.rows("SELECT day, used, busy, frozen FROM paid_counter WHERE tenant=?", "owner-test")[0];
console.log(`paid_counter readback: day=${row?.day} used=$${Number(row?.used).toFixed(6)} busy=${row?.busy} frozen=${row?.frozen}`);

if (receiptPath) {
  writeFileSync(receiptPath, JSON.stringify({
    unit: "ST01", runAt: new Date().toISOString(), model: MAI_TRANSCRIBE_MODEL,
    profileId: MAI_TRANSCRIBE_PROFILE.id, pricing: MAI_TRANSCRIBE_PRICING,
    audio: { source: sourceLabel, offsetSeconds, durationSeconds, byteSize: bytes.byteLength, sha256, format: "mp3" },
    boundUSD: bound, accountedUSD: result.accountedUSD, providerRequestId: result.providerRequestId,
    wallMs, textChars: result.text.length, textExcerpt: result.text.slice(0, 300),
    wordCount: result.words.length,
    firstWord: result.words[0] ?? null, lastWord: result.words.at(-1) ?? null,
    speakers,
    paidCounter: { day: row?.day, used: Number(row?.used), busy: row?.busy, frozen: row?.frozen },
  }, null, 2));
  console.log(`receipt written: ${receiptPath}`);
}
