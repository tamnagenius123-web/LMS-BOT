# MY07.2 acceptance — notebook chat: source-grounded answers and saved cited notes

Board unit MY07.2 (v0.9.0, lane study/UI). Scope from the board: *"A saved note stays a derived artifact, never a
confirmed personal claim; a stale citation stays visible."* Prior slices: PR #694, #696 (citation core with UTF-16
spans), #847 (cited answer and saved-note read path), #854 (source discovery and reads).

This is a local acceptance on the **built app** with **synthetic data only**. Nothing was deployed, nothing called a
live service, and no paid provider ran.

## Environment

- Base: `main` at `c053ada` (merge of #912). Branch `claude/my07-2-acceptance`, head recorded in the PR.
- Node 24.22.3, Chromium from the preinstalled Playwright.
- Built app: `node apps/web/build.mjs` → `apps/web/dist/index.html`, 2,576,088 bytes, sha256 `559aff29b842b851…`.
- The app is served by `withStudentWeb` over the real gateway handlers (`/api/student/notebooks`,
  `/api/student/course-search`, `/api/student/source-detail`) with an in-process R2-shaped bucket, SQLite audit and
  synthetic sessions (`tests/student-notebooks-chromium.mjs`).

## Walkthrough (each step is an assertion in `tests/student-notebooks-chromium.mjs`)

| Step | What was done in the browser | Observed result |
|---|---|---|
| 1. Pin sources | Open notebook `synthetic-notes`, check the synthetic notice and one more source, `선택 저장` | Source-set revision issued; reload restores the same selection. |
| 2. Ask | Search `기말고사` in `선택한 노트북의 공지·과제 검색` | One lexical match; the excerpt (≤ 240 chars) contains the answer sentence `기말고사 일정은 목요일로 변경되었습니다.`; the result carries an exact `span` anchor into the pinned revision. |
| 3. Cited answer | (same) | The answer is the verified cited passage, not generated prose. The request carries the pinned `sourceSetRevisionId`; semantic search stays off until opted in. |
| 4. Save note | `인용 저장` | `save-note` sends only `{artifactId, revisionId, anchor}` — the request body does not contain the quote text. Response `noteId` (64 hex). |
| 5. Reopen | Reload the page, reopen the notebook, `저장한 인용 목록` → `저장한 인용 열기` | The same `noteId` is read; the blockquote equals the quote shown at save time. |
| 6. Click citation | `인용 원문 열기` under the saved quote | The `선택한 자료 원문` panel opens the pinned original with exactly one `<mark>`; its text equals the saved quote, the text before it is exactly `anchor.start` UTF-16 units long, `body.slice(start, end)` equals the quote, and focus is on the mark. Status: `인용한 부분을 표시했어요.` |
| 7. Original changes | A newer revision of the same original is committed to the vault head and observed for the owner (body changed to `변경 공지: 기말고사 일정은 금요일로 다시 변경되었습니다.`) | — |
| 8. Saved note stays derived | Reload, reopen the saved note | The blockquote still equals the original saved quote (never rewritten from the new head). The wire `read-note` response has `note.provenance.state === "derived"`, `citations[0].stale === true`, `citations[0].quote` unchanged. |
| 9. Stale citation visible | (same) | `더 최신 원문이 있어요. 이 인용은 저장 당시 버전입니다.` is shown under the quote. |
| 10. Stale citation still lands | `인용 원문 열기` again | Opens the **pinned (older) revision** and marks the same exact span (same assertions as step 6). |
| 11. Existing guards still hold | Wrong-notebook response, selection change during read, revoked session, other notebook, account switch, deleted head | Quotes are suppressed with `자료 선택이 바뀌었어요…` / `계정 연결을 확인한 뒤…`; peers see no saved citations; a deleted original forces a selection repair. (Pre-existing steps of the same test, unchanged except that the original's checkbox locator is now pinned to its seeded revision because step 7 adds a second revision.) |

## Gap found and fixed in this unit (RED → GREEN)

Before this change a saved citation could only be read as a quote: there was no way to open its original, and the
source view showed the whole body without locating the cited span. So "click citation lands on the exact original
span" could not happen.

- `apps/web/src/memory/source-detail.ts`: `open(intent, button, cited?)` takes the saved UTF-16 span and quote. It
  marks the span only where the pinned body holds exactly that quote at exactly those offsets — no text search
  fallback. A mismatch or out-of-range span shows the whole original with `원문에서 인용 위치를 확인할 수 없어요.`
- `apps/web/src/memory/course-search.ts`: every rendered saved citation (both after saving and from the saved list)
  gets `인용 원문 열기`, which opens the pinned source at that span; the stale marker is kept.
- RED evidence: the Chromium steps failed waiting for `인용 원문 열기`; the new unit test
  (`tests/web-source-detail.test.ts`, "a saved citation lands on its exact UTF-16 span…") failed against the
  `main` version of `source-detail.ts`. Both pass after the change.

## Commands and results

| Command | Result |
|---|---|
| `node apps/web/build.mjs && node --import tsx tests/student-notebooks-chromium.mjs` | `PASS course notes: …` and `PASS built student workspace: separate prose notes and exact cited notes, revoked note suppression, source selection repair and account switch` (SMOKE, synthetic) |
| `node --import tsx --test tests/web-source-detail.test.ts` | SELECTED 7/7 pass |
| `node --import tsx tests/student-source-detail-chromium.mjs` | PASS (regression) |
| `node --import tsx tests/protected-notebook-search-chromium.mjs` | PASS (regression) |
| `npx tsc --noEmit` | exit 0 |
| `node ci/affected/run.mjs --base origin/main` | ALL 298/298 product suites passed; 2079 tests passed, 0 skipped |

## Open owner question

The board title says "source-grounded answers". Today the answer is the set of **verified cited passages**
(`workers/study/src/notebook-chat.ts` grounds each citation against the pinned body; there is no model-written prose
answer). Whether a model-generated prose answer over those citations belongs to MY07.2 is an owner decision: it would
be a paid provider call and is not added here.
