# Spec fidelity: what a real student gets today

**Measured at:** main `5cc54ee8`, 2026-12-13.

**Canon:**
- `docs/spec/SPEC_DRAFT_v2.md` (§1 Said, §2 Implied, §4 F1–F5, §5 boundary, §6 decisions).
- `.specify/specs/001–005`.
- `docs/acceptance/E2E-journey.md` (J), `tests/web-option-c-e2e-chromium.mjs` (JC), `tests/web-option-c-e2e-journey.mjs` (JJ), `tests/*-chromium.mjs`.

## Method

For each requirement line in §1, §2 and §4, and for the confirmed decisions in §6 (and §5 l.70), this records four things:
- (a) the code on main that implements it, with file:line and the unit or PR;
- (b) what a student can observe: a journey `must` or a Chromium check (a unit test alone does not count);
- (c) a verdict;
- (d) for gaps, a proposed card.

Verdicts:
- **met and proven**: code exists, and a must or a Chromium check shows it to a student.
- **met but unproven**: code exists, but nothing a student sees proves it.
- **blocked on owner**: an owner gate is named (BA11 #814 live school login, BA13 / LV05 runtime and redeploy, #964 application identity, the expired operator credit).
- **missing**: no code path.

How the audit was done:
- Four read-only passes each covered one slice.
- Every citation behind a non-"met and proven" verdict was then opened and checked by hand. One path was corrected: the typo rule is in `packages/contracts/src/offline-mapping.ts:14`.
- A verdict without a citation would read *unknown*. None remain.

**Live versus fixture.** The journey runs the real gateway, collector and digest, with fakes only at the school boundary (J:5). "Proven" therefore means proven on synthetic school data through the real routes. For a real account, everything downstream of collection is gated by the first two rows below. Today a real student can neither verify a school login nor collect.

## Verdicts

### F1 · account and access (§1 l.12, §4 l.42–44)

| Req | (a) Code | (b) Student-visible proof | (c) Verdict |
|---|---|---|---|
| l.12 / l.42: credentials in an encrypted vault; the agent logs into LMS and u-Saint directly | Vault: `packages/vault/src/credentials.ts:104-116` (AES-GCM, wrapped data key, U18). It is sealed only after verification (`workers/gateway/src/student-connection.ts:207-224`). The live check is hard-coded unavailable (`student-connection.ts:53-57`, "BA12.1 blocked on BA11"). `LMS_VERIFY` is unbound (`docs/deploy/REDEPLOY.md:37`). No u-Saint login code | Fixture verifier only: J:22, JC:198. A real student sees "지금은 학교 로그인을 확인할 수 없어요." (`tests/student-connection-chromium.mjs:89`) | **blocked on owner**: BA11 live-login observation (#814), then BA12.1 / BA07.2 / BA08 |
| l.43: auto-submit blocked → takeover, detect completion, resume at the interruption point | Handoff lease `workers/gateway/src/login-handoff.ts:108,131,162` (#833). Resume makes the student retype the password and re-runs connect (`:171-182`). It does not detect completion. The real takeover `browser-takeover.ts:47` (BA09) is not routed from `index.ts`. Re-auth never restarts collection (JC:415) | UI only, over stubbed answers: `tests/login-handoff-chromium.mjs:53-89`, `tests/c-handoff-failure-modes-chromium.mjs`. No journey must | **blocked on owner** (no `needs_user_action` until `LMS_VERIFY` is bound). Completion detection and resume are **missing** |
| l.44: session expiry or login failure is never silent | `apps/web/src/live/session-expired.ts:5,11`; `apps/web/src/student-connect.ts:219,264,282` | J:41 (row 20) → JC:386-415; J:44 (row 23) → JJ:421,433,485 | **met and proven** (school-side `reauth_required` is fixture-driven) |

### F2 · timetable and collection (§1 l.13, §4 l.47–50)

| Req | (a) Code | (b) Proof | (c) Verdict |
|---|---|---|---|
| l.13 / l.47: the u-Saint timetable becomes the watched course set | Normalising and binding: `workers/collector/src/timetable.ts:51,76,103`, `student-collection.ts:124-158`. The live source has no `timetable()`: `session-fetch.ts:301-303` ("timetable is deliberately absent … no join key … observed"). The flow refuses a source without one: `student-collection.ts:87-88` (503) | Fixture capture only: J:23-24, JC:215-219 | **missing** (live capture and course join) |
| l.48: session cookie and the Canvas API first | `workers/collector/src/session-fetch.ts:60,116,212,307`, wired in `composition.ts:35-38` (BA12.1 #1300/#1304/#1325). `SCHOOL_AUTH_STATE` and `COLLECTION_REQUEST_LIMIT` are unbound (`REDEPLOY.md:49-50`) | none live (the journey fakes the course pages, J:5) | **blocked on owner**: BA13 binding, the owner's request limit, redeploy |
| l.48: per-course parallel fan-out | `workers/collector/src/fanout.ts:41-43,97` (3 concurrent, U31) | Unit only: `tests/collection.test.ts:261`. JC:215 proves one request, not parallelism | **met but unproven** |
| l.48: browser fallback only where the API can't reach | `BrowserPort` exists only in contracts (`packages/contracts/src/browser.ts`). U32 is unimplemented (`.specify/specs/002-timetable-collection/tasks.md:53-63`) | none | **missing** |
| l.49: new item = ID + modified-time diff, body checked first | `packages/core/src/collection.ts:42` (body before the verdict), `:104-106` (content-hash revision). Assignments carry no modified time (`session-fetch.ts:171`). Note: the hash includes the title (`collection.ts:106`), so a title-only edit counts as "changed" | Unit only: `tests/collection.test.ts:170,188`. The fixture's later item (JC:65,97) is never asserted new | **met but unproven** |
| l.50: normalise by course, week and type into the graph | Kinds are declared (`packages/contracts/src/collection.ts:9`), but live decoding yields only notice and assignment (`session-fetch.ts:41,165,171`). No `weekKey` comes from Canvas. No video or material items | Kind only: JC:254-256 | **missing** (week, video, material) |
| §6.3 l.77: Markdown vault + SQLite index | The vault stores JSON artifacts (`packages/vault/src/vault-store.ts:64`). `ArtifactProjection` (`packages/vault/src/sqlite-projection.ts`) is constructed only in tests (`tests/projection.test.ts:43` and others) | none | **missing** in the deployed path |
| §2 l.26: graph view for judging (premise, not a requirement) | No graph view in `apps/web/src` | none | note: absent |

### F3 · online lectures and attendance (§1 l.14, §4 l.53–56, §6.1 l.75)

| Req | (a) Code | (b) Proof | (c) Verdict |
|---|---|---|---|
| l.14 / l.53: keep the video, audio, transcript and timestamp index | `workers/media/src/{resolve-video,download,extract-audio,transcribe,stitch}.ts` (#847, U37 #975); driver `workers/gateway/src/lecture-pipeline.ts:123-128` (LV02 #1082, LV09). No runtime host is bound (`lecture-pipeline-wiring.ts:10-13`), and no `speechProfile` is passed (`lecture-pipeline.ts:127-128`) | J:26 and J:34 seed the chain (`seedLectureChain`, JJ:288-290). Nothing runs the pipeline | **blocked on owner**: LV05 (containers, media spend, `allowedHosts`, redeploy; `docs/design/F3_LECTURE_VIDEO_PIPELINE.md:168-175`) |
| l.54: key-segment screenshots linked to transcript and playback position | `apps/web/src/course-lectures.ts:185-202`; the frame must cite its span (`workers/gateway/src/student-lectures.ts:172`, LV06.1 #1076); selection `workers/media/src/select-highlights.ts` (LV07 #1056). Playback isn't connected: "영상 재생은 아직 연결되지 않았어요" (`course-lectures.ts:86`) | `tests/lecture-highlights-chromium.mjs:63-104` (real route, committed synthetic highlights). No must | **blocked on owner** (LV05 frame host ports, `REDEPLOY.md:71`). Playback-at-position is **missing** |
| l.55: attendance from the literal '출석' marker, never progress | Reader `packages/core/src/plugins/attendance-status.ts:7,14,72-96` (U33 #1289); admission refuses progress-based judgments (`packages/contracts/src/task-type-admission.ts:107`). No live caller imports `readAttendanceTable`. Reminder subjects are empty (`workers/gateway/src/attendance-reminder-wiring.ts:7-8`) | Only the negative is shown: J:48 (row 27) → JJ:727-728; "출석 알림은 아직 확인할 수 없어요" (`apps/web/src/options/c/attendance-reminders.ts:71`). The positive rule is unit only (`tests/attendance-status.test.ts:33`) | **missing** live status read. The invariant itself is not violated |
| l.56: opt-in online attendance execution, kept quiet | Gate `packages/core/src/plugins/attendance-gate.ts:28` (#1320); route `workers/gateway/src/student-attendance-automation.ts:18` ("Nothing here dispatches an attempt", #1341); UI `apps/web/src/options/c/attendance.ts:24` (U34.1 #1349). The executor (`.specify/specs/003-lecture-review/tasks.md:108-112`) does not exist | `tests/c-attendance-automation-chromium.mjs:76-142` (synthetic API; absent from 오늘, `:142`) | **blocked on owner** (LV05 / BA13 runtime, BA07.2 login). The executor is **missing** |
| §6.1 l.75: check, remind and execute, not prominent | Deadline reminders: `attendance-reminders.ts:47-48` (U33a #1404/#1448) | J:48 (row 27); not on 오늘 (`c-attendance-automation-chromium.mjs:142`) | Reminders and quiet placement: **met and proven**. Check and execute: as in the two rows above |

### F4 · notices, calendar, offline mapping (§1 l.15, §4 l.59–61)

| Req | (a) Code | (b) Proof | (c) Verdict |
|---|---|---|---|
| l.15 / l.59: notice dates (deadline, exam, submission) on the site calendar | `workers/digest/src/calendar.ts:38-198` (U44); `apps/web/src/live/applied-calendar-element.ts:108-136` (#885). Rows quote the date text and don't say which of 마감/시험/제출 it is | J:30 (row 9) → JC:314; J:47 (row 26) → JJ:605; `tests/c-calendar-confirm-chromium.mjs:94-112` | **met and proven** (dates; "summarise" is classification labels plus quoted spans, not prose) |
| l.59: mark that day's 휴강 class | Live week events are hard-coded empty (`apps/web/src/core/live-model.ts:651`): "no 휴강 judgement yet" (`apps/web/src/options/c/calendar.ts:217`). 휴강 shows only as an inbox label (`apps/web/src/live/classification-labels.ts:4`). Spec 004's predicate (`.specify/specs/004-calendar-alignment/tasks.md:95`) is unmet. U52 has no roadmap row | Negative only: JC:259 (a title saying 휴강 is not labelled 휴강) | **missing** |
| l.15 / l.60: notices given only in videos, tagged "영상에서만 공지됨" | `workers/digest/src/lecture-notice.ts` (#910); U45 #1098; `apps/web/src/live/inbox.ts:40,80`; `apps/web/src/course-lectures.ts:221`. Dates only; the label reads "영상에서만 언급된 날짜" | `tests/lecture-notice-chromium.mjs:50-60,73-86` (real gateway and digest); J:26 matched case | **met and proven** (on a fixture transcript; live transcripts wait on LV05) |
| l.15 / l.61: offline recording → transcript | `apps/web/src/voice/recording-*.ts` (U40 #986), `/api/student/recordings*` | J:35-36 (rows 14-15), with only the speech HTTP faked | **met and proven** |
| l.61: map 1:1 to the textbook (unit and part) | `packages/contracts/src/offline-mapping.ts:16-38` (U47 #941); `workers/study/src/offline-mapping.ts` (U48.1 #1387/#1406). The anchor is edition + page + block, not a 단원 | J:37 (row 16) → JJ:153-166 ("교재 p.4"; synthetic material) | **blocked on owner** (material arrives through collection: BA07.2/BA08) |
| l.61: suspected transcription errors and textbook typos | STT proposals: `workers/study/src/offline-mapping.ts:134-139`. Typos are always empty: `packages/contracts/src/offline-mapping.ts:13-14` ("need a reasoning stage") | `tests/c-alignment-review-chromium.mjs:66,70` over a seeded run. The journey only opens the dialog | STT: **met but unproven**. Typos: **missing** |
| l.61: professor speech vs material-based parts | `apps/web/src/options/c/alignment-review.ts:58-63` | `tests/c-alignment-review-chromium.mjs:65-81` (seeded data) | **met but unproven** (not in the journey) |

### F5 · study pages (§1 l.16, §4 l.64)

| Req | (a) Code | (b) Proof | (c) Verdict |
|---|---|---|---|
| l.16 / l.64: study draft built from collected material | `workers/gateway/src/collection-study-drafts.ts:60-113` (#899); `workers/study/src/sectioned-page.ts` (U49, U51) | J:32 (row 11) → JC:330-343 confirms a seeded draft (JC:157-162). Generation is unit only (`tests/collection-study-drafts.test.ts`) | **met but unproven** |
| l.64: polished for review per study-page-builder | The gateway already omits body, cue, readCheck and markers (`workers/gateway/src/student-study-drafts.ts:33-37`). The client schema keeps only header/summary/selfTest/checkpoints (`apps/web/src/live/study-drafts.ts:5-9`). The spec of record lives outside the repo (`docs/spec/CONTEXT_MAP.md:12`) | JC:331 checks the heading only | **missing** |

### §2 / §5 invariants and §6 decisions

| Req | (a) Code | (b) Proof | (c) Verdict |
|---|---|---|---|
| §2 l.25: new and cancellation judgments from the body, never the title | `workers/digest/src/notice-digest.ts:25-26`; `workers/digest/src/notice-classification.ts:167-170,196-211` (input is the body only); `apps/web/src/live/inbox.ts:7` | J:25 (row 4) → JC:259-263; `tests/student-inbox-classification-chromium.mjs:15-44` | **met and proven** |
| §2 l.24 / §5 l.70: assignments and exams stop at a draft; the student submits | `apps/web/src/live/assignment-draft.ts:22,211`. No submit route (`tests/be05-scenario-cde.test.ts:157,203`, 404) | J:28-29 → JC:277-298; `tests/student-assignment-draft-chromium.mjs:56`. No exam-draft path exists (exam prep is the quiz, J:46) | **met and proven** |
| Traceability: notices | `apps/web/src/live/inbox.ts:24-27` | JC:270-275 (the exact stored original) | **met and proven** |
| Traceability: calendar | `apps/web/src/live/applied-calendar-element.ts:121-136` ("· 원문") | `tests/course-notices-chromium.mjs:215-222`; `tests/c-calendar-views-chromium.mjs:130-131` | **met and proven** |
| Traceability: assignment drafts | `apps/web/src/live/assignment-draft.ts:98-111` (cited spans must match) | JC:282 shows a grounded draft; the evidence list isn't asserted | **met but unproven** |
| Traceability: study pages | The gateway sends evidence (`student-study-drafts.ts:35-36`); the client drops it (`apps/web/src/live/study-drafts.ts:8-9`) | none | **missing** |
| §6.0 l.74: no credentials in code or logs | `student-connection.ts:200-206` (exception text never stored or returned); no `console.*` in `workers/**/src`. No CI secret scan in `.github/workflows/` (privacy-advisory is advisory only) | DOM-only leak checks (`tests/c-handoff-failure-modes-chromium.mjs`) | **met but unproven** |
| §6.2 l.76: server execution, per-user isolation | Data: per-account DOs (`workers/gateway/src/durable/authority-scope.ts:5`). Execution: `USER_RUNTIME` is one shared DO, `idFromName("gateway")` (`workers/gateway/src/index.ts:321,343,348`). The per-user sandbox isn't deployed (`REDEPLOY.md:35`) | `tests/sign-out-chromium.mjs:122` (a second student sees nothing of the first) | Data: **met and proven**. Execution: **blocked on owner** |
| §6.4 l.78: GitHub → Cloudflare deploy | No deploy workflow; the owner deploys by hand (`REDEPLOY.md:5`, `docs/deploy/DEPLOY_PREP.md:62`) | none | **blocked on owner** |
| §6.5 l.79: multiple Workers | `workers/{gateway,collector,media,study,digest}`; service bindings `workers/gateway/wrangler.toml:49-65` | J:5 (in process) | **met and proven** (in process; production follows redeploy) |
| §6.8 l.82: US$5/day per-user cap | `packages/vault/src/paid-counter.ts:145` (`capUSD ?? 5`), refusal at `:382`. Usage reports `capUSD: null` unless explicit (`:107-109`), so the enforced cap is never shown | JJ:48-54 accepts "한도 정보 없음". No check reaches the cap | **met but unproven** |
| §6.9 l.83: OpenAI test key, Terra tier | `packages/providers/src/terra.ts:7,29`. It is only the operator fallback (`workers/gateway/src/durable/student-proposal-model.ts:78-87`); the live path is the student's own key first (`:70-76`, BK11) | J:39 (row 18) proves the student-key path | **blocked on owner**: the free credit expired 2026-12-12 |
| §1 l.17-19, §6.6-7, §8 | Process requirements: school-only scope, roadmap graph (`docs/design/demo-snippets/roadmap/units.json`), the `ci` + `policy` gate | — | n/a (process) |

## Summary

Verdict marks in the tables above. A row can carry two, e.g. a blocked row with a missing sub-gap.

| Verdict | Marks |
|---|---|
| met and proven | 11 (all on fixture school data through the real routes) |
| met but unproven | 8 |
| blocked on owner | 10 |
| missing | 12 |

The invariants hold:
- classification reads the body, not the title;
- attendance never comes from progress, though no live attendance read exists yet;
- drafts are never submitted;
- notice and calendar results trace to their source.

Traceability breaks in one place: the live 복습 노트 drops every evidence link.

## Proposed cards, by student impact

These cover the "met but unproven" and "missing" rows only; owner-gated rows are listed above and get no workaround.

| # | Card | Predecessors | Why it matters to a student |
|---|---|---|---|
| 1 | Live u-Saint timetable capture and course join for `STUDENT_COLLECTION_SOURCE.timetable()` | F2-T1 course binding (`.specify/specs/002-timetable-collection/tasks.md:64-68`), BA13, BA07.2/BA08 | Without it every real collection is refused (503), so nothing downstream reaches a student |
| 2 | Live 복습 노트 renders the full study unit (body blocks labelled quote/professor/generated, cue, readCheck), each linked to its 원문 | U49, U51. Bring the study-page-builder spec into the repo | Today a student gets a summary list with no source links, and traceability breaks |
| 3 | Mark a cancelled class on its calendar occurrence from the notice body (F4-R2, U52) | U44, notice classification (#847), U29.2; owner question on the term calendar | A student would go to a cancelled class |
| 4 | Live read-only 출결현황 through U33, showing the '출석' mark per lecture | U33, live school login (BA11/BA07.2), the read route (`.specify/specs/003-lecture-review/spec.md:50`) | A student can't see whether a lecture counted |
| 5 | BA09 takeover: detect school-login completion and resume the interrupted collection | BA09, BA12.1 | With 2FA or a captcha, a student retypes the password and restarts collection by hand |
| 6 | Show the enforced US$5 daily cap in 설정 and prove a cap-reached refusal in the journey | BK04, DP04.2 | A student can't see the limit or why a paid call stopped |
| 7 | Journey must: a later round shows a new notice as 새로 and an edited body as changed (not a title-only edit) | U31; consider excluding the title from the revision hash | A student must be able to trust 새로 온 것 |
| 8 | Journey: a collection round builds the 복습 노트 draft the student then confirms (not seeded) | #899, U49, U51 | The main study step is never shown working end to end |
| 9 | Journey must: the assignment draft lists its 과제 원문의 근거 spans | #905 | A student sees where each claim in the draft came from |
| 10 | Journey must: 매핑 검토 shows an STT proposal and keeps speech and material parts separate | U48.1 | The F4 review is proven only on seeded data |
| 11 | Textbook-typo reasoning stage for offline mapping | U47, U48.1, MR03 | A typo in the material is never flagged |
| 12 | Name the textbook unit or section, not only 교재 p.N | U46 | A student wants to know which 단원 was taught |
| 13 | Derive `weekKey` and video/material RawItems in live collection | card 1, U32 | Per-week study and calendar views fall back to fixtures |
| 14 | U32 browser/attachment fallback | BA13, BA15 | Materials the API can't reach never arrive |
| 15 | Bind a `speechProfile` in `lecturePipelineFor` | LV02 (and LV05 for a run) | Even with a host bound, a real lecture never gets a transcript |
| 16 | Play the original video at a highlight's position | LV05, LV06.1 | A student can't jump from a transcript span to the video |
| 17 | Wire `ArtifactProjection` into the deployed vault writes (Markdown vault + SQLite index) | owner D1-vs-DO decision | There is no browsable second brain for the student or the judges |
| 18 | CI credential scan over the repo and Worker log output | — | A school password must never surface in the repo or a log |
| 19 | Per-course collection status for parallel courses in the account panel | card 1 | A student can't see which course was read or which failed |
| 20 | U34 opt-in attendance executor with '출석' readback | card 4, U34.1, BA13 | A student who turns it on gets nothing done |
