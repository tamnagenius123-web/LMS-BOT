import assert from "node:assert/strict";
import { test } from "node:test";
import {
  workspaceStatusRows,
  type WorkspaceStatusInput,
} from "../apps/web/src/workspace/status-panel.js";

test("four independent operation states are preserved", () => {
  const rows = workspaceStatusRows({
    driveUpload: "verified",
    gmailRead: "revoked",
    professorDraft: "synthetic",
    calendarCreate: "unavailable",
  });

  assert.deepEqual(
    rows.map(row => row.status),
    ["verified", "revoked", "synthetic", "unavailable"],
  );
  assert.equal(rows.length, 4);
});

test("missing operations remain unverified", () => {
  const rows = workspaceStatusRows({});

  assert.ok(rows.every(row => row.status === "missing"));
});

test("unknown status falls back to missing", () => {
  const input = {
    driveUpload: "unexpected",
  } as unknown as WorkspaceStatusInput;

  assert.equal(workspaceStatusRows(input)[0]?.status, "missing");
});

test("professor draft creation is never described as sent", () => {
  const rows = workspaceStatusRows({
    professorDraft: "verified",
  });

  const draft = rows.find(
    row => row.operation === "professorDraft",
  );

  assert.equal(draft?.label, "교수님 메일 초안 생성");
  assert.doesNotMatch(JSON.stringify(draft), /발송|sent/i);
});

test("extraneous provider data cannot enter rendered rows", () => {
  const input = {
    driveUpload: "synthetic",
    providerId: "private-fixture-marker",
    message: "synthetic-message-marker",
    url: "synthetic-url-marker",
  } as unknown as WorkspaceStatusInput;

  const output = JSON.stringify(workspaceStatusRows(input));

  assert.doesNotMatch(output, /private-fixture-marker/);
  assert.doesNotMatch(output, /synthetic-message-marker/);
  assert.doesNotMatch(output, /synthetic-url-marker/);
});

test("mixed outcomes do not become an aggregate success", () => {
  const rows = workspaceStatusRows({
    driveUpload: "verified",
    gmailRead: "missing",
  });

  assert.equal(rows.length, 4);
  assert.equal(
    rows.filter(row => row.status === "verified").length,
    1,
  );
});
