# E2E journey: option C app over the real gateway

The owner's main goal is one real-service journey. **Test:** `tests/web-option-c-e2e-chromium.mjs` (DP04.6), with the steps added in `tests/web-option-c-e2e-journey.mjs`.

`node apps/web/build.mjs && node --import tsx tests/web-option-c-e2e-chromium.mjs` runs the built option C app through `withStudentWeb(gateway)`: the real gateway Worker fetch, collector and digest services, and the authority DOs, all in process. Fakes sit only at the external boundaries: school verification, timetable capture and course pages (`studentCollectionFixture`), and the generation model on the student's secret DO. Every non-origin browser request is aborted, and the server's own `fetch` throws.

**Status values:**
- **works:** a `must` passes through the real routes.
- **target:** a pending assertion naming its blocker.

**Measured at:** commit `ee532c4f` (main `2c595af7` plus DP04.39 client #1377 merged in), `apps/web/dist/index.html` sha256 `bff06cb973b6…` rebuilt just before the run, all modes (flow at 1440/390/360, reduced motion, keyboard, offline, expiry): **224/238 ok, 0 failed, 14 pending.** Later commits change only this doc and the decision row.

Pending by lane:
- application identity (owner decision): 10;
- live Google receipt (owner step after redeploy): 4.

U48.1's F4 checks (교재 p.4, 매핑 검토) and DP04.39's re-auth checks are now passing musts. Since slice 1 (205/235 / 0 / 30), the SK05.3 quiz and DP04.34 decision targets became passing musts at all 4 flow runs. Later commits changed only doc text and a target label (U46–U48 → U48.1).

| # | Step | Route(s) | Status | Blocker |
|---|---|---|---|---|
| 1 | Sign in, connect the school account | `POST /api/student/connect`, `/api/student/connection` | works | Live school login: BA11 owner observation (#814); fixture verifier here |
| 2 | First collection (only on 수집 시작) | `POST /api/student/collect` | works | — |
| 3 | 오늘: timetable hero, LCD, course strip | `/api/student/overview`, calendar | works | DP04.5 "summary says not read" target (#939) |
| 4 | Inbox: classification from the body, never the title; no raw ISO timestamps | `/api/student/inbox` | works | — (DP04.5 #962 turned the timestamp target into a must) |
| 5 | Lecture ↔ written-notice comparison (a later round lists a lecture video; its transcript chain is seeded through the shared `seedLectureChain`) | `/api/student/lecture-notice-comparison`, `/api/student/lectures` | works: the spoken 2099년 1월 7일 matches the written notice | #1060 fixed by U45 #1098 (a resolved same-date match is reported even when another notice date is unresolved) |
| 6 | Notice/assignment body (exact original) | `/api/student/course-notices` (read) | works | — |
| 7 | Assignment draft: first draft, never submitted | `/api/student/assignment-drafts` | works | — |
| 8 | Assignment draft: refine beside the first draft, never submitted | `/api/student/assignment-drafts/refine` (#1003) | works | #1037 fixed by DP04.5 (its must is in the journey file) |
| 9 | Calendar: week and month, event applied from the notice body | `/api/student/calendar` | works | — |
| 10 | Study draft: TF02 rating (아쉬워요 + reasons + purpose) | `/api/student/feedback` (rate) | works (new) | — |
| 11 | Study draft: hold-to-confirm | `/api/student/study-drafts` (confirm) | works | — |
| 12 | Course notes: create and read back | `/api/student/course-notes` | works (new) | — |
| 13 | 과목: stored lectures | `/api/student/lectures` | works | Materials come from *collected* course materials by design (U46: U30 attachments through SK08.2 blocks), and in production they wait on the live school login (BA07.2/BA08). The F4 mapping runs in step 16 (U48.1) |
| 14 | Recording: WAV upload with consent, transcription after cost consent (with the #972 final stitch), U40 attribution to the timetable meeting | `/api/student/recordings`, `/transcribe`, attribution | works (new) | Speech provider HTTP is the only fake; the student's own key, route, grant and meter are real |
| 15 | Recording: live microphone (Chromium fake device), one segment uploaded and transcribed, microphone released | `/api/student/recordings*` | works (new) | — |
| 16 | Recording → textbook pages (F4) | `/api/student/recordings/attribute` → study worker `offline-mapping.map-recording`; `GET /api/student/recordings/alignment` | works (new, U48.1) | The real study worker runs over the fixture's object store (`env.STUDY`). Synthetic collected material is anchored on 교재 p.4 with the recording's spoken text, committed through `CourseMaterialLedger` → `MaterialAnchorStore` as collection stores it. The live 복습 노트 shows `교재 p.4`, 매핑 검토 opens 교재 매핑 검토, and Esc returns focus. In production the material bytes arrive through collection, which waits on the live school login (BA07.2/BA08) |
| 17 | 설정: today's usage, never an invented figure | `/api/student/usage` | works (tightened) | — |
| 18 | 설정 → AI 모델 연결 (#951): type the BAZE key, checked by a credits read only, key never left in the page, then disconnect | `/api/student/ai-key`, `/ai-key/disconnect` | works (new) | BAZE HTTP is the only fake (on the student's secret DO); #1035 is fixed by #951 |
| 19 | 설정 → Google Workspace (#1007, #1053, #1066): status read, OAuth connect round trip (consent → callback → one token exchange), disconnect revokes | `/api/student/workspace-proof`, `/workspace/connect`, `/workspace/oauth/callback`, `/workspace/disconnect` | works (new), target for a live receipt | Google token/revoke HTTP and the consent page are fakes; the gateway routes and secret DO are real. #1036 is fixed by #1007. A live Google receipt is an owner step after redeploy |
| 20 | Later round: school login expired → reauth_required, then re-auth | `/api/student/collect`, `/connect` | works | — |
| 21 | Back with an overlay open, and a pasted deep link (DP04.26) | hash routing, `core/back.ts` | works (new): Back closes the palette, keeps the view and returns focus to 찾기; `#courses` lands on 과목 | — |
| 22 | The same session in another browser context: the same overview; a racing save of the same course note (DP04.33) | `/api/student/overview`, `/api/student/course-notes` (save) | works (new): the second save is refused (409), shows the conflict line, keeps its own text, and the first save's text is stored | **target** for a sign-in on another device reaching the same account: owner decision on application identity (below) |
| 23 | The session ends mid-save: an assignment draft saved as a note, and a typed course note (DP04.27); then 다시 로그인 (DP04.39); its own `expiry` run | `/api/student/assignment-drafts/confirm`, `/api/student/course-notes`, `/api/student/connect` | works (must): 401, the expired notice in place, the draft and the typed text kept. 다시 로그인 opens the gate above 원문 보기 and in 강의 노트, re-read (a 비밀번호 field on top) and focused; cancelling keeps the dialog and draft with focus back on 다시 로그인; a refused sign-in keeps the typed note and is no account change; one good submit is one connect, an account change that closes 원문 보기; a connect carrying the ended session's cookie answers 200 | **target:** application identity: signing in again reaches the same account. The refused-sign-in must found that a connect submit cleared the course-note editor at send time; `student-live.ts` now holds a submit's account-change cascade until a verified answer |
| 24 | 로그아웃 (DP04.32), then sign in again | `/api/student/sign-out`, `/api/student/connect` | works (new): the session ends, the cookie and every stored value of the student are gone, and the browser signs in again | **target:** the student's data returns. Today a sign-in without a live session mints a new app account (`student-connection.ts`: the school login is not app identity) |
| 25 | Board quiz from my own course note: attempt, then reveal (SK05.3) | `/api/student/agent/proposals` (board-quiz), `/api/student/quiz-attempts` | works (new, must) | The student's own model on the secret DO writes the summary, then the quiz (`summary-notes` → `exam-prep`); it is the only fake. The answer is not on the page before the attempt. The attempt route scores it and reveals 정답 with its 근거 |
| 26 | Calendar decision on a 제안 row (DP04.34) | `/api/student/calendar` (dismiss, undo) | works (new, must) | 빼기 is stored and survives a reload; 되돌리기 returns the row to 제안. The journey's notice yields only an undated 제안 row, so 확정 on a dated proposal is covered by `tests/c-calendar-confirm-chromium.mjs` |
| 27 | 오늘 → 출석·마감 알림 (U33a, F3-R14); its own `reminders` run | `/api/student/attendance-reminders` (list, set-windows, shown, acknowledge) over the real calendar | works (new, must) | A collected notice states an explicit deadline two days from the server clock; the real digest confirms it. Two deadline windows schedule exactly one reminder each, and a second read adds none. The windows persist through the gateway. 확인했어요 stores a receipt that a reload reads back. An attendance window now says 출석 알림은 아직 확인할 수 없어요 (no attendance-mark read exists yet). No wording ever claims attendance from progress. That last must was red: the pane stored the attendance window and said nothing; `attendance-reminders.ts` now says so |
| 28 | 설정 → 실행 기록 (TF01.1–TF01.3); its own `runs` run | `/api/student/assignment-drafts` (fail, 409, retry), `/api/student/runs` | works (new, must) | The first draft request fails at the model (`ModelFault`); the same request is refused with 409 and never re-sent; the student's next press is a new request with `retryOf`. 실행 기록 shows one 과제 초안 run, 시도 2회, the failed attempt without the retry's charge, and 완료 · US$0.004. A study draft that a collection round built shows 수집 후 자동 and its US$0.02 (seeded at the telemetry store, as `recordStudyRun` does) |
| 29 | Board → 내 퀴즈 진단 after one wrong answer (SK07.1) | `GET /api/student/quiz-diagnosis` | works (new, must) | After step 25's wrong answer (제목), the dialog lists one review prompt (다시 볼 문제 · 합성 노트) and no 잠정 판단 heading: one answer never makes a topic verdict |
| 30 | 설정 → AI 모델 연결 with an empty key (DP04.36) | none: nothing is sent | works (new, must) | 게이트웨이 API 키를 붙여넣어 주세요., focus on the key field, no request |
| 31 | Class clock times (U29.2) | timetable | (a) works (must): a course whose period label has no clock time (`1교시`) shows none and keeps 교시 시각은 아직 몰라요. (b) **targets** in their own `times` run, pending until U29.2 lands (DP04.30 lane) | A course whose label is u-Saint's own `3 교시 (10:30-11:45)` on Monday: Today's timeline at 10:30–11:45; the week grid's 10:30 slot, not an all-day chip; 다음 수업 with 10:30 (the verbatim label does not count); u-Saint 시간표 기준 with the retrieval date where times are shown |

**Application identity (owner decision; DESIGN.md §6.1, #964; reported 2026-12-13):** `POST /api/student/connect` without a live app session creates a new `app:` account, by design, because a typed school login is not application identity. As a result:
- After 로그아웃 or any ended session, a new sign-in starts an empty account; the old one is unreachable, not deleted.
- A second device can never reach the same account.

Steps 22–24 keep these as named targets. The steps that end a session run last in the flow, or in their own `expiry` run, so the rest of the journey stays on one account.

**Harness change:** the context route now forwards `request.postDataBuffer()` instead of `postData()`, so binary bodies such as WAV uploads reach the gateway intact. JSON bodies are unchanged. Chromium launches with its fake media device for the live-recording step. `tests/student-lectures-fixture.ts` exports `lecturePublisher` and `seedLectureChain` (the same media chain its own `seed()` now delegates to), so the journey reuses it instead of a copy.
