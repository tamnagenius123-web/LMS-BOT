---
type: Evidence
title: "ORIGINALS_FIELDS — design blanks filled from the original workflow artifacts"
description: "Extraction record answering the design's §1.2 blanks from the four original workflow artifacts, each field marked measured, convention or still blank: 24 resolved, 8 blank, 1 source conflict."
tags: [evidence, originals]
x-lms-profile: "1"
x-lms-id: lms.design.originals-fields
x-lms-status: draft
---
# ORIGINALS_FIELDS.md — LMS-BOT design blanks, filled from the original workflow artifacts

Extraction date: 2026-11-29. Purpose: answer the visible blanks in `design/astra-original/DESIGN.md` §1.2 (and the source-dependent details in §1.1) from the four originals the design named. Organized by the design's own §1.2 rows.

Sources read in full:
- `~/AGENTS.md` (LMS conventions)
- `~/workspace/scripts/lms_video_pipeline.sh`
- `~/workspace/custom-skills/study-page-builder/SKILL.md` + its referenced asset `references/case-notes.md`
- `~/memory/topics/school.md`

Marking: **[measured]** = the source itself records it as 실측 (actually observed/run, with a date). **[convention]** = a standing rule/instruction recorded in the source. **STILL BLANK** = the field is not present in any of the four originals; nothing has been invented to fill it.

Tallies count sub-fields at the granularity the design lists them: **24 resolved / 8 still blank / 1 source conflict** (reconciled 2026-11-29 — this header previously read 21/9 against a Summary of 21/11; the live-session measurement of 2026-11-29 then resolved the §1 success probe, 23/9 → 24/8; see the reconciliation notes in the Summary).

---

## 1. Unified-login origins/selectors, student-ID transform, smartID success probe
Design §1.2 row 1; §1.1 asks `~/AGENTS.md` for "exact unified-login route/selectors, smartID completion signals". Source: `~/AGENTS.md`.

- **Login route — RESOLVED [convention, owner instruction].** Login goes only through the LMS main page's '통합 로그인' (integrated login) link. The SSO gateway direct path (xn-sso) is banned: it returned auth failed repeatedly even with the stored password (2026-10-05, **[measured]**, 4 failures).
- **Student-ID transform — RESOLVED [measured / owner-confirmed 2026-11-08].** The login ID is the student number **<recorded locally — not filed in repo>**. The Secure Vault's stored ssu.ac.kr username is in an email-like form, and autofill puts that in the ID field — that value is **not** the login ID; the ID field must be replaced with the student number.
- **smartID submit behavior — RESOLVED as failure signals [measured].** On the smartID page (smartid.ssu.ac.kr), clicking '로그인' killed the browser renderer (froze/died) 3 times (2026-10-14). With student number + stored password, one click followed by a 15-second wait produced neither navigation nor an error (2026-11-08). Therefore: whether a submit was processed is **unknown every time**; repeated clicking is prohibited.
- **Fallback — RESOLVED [convention].** When automated submit stalls, the user logs in personally (browser takeover). This is the measured-working path, not an exception.
- **Canvas second login — RESOLVED [measured].** Course pages on canvas.ssu.ac.kr are a separate domain from the LMS mypage session and require one additional smartID integrated login (user performs it).
- **Canvas entry via mypage link — route-dependent [measured 2026-11-29, live owner session].** Entering through the mypage's '과목 홈 바로가기' link carried the session straight into Canvas (courses/<canvas_id>) with **no second smartID login demanded**; the Canvas header showed the same account (owner name + student-number suffix — recorded locally, not filed in repo). The 2026-11-08 second-login measurement stands for its entry context — treat the requirement as route-dependent, not absolute.
- **Literal CSS/DOM selectors — STILL BLANK.** No original records selector strings for the integrated-login link, the ID/password fields, or the login button. The originals specify the route and the field-value rule only.
- **Positive smartID success probe — RESOLVED [measured 2026-11-29, live owner session].** After the owner completed the smartID submit by takeover, the browser landed on **https://lms.ssu.ac.kr/** with these logged-in-only signals: a user button **showing the owner's name and the last digits of the student number (values recorded locally — not filed in repo)** at top-right; top menus '마이페이지', '공지사항', '시설/공간예약', '챗봇', '모바일수강'; the '통합 로그인' link no longer present. The mypage (**https://lms.ssu.ac.kr/mypage**) shows the '나의 과목' course list and the notice '※ 30분 단위로 데이터가 갱신됩니다. (성능 최적화)'. The probe is URL + displayed-text based; literal CSS selector strings remain blank (previous entry).

Subtotal: 3 resolved / 1 blank.

## 2. Attendance action sequence and authoritative marker selector
Design §1.2 row 2 (evidence: `~/AGENTS.md` + `school.md` attendance-correction evidence). Sources: `~/memory/topics/school.md`, `~/AGENTS.md`.

- **Action sequence — RESOLVED [convention from measured use, school.md].** Play the online lecture video to completion → click the learning-status check bar (학습 상태 확인 바) at the bottom → the progress rate (%) is displayed; on a pass, 100% and the '출석' (attendance) mark appear.
- **Authoritative marker rule — RESOLVED [owner correction, 2026-10-01, school.md].** The attendance criterion is **whether the item is marked '출석'**, **not** whether the progress rate reached 100%. ("출석 확인 기준은 100% 도달 여부가 아니라 출석으로 표시되는지 여부다.") This is the attendance-correction evidence the design asked for, and it matches the spec's domain invariant.
- **Literal marker DOM selector — STILL BLANK.** No original records a selector for the '출석' mark; the rule is defined on the displayed text/state, not on a DOM path.
- **Displayed marker forms — MEASURED 2026-11-29 (live owner session), Canvas 출결현황 tool** (`canvas.ssu.ac.kr/courses/<canvas_id>/external_tools/73`; columns 주차·차시·수업일·강의제목·강의유형·출결상태·상세보기; summary line shows per-status totals — the measured counts are the owner's personal attendance record, recorded locally, not filed in repo): **출석** = green filled circle ● + text '출석'; **결석** = red ✕ + text '결석'; **유고결석** = green hollow circle ○ + text '유고결석'; **미결** = the status cell is empty (the word '미결' appears only in the summary counts, not in the row); **지각** row form NOT observed (the measured course had no 지각 rows). Separately, the 대면수업출결 tool (`/external_tools/79`, '출결 체크') shows per-class '출결 확인' buttons and no status labels. A literal DOM selector string was not captured; the forms above are the displayed text/symbol pairs.

Subtotal: 2 resolved / 1 blank.

## 3. LearningX content-ID/CDN rules, Canvas cookie/API/attachment route matrix
Design §1.2 row 3. Source: `~/AGENTS.md` (all entries **[measured]**).

- **LearningX content-ID rule — RESOLVED [measured 2026-10-24].** The LearningX player screen embeds an iframe `commons.ssu.ac.kr/em/<content_id>`; the content_id is taken from the module item viewer's iframe src.
- **Video CDN pattern — RESOLVED [measured 2026-10-24].** `ssuin-object.commonscdn.com/ssu-contents/contents31/ssu1000001/<content_id>/contents/media_files/mobile/ssmovie.mp4` downloads **without a token** (HTTP 200, video/mp4). The tenant path `contents31/ssu1000001` was verified via the embed page's thumbnail path; the embed HTML itself is fetchable with curl.
- **PDF original pattern — RESOLVED [measured 2026-10-30].** `https://commons.ssu.ac.kr/contents31/ssu1000001/<content_id>/contents/web_files/original.pdf` opens without auth (HTTP 200, application/pdf); verified on 3 downloads with page counts checked.
- **Old-LMS pattern — RESOLVED [measured 2026-10-05].** Legacy LMS (lms.ssu.ac.kr) content is a tokenless MP4 at the fixed CDN path `ssuin-object.commonscdn.com/ssu-contents/.../contents/media_files/mobile/ssmovie.mp4` (address confirmed via DevTools; 8 Bond Analysis videos downloaded by curl).
- **Canvas token caveat — RESOLVED [measured].** Canvas LearningX uses one-time launch tokens, so guessing the old-LMS path does not work; the Commons content-ID route above is the working path.
- **Attachment route — RESOLVED [measured 2026-11-08].** Attachments with no embed (xlsx, zip) cannot be downloaded inside the module-item iframe. Route: open the item as a top-level page via the Canvas API's **sessionless_launch**, then download from the file row. Requires the separate canvas.ssu.ac.kr smartID login (see §1). 6 files were obtained this way.
- **EverLec case — RESOLVED [measured 2026-10-14].** A supplementary lecture on the EverLec player was downloaded and transcribed (37 min, 443 MB MP4) after the user logged in personally and supplied the direct course URL (course ID recorded locally — not filed in repo).
- **Cookie/API route matrix — STILL BLANK.** The originals record the path patterns and the sessionless_launch procedure above, but no per-operation cookie/API matrix exists in them.
- **Course-entry route — MEASURED 2026-11-29 (live owner session).** Mypage '과목 홈 바로가기' → `https://canvas.ssu.ac.kr/courses/<canvas_id>`; attendance tools hang off the same course path: `/external_tools/73` (출결현황) and `/external_tools/79` (대면수업출결). Cookie domains were not observable from the browser UI, so the cookie half of the matrix remains blank.

Subtotal: 4 resolved / 1 blank.

## 4. Downloader / audio / STT chunk, overlap and stitch options
Design §1.2 row 4. Source: `~/workspace/scripts/lms_video_pipeline.sh` (script header states it consolidates the workflow actually used for Bond Analysis, Modern Poetry, and Utopia; school.md records a 13-recording batch run through it, total $1.27 — **[measured]** usage).

- **Media-resolution (extraction) patterns — RESOLVED.** `--extract-url <HTML file>` mode extracts, from page HTML: URLs matching `\.(mp4|m3u8|mpd)(\?|$)`; `src="..."` of iframe/embed/source tags; and ID-like keys matching `(content_?id|vod_?id|media_?id)["' :=]+[A-Za-z0-9_-]{4,}`. The normal starting point is a media URL confirmed in browser DevTools, or a local file (`--file`).
- **Downloader rules — RESOLVED.** URLs containing `m3u8`/`playlist`/`manifest` → yt-dlp: `-f "bv*+ba/b" --merge-output-format mp4 --no-playlist`, fixed UA `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36`, optional `--cookies <file>` / `--referer <url>`. Direct files → curl `-L --fail` with the same UA, `-b` cookies, `-e` referer. Input is validated with ffprobe (a duration must be readable, else abort).
- **Audio settings — RESOLVED.** ffmpeg: `-vn -ac 1 -ar 16000 -b:a 64k` → mono 16 kHz 64 kbps MP3.
- **Chunk size — RESOLVED.** Default **600 s (10 min)**, overridable with `--chunk-sec`. Chunks are cut with `-acodec copy` (stream copy) at exact offsets.
- **Overlap — RESOLVED: none.** Overlap is **0 s**; chunks are hard-cut at 600 s boundaries with no cross-fade or repeated audio.
- **STT call settings (speech profile) — RESOLVED.** Per chunk, the OpenRouter STT wrapper `~/workspace/skills/openrouter/bin/stt.py` is called with `--format mp3 --diarization --word-timestamps --transcribe-style clean`; `--language <ko|en>` is passed only when specified (default auto). A 3-second sleep separates chunk calls.
- **Stitch rule — RESOLVED.** Assembly reads each chunk JSON in order: if `segments` exist, segment texts are joined with newlines inside the chunk; otherwise the top-level `text` is used. Chunks are joined with a blank line (`\n\n`). **An empty chunk aborts the whole assembly** (hard failure, no silent skip).
- **Resume rule — RESOLVED.** Existing video file, existing chunk JSONs, and an existing final transcript are each skipped; a run resumes from the first missing piece.
- **Cost accounting — RESOLVED.** Each chunk JSON's `usage.cost` is logged per chunk (`costs_<name>.log`) and summed into `total_cost_<name>.txt`.
- **STT model ID — RESOLVED (2026-11-29, PR #34).** The script delegates to the stt.py wrapper and never names the underlying STT model; the model is fixed in §8: `microsoft/mai-transcribe-2` via OpenRouter. This entry and §8's model IDs are the same field listed at two granularities; the Summary counts it once.

Subtotal: 6 resolved / 1 blank.

## 5. Study-page unit schema, dale-ui rules, progress/integrity procedures
Design §1.2 row 5. Sources: `~/workspace/custom-skills/study-page-builder/SKILL.md`, its referenced asset `references/case-notes.md`, and the canonical-format record in `~/memory/topics/school.md`.

- **Unit schema — RESOLVED [convention, SKILL.md §4].** The body is a repetition of units; every unit keeps the order: header → intro cue → body stream → summary → read check. Every unit carries a stable identifier and a source locator (paragraph ID, lecture number, slide page) in the body so it can be re-checked against the original.
  - Case-note values (사례 1): header = English scene name + Korean unit name side by side, range notation on the right, no decorative numbering; cue box = 1–2 questions to think about before reading; body stream = (text chunk, Korean paraphrase, margin-note row) repeated, margin notes aligned beside their own chunk; summary strip = one-line summary + argument chain + exam-point list; read check at the unit's end.
  - Measured canonical format (school.md, the fx-forward-2 standard the archive was built to): cue question → body with source attribution → professor-explanation margin note quoting the transcript verbatim → one-line core → confirmation-question toggle → read check.
- **dale-ui rules — RESOLVED [convention, SKILL.md §3 + case-notes].** Base is fixed to dale-ui: Pretendard body text, JetBrains Mono for code/numbers, `word-break: keep-all`, line-height ≈ 1.7, semantic tokens only (no raw hex/px sprawl). Tones are exactly 6: neutral (slate family), brand (violet family), success, warning, danger, info; colors are used as per-tone pairs (appBg, bg, bgSolid, fg, border). Spacing scale: 0, 2, 4, 8, 12, 16, 20, 24, 32, 36, 40, 48. Radii: xs 2px, sm 4px, md 8px, lg 16px, full (pill). Border widths 0.5px–2px. Professor-badge tone mapping: exam-announced = danger, important emphasis = warning, memorize instruction = brand, similar emphasis = info.
- **Marker system — RESOLVED [convention, case-notes].** One marker = exactly one meaning across the whole page. Yellow highlighter = core sentence (≤3 sentences/unit, only sentences matching the professor's own core-sentence list); pink highlighter = memorization vocabulary (≤3 per chunk, bold text + tap Popover for the meaning); blue highlighter = evidence/examples (≤3 per unit, one representative); red wavy underline = professor-emphasized phrase (only where the notes record emphasis, never guessed); red circle = the unit's representative keyword (≤1/unit); red star = exam point (≤2/unit, placed in the margin with a text label); margin bracket = long key passage (≥4 lines); margin question mark = interpretation dispute; professor-commentary block = margin note visually separated by background tone, badge, and serif type. Total highlighter coverage of English body text ≤ 15%. No marker may carry meaning by color alone.
- **Layout / modes — RESOLVED [convention].** Desktop: 200px table-of-contents rail / body column max 660px / 300px margin column; tablet 2 columns; mobile 1 column with margin notes collapsed directly under their chunk (Collapsible; notes containing exam points still show the star in the collapsed header). Display-mode toggles (e.g., alternating / English-only / Korean-only) are part of the design. Prohibitions: no hover-only essential information, no double scroll, no large hero/decorative intro (first screen is TOC + body), no handwriting fonts in body/commentary, no scroll-linked animation or parallax, no decorative colors/emoji beyond the marker system, no ungrounded markers.
- **Progress procedure — RESOLVED, WITH A SOURCE CONFLICT (see below).** Progress state is persisted and reflected in the header: self-test answer checks and checkpoint checks are summed into the top progress counter together with per-unit read checks (SKILL.md §4; case-notes 사례 2 records a section addition raising the total counter 27 → 34, verified). A shared copy is produced as a separate static build **without** saved progress, and the user is told in advance that progress does not travel with the shared copy.
- **Integrity procedure — RESOLVED [convention, SKILL.md §5].** After building, counts are reconciled against the originals: number of content chunks, self-test items, and checkpoints must match (사례 2 measured example: 600/600 chunks, 57/57 self-test items, 27 checkpoints). Rendering is eyeballed at both desktop and mobile widths (title line counts, badge overlap, marker alignment). Anything not verified is reported as a limitation, never written as verified. Items with no source basis are left empty and reported as empty; professor interpretation and own interpretation are labeled separately from the start; where analysis diverges, the most defensible answer is the main answer and the ambiguity itself is marked in the body.
- **⚠ CONFLICT — progress storage location.** SKILL.md §4 says progress state is kept in **browser storage** ("진도 상태를 브라우저 저장소에 남긴다"). school.md's fx-forward canonical standard says progress is a **server DB** (`read_progress` + `getProgress`/`setRead`). The two originals disagree; this extraction does not reconcile them. (The design's own architecture — server execution with `page_progress` in SQLite — matches the school.md standard, but that is the design's choice, not a fact from SKILL.md.)

Subtotal: 4 resolved / 0 blank, 1 conflict flagged.

## 6. Timetable/course-ID bindings and attendance-correction examples
Design §1.2 row 6. Source: `~/memory/topics/school.md` (+ one item in `~/AGENTS.md`).

- **Timetable bindings — RESOLVED [owner-supplied 2026-11-03, school.md].** 2026-2 semester, 7 courses. The per-course weekly pattern is the owner's personal timetable and is recorded locally — not filed in this repo (reduced to course count only, 2026-11-30 redaction).
- **Attendance-correction example — RESOLVED.** The 2026-10-01 owner correction recorded in school.md (progress-rate 100% is not the criterion; the '출석' mark is) is the concrete correction example; see §2 above.
- **Course-ID bindings — STILL BLANK (partial exceptions).** The four originals do not record per-course Canvas course IDs. The only course number appearing in them is the direct course URL for a Modern Poetry supplementary lecture in `~/AGENTS.md` (value recorded locally — not filed in repo). **Measured 2026-11-29 (live owner session):** 채권분석론 Canvas course ID and its LMS-side code are both recorded locally (the two ID systems differ; neither value is filed in this repo). The mypage also records the LMS-side codes for all seven 2026-2 courses (비전채플, 영어문장분석, 영어의미분석, 영어커리어디자인, 유토피아, 채권분석론, 현대영미시 — codes recorded locally, not filed in repo). These are LMS codes, **not** Canvas IDs; the other six Canvas IDs remain blank.

Subtotal: 2 resolved / 1 blank.

## 7. Specific "DeepSeek harness" source and revision
Design §1.2 row 7.

- **STILL BLANK.** None of the four originals mentions a DeepSeek harness source or revision. Per the design itself, this field requires an owner-provided locator; it cannot be filled from the workflow originals.

Subtotal: 0 resolved / 1 blank.

## 8. Concrete model IDs, speech profile, supported settings and pricing revision
Design §1.2 row 8.

- **Speech profile / supported settings — RESOLVED** via §4: diarization on, word timestamps on, transcribe style "clean", language hint optional (ko/en, default auto), chunked at 600 s with per-chunk cost read from `usage.cost`.
- **Concrete model IDs — RESOLVED (owner decision, 2026-11-29).** STT: `microsoft/mai-transcribe-2` via OpenRouter `POST /api/v1/audio/transcriptions`. This is also the measured default of the owner's own transcription client (`stt.py --model` default) — the model behind the semester's lecture transcriptions — so the decision adopts the proven route rather than a new one. Decision tier: OpenAI Terra (GPT-6.1), already measured live in B02.6; the browser-agent decision loop adopts the same tier (owner decision, 2026-11-29).
- **Decider correction (2026-11-29, 20:17 KST):** the preceding sentence is superseded for the Decider. The Decider's backend is Perplexity `perplexity/pplx-decider-v1.3` via the OpenRouter Decisions API (DECIDER_SKILL.md §0; decisions.tsv 2026-11-29 20:17 KST). Terra remains the general model/test tier only; it is not the Decider's backend.
- **Pricing revision — RESOLVED for STT (2026-11-29).** MAI-Transcribe-2 lists at $1.67 per 1,000 minutes ($0.10 per audio hour) on Artificial Analysis, read 2026-11-29; it is a launch price through 2026-12-31 and the post-launch price is unannounced — re-check before any scale-up. Accuracy evidence: AA-WER 2.04% (AA Index v2.2, non-streaming, English audio) — Korean performance rests on the owner's measured pipeline use, not on this benchmark. Accounting stays as recorded in the originals (sum of per-chunk `usage.cost`).

Subtotal: 1 resolved / 2 blank.

## 9. smartID interaction expiry and browser-idle limit
Design §1.2 row 9. Source: `~/AGENTS.md`.

- **Measured observations — recorded, but they are not settings.** One click + 15 s wait → no navigation, no error (2026-11-08); submit click → renderer death, reproduced 3× (2026-10-14). These establish that the automated smartID interaction effectively does not complete and that takeover is the working path.
- **Numeric expiry / idle limit — STILL BLANK.** No original states an interaction expiry or a browser-idle limit. The 15 s figure is an observation of non-response, not a configured timeout, and must not be promoted into one. (2026-11-29 live session addendum: no idle/timeout notice appeared across the LMS mypage → Canvas course → attendance pages, ~21:16–21:20 KST; that is an absence of observation, not a limit.)

Subtotal: 0 resolved / 2 blank.

---

## Summary

| Design §1.2 row | Resolved | Still blank |
|---|---|---|
| 1. Login origins/selectors, ID transform, success probe | 3 | 1 (literal selectors) |
| 2. Attendance sequence + marker | 2 | 1 (literal marker DOM selector) |
| 3. LearningX/CDN + Canvas routes | 4 | 1 (cookie/API route matrix) |
| 4. Downloader/audio/STT chunk·overlap·stitch | 7 | 0 — STT model ID resolved in §8 (PR #34) |
| 5. Study-page schema, dale-ui, progress/integrity | 4 | 0 — but 1 conflict (progress storage) |
| 6. Timetable/course-ID + attendance correction | 2 | 1 (per-course Canvas IDs) |
| 7. DeepSeek harness source/revision | 0 | 1 |
| 8. Model IDs, speech profile, pricing | 2 | 1 (pricing revision — post-launch price unannounced) |
| 9. smartID expiry / idle limit | 0 | 2 |
| **Total** | **24** | **8** |

**Reconciliation (2026-11-29):** this table previously totalled 21 resolved / 11 blank while the header claimed 21/9. PR #34 resolved the model-ID fields (§4's STT model ID and §8's concrete model IDs — the same field at two granularities, counted once in the totals). The table now sums to the canonical **24 resolved / 8 blank** (the §1 success probe was resolved by the live-session addendum below; ADDENDA_SUPPLEMENT §0 as corrected). Row 8's remaining blank is the pricing revision: the STT launch price is recorded in §8, but the post-launch price is unannounced, so the revision stays tracked as open.

**Live-session addendum (2026-11-29, owner session, browser-measured):** the §1 positive success probe is resolved (24/8). Partial fills that do not change the counts: §2 displayed attendance marker forms (●/✕/○ + text; 미결 = empty cell; 지각 row form unobserved), §3 course-entry route (cookie domains still blank), §6 채권분석론 Canvas ID (value recorded locally; other six still blank). Still fully blank: literal CSS/DOM selector strings, the DeepSeek harness locator (§7), numeric smartID expiry/idle (§9). **Redaction (2026-11-30, owner instruction):** personal identifiers from that session (student number, account display name, Canvas/LMS course IDs and codes, personal attendance counts) were removed from this public document; the values are held in local records only. The field inventory and resolved/blank status are unchanged.

Conflicts between sources: **1** — progress storage location (SKILL.md: browser storage vs school.md canonical standard: server DB `read_progress`).
