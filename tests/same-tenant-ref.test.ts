import assert from "node:assert/strict";
import test from "node:test";
import { sameTenantRef } from "../packages/contracts/src/artifacts.js";

const ref = { tenantId: "tenant-a", artifactId: "art-1", revisionId: "rev-1" };

test("sameTenantRef accepts only an exact ref for that tenant", () => {
  assert.equal(sameTenantRef(ref, "tenant-a"), true);
  assert.equal(sameTenantRef({ ...ref, tenantId: "tenant-b" }, "tenant-a"), false);
  assert.equal(sameTenantRef({ ...ref, extra: true }, "tenant-a"), false);
  assert.equal(sameTenantRef({ tenantId: "tenant-a", artifactId: "", revisionId: "rev-1" }, "tenant-a"), false);
  assert.equal(sameTenantRef(null, "tenant-a"), false);
});
