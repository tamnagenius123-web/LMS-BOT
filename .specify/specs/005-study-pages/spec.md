# F5 — Study Pages (스터디 페이지)

- **Directory:** `.specify/specs/005-study-pages/`
- **Status:** specification only. Nothing in this directory claims implementation or live verification.
- **Primary sources:** `docs/spec/SPEC_DRAFT_v2.md` §1 item 5, §4 F5, §3, §5; `docs/design/DESIGN.md` §3.1 (`study-page-builder`), §4, §7.4, §8; `docs/design/ORIGINALS_FIELDS.md` §5.
- **Labels:** Said = explicit owner statement/decision; Implied = necessary consequence of supplied context; Inferred = estimate, with basis and overturn condition.

## Requirements

| ID | Requirement | Source | Label | Observable result | Negative case |
|---|---|---|---|---|---|
| F5-R1 | Collected, transcribed, and mapped content is refined into study pages for review. | SPEC §1.5; §4 F5 | Said | A `StudyPageDraft` built from a selected course/week evidence pack, with a source map. | A page whose claims cannot be traced to pack members → fail. |
| F5-R2 | Page structure follows the study-page-builder conventions: the body is a repetition of units, each in the order header → intro cue → body stream → summary → read check; every unit carries a stable identifier and a source locator (paragraph ID, lecture number, slide page) in the body. | SPEC §4 F5 (format authority is the skill); ORIGINALS_FIELDS §5 | Said | A generated page whose units all follow the order and carry IDs + locators. | A unit without a source locator → fail. |
| F5-R3 | Rendering follows the dale-ui rules: Pretendard body text, JetBrains Mono for code/numbers, `word-break: keep-all`, line-height ≈ 1.7, semantic tokens only, exactly 6 tones used as per-tone pairs, the fixed spacing/radius scales, and the layout rules (TOC rail / body ≤ 660px / margin column on desktop; margin notes collapsed under their chunk on mobile; no hover-only essential information, no decorative hero). | ORIGINALS_FIELDS §5 (SKILL.md §3 + case notes) | Said | A rendered page passing a token/layout check against these values at desktop and mobile widths. | Raw hex/px sprawl or a marker carrying meaning by color alone → fail. |
| F5-R4 | The marker system holds: one marker = exactly one meaning across the whole page; yellow highlighter = core sentence (≤3/unit, only from the professor's own core-sentence list); pink = memorization vocabulary (≤3/chunk); blue = evidence/examples (≤3/unit); red wavy underline = professor-emphasized phrase (only where notes record emphasis); red circle = the unit's representative keyword (≤1/unit); red star = exam point (≤2/unit, in the margin with a text label); total highlighter coverage ≤ 15% of English body text. | ORIGINALS_FIELDS §5 (case notes) | Said | A page whose markers all satisfy the type and count rules. | A guessed emphasis marker, or any count exceeded → fail. |
| F5-R5 | If a professor core-sentence/emphasis list is absent, its markers are absent. Markers are never invented. | BUILD_DRAFT U49; ORIGINALS_FIELDS §5 (no ungrounded markers) | Implied | A page generated from a pack without an emphasis list contains no emphasis-derived markers. | An emphasis marker with no source list behind it → fail. |
| F5-R6 | Professor quotations stay verbatim, and professor interpretation is labeled separately from generated interpretation from the start; where analysis diverges, the most defensible answer is the main answer and the ambiguity itself is marked in the body. | ORIGINALS_FIELDS §5; BUILD_DRAFT U49 | Said | Quote spans match their transcript spans exactly; interpretation blocks carry their labels. | A paraphrased "quotation" or an unlabeled generated interpretation → fail. |
| F5-R7 | Integrity is verified after building: counts of content chunks, self-test items, and checkpoints are reconciled against the originals; rendering is eyeballed at desktop and mobile widths; anything not verified is reported as a limitation, never written as verified; items with no source basis are left empty and reported as empty. | ORIGINALS_FIELDS §5 (SKILL.md §5) | Said | A draft whose integrity results record expected vs actual counts and the rendering check outcome. | A draft claiming counts that were not reconciled → fail. |
| F5-R8 | Publication flow: the agent produces a draft, the user confirms that exact revision, and only then is it published. Confirmation of one draft does not authorize publishing a later edit. | SPEC §3 (inference table); DESIGN §8; BUILD_DRAFT U51 | Inferred — basis: the manual workflow always passed through user confirmation before posting. Overturned if the owner asks for automatic publication; then the gate is removed. | A publish action bound to the confirmed draft's hash/revision; a stale confirmation cannot publish a newer edit. | — |
| F5-R9 | Reading progress is persisted and reflected: per-unit read checks plus self-test and checkpoint checks are summed into the page header's progress counter. **Source conflict (kept visible):** the skill original says progress is kept in browser storage; the school.md canonical standard says a server DB (`read_progress`). The design resolves the demo to server-side SQLite (DESIGN §4.1 `page_progress`; BUILD_DRAFT U51) — that is the design's resolution, not a fact from the skill. | ORIGINALS_FIELDS §5 (conflict flagged there) | Said (persistence + counter); storage location = design resolution of a recorded conflict | After marking one item read and reloading, the header counter and the item state agree, served from the server store. | Progress that exists only in one browser and vanishes on reload from the server → fail (under the design resolution). |
| F5-R10 | A shared copy is produced as a separate static build without saved progress, and the user is told in advance that progress does not travel with the shared copy. | ORIGINALS_FIELDS §5 | Said | The shared export contains no progress records and carries that notice. | A shared export silently carrying (or silently dropping) progress → fail. |
| F5-R11 | The knowledge-graph view's nodes open the actual source or study unit; model-proposed concept links are visibly marked as inferred. | DESIGN §4, §8; SPEC §2 (graph view is an implied demo value, not a requirement headline) | Implied | A graph node click resolves to a real artifact revision or study unit; inferred edges are labeled. | A node that opens nothing, or an inferred link presented as observed → fail. |
| F5-R12 | Paid page-generation calls (outline, unit writers, final assembly) are admitted under the shared per-user daily cap and metered as defined in F3-R15; every dispatch passes the audited action gate of F1-R13. Neither is redefined here. | SPEC §5 ("전사·요약 비용 계측과 상한", "감사 로그"); DESIGN §7.4, §2.4; BUILD_DRAFT §4 U49 ("calls still traverse the single paid broker") | Said / Inferred exactly as labelled in F3-R15; Implied as in F1-R13 | Generation calls traverse the single paid broker; usage is recorded per call. | A generation call dispatched outside the broker, or past the cap → fail. |

## Acceptance criteria (checkable)

1. One draft is generated from a real (fixture) evidence pack: unit order, stable IDs, and source locators all present; professor quotes match their spans verbatim. (F5-R1, F5-R2, F5-R6)
2. Marker audit on the draft: every marker satisfies its type/count rule; a pack without an emphasis list yields a draft with no emphasis markers. (F5-R4, F5-R5)
3. Integrity results on the draft record expected vs actual counts for chunks, self-test items, and checkpoints, plus the desktop/mobile rendering check. (F5-R7)
4. Publish flow: a stale confirmation cannot publish an edited draft; after a valid confirmation and publish, marking one item read and reloading shows the header counter and item state in agreement from the server store; another user cannot read or change that progress. (F5-R8, F5-R9)
5. The static shared export contains no progress and states that progress does not travel. (F5-R10)

## Scope

- **In:** page generation from evidence packs, the page format/marker/integrity regime, the confirm-and-publish flow, progress persistence, the graph view over published artifacts.
- **Out:** producing the underlying evidence (F2–F4), assignment drafts (a separate plugin in DESIGN §3.1, `assignment-draft` — it shares the draft-only rule of SPEC §5 but is not one of F1–F5), any submission of coursework (none exists).

## Source gaps (visible blanks)

| Gap | Value | Blocks |
|---|---|---|
| The study-page-builder SKILL.md original itself | `________` in this repository tree — referenced via ORIGINALS_FIELDS §5's extraction; the original file is not in the tree | Nothing for fixture-based acceptance (SPECKIT_PLAN §5); the extraction is the working source until the original is seeded per SPECKIT_PLAN §1 |
| Progress storage location | **Conflict, not blank:** skill = browser storage vs school.md standard = server DB. Demo follows the design's server-SQLite resolution; the conflict stays recorded here and in ORIGINALS_FIELDS §5 | A future claim that the skill itself prescribes server storage → not supported by the sources |

## Free zones

- Display-mode toggles beyond the recorded set, cue phrasing generated per unit (within the verbatim-quote rules), and graph-view layout — reversible, within the dale-ui and marker regimes.
