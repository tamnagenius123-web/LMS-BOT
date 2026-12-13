# DP04.42 — option C live wording vs. the server's real capabilities

Inventory of every 연결 전 / 준비 중 / 아직 / 모름 claim that a live option C view can show: the views themselves, the
onboarding gate and landing, the arrival stage (00), and the settings panes. Base: main `9af102dc`, merged up to
`7c4f2232`. Each row names the gateway route or composition that would make the claim false, and gives a decision:

- **(a) still true**: keep it. Pinned rows have a test that fails once the capability lands.
- **(b) no longer true**: reworded to say exactly what is still missing (or shown through the existing route).
- **(c) true only until the school session lands (BA07.2/BA08)**: say so, with no time word.
- **out of scope**: owned by another lane, or not a claim about a server capability.

Tests: `tests/web-live-wording.test.ts` (one per corrected claim, plus the pins), together with the updated
assertions in `tests/web-live-model.test.ts` and `tests/web-onboarding-repair{,3}-gate.test.ts`. Browser check: the
`W42` rule in `apps/web/scripts/check-onboarding.mjs` (group `main`, 1440 and 390).

## Corrected (b)

| Where | Old claim | What makes it false | New wording |
|---|---|---|---|
| `core/live-model.ts` `LIVE_CAPABILITIES.deadlines` | `false`: deadlines have no source | `POST /api/student/course-notices` `{action:"dates"}` (`workers/gateway/src/course-notices.ts`, `extractDateCandidates` over notice bodies), read by `live/course-dates.ts` `loadCourseDates` in production | `true`. The candidates stay `날짜 후보 · 확인 전` until the student confirms them. Nothing becomes a confirmed deadline from a title. |
| `core/onboarding/flow.ts` `capabilityLines` (gate and landing) | `첫 읽기로 보이는 것 · 내 시간표(과목·요일·교시) · 공지 본문` plus `준비 중 · 마감 읽기` | same read | `첫 읽기로 보이는 것 · 내 시간표(과목·요일·교시) · 공지 본문 · 마감 날짜 후보(확인 전)`. No `준비 중` line is left. |
| `core/onboarding/stage-arrive.ts` `arriveToday` (00) | `지금 읽을 수 있는 것은 내 시간표·공지 본문예요 · 마감·강의 영상은 준비 중이에요` | same read | `지금 읽을 수 있는 것은 내 시간표·공지 본문·마감 날짜 후보예요 · 강의 영상은 준비 중이에요` |
| `MISSING.run`, `runWithRound`, `runUnscoped`, `runReading`, `runUnread`, `runNoTimetable`, `runNoCourse` | `수집 시각·비용은 아직 연결 전이에요 · …` | Round timing: `collection.result.startedAt/finishedAt` (`roundTiming`). Per-run charges: `GET /api/student/runs` (TF01.1–TF01.3), with `trigger: "collection"` for study-page and lecture-media runs. | The prefix is dropped. Without a stored round: `저장된 수집 기록이 없어 수집 시각과 과목별 결과는 모름`. With a round that has no times: `이 수집 기록에는 시각이 없어요 · …`. The other variants keep only their real per-course reason. |
| `runReason` (timed round) | `비용은 아직 연결 전이에요 · 과목별 결과는 마지막 수집 기록이에요` | Charges are recorded per run, but nothing sums them per collection round. | `과목별 결과는 마지막 수집 기록이에요 · 수집 한 번의 비용 합계는 아직 없어요`. The wording points nowhere option-specific: the reason is shared with options A, B and D, and only C has the run-history pane. |
| `MISSING.needsEmpty`, `needsNoDrafts` | `… · 공지·마감에서 나올 일은 아직 연결 전이라 모름` | Inbox (`/api/student/inbox`) and date candidates are served and shown in their own areas. The needs queue holds account actions and study drafts only. | `… · 공지·과제와 마감 날짜 후보는 이 목록에 모으지 않아요` |
| `MISSING.inbox` | `공지·과제 본문을 읽어 오는 서버 기능이 아직 연결 전이에요 · 새 항목은 0이 아니라 모름` | Production always passes `loadStudentInbox` (`live/boot.ts`). This text appears only for a source built without an inbox reader. | `공지·과제를 읽지 않았어요 · 새 항목은 0이 아니라 모름` |
| `options/c/today-live.ts` and `options/c/courses.ts` header comments | "deadlines … are 연결 전" | same read | Comments now say deadlines are body date candidates (확인 전) once that read answers. |

## Kept (a)

| Where | Claim | Route that would make it false | Pin |
|---|---|---|---|
| `MISSING.notes` | `새 노트 만들기는 아직 연결 전이에요 · 과목별 강의 노트는 설정에서 써요` | A store for free-form notes. `/api/student/notebooks` answers questions; it does not store notes. | `tests/web-live-wording.test.ts` "pinned (still true)" |
| `MISSING.board` | `보드가 비어 있어요 · 직접 붙인 카드와 메모만 이 브라우저에 저장돼요` | No server board store. The claim is about local storage and is true. | existing board tests |
| `MISSING.study` | `복습 노트 초안을 지금 확인할 수 없어요` | Conditional: shown only when the study-drafts page was not read. | `tests/web-live-model.test.ts` DP04.17 |
| `core/actions.ts` `NOT_CONNECTED.propose` | `에이전트 제안은 아직 연결 전이에요 · …` | Unreachable in live option C: the notes view (`proposeAI`) and the board (`agentOff`) stop on `availability.agent` first. The live board quiz goes through `board-quiz.ts`. | — (guard only) |
| `NOT_CONNECTED.login` | `학교 로그인 이어받기는 아직 연결 전이에요 · …` | Unreachable in live: the live run handoff phase is always `none`, so the takeover overlay never opens. Settings shows the real handoff (`/api/student/login-handoff`, `options/c/browser-status.ts`). | — |
| `NOT_CONNECTED.retry` | `과목별 다시 수집은 아직 연결 전이에요 · 설정에서 수집을 다시 요청할 수 있어요` | A per-course collect. `POST /api/student/collect` re-collects the whole timetable, so the claim is true. | — |
| `options/c/live-state.ts` `tidy` | `보드 정리 제안은 아직 연결 전이…` | A `board-arrange` proposal task. Only `note-summary` and `board-quiz` exist (`ProposalTaskKind`). | — |
| `live/ai-key.ts` `MISSING`, `options/c/ai-key.ts` `AI_NOT_READY` | `게이트웨이 키 연결 기능은 아직 준비 중이에요` | Conditional: `MISSING` is returned only on a 404 from `/api/student/ai-key`. `AI_NOT_READY` is the initial paint before that read answers. | `tests/web-c-ai-key.test.ts` |
| `options/c/attendance.ts` `RUNTIME_NOTE` | `… 브라우저 런타임이 연결된 뒤에만 … 연결 전에는 아무것도 하지 않아요` | Conditional statement about the runtime. True. | — |
| Account-phase words (`live-model.ts` `연결 전` for signed-out, `student-live.ts:46`, `options/c/shell.ts:147`) | `연결 전` = the student account is not connected | Not a capability claim: it is the account state. | existing phase tests |
| `core/switcher.ts:60` | `없는 정보는 ‘아직 연결 전’으로 보여요` | A general legend. True for the rows kept above. | — |

## (c) School session (BA07.2/BA08)

None of the strings inventoried here depends on the school session landing. The classes and calendar time entries
that do (`MISSING.classes`, `MISSING.calendar`, and the meeting reads) belong to U29.2 and are left untouched (see
below).

## Out of scope

- `MISSING.classes`, `MISSING.calendar`, and the meeting reads: owned by U29.2 (the DP04.30 lane, same file). Not
  touched.
- Comments that only name the rule "never 연결 전 beside a stored round" (`live-model.ts:230`, `:457`; `options/c/board.ts:782`;
  `options/c/shell.ts:75-84`): these describe behavior, not a claim shown to the student.
