import assert from "node:assert/strict";
import test from "node:test";
import type { Artifact } from "../packages/contracts/src/artifacts.js";
import type { CollectionSnapshot, RawItem } from "../packages/contracts/src/collection.js";
import { hashValue, revisionIdOf } from "../packages/core/src/collection.js";
import { authorityStudentConnectionEnv } from "../workers/gateway/src/durable/authority-env.js";
import { studentCollectionFixture } from "./student-collection-fixture.js";

for (const withdrawal of ["grant", "head"] as const) {
  test(`inbox discloses no buffered header when its ${withdrawal} changes during the final connection read`, async t => {
    t.mock.method(globalThis, "fetch", async () => { throw new Error("external network forbidden"); });
    const f = studentCollectionFixture(); t.after(f.close);
    const cookie = await f.connect(), owner = await f.owner(cookie);
    const collected = await f.request("/api/student/collect", cookie, {});
    assert.equal(collected.status, 200);
    const receipt = (await collected.json()).collection.result;
    const snapshot = await f.vault.readRevision(receipt.snapshotRef) as Artifact<CollectionSnapshot>;
    const ref = snapshot.data.results[0]!.snapshot.newRevisionRefs[0]!;
    const original = await f.vault.readRevision(ref) as Artifact<RawItem>;
    let grantKey: string | undefined;
    for (const key of await f.objects.list("memory/")) {
      if (!key.includes("/observed-originals/")) continue;
      const row = await f.objects.get(key); assert.ok(row);
      const observed = JSON.parse(new TextDecoder().decode(row.body));
      if (observed.ref.artifactId === ref.artifactId && observed.ref.revisionId === ref.revisionId) grantKey = key;
    }
    assert.ok(grantKey);
    const overview = await f.request("/api/student/overview", cookie);
    assert.equal(overview.status, 200);
    const view = await overview.json();
    // Keep the real stored scope; isolate the awaited connection boundary from
    // the production overview adapter's own additional connection checks.
    f.env.STUDENT_OVERVIEW = { readOverview: async () => ({ ...owner, ...view }) };
    const connection = authorityStudentConnectionEnv(f.env)!;
    let reads = 0, changed = false;
    f.env.STUDENT_CONNECTION = { ...connection, async connectionStatus(tenant, user) {
      const state = await connection.connectionStatus(tenant, user);
      if (++reads === 2) {
        if (withdrawal === "grant") assert.equal(await f.objects.delete(grantKey!), true);
        else {
          const data = { ...original.data, body: "A replacement synthetic original." };
          const contentHash = await hashValue([data.itemId, data.modifiedAt, data.kind, data.title, data.body,
            data.sourceLocator, data.weekKey ?? null, data.attachments.map(a => [a.name, a.sourceLocator])]);
          const replacement = { ...original, data, contentHash, revisionId: await revisionIdOf(original.revisionId, contentHash) };
          await f.vault.putArtifact(replacement);
          assert.equal((await f.vault.commitHead(replacement, original.revisionId)).status, "committed");
        }
        changed = true;
      }
      return state;
    } };
    const response = await f.request("/api/student/inbox", cookie, { requestId: "synthetic-final-" + withdrawal });
    assert.equal(changed, true);
    assert.ok(response.status === 404 || response.status === 409, `withdrew ${withdrawal}, got HTTP ${response.status}`);
    assert.deepEqual(await response.json(), {});
  });
}

