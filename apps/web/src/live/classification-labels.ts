import type { NoticeBodyEvidence, NoticeCategory, NoticeClassification } from "../../../../packages/contracts/src/notice-classification.js";

export const categoryLabel: Record<NoticeCategory, string> = {
  deadline: "마감", exam: "시험", submission: "제출", "class-cancellation": "휴강", "assignment-cancellation": "과제 취소", general: "일반", unknown: "분류 미정",
};

export function classificationLabels(value: NoticeClassification): { key: string; label: string; evidence: NoticeBodyEvidence }[] {
  return [
    ...value.categories.map(({ kind, evidence }) => ({ key: kind, label: categoryLabel[kind], evidence })),
    ...value.urgency.evidence.map((evidence, index, spans) => ({ key: `urgency-${index}`,
      label: spans.length === 1 ? "긴급 명시" : `긴급 명시 · 근거 ${index + 1}`, evidence })),
  ];
}
