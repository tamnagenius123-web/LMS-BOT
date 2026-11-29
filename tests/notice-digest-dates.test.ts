import test from "node:test";
import assert from "node:assert/strict";
import type { Artifact, ArtifactRef } from "../packages/contracts/src/artifacts.js";
import type { DateCandidate, DateCandidateFlag } from "../packages/contracts/src/digest.js";
import type { TranscriptData } from "../packages/contracts/src/speech.js";
import { hashValue } from "../packages/core/src/collection.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { extractDateCandidates, NoticeDigestStore } from "../workers/digest/src/notice-digest.js";

// Date extraction table (review findings 1–6). Synthetic text only. The
// governing rule: an ambiguous or unsupported expression is an
// `unresolved` candidate with its span and a reason — never a confident
// wrong date, never silently nothing. Calendar facts used below:
// 2026-11-25 is a Wednesday; 2026-11-30 and 2026-12-07 are Mondays.
const REF = "2026-11-25T09:00:00+09:00";
const MIDNIGHT: DateCandidateFlag[] = ["midnight-day-ambiguous"];

interface Expected {
  text: string;
  date?: string | null; endDate?: string | null; time?: string | null;
  basis?: DateCandidate["basis"]; flags?: DateCandidateFlag[];
  unresolved?: RegExp; // the candidate is unresolved and its reason matches
}
type Row = readonly [input: string, expected: readonly Expected[], reference?: string | null];

function check(label: string, rows: readonly Row[]): void {
  test(label, () => {
    for (const [input, expected, reference = REF] of rows) {
      const got = extractDateCandidates(input, reference);
      assert.deepEqual(got.map(c => c.text), expected.map(e => e.text), `candidates of: ${input}`);
      for (const [i, e] of expected.entries()) {
        const c = got[i]!, where = `${input} → ${e.text}`;
        // The evidence span always slices back to the candidate's text.
        assert.equal(input.slice(c.span.start, c.span.end), c.text, where);
        if (e.unresolved) {
          assert.equal(c.status, "unresolved", where);
          assert.equal(c.date, null, where);
          assert.match(c.reason ?? "", e.unresolved, where);
          continue;
        }
        assert.equal(c.status, "resolved", `${where} (${c.reason})`);
        assert.equal(c.date, e.date, where);
        assert.equal(c.endDate, e.endDate ?? null, where);
        assert.equal(c.time, e.time ?? null, where);
        assert.deepEqual(c.flags, e.flags ?? [], where);
        if (e.basis) assert.equal(c.basis, e.basis, where);
      }
    }
  });
}

check("1. year inference picks the nearest plausible occurrence and honours a stated two-digit year", [
  ["11월 24일 수업 자료를 올렸습니다", [{ text: "11월 24일", date: "2026-11-24", basis: "inferred" }]],
  ["어제(11월 24일) 올린 자료입니다", [
    { text: "어제", date: "2026-11-24", basis: "relative" },
    { text: "11월 24일", date: "2026-11-24", basis: "inferred" }]],
  ["11월 20일 ~ 12월 7일 접수", [{ text: "11월 20일 ~ 12월 7일", date: "2026-11-20", endDate: "2026-12-07" }]],
  ["25년 12월 3일 공지 참고", [{ text: "25년 12월 3일", date: "2025-12-03", basis: "absolute" }]],
  // Neither year is plausible: 148 days back or 217 days ahead.
  ["6월 30일에 진행합니다", [{ text: "6월 30일", unresolved: /year is not stated/ }]],
  // Verified-correct behaviour that must stay.
  ["1월 5일에 개강합니다", [{ text: "1월 5일", date: "2027-01-05", basis: "inferred" }], "2026-12-20T09:00:00+09:00"],
  ["12월 30일부터 1월 2일까지 쉽니다", [{ text: "12월 30일부터 1월 2일까지", date: "2026-12-30", endDate: "2027-01-02" }],
    "2026-12-20T09:00:00+09:00"],
  ["12월 8일(월)에 실시합니다", [{ text: "12월 8일(월)", unresolved: /weekday/ }]],
]);

check("2. slash and short-dot dates are read only when the context supports a date", [
  ["제출 기간: 11/30~12/7", [{ text: "11/30~12/7", date: "2026-11-30", endDate: "2026-12-07" }]],
  ["마감 12/7(월) 23:59", [{ text: "12/7(월) 23:59", date: "2026-12-07", time: "23:59" }]],
  ["12.7(월) 23:59", [{ text: "12.7(월) 23:59", date: "2026-12-07", time: "23:59" }]],
  ["보고서는 12/7까지 내세요", [{ text: "12/7", date: "2026-12-07" }]],
  ["문의: 02-820-0114, 010-1234-5678", []],
  ["평균 12.3점, 제출 비율 12.3", []],
  ["v1.2.3 배포, 버전 2.10 설치", []],
  ["과제의 1/3을 제출했습니다", []],
  ["평점 3.5~4.5 구간", []],
]);

check("3. attached times are parsed; a midnight day is flagged; a period's deadline is its end", [
  ["12월 3일 자정까지", [{ text: "12월 3일 자정", date: "2026-12-03", time: "00:00", flags: MIDNIGHT }]],
  ["12월 3일 밤 12시", [{ text: "12월 3일 밤 12시", date: "2026-12-03", time: "00:00", flags: MIDNIGHT }]],
  ["12월 3일 24:00", [{ text: "12월 3일 24:00", date: "2026-12-03", time: "00:00", flags: MIDNIGHT }]],
  ["12월 3일 밤 11시 59분", [{ text: "12월 3일 밤 11시 59분", date: "2026-12-03", time: "23:59" }]],
  ["12월 3일 정오", [{ text: "12월 3일 정오", date: "2026-12-03", time: "12:00" }]],
  ["12월 3일 오후 2:30", [{ text: "12월 3일 오후 2:30", date: "2026-12-03", time: "14:30" }]],
  // 02:00 or 14:00 — the date stands, the time is flagged, not guessed.
  ["12월 3일 2시에 봅니다", [{ text: "12월 3일 2시", date: "2026-12-03", time: null, flags: ["time-unresolved"] }]],
  ["12월 3일 2시간 동안", [{ text: "12월 3일", date: "2026-12-03" }]],
  ["12월 1일~7일", [{ text: "12월 1일~7일", date: "2026-12-01", endDate: "2026-12-07" }]],
  ["11월 30일(월) ~ 12월 7일(월) 23:59까지", [{ text: "11월 30일(월) ~ 12월 7일(월) 23:59까지",
    date: "2026-11-30", endDate: "2026-12-07", time: "23:59" }]],
  ["12월 20일~5일", [{ text: "12월 20일~5일", unresolved: /end/ }]],
  // Verified-correct behaviour that must stay: same KST day.
  ["12월 7일 23:59", [{ text: "12월 7일 23:59", date: "2026-12-07", time: "23:59" }]],
  ["12월 7일 오후 11시 59분", [{ text: "12월 7일 오후 11시 59분", date: "2026-12-07", time: "23:59" }]],
]);

check("4. relative words match as whole words; event-relative offsets and URLs never resolve", [
  ["다다음 주 화요일", [{ text: "다다음 주 화요일", date: "2026-12-08", basis: "relative" }]],
  ["차주 금요일", [{ text: "차주 금요일", date: "2026-12-04", basis: "relative" }]],
  ["오늘날 기술은 빠르게 변합니다", []],
  ["그제서야 알았습니다", []],
  ["내일배움카드 안내", []],
  ["다음 주제는 그래프입니다", []],
  ["다음 주의사항을 확인하세요", []],
  ["내일까지 제출하세요", [{ text: "내일", date: "2026-11-26", basis: "relative" }]],
  ["시험 3일 전까지 제출", [{ text: "3일 전", unresolved: /시험/ }]],
  ["마감은 3일 후입니다", [{ text: "3일 후", date: "2026-11-28", basis: "relative" }]],
  ["다음 주 수업은 휴강", [{ text: "다음 주", unresolved: /without a weekday/ }]],
  ["https://lms.example.test/board/2025.03.01/view?id=2024-11-05", []],
  ["자료: lms.example.test/board/2025.03.01/view?id=2024-11-05", []],
]);

check("5. relative expressions do not resolve when the reference is missing or unusable", [
  ["내일까지", [{ text: "내일", unresolved: /reference/ }], null],
  ["내일까지", [{ text: "내일", unresolved: /reference/ }], "Nov 25, 2026 23:30"],
]);

test("5. without the source's own occurrence time, relative expressions stay unresolved while dates still resolve", () => {
  const got = extractDateCandidates("내일까지 내고, 12월 14일에 봅니다.", REF, false);
  assert.deepEqual(got.map(c => [c.text, c.status, c.date]),
    [["내일", "unresolved", null], ["12월 14일", "resolved", "2026-12-14"]]);
  assert.match(got[0]!.reason ?? "", /occurrence time/);
});

test("5. a transcript stored without sourceOccurredAt never resolves 내일 against the stitch time", async () => {
  const vault = new VaultStore(new MemoryObjectStore());
  const store = new NoticeDigestStore({ vault, now: () => "2026-12-20T00:00:00Z", release: "test" });
  const dummy = (id: string): ArtifactRef => ({ tenantId: "tenant-a", artifactId: id, revisionId: `rev-${id}` });
  const text = "과제는 내일까지입니다. 시험은 12월 24일입니다.";
  const data: TranscriptData = { itemId: "item-1", courseKey: "2099-1/SYN-101/01", contentId: "SYNVID001",
    status: "complete", text, gaps: [], accountedUSD: 0.1,
    completeness: { expected: 1, present: [0], missing: [] }, occurrence: null, wordTimeFlags: [],
    segments: [{ index: 0, chunk: dummy("audio-chunk/x/0"), result: dummy("chunk-transcript/x/0"),
      startSeconds: 0, endSeconds: 30, text, words: [], accountedUSD: 0.1 }] };
  const contentHash = await hashValue(data);
  const ref: ArtifactRef = { tenantId: "tenant-a", artifactId: "transcript/x/item-1", revisionId: contentHash };
  // Stitched weeks after the lecture; the stitcher records no occurrence time.
  const artifact: Artifact<unknown> = { schemaVersion: "1", ...ref, kind: "Transcript",
    courseKey: data.courseKey, observedAt: "2026-12-20T00:00:00Z", contentHash,
    provenance: { state: "derived", method: "fixture" }, state: "complete",
    producer: { pluginId: "media-stitch", version: "0.1.0", runId: "fixture", release: "test" },
    inputRefs: [], evidenceRefs: [], data };
  await vault.commitHead(await vault.putArtifact(artifact), null);
  const out = await store.extract({ tenantId: "tenant-a", userId: "user-a", runId: "run-1", source: ref });
  assert.equal(out.status, "extracted"); if (out.status !== "extracted") return;
  assert.equal(out.detail.referenceBasis, "observed-at");
  const [tomorrow, exam] = out.detail.candidates as [DateCandidate, DateCandidate];
  assert.equal(tomorrow.text, "내일");
  assert.equal(tomorrow.status, "unresolved");
  assert.match(tomorrow.reason ?? "", /occurrence time/);
  assert.equal(tomorrow.segmentIndex, 0);
  assert.equal(exam.date, "2026-12-24");
});

check("6. an offset-less reference is read as KST wall-clock time, whatever the machine's zone", [
  ["내일까지", [{ text: "내일", date: "2026-11-26" }], "2026-11-25T23:30:00"],
  ["내일까지", [{ text: "내일", date: "2026-11-26" }], "2026-11-25"],
  // With an offset the instant is converted: 23:30Z is already the 26th in Seoul.
  ["내일까지", [{ text: "내일", date: "2026-11-27" }], "2026-11-25T23:30:00Z"],
  ["내일까지", [{ text: "내일", date: "2026-11-26" }], "2026-11-25T23:30:00+09:00"],
]);

test("200k-character inputs finish quickly (no catastrophic backtracking)", () => {
  const n = 200_000;
  const inputs = [" ".repeat(n), "1".repeat(n), "12월 ".repeat(n / 4), "다음 ".repeat(n / 3), "1/".repeat(n / 2),
    "12.".repeat(n / 3), "오전 ".repeat(n / 3), "12월 3일 ~ ".repeat(n / 10), "http://a.b/" + "1/2~".repeat(n / 4),
    "12월 3일" + " ".repeat(n) + "x", "(".repeat(n)];
  const started = Date.now();
  for (const input of inputs)
    for (const c of extractDateCandidates(input, REF))
      assert.equal(input.slice(c.span.start, c.span.end), c.text);
  assert.ok(Date.now() - started < 5_000, `took ${Date.now() - started}ms`);
});
