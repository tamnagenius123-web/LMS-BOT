import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { WORKSPACE_SCOPE_URIS, workspaceScopeOfUri, type GoogleOAuthPort, type GoogleTokenGrant } from "../packages/contracts/src/workspace-connection.js";
import type {
  DriveFileMetadata, GoogleDriveFile, GoogleDrivePort, RecordingRevision,
} from "../packages/contracts/src/workspace-drive.js";
import { masterKeyFromBase64 } from "../packages/vault/src/credentials.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { ProviderCredentialVault } from "../packages/vault/src/provider-credentials.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { WorkspaceConnectionRefusal, WorkspaceConnectionService } from "../packages/providers/src/workspace-connection.js";
import { DriveRefusal, WorkspaceDriveService } from "../packages/providers/src/workspace-drive.js";

// GW02 — Drive recording export/import. Synthetic fixtures only: the fake
// Drive below is the only Drive surface, the OAuth port follows GW01's
// synthetic pattern, and no real account, file or token exists here.
const KEY = Buffer.alloc(32, 7).toString("base64");
const TENANT = "tenant-a";
const sha = (b: Uint8Array): string => createHash("sha256").update(b).digest("hex");
const AUDIO = new TextEncoder().encode("synthetic lecture recording bytes");

class FakeOAuth implements GoogleOAuthPort {
  constructor(private readonly scopes: string[]) {}
  async exchangeCode(): Promise<GoogleTokenGrant> {
    return { accessToken: "synthetic-access", refreshToken: "synthetic-refresh", expiresInSec: 3600, grantedScopeUris: this.scopes };
  }
  async refresh() { return { accessToken: "synthetic-access-2", expiresInSec: 3600 }; }
  async revoke(): Promise<void> {}
}

class FakeDrive implements GoogleDrivePort {
  readonly files = new Map<string, { file: GoogleDriveFile; body: Uint8Array }>();
  readonly calls: string[] = [];
  corruptChecksum = false;
  async findByRecordingKey(_t: string, folderId: string, key: string) {
    this.calls.push(`find:${key}`);
    for (const { file } of this.files.values())
      if (file.parents.includes(folderId) && file.appProperties.lmsBotRecordingKey === key) return file;
    return null;
  }
  async create(_t: string, m: DriveFileMetadata, body: Uint8Array) {
    const id = `drive-file-${this.files.size + 1}`;
    this.calls.push(`create:${id}:${m.parents[0]}`);
    const file: GoogleDriveFile = { id, name: m.name, mimeType: m.mimeType, parents: [...m.parents], size: body.length,
      sha256Checksum: this.corruptChecksum ? "0".repeat(64) : sha(body), appProperties: { ...m.appProperties } };
    this.files.set(id, { file, body: new Uint8Array(body) });
    return file;
  }
  async get(_t: string, id: string) { this.calls.push(`get:${id}`); return this.files.get(id)?.file ?? null; }
  async download(_t: string, id: string) { this.calls.push(`download:${id}`); return new Uint8Array(this.files.get(id)!.body); }
}

async function setup(scopes = [WORKSPACE_SCOPE_URIS.drive], shared?: { drive: FakeDrive; objects: MemoryObjectStore }) {
  const { sql, close } = nodeSqlitePort();
  const vault = new ProviderCredentialVault(sql, masterKeyFromBase64(KEY, "test-v1"));
  const workspace = new WorkspaceConnectionService(TENANT, "user-a", sql, {
    credentials: vault, oauth: new FakeOAuth(scopes), now: () => 1_700_000_000_000,
  });
  const { consent } = workspace.beginConnect(scopes.map(u => workspaceScopeOfUri(u)!));
  await workspace.completeConnect(consent.consentId, consent.state, "synthetic-auth-code");
  const drive = shared?.drive ?? new FakeDrive();
  const objects = shared?.objects ?? new MemoryObjectStore();
  await objects.put("recordings/tenant-a/rec-1/original.webm", AUDIO);
  const service = new WorkspaceDriveService(TENANT, "user-a", sql, {
    workspace, drive, objects, vault: new VaultStore(objects), now: () => 1_700_000_000_000,
  });
  return { close, drive, objects, service, workspace };
}
const recording = (over: Partial<RecordingRevision> = {}): RecordingRevision => ({
  recording: { tenantId: TENANT, artifactId: "recordings/rec-1", revisionId: "r1" },
  objectKey: "recordings/tenant-a/rec-1/original.webm", sha256: sha(AUDIO), byteSize: AUDIO.length,
  mimeType: "audio/webm", ...over,
});
const request = (over = {}) => ({ recording: recording(), folderId: "folder-chosen", fileName: "lecture-week-3.webm", ...over });
const refused = (code: string) => (e: unknown) => e instanceof DriveRefusal && e.code === code;

test("export uploads the exact recording bytes into the chosen folder and stores the file id and hash", async () => {
  const s = await setup();
  try {
    const out = await s.service.exportRecording(request());
    assert.equal(out.status, "uploaded");
    const stored = s.drive.files.get(out.link.driveFileId)!;
    assert.deepEqual(stored.body, AUDIO);
    assert.deepEqual(stored.file.parents, ["folder-chosen"]);
    assert.equal(stored.file.appProperties.lmsBotSha256, sha(AUDIO));
    assert.deepEqual(s.service.links(), [out.link]);
    assert.deepEqual({ ...out.link, uploadedAt: 0 }, { recordingKey: out.link.recordingKey, recording: recording().recording,
      sha256: sha(AUDIO), folderId: "folder-chosen", driveFileId: "drive-file-1", uploadedAt: 0 });
  } finally { s.close(); }
});

test("repeating an export never uploads twice, even after the local link was lost", async () => {
  const s = await setup();
  try {
    const first = await s.service.exportRecording(request());
    const callsBefore = s.drive.calls.length;
    const again = await s.service.exportRecording(request());
    assert.equal(again.status, "already-uploaded");
    assert.equal(s.drive.calls.length, callsBefore, "a repeat is answered from the stored link without a Drive call");
    assert.deepEqual(again.link, first.link);
    const lost = await setup(undefined, { drive: s.drive, objects: s.objects });
    const adopted = await lost.service.exportRecording(request());
    assert.equal(adopted.status, "already-uploaded");
    assert.equal(adopted.link.driveFileId, first.link.driveFileId);
    assert.equal(s.drive.calls.filter(c => c.startsWith("create")).length, 1);
    lost.close();
  } finally { s.close(); }
});

test("bytes that are missing or differ from the revision hash are refused before any Drive call", async () => {
  const s = await setup();
  try {
    await assert.rejects(s.service.exportRecording(request({ recording: recording({ sha256: "f".repeat(64) }) })), refused("recording_mismatch"));
    await assert.rejects(s.service.exportRecording(request({ recording: recording({ byteSize: 3 }) })), refused("recording_mismatch"));
    await assert.rejects(s.service.exportRecording(request({ recording: recording({ objectKey: "recordings/none" }) })), refused("recording_missing"));
    await assert.rejects(s.service.exportRecording(request({
      recording: recording({ recording: { tenantId: "tenant-b", artifactId: "recordings/rec-1", revisionId: "r1" } }) })), refused("cross_tenant"));
    await assert.rejects(s.service.exportRecording(request({ folderId: "" })), refused("folder_not_selected"));
    assert.deepEqual(s.drive.calls, []);
  } finally { s.close(); }
});

test("without a granted drive scope nothing is read or sent", async () => {
  const s = await setup([WORKSPACE_SCOPE_URIS.calendar]);
  try {
    await assert.rejects(s.service.exportRecording(request()),
      (e: unknown) => e instanceof WorkspaceConnectionRefusal && e.code === "scope_not_granted");
    assert.deepEqual(s.drive.calls, []);
  } finally { s.close(); }
});

test("an upload whose Drive checksum disagrees is not recorded as an association", async () => {
  const s = await setup();
  try {
    s.drive.corruptChecksum = true;
    await assert.rejects(s.service.exportRecording(request()), refused("upload_unverified"));
    assert.deepEqual(s.service.links(), []);
  } finally { s.close(); }
});

test("an explicit import stores the Drive file as an original source whose bytes match Drive's checksum", async () => {
  const s = await setup();
  try {
    const { link } = await s.service.exportRecording(request());
    const imported = await s.service.importRecording(link.driveFileId);
    assert.equal(imported.provenance.state, "original");
    assert.deepEqual(imported.provenance, { state: "original", sourceLocator: `google-drive:${link.driveFileId}` });
    assert.equal(imported.data.sha256, sha(AUDIO));
    assert.deepEqual((await s.objects.get(imported.data.objectKey))!.body, AUDIO);
    assert.deepEqual(await s.service.importRecording(link.driveFileId), imported);
    await assert.rejects(s.service.importRecording("drive-file-404"), refused("drive_file_not_found"));
    s.drive.files.get(link.driveFileId)!.file.sha256Checksum = "e".repeat(64);
    const fresh = await setup(undefined, { drive: s.drive, objects: new MemoryObjectStore() });
    await assert.rejects(fresh.service.importRecording(link.driveFileId), refused("import_unverified"));
    assert.deepEqual((await fresh.objects.list("recordings/drive")), []);
    fresh.close();
  } finally { s.close(); }
});

test("an imported recording is committed: readable as the head, and a later re-import replays it", async () => {
  const s = await setup();
  try {
    const { link } = await s.service.exportRecording(request());
    const imported = await s.service.importRecording(link.driveFileId);
    const vault = new VaultStore(s.objects);
    assert.deepEqual(await vault.readHead(TENANT, imported.artifactId), imported);
    let clock = 1_800_000_000_000;
    const later = new WorkspaceDriveService(TENANT, "user-a", nodeSqlitePort().sql, {
      workspace: s.workspace, drive: s.drive, objects: s.objects, vault, now: () => clock++,
    });
    assert.deepEqual(await later.importRecording(link.driveFileId), imported);
  } finally { s.close(); }
});
