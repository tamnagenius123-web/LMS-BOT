import assert from "node:assert/strict";
import test from "node:test";
import { proveWorkspace } from "../packages/core/src/workspace-proof.js";

function ports(seen: string[]) {
  const one = (name: string) => async (tenantId: string) => {
    if (tenantId !== "tenant-a") throw new Error("cross-tenant");
    seen.push(name);
    return name + "-id";
  };
  return {
    uploadDrive: one("drive"),
    readGmailThread: one("gmail"),
    createProfessorDraft: one("draft"),
    createCalendarEvent: one("event"),
  };
}

test("a granted tenant gets drive, gmail, draft, and calendar results", async () => {
  const seen: string[] = [];
  const proof = await proveWorkspace("tenant-a", false, ports(seen));
  assert.deepEqual(proof, { driveId: "drive-id", threadId: "gmail-id", draftId: "draft-id", eventId: "event-id" });
  assert.equal(seen.length, 4);
});

test("a revoked grant calls nothing", async () => {
  const seen: string[] = [];
  await assert.rejects(() => proveWorkspace("tenant-a", true, ports(seen)), /revoked/);
  assert.equal(seen.length, 0);
});
