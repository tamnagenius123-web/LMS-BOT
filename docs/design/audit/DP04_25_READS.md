# DP04.25: option C first-load live reads without waterfalls

## Request map (live mode, boot to first settled content)

Measured with `tests/web-performance-chromium.mjs` (resource timing) and read from `apps/web/src/live/source.ts` and `student-live.ts`.

| Wave | Requests | Depends on |
|---|---|---|
| 1 (parallel) | `GET /api/student/connection` (×2: source and account panel), `/overview`, `/usage`, `/feedback` | nothing |
| 2 (parallel) | `/tasks`, `/study-drafts`, `/inbox` | the connection answer (inbox only when connected and verified) |
| 2′ | `POST /api/student/course-notices` `dates`, per course and page | the overview answer (the course list) **and** the connection answer (verified) |

- The dependencies in waves 1→2 are real: each request needs a field of an earlier answer.
- Within 2′, pages of one course are a real dependency, because each page needs the previous cursor. **Courses are independent**, yet `loadCourseDates` awaited them one by one.
- That is the only first-load waterfall found. Inbox pagination and calendar pages are student actions, not the first load.

## Fix

`apps/web/src/live/course-dates.ts`, `loadCourseDates`:
- Courses are read by at most **3** concurrent workers, taken in course order (`COURSE_READ_CONCURRENCY`). Pages within a course stay sequential.
- The gateway has no per-user rate limit on `course-notices`; the bound keeps a timetable of many courses from fanning out.

Observable result kept identical:
- **Rows:** one slot per course, so rows come out in course order, then page order, whatever order the answers arrive in.
- **Budget:** the shared page budget (200) is taken synchronously before every read, so concurrency never exceeds it. When it runs out, which courses are left incomplete can depend on timing, and each is counted as unread, as before.
- **Refused courses:** a refused course (404/409) is counted as unread without hiding the others. Option C says "일부 과목의 본문을 읽지 못해 날짜 후보가 빠졌을 수 있어요."
- **Fatal failures:** any other failure aborts every read still in flight and the whole read reports unavailable, as before.
- **Caller abort:** the caller's abort (account change, sign-out, refresh, through `source.ts`'s controller) aborts every in-flight read.

## Numbers

Environment `ccr-container` (4 vCPU Xeon @ 2.10 GHz, Chromium 158). Medians of 3. Both runs are on HEAD `8e582013`; *before* reverts `course-dates.ts`, *after* is this change.

| | before | after |
|---|---|---|
| phone (390, CPU 4×): course date reads in flight at once | 1 | 2 |
| phone: course date span (first start → last end, 4 reads) | 345 ms | 147 ms |
| phone: first 오늘 content | 1,079 ms | 1,041 ms |
| desktop (1440): reads in flight | 1 | 2 |
| desktop: course date span | 173 ms | 93 ms |
| desktop: first content | 439 ms | 387 ms |

The synthetic school has 2 courses × 2 pages, so 2 is the maximum overlap here. A real timetable has more courses and gains more, up to the bound of 3.

## Budgets (`tests/web-performance-budgets.json`)

- **Structural**, valid on any machine: `courseNoticesMaxInFlight ≥ 2` on both profiles. This fails if the waterfall comes back.
- **Timing**, valid in `ccr-container` only: course date span ≤ 170 ms (phone) and ≤ 107 ms (desktop), which is the after value + 15%.
- The *before* report exceeds all four; the *after* run passes `--check`, along with the DP04.18 budgets.

## Chromium proof

`tests/live-course-dates-chromium.mjs` runs the built app at 1440 and 390, reusing DP04.8's `mountLiveApp` over the `full` scenario. The test's own route serves 2 dated pages per course and can delay or fail each course. Cases:

- **Baseline:** 6 candidate rows, with reads overlapping. On the sequential code this fails with "max in flight 1".
- **Slow and reordered** (the first course answers last): identical rows in identical order.
- **Refused course (404):** the partial sentence is shown and the other 4 rows are kept in order.
- **Fatal course (503):** no date rows are presented, and the page aborts the other courses' in-flight reads (`requestfailed` ERR_ABORTED).

No raw error body reaches the page.
