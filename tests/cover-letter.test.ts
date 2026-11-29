import assert from "node:assert/strict";
import test from "node:test";
import { draftCoverLetter } from "../packages/core/src/cover-letter.js";

const posting = "백엔드 인턴 모집\n팀 프로젝트에서 맡은 역할을 적어 주세요?\n우대 사항은 자유입니다.";
const confirmed = { entryId: "exp-1", lifecycle: "confirmed", statement: "동아리 서버의 배포를 맡았습니다." };

test("a draft quotes the posting question and only the confirmed statement", () => {
  const draft = draftCoverLetter({
    posting, experiences: [confirmed], to: ["recruit@example.test"], subject: "지원합니다",
  });
  assert.equal(draft.threadId, null);
  assert.deepEqual(draft.to, ["recruit@example.test"]);
  assert.equal(draft.body.includes("맡은 역할을 적어 주세요?"), true);
  assert.equal(draft.body.includes(confirmed.statement), true);
  assert.equal(draft.body.includes("우대 사항은 자유입니다."), false);
  assert.equal("send" in draft, false);
});

test("an unconfirmed experience or a posting without a question produces no draft", () => {
  assert.throws(() => draftCoverLetter({
    posting, experiences: [{ ...confirmed, lifecycle: "proposed" }], to: ["recruit@example.test"], subject: "지원",
  }), /not confirmed/);
  assert.throws(() => draftCoverLetter({
    posting: "본문만 있고 질문이 없습니다.", experiences: [confirmed], to: ["recruit@example.test"], subject: "지원",
  }), /requirement question/);
});
