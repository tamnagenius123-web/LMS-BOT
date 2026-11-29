import assert from "node:assert/strict";
import test from "node:test";
import { analyzeMaterial } from "../apps/web/src/material.js";

const source = { course: "언어학", title: "2099년 12월 31일", kind: "notice" as const };

test("a pasted notice cites only the body, preserving source offsets through emoji and CRLF", () => {
  const body = " 📌 첫 과제\r\n\r\n자료 제출은 내일 오후 2시까지입니다.\r\n다음 수업에 해설합니다.";
  const { dates, units } = analyzeMaterial({ ...source, body, sourceDate: "2028-02-28" });
  assert.equal(dates.length, 2);
  assert.deepEqual(dates.map(d => [d.date, d.time, d.needsReview]), [
    ["2028-02-29", "14:00", false], [null, null, true],
  ]);
  for (const item of [...dates, ...units]) assert.equal(body.slice(item.start, item.end), item.text);
  assert.equal(new Set(units.map(unit => unit.id)).size, units.length);
});

test("only an author's date anchors a relative expression, and midnight stays open", () => {
  const body = "발표는 내일, 제출은 2026년 12월 1일 자정까지.";
  const { dates } = analyzeMaterial({ ...source, body });
  assert.equal(dates[0]?.date, null);
  assert.equal(dates[0]?.needsReview, true);
  assert.equal(dates[1]?.date, "2026-12-01");
  assert.equal(dates[1]?.needsReview, true);
  assert.match(dates[1]?.reason ?? "", /자정/);
  assert.throws(() => analyzeMaterial({ ...source, body, sourceDate: "2026-02-29" }), /작성일/);
});

test("periods keep both endpoints and reading excerpts cover the entire transcript", () => {
  const body = "기간은 2026년 12월 1일~7일 오후 4시까지입니다.\n" + "긴 강의 문장입니다. ".repeat(100);
  const result = analyzeMaterial({ ...source, kind: "transcript", body });
  assert.deepEqual([result.dates[0]?.date, result.dates[0]?.endDate, result.dates[0]?.time],
    ["2026-12-01", "2026-12-07", "16:00"]);
  assert.ok(result.units.length > 2);
  assert.equal(result.units.map(u => u.text.replace(/\s/g, "")).join(""), body.replace(/\s/g, ""));
});
