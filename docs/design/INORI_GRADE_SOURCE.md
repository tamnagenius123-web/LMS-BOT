---
type: Source
title: "INORI skill-grade source — filed from hallaon-ocg (2026-11-29)"
description: "The canonical INORI skill-grade ladder (S, A, B, C, D, F) and meanings transcribed from hallaon-ocg code, filed as source evidence after the round-2 memo left the taxonomy blank."
tags: [inori, source]
x-lms-profile: "1"
x-lms-id: lms.design.inori-grade-source
x-lms-status: draft
---
# INORI skill-grade source — filed from hallaon-ocg (2026-11-29)

The round-2 design memo (PR #64) left the INORI grade taxonomy blank (`____`) because its
canonical source was not connected. On 2026-11-29 the owner directed the search to the
**hallaon-ocg** repository, where the taxonomy is recorded in code. This document files that
source into LMS-BOT as evidence. Nothing here is invented: every definition below is quoted
or transcribed from the named files, with the source's own provenance labels preserved.

## Provenance

- Repository: `tamnagenius123-web/hallaon-ocg`, default branch
  `codex/ocg-notion-snapshot-20261005` (the 2026-10-05 Notion snapshot line).
- Files:
  - `.claude/plugins/kimi-implementer/kimi_impl/skill_grade_map.py` — grade/kind/requires
    map of the INORI skills + composition rules. Its header states the grades are
    *transcribed from the council seats* in `output/reports/codebase-context-brain-council0/`,
    with the GLM-5.2-max seat taken as canonical and other seats' divergences recorded,
    not merged.
  - `.claude/plugins/kimi-implementer/kimi_impl/core_skill_grade.py` — a core skill's grade
    *computed from measurements* (four receptors), with the ladder and meanings below.
- The ladder and the S/A/C/F meanings trace to chair rulings preserved verbatim in that
  repo (`output/reports/tab-intent-recovery0/CHAIR_RULING_COREskill_COUNCIL_C15_VERBATIM.md`
  line 28; the 2026-07-27 ruling "r4 등급은 S~F로 고정").

## Grade ladder

`GRADE_ORDER = ("S", "A", "B", "C", "D", "F")` — fixed S..F by the chair's 2026-07-27 ruling.

`GRADE_MEANING` (verbatim from `core_skill_grade.py`):

| Grade | Meaning | Status |
|---|---|---|
| S | a multi-dimensional prism showing several scenes | chair-defined |
| A | a puzzle showing one scene | chair-defined |
| B | bound but not closed, or closed but sceneless | **seat interpolation (provisional)** |
| C | a fragment you can recognise the object from | chair-defined |
| D | more than one piece, not yet recognisable | **seat interpolation (provisional)** |
| F | one puzzle piece | chair-defined |

The chair ratified the *existence* of the B and D rungs by fixing the ladder at S..F; their
*definitions* remain seat interpolations until the chair defines them. Any LMS-BOT surface
that displays a B or D grade must keep that provisional status visible.

**S is a conjunction**: binding-and-closure AND at least two scenes. A scene count alone
cannot reach S.

## Kinds and core-skill categories

- `KINDS = ("core", "active", "passive", "hook")`.
- A core skill is graded like an ordinary skill but additionally encompasses five
  categories: `mcp_or_cli` (disjunctive — MCP *or* CLI), `harness`, `plugins`, `hook`,
  `tool_and_deterministic_tool`. Core-skill status is tracked separately from the grade.

## Composition rules (skill_grade_map.py, GLM seat unless noted)

- **R1**: A grade-S skill must compose at least one deliberation piece (council), one
  search/selection piece (ga_elite or experiment), and one evaluation piece (benchmark).
- **R2**: Core pieces (ocg_usage, benchmark, lab) have no requires — foundations, not
  promotable by composition.
- **R3**: Higher grade requires lower: S requires ≥1 A piece; A requires ≥1 B piece or ≥2
  core pieces; B requires only primitives. C and D carry no composition requirement; F is
  atomic — an F row must have `requires == []`.
- **R4**: Any active piece must transitively depend on benchmark; unverifiable actives are
  capped at C (a ceiling: declared above C = violation; at or below C = structural
  shortfall, closable only by composing benchmark).
- **R5**: Hooks attach to active pieces for instrumentation and never promote a grade;
  they can only demote (a missing hook on an S skill → effective A).
- **R6**: Self-referential skills require a frozen-interface declaration before
  composition; absence caps the skill at B.
- **R7** (added 2026-07-26 under the chair's C15 core-skill ruling, not from the GLM seat):
  a declared grade may not outrank the grade computed from measured evidence (for a core
  skill, `core_skill_grade.compute_grade()` over category evidence, binding, closure, and
  oracles), enforced fail-closed by a contract test.

## What this filing does and does not do

- It closes the "INORI canonical grade definitions missing" blank that blocked IG01–IG04,
  FM05, and TR03: names, order, meanings, kinds, categories, and composition rules now have
  a filed source with a provenance chain.
- It does **not** define LMS-BOT's own grade-assessment procedure: how a generated skill's
  evidence is measured, who/what computes the grade, and how the three axes (lifecycle /
  grade assessment / execution grant) stay separate remain design work for the IG units,
  under the round-2 constraint that a grade can narrow but never create a grant, and that
  until a skill is assessed it displays "Ungraded — INORI definition pending" only where
  the definition was actually missing — from this filing on, the definition exists and the
  pending label applies to the *assessment*, not the taxonomy.
- The B/D provisional status is inherited, not resolved, by this filing.
