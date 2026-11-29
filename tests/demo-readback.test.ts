import test from "node:test";
import assert from "node:assert/strict";
import { runDemoReadback } from "./demo-readback.js";

test("U61 demo readback: one synthetic trace through the demo path, read back at every stage", async () => {
  const receipt = await runDemoReadback();
  const deadline = "과제 제출 마감은 12월 7일(월) 오후 11시 59분까지입니다.";
  const segments = [
    { startSeconds: 0, endSeconds: 30,
      text: "오늘은 그래프에서 길을 찾는 방법을 살펴봅니다. A를 B와 C에 연결하고, B를 D에 연결해 보세요. A에서 출발할 때 큐에는 A 하나만 들어갑니다." },
    { startSeconds: 30, endSeconds: 60,
      text: "A를 꺼내 B와 C를 차례로 넣습니다. 다음으로 B를 꺼내 D를 발견해도, 큐에 먼저 들어온 C를 먼저 꺼냅니다." },
    { startSeconds: 60, endSeconds: 61.5, text: "순서는 A, B, C, D입니다." },
  ];
  // Exact public JSON shape. Adding internal references or session data changes the assertion.
  assert.deepEqual(JSON.parse(JSON.stringify(receipt)), {
    schemaVersion: 1, source: "u61-synthetic",
    access: { credentialStored: true, sessionValid: true },
    collection: { status: "partial", courses: [
      { code: "SYN-101", title: "자료구조", status: "collected", fault: null, meetings: [
        { dayOfWeek: "mon", periodText: "3-4", room: "R-101" },
        { dayOfWeek: "wed", periodText: "3-4", room: "R-101" },
      ] },
      { code: "SYN-102", title: "이산수학", status: "failed", fault: "invalid_output", meetings: [
        { dayOfWeek: "tue", periodText: "1-2", room: "R-202" },
      ] },
    ] },
    notice: { title: "그래프 탐색 실습 과제", body: [
      "무방향 그래프의 간선은 A–B, A–C, B–D입니다. A에서 시작해 이웃을 알파벳순으로 확인하세요.",
      "너비 우선 탐색에서는 정점을 큐에 넣을 때 방문 표시를 합니다.",
      "정점 방문 순서와 각 단계의 큐 상태를 한 표에 적어 제출하세요.", deadline,
    ].join("\n") },
    transcript: { status: "complete", text: segments.map(segment => segment.text).join("\n\n"), segments },
    event: { status: "confirmed", date: "2026-12-07", time: "23:59", quote: "12월 7일(월) 오후 11시 59분" },
    study: { status: "published", title: "너비 우선 탐색 복습", units: [
      { id: "unit-1", title: "실습 제출물 준비", blocks: [
        { kind: "quote", text: deadline },
        { kind: "generated-interpretation", text: "표에 ‘방문한 정점’과 ‘큐에 남은 정점’ 열을 두면 두 기록을 함께 확인할 수 있습니다." },
      ] },
      { id: "unit-2", title: "큐에서 C가 D보다 앞서는 이유", blocks: [
        { kind: "professor-interpretation", text: segments[1]!.text },
      ] },
    ] },
    progress: { readUnitIds: ["unit-1"], totalUnits: 2, fraction: 0.5 },
  });
});
