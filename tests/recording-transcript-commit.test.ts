import assert from "node:assert/strict";
import test from "node:test";
import { ConnectionService } from "../packages/providers/src/connection-service.js";
import { MAI_TRANSCRIBE_PRICING, MAI_TRANSCRIBE_PROFILE, MAI_TRANSCRIBE_UPPER_USD_PER_SECOND,
  OPENROUTER_TRANSCRIPTIONS_URL } from "../packages/providers/src/openrouter-speech.js";
import { masterKeyFromEnv } from "../packages/vault/src/credentials.js";
import { ProviderCredentialVault } from "../packages/vault/src/provider-credentials.js";
import type { SqlPort } from "../packages/vault/src/sql.js";
import gateway from "../workers/gateway/src/index.js";
import { authorityName } from "../workers/gateway/src/durable/authority-scope.js";
import { registerDomainPaidPolicy } from "../workers/gateway/src/durable/domain-paid-funding.js";
import { domainSpeechAudio } from "../workers/gateway/src/durable/domain-speech-audio.js";
import { recordingTranscriptId } from "../workers/gateway/src/recording-offline-mapping.js";
import { ObjectAudit } from "../packages/vault/src/object-audit.js";
import { mappingAttemptArtifactId } from "../workers/study/src/offline-mapping.js";
import { studyService } from "../workers/study/src/index.js";
import { COLLECTION_ORIGIN, studentCollectionFixture } from "./student-collection-fixture.js";

// U48.1 S2 (F2): the transcribe route commits its final stitch, and the
// committed revision is the response's transcript byte for byte. Only the
// provider HTTP is fake; the gateway, secret object, meter and vault are real.
function wav(seconds: number) {
  const bytes = Buffer.alloc(44 + seconds * 16000);
  bytes.write("RIFF"); bytes.writeUInt32LE(bytes.length - 8, 4); bytes.write("WAVEfmt ", 8);
  bytes.writeUInt32LE(16, 16); bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(8000, 24); bytes.writeUInt32LE(16000, 28); bytes.writeUInt16LE(2, 32); bytes.writeUInt16LE(16, 34);
  bytes.write("data", 36); bytes.writeUInt32LE(bytes.length - 44, 40);
  return bytes;
}

async function armed(t: { after(fn: () => void): void }) {
  const f = studentCollectionFixture(); t.after(f.close);
  const cookie = await f.connect(), owner = await f.owner(cookie);
  const secret = f.env.USER_SECRET!.get(f.env.USER_SECRET!.idFromName(await authorityName("secret", owner.tenantId))) as unknown as
    { sql: SqlPort; proposalTransport?: typeof fetch; domainPorts?: unknown };
  const calls: number[] = [];
  secret.proposalTransport = async url => {
    assert.equal(String(url), OPENROUTER_TRANSCRIPTIONS_URL);
    calls.push(calls.length);
    return Response.json({ id: "synthetic-" + calls.length, text: "합성 전사 " + calls.length,
      words: [{ word: "합성", start: 0, end: 0.1 }], usage: { cost: 0.000001 } });
  };
  const ref = { ...owner, connectionId: "synthetic-openrouter" };
  const keys = new ProviderCredentialVault(secret.sql, masterKeyFromEnv({ LMS_BOT_MASTER_KEY: Buffer.alloc(32, 7).toString("base64") },
    "LMS_BOT_MASTER_KEY", "v1"));
  const routes = new ConnectionService(secret.sql, { credentials: keys, checks: { async check() { return null; } } });
  keys.store(ref, { kind: "openrouter-api-key", apiKey: "synthetic-only" });
  routes.registerConnection({ ...ref, credentialKind: "api-key", provider: "openrouter", secretRef: ref.connectionId, credentialVersion: 1,
    status: "active", routeRevision: 0, pricingRevision: MAI_TRANSCRIBE_PRICING.verifiedAt, capabilityObservations: {} });
  assert.equal(routes.switchRoute(owner.tenantId, owner.userId, "lecture-stt", ref.connectionId).status, "switched");
  secret.domainPorts = { sessionCurrent: async () => true, audio: domainSpeechAudio(f.objects) };
  registerDomainPaidPolicy(secret.sql, owner.tenantId, { capUSD: 0.5, startsAtMs: Date.now() - 1000, endsAtMs: Date.now() + 600_000,
    actions: ["media-transcribe.transcribe"], speech: { subBudgetUSD: 0.2, connectionId: ref.connectionId, credentialVersion: 1,
      routeRevision: 1, priceRevision: MAI_TRANSCRIBE_PRICING.verifiedAt, model: MAI_TRANSCRIBE_PROFILE.model,
      upperUSDPerSecond: MAI_TRANSCRIBE_UPPER_USD_PER_SECOND } });

  const send = (path: string, init: { body: BodyInit; type: string }) => gateway.fetch(new Request(COLLECTION_ORIGIN + path, {
    method: "POST", headers: { origin: COLLECTION_ORIGIN, cookie, "content-type": init.type }, body: init.body }), f.env);
  return { f, cookie, owner, calls, send };
}

test("the transcribe route commits the stitch it returns, once per recording revision", async t => {
  const { f, owner, calls, send } = await armed(t);
  const upload = await send("/api/student/recordings", { body: wav(31), type: "audio/wav" });
  assert.equal(upload.status, 200);
  const pin = await upload.json() as { recording: { tenantId: string; artifactId: string; revisionId: string }; totalSeconds: number };
  const transcribe = () => send("/api/student/recordings/transcribe",
    { body: JSON.stringify({ recording: pin.recording, totalSeconds: pin.totalSeconds }), type: "application/json" });
  const first = await transcribe();
  assert.equal(first.status, 200);
  const returned = (await first.json() as { transcript: unknown }).transcript;
  const head = await f.vault.readHead(owner.tenantId, recordingTranscriptId(pin.recording));
  assert.equal(head?.kind, "RecordingTranscript");
  assert.equal(JSON.stringify(head!.data), JSON.stringify(returned));
  assert.deepEqual(head!.inputRefs, [pin.recording]);
  assert.equal(calls.length, 2);

  const second = await transcribe();
  assert.equal(second.status, 200);
  assert.equal(JSON.stringify((await second.json() as { transcript: unknown }).transcript), JSON.stringify(returned));
  assert.equal((await f.vault.readHead(owner.tenantId, recordingTranscriptId(pin.recording)))!.revisionId, head!.revisionId);
  assert.equal(calls.length, 2, "the repeat reads the committed fragments back; no new provider call");
});

test("through the gateway, transcribing then attributing a recording records its mapping attempt via the STUDY binding", async t => {
  const { f, cookie, owner, send } = await armed(t);
  f.env.STUDY = { fetch: request => studyService.fetch(request, { OBJECTS: f.objects, AUDIT: new ObjectAudit(f.objects) }) };
  assert.equal((await (await f.request("/api/student/collect", cookie, {})).json()).collection.status, "committed");
  const pin = await (await send("/api/student/recordings", { body: wav(31), type: "audio/wav" })).json() as
    { recording: { tenantId: string; artifactId: string; revisionId: string }; totalSeconds: number };
  assert.equal((await send("/api/student/recordings/transcribe",
    { body: JSON.stringify({ recording: pin.recording, totalSeconds: pin.totalSeconds }), type: "application/json" })).status, 200);
  const attempt = async () => f.vault.readHead(owner.tenantId, await mappingAttemptArtifactId(pin.recording));
  assert.equal(await attempt(), null, "not attributed yet: no attempt");
  const attributed = await send("/api/student/recordings/attribute", { type: "application/json",
    body: JSON.stringify({ recording: pin.recording, selection: { courseKey: "2099-1/SYN-101/01", date: "2099-01-05" } }) });
  assert.equal(attributed.status, 200);
  // No collected material has anchors in this fixture: the attempt says so instead of an empty mapping.
  assert.equal(((await attempt())?.data as { status: string }).status, "no-material");
});
