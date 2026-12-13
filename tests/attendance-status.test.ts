import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { ATTENDANCE_SOURCE_LOCATOR, type AttendanceStatus } from "../packages/contracts/src/attendance.js";
import { readAttendanceTable } from "../packages/core/src/plugins/attendance-status.js";

// U33: the read-only attendance reader. Attended only on the literal '출석' marker span;
// progress never substitutes; anything else is unconfirmed with a reason.
const AT = "2026-12-13T09:00:00+09:00";
const ATTENDED = "td.xnlaltas-table-column-attendance_status > span.xnlaltas-table-column-attendance_status-inner.attendance";
const ABSENT = "td.xnlaltas-table-column-attendance_status > span.xnlaltas-table-column-attendance_status-inner.absent";
const CELL = "td.xnlaltas-table-column-attendance_status";
const fixture = readFileSync(new URL("./fixtures/ssu-observed/attendance-status-cells.html", import.meta.url), "utf8");

const span = (cls: string, text: string): string =>
  `<span class="xnlaltas-table-column-attendance_status-inner ${cls}"><i class="xnlaltas-table-column-attendance_status-icon ${cls}"></i>${text}</span>`;
// Synthetic table in the BA11 shape; `extra` lets a row carry a progress column.
function table(rows: Array<{ status?: string; extra?: string; noStatusCell?: boolean }>): string {
  const body = rows.map((row, index) => `<tr class="border-thicky">`
    + `<td class="xnlaltas-table-column-week_position">${index + 1}</td>`
    + `<td class="xnlaltas-table-column-lesson_position">1</td>`
    + (row.extra ?? "")
    + (row.noStatusCell ? "" : `<td class="xnlaltas-table-column-attendance_status">${row.status ?? ""}</td>`)
    + `</tr>`).join("\n");
  return `<table class="xnlaltas-table"><thead><tr><th>주차</th><th>차시</th><th>출결상태</th></tr></thead><tbody>${body}</tbody></table>`;
}
const only = (html: string): AttendanceStatus => {
  const statuses = readAttendanceTable(html, AT);
  assert.equal(statuses.length, 1);
  return statuses[0]!;
};

test("red: a 100%-progress row without the 출석 mark reads as unconfirmed, not attended", () => {
  const progress = `<td class="xnlaltas-table-column-progress">100%</td><td class="progress-rate" data-progress="100">학습 완료 100%</td>`;
  const status = only(table([{ status: "", extra: progress }]));
  assert.equal(status.state, "unconfirmed");
  assert.equal(status.state === "unconfirmed" && status.reason, "status-cell-empty");
  // A progress figure placed in the status cell itself is still not the marker.
  const inCell = only(table([{ status: span("attendance", "100%") }]));
  assert.equal(inCell.state, "unconfirmed");
  assert.equal(inCell.state === "unconfirmed" && inCell.reason, "marker-text-mismatch");
  assert.equal(inCell.marker, "100%");
});

test("progress anywhere in the input never changes the result of a marked row", () => {
  for (const extra of ["", `<td class="xnlaltas-table-column-progress">0%</td>`, `<td>100%</td>`]) {
    assert.equal(only(table([{ status: span("attendance", "출석"), extra }])).state, "attended");
    assert.equal(only(table([{ status: span("absent", "결석"), extra }])).state, "not-attended");
  }
});

test("the BA11 fixture reads as attended, not-attended and unconfirmed, with provenance", () => {
  const [attended, absent, empty, ...rest] = readAttendanceTable(fixture, AT);
  assert.equal(rest.length, 0);
  assert.deepEqual(attended, { state: "attended", marker: "출석", observedAt: AT,
    evidence: { sourceLocator: ATTENDANCE_SOURCE_LOCATOR, selector: ATTENDED, week: "<week>", lesson: "<lesson>" } });
  assert.deepEqual(absent, { state: "not-attended", marker: "결석", observedAt: AT,
    evidence: { sourceLocator: ATTENDANCE_SOURCE_LOCATOR, selector: ABSENT, week: "<week>", lesson: "<lesson>" } });
  assert.deepEqual(empty, { state: "unconfirmed", marker: null, reason: "status-cell-empty", observedAt: AT,
    evidence: { sourceLocator: ATTENDANCE_SOURCE_LOCATOR, selector: CELL, week: "<week>", lesson: "<lesson>" } });
  assert.match(ATTENDANCE_SOURCE_LOCATOR, /<canvas_id>/);
});

test("trimmed text must be exactly 출석 on the attendance span; whitespace around it is allowed", () => {
  assert.equal(only(table([{ status: span("attendance", "\n  출석  ") }])).state, "attended");
  for (const text of ["출석함", "출 석", "결석", ""]) {
    const status = only(table([{ status: span("attendance", text) }]));
    assert.equal(status.state, "unconfirmed", text);
    assert.equal(status.state === "unconfirmed" && status.reason, "marker-text-mismatch");
  }
  const swapped = only(table([{ status: span("absent", "출석") }]));
  assert.equal(swapped.state === "unconfirmed" && swapped.reason, "marker-text-mismatch");
});

test("unobserved and unknown forms are unconfirmed with the reason recorded, never guessed", () => {
  const cases: Array<[string, string]> = [
    [span("late", "지각"), "form-unobserved"],
    [span("tardy", "지각"), "form-unobserved"],
    [span("excused", "유고결석"), "form-unobserved"],
    [span("attendance", "유고결석"), "form-unobserved"],
    [span("absent", "지각"), "form-unobserved"],
    [span("pending", "미결"), "marker-unknown-class"],
    [`<span class="xnlaltas-table-column-attendance_status-inner">출석</span>`, "marker-unknown-class"],
    ["출석", "marker-span-missing"],
    [`<div>${span("attendance", "출석")}</div>`, "marker-span-missing"],
    [span("attendance", "출석") + span("absent", "결석"), "marker-ambiguous"],
  ];
  for (const [cell, reason] of cases) {
    const status = only(table([{ status: cell }]));
    assert.equal(status.state, "unconfirmed", cell);
    assert.equal(status.state === "unconfirmed" && status.reason, reason, cell);
    assert.equal(status.evidence.selector, CELL);
  }
  const missing = only(table([{ noStatusCell: true }]));
  assert.equal(missing.state === "unconfirmed" && missing.reason, "status-cell-missing");
});

test("header rows and content outside table.xnlaltas-table are not read as items", () => {
  const outside = `<div class="xnlaltas-table-column-attendance_status">${span("attendance", "출석")}</div>`;
  assert.deepEqual(readAttendanceTable(outside, AT), []);
  assert.deepEqual(readAttendanceTable("", AT), []);
  assert.equal(readAttendanceTable(table([{ status: span("attendance", "출석") }, { status: "" }]), AT).length, 2);
});

test("the read path is pure: no fetch, no DOM events, no playback, no ports", async () => {
  // Signature: the reader takes only the observed HTML and the observation time.
  assert.equal(readAttendanceTable.length, 2);
  const module = await import("../packages/core/src/plugins/attendance-status.js");
  assert.deepEqual(Object.keys(module).sort(), ["readAttendanceTable"]);
  // Source: no network, DOM-event, playback or browser-driver capability is reachable from it.
  const source = readFileSync(new URL("../packages/core/src/plugins/attendance-status.ts", import.meta.url), "utf8");
  const imports = [...source.matchAll(/^import[^;]*from\s+"([^"]+)"/gm)].map(match => match[1]);
  assert.deepEqual(imports, ["../../../contracts/src/attendance.js"]);
  for (const forbidden of [/\bfetch\b/, /\bclick\b/, /dispatchEvent/, /\.play\(/, /XMLHttpRequest/, /\bdocument\b/, /\bwindow\b/, /\bpage\./, /\bimport\(/]) {
    assert.doesNotMatch(source, forbidden);
  }
  // Runtime: reading with fetch replaced by a tripwire never trips it.
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (() => { calls += 1; throw new Error("no fetch on the read path"); }) as typeof fetch;
  try { readAttendanceTable(fixture, AT); } finally { globalThis.fetch = original; }
  assert.equal(calls, 0);
});
