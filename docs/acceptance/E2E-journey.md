# E2E journey: option C app over the real gateway

The owner's main goal is one real-service journey. **Test:** `tests/web-option-c-e2e-chromium.mjs` (DP04.6), with the steps added in `tests/web-option-c-e2e-journey.mjs`.

`node apps/web/build.mjs && node --import tsx tests/web-option-c-e2e-chromium.mjs` runs the built option C app through `withStudentWeb(gateway)`: the real gateway Worker fetch, collector and digest services, and the authority DOs, all in process. Fakes sit only at the external boundaries: school verification, timetable capture and course pages (`studentCollectionFixture`), and the generation model on the student's secret DO. Every non-origin browser request is aborted, and the server's own `fetch` throws.

**Status values:**
- **works:** a `must` passes through the real routes.
- **target:** a pending assertion naming its blocker.

**Measured at:** base `9d7ab112` plus this PR, all modes (flow at 1440/390/360, reduced motion, keyboard, offline): **162/186 ok, 0 failed, 24 pending.** The pending count is 6 targets × 4 flow runs: DP04.5, #1037, #1035, #1060, #832, and the Google OAuth owner block.

| # | Step | Route(s) | Status | Blocker |
|---|---|---|---|---|
| 1 | Sign in, connect the school account | `POST /api/student/connect`, `/api/student/connection` | works | Live school login: BA11 owner observation (#814); fixture verifier here |
| 2 | First collection (only on 수집 시작) | `POST /api/student/collect` | works | — |
| 3 | 오늘: timetable hero, LCD, course strip | `/api/student/overview`, calendar | works | DP04.5 "summary says not read" target (#939) |
| 4 | Inbox: classification from the body, never the title | `/api/student/inbox` | works | DP04.5 raw ISO timestamp target |
| 5 | Lecture ↔ written-notice comparison (a later round lists a lecture video; its transcript chain is seeded through the shared `seedLectureChain`) | `/api/student/lecture-notice-comparison`, `/api/student/lectures` | works (honest pending), target for the match | One unresolved notice date ("이번 주") keeps the whole course pending, and the UI shows a generic reason: #1060 |
| 6 | Notice/assignment body (exact original) | `/api/student/course-notices` (read) | works | — |
| 7 | Assignment draft: first draft, never submitted | `/api/student/assignment-drafts` | works | — |
| 8 | Assignment draft: refine | `/api/student/assignment-drafts/refine` (#1003) | target | No web control: #1037 |
| 9 | Calendar: week and month, event applied from the notice body | `/api/student/calendar` | works | — |
| 10 | Study draft: TF02 rating (아쉬워요 + reasons + purpose) | `/api/student/feedback` (rate) | works (new) | — |
| 11 | Study draft: hold-to-confirm | `/api/student/study-drafts` (confirm) | works | — |
| 12 | Course notes: create and read back | `/api/student/course-notes` | works (new) | — |
| 13 | 과목: stored lectures | `/api/student/lectures` | works | Material bytes are an owner block (#832 family) |
| 14 | Recording: WAV upload with consent, transcription after cost consent (with the #972 final stitch), U40 attribution to the timetable meeting | `/api/student/recordings`, `/transcribe`, attribution | works (new) | Speech provider HTTP is the only fake; the student's own key, route, grant and meter are real |
| 15 | Recording: live microphone (Chromium fake device), one segment uploaded and transcribed, microphone released | `/api/student/recordings*` | works (new) | — |
| 16 | Recording → textbook pages (F4) | — | target | Owner decision on student-uploaded materials: #832 |
| 17 | 설정: today's usage, never an invented figure | `/api/student/usage` | works (tightened) | — |
| 18 | 설정: AI key register/check | `/api/student/ai-key` | target | No live UI (preview-only BK05.2): #1035 |
| 19 | 설정: Google Workspace panel (status), then connect and proof | `/api/student/workspace-proof`, `/workspace/connect`, `/workspace/proof/*` | works (status, honest 사용 불가/연결 안 됨), target for the connect | UI mounted by GW06.2 (#1007, so #1036 is resolved); a real connect needs the registered Google OAuth app (owner block, ROUND4_DELTA §6) |
| 20 | Later round: school login expired → reauth_required, then re-auth | `/api/student/collect`, `/connect` | works | — |

**Harness change:** the context route now forwards `request.postDataBuffer()` instead of `postData()`, so binary bodies such as WAV uploads reach the gateway intact. JSON bodies are unchanged. Chromium launches with its fake media device for the live-recording step. `tests/student-lectures-fixture.ts` exports `lecturePublisher` and `seedLectureChain` (the same media chain its own `seed()` now delegates to), so the journey reuses it instead of a copy.
