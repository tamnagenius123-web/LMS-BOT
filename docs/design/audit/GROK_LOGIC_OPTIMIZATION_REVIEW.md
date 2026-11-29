# Grok pass-2 review — existing logic optimization + pre-auth browsing

- Reviewer: Grok Bot (agent:grok-ryan), assignment a59f0904 (2026-11-29 14:55 KST).
- Reviewed tree: `main` at `150cba0f2e6a9fd283f0530fcb272276e37f705f` (merge of PR #66). This branch is rebased on later `main` `3c444ed` (PR #67); that commit only touches `docs/deploy/DEPLOY_PREP.md` and `decisions.tsv`, not the workflow files reviewed here.
- This document is a **draft review**. It does not change design originals, does not adopt a new design, and does not claim live or authenticated verification.
- Rule followed: same behaviour, cheaper / faster / more stable where the landed code already encodes that; do not invent values for ORIGINALS_FIELDS blanks.

Pass 1 (PR #1, `ui-library/muse-requests/notes/grok-assignment-status.md`) was a design-doc proposal with no synthetic or live bench. Since then the demo path has landed. This pass re-reads the **implemented** workflow and records what was measured.

## 1. Pass-1 proposals versus landed code

| Pass-1 proposal | Landed on this SHA? | Where | Still open |
|---|---|---|---|
| Session-first: do not start login when a session is valid; cap auto-login; no shortcut SSO | **Partial.** Handle issue/validate/revoke exists (U19). A valid handle stays valid until expiry, revoke, or credential change. Live SSU login probing is explicitly out of this unit (U20/U21). Shortcut SSO is a convention in ORIGINALS_FIELDS §1, not a runtime guard (there is no live login path to guard yet). | `packages/contracts/src/sessions.ts`, `workers/collector/src/session.ts`, `tests/sessions.test.ts` | Live login (U20/U21) is not implemented. Session TTL is injected policy; numeric smartID expiry remains **STILL BLANK** (ORIGINALS_FIELDS §9) and must not be invented. |
| Course fan-out: one course failure must not block others; partial must not be reported as full success; retry failed courses only; dedupe by item ID + revision | **Yes, in core.** `collectRound` isolates per course, marks the round `partial` unless every course is `collected`, retries only `failed` (auth resume is a separate explicit mode), and revisions are content-hashed. Default fan-out caps (concurrency 3, per-service 3, maxPages 50) are documented as unmeasured defaults. | `packages/core/src/collection.ts`, `workers/collector/src/fanout.ts`, `tests/collection.test.ts`, `tests/fanout.test.ts` | Do not retune the default caps without a measured reason. No live source bench. |
| Body before title-diff; a failed body fetch is not “video-only notice” | **Yes, in core + digest.** `collectCourse` always calls `source.body` before testing ID/revision; a body failure aborts the page and keeps committed items. Notice date extraction uses the body only (F4-R3); the title is never a span. `comparison_pending` as a tag is a UI/demo concern, not a collector status — failed/partial/awaiting-auth are the collector states. | `packages/core/src/collection.ts` (body fetch at the item loop), `workers/digest/src/notice-digest.ts`, `tests/collection.test.ts`, `tests/notice-digest.test.ts` | No live notice pages. |
| Attendance is the ‘출석’ mark, not progress / HTTP 200 / download success | **Convention only.** The invariant is in AGENTS.md and ORIGINALS_FIELDS §2. There is no attendance-action worker or test on this SHA. | AGENTS.md domain invariants; ORIGINALS_FIELDS §2 | Literal marker DOM selector is **STILL BLANK**. Do not invent it. No progress=100% fixture exists in product tests because the executor is not built. |
| Transcript resume: skip stored non-empty chunks; an empty chunk fails the whole chunk; do not guess chunk length or model ID | **Yes.** Resume skips a stored non-empty result for the exact chunk revision and does not re-bill it. An empty transcript fails that chunk with the charge accounted; a later pass retries only that chunk. A completed-bundle re-run bills nothing. | `workers/media/src/transcribe.ts`, `tests/media-transcribe.test.ts` | No live STT bench (and must not be run here: paid). |

Filling ORIGINALS_FIELDS blanks (literal login/attendance selectors, positive smartID success probe, cookie/API matrix, numeric expiry) would be invention, not optimization. This pass does not add recipes from public HTML.

## 2. Synthetic benches (not live)

Command, working tree, and runtime used for the numbers below:

- Tree: `150cba0f2e6a9fd283f0530fcb272276e37f705f` (clean `main` checkout).
- Command: `node --import tsx --test <file>` with `tsx@4.23.15`.
- Local Node: `v24.22.1` (the repo engines field asks for `>=24.22.3 <25`; this is a local bench caveat, not a CI result).
- Host clock: 2026-11-29, Asia/Seoul. Durations are Node's own `duration_ms` / per-test `(Nms)` from one run. They are wall-clock on a single box, not a performance SLO.

| File | Tests | Pass / fail | File duration_ms | Notes |
|---|---:|---|---:|---|
| `tests/sessions.test.ts` | 9 | 9 / 0 | 189.85 | Expiry follows the injected clock (1.80ms test). At rest only the handle hash exists. |
| `tests/credentials.test.ts` | 8 | 8 / 0 | 143.83 | Store/get/revoke; audit rows carry no plaintext. |
| `tests/collection.test.ts` | 11 | 11 / 0 | 157.79 | Body-before-diff 2.38ms; retry-failed-only + explicit auth resume 3.23ms. |
| `tests/fanout.test.ts` | 8 | 8 / 0 | 176.26 | Isolation fixture (3 courses: collected / failed / awaiting-auth): first round `partial`, retry lists only `broken` (3.41ms). Policy-cap peak test 18.37ms (includes 5ms artificial list delay). There is no separate 4-course fixture; the 3-course case already checks isolation, partial status, and retry-only-failed. |
| `tests/media-transcribe.test.ts` | 16 | 16 / 0 | 247.32 | Completed-bundle re-run skips every chunk and bills nothing (6.08ms). Empty transcript fails that chunk and is retried alone (5.84ms). |
| `tests/notice-digest.test.ts` | 8 | 8 / 0 | 177.92 | “body spans only, never the title.” |
| `tests/canvas-source.test.ts` | 10 | 10 / 0 | 148.47 | Auth-required surfaces as `reauth_required`. |
| `tests/video-resolution.test.ts` | 8 | 8 / 0 | 145.27 | Synthetic resolve path only. |

**These are not live benches.** They use in-memory / fixture ports. They do not measure SSU page times, CDN transfer, or STT cost. CI on `main` is the merge-gate evidence for the same tests; this table is the local readback from this SHA.

No product-code change is proposed in this PR. Changing default fan-out caps, session TTL, chunk sizes, or model IDs would be a behaviour or invention change and is out of scope.

## 3. Pre-auth public GETs (refreshed)

Method: credential-less HTTPS GET, no cookies, no form fill or submit, no SSO-bypass attempt, no selector recipes. Body used only for presence flags. Observed at **2026-11-29 21:17:14 KST** (Asia/Seoul).

| Request | Final URL | HTTP | Title | Elapsed | Flags |
|---|---|---:|---|---:|---|
| https://lms.ssu.ac.kr/ | same | 200 | 숭실대학교 LMS | 1258 ms | ‘통합 로그인’ present; `xn-sso` string present; no password input in this first response. |
| https://canvas.ssu.ac.kr/ | `https://lms.ssu.ac.kr/xn-sso/customs/canvas-discovery/login.php` | 200 | 숭실대학교 로그인 사이트 선택 | 3924 ms | Redirect onto the xn-sso “login-site choice” path; no password input in this response. |
| https://smartid.ssu.ac.kr/ | same | 200 | 숭실대학교 스마트 캠퍼스 시스템 | 2150 ms | Public first page has a password field. **Stopped here. No values entered, no submit.** |

Agreement with ORIGINALS_FIELDS §1 and with the 15:04 KST pass-1 observations: LMS main still shows ‘통합 로그인’; hitting the Canvas host still lands on the banned shortcut SSO path; smartID’s public first page is already the credential form.

Still **unconfirmed** (not executed):

1. Click path from LMS main ‘통합 로그인’ to smartID (the link was observed in HTML; it was not clicked or traced).
2. Post-submit URL or failure message (positive success probe is still blank; do not invent one).
3. The extra Canvas integrated-login screen.
4. LearningX player iframe host / content id on a live page.
5. Position of the authoritative ‘출석’ mark versus the progress rate.
6. Session-expiry behaviour (redirect vs login page vs 401/403). Numeric expiry remains blank.

CDN / attachment URLs recorded as tokenless in ORIGINALS_FIELDS §3 were **not** re-fetched. Re-downloading course media is outside this pre-auth gate.

## 4. What should not be done next without a new unit or owner input

- Implement or “optimize” live login (U20/U21), attendance execution, or selector recipes.
- Promote the 15s non-response observation, or this GET timing, into a session TTL.
- Run paid STT or any vault-backed live login.
- Treat this review as design adoption or as a merge-blocking audit of other lanes.

Useful later work, still without changing originals: a U20/U21 unit that validates an existing session handle before any login attempt, and refuses the xn-sso shortcut path; an attendance unit whose tests include “progress 100% but not marked ‘출석’”. Those are new build units, not this review.
