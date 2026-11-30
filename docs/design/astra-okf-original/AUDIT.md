---
x-lms-scope: excluded
---
# AUDIT — Astra Pro OKF commission (design completion + implementation package)

- **Audited answer:** ChatGPT session "OKF Specification Design" (https://chatgpt.com/c/6b0c6c04-8a6c-83ee-b71c-251d966ea3d3), harvested as byte-exact downloads.
  - Memo: `harvest/LMS_BOT_OKF_DELTA_MEMO.md` — 101,877B, sha256 `256442fda6cc77bd40a12ae04bfd36d65276af279f1c4f795d1785fe120842a0` ✓ matches the value recorded at harvest.
  - Package: `harvest/LMS_BOT_OKF_Implementation_Package.zip` — 23,968B, sha256 `862a5cde51977fba03873f1beb6893b74ba65c36d55501afeb18b0e230ee3b85` ✓ matches.
- **Commission:** `CONTEXT_MAP.md` + `METAPROMPT_FINAL.md` + `SOURCES/` (dots v1 verbatim, OKF v0.3 spec as fetched 2026-11-30).
- **Audit basis:** fresh LMS-BOT main `4627b4d245ded358a87c0f6335d0ef245a3935d9` (2026-11-29T18:42:17Z) read back through the GitHub API; OKF upstream repo read back the same way. Scratch extraction and probe scripts: `scratch/` next to this file.
- **Note on sources:** the byte-exact downloads govern. Where the parent session's page transcription of the answer differed from the downloads (notably the CI workflow's base-snapshot mechanism), the downloads were used and the transcription was discarded.

## Verdict summary

| # | Section | Verdict |
|---|---|---|
| 1 | Execution evidence (tests, validator, builder, determinism) | **SOUND** |
| 2 | Memo ↔ ZIP consistency | **SOUND** |
| 3 | Part A — design completion vs A1–A6 | **CORRECT-IN-PART** |
| 4 | Part B — implementation vs B1–B5 and the A3 algorithm | **CORRECT-IN-PART** |
| 5 | OKF v0.3 spec conformance | **SOUND** (deliberate profile divergences, disclosed) |
| 6 | Boundary sweep (commission §4, items 1–8) | **SOUND** |
| 7 | Premise freshness (Q10/S8, Q5 scope, Q8 pin) | **CORRECT-IN-PART** |
| 8 | Identifier scan | **SOUND** |

**Counts: SOUND 5 · CORRECT-IN-PART 3 · UNSOUND 0 · UNVERIFIABLE 0** (of 8 sections).

Headline: the package is real, runnable, and faithful to dots v1 and to the commission. The claimed 7/7 test pass reproduces locally. No boundary is violated; Q8 was correctly returned as a blank rather than fabricated — and this audit verified a pin candidate whose SPEC.md is byte-identical to the text Astra designed against. The defects found are one CI robustness issue, one design-level blind spot (metadata-only changes), one design-doc sentence that misdescribes the code, and freshness drift in two premises (decisions mechanism, bundle scope).

---

## 1. Execution evidence — SOUND

Environment: Python 3.12.3, venv with the package's own pin (`pip install -r requirements-okf.txt` → PyYAML 6.0.3). Package extracted from the harvested ZIP (16 files).

**Delivered test suite** (the exact command from `tools/okf/README.md`, run from the package root):

```
$ python -m unittest discover -s tools/okf/tests -v
test_deleted_dependency_is_impacted ... ok
test_duplicate_id_rejected ... ok
test_edge_removal_detected ... ok
test_identical_build_outputs ... ok
test_rename_preserves_id ... ok
test_supersedes_cycle_rejected ... ok
test_unmigrated_marks_incomplete ... ok
Ran 7 tests in 0.031s — OK
```

The claimed **7/7 PASS is verified**, not just asserted.

**Validator on the shipped fixtures** (both roots): `validated; errors=0 warnings=0 unmigrated=0`, exit 0 — the memo §0 claim "the fixture validator and builder were also run successfully" is true.

**Builder determinism:** two consecutive builds of the same fixture root produced byte-identical `graph.json`, `index.md`, `coverage.json`, `impact.json`, `impact-summary.md` (verified with `cmp` on all five). `build-receipt.json` is written alongside but is outside the compared set, exactly as design §4.5 requires.

**Identical-tree impact:** base→head over the (identical) fixture trees yields `changes: []`, `impacts: []`, `analysis_status: "complete"` with equal tree hashes — correct behavior for a no-change comparison.

**Additional probes run by this audit** (scripts in `scratch/probe.py`, `scratch/probe2.py`):

| Probe | Result |
|---|---|
| 3-node supersedes cycle (A→B→C→A) | Rejected: `LMS013` error, exit 1 ✓ |
| Normative cycle (`depends_on` A↔B) | Validates clean (exit 0); appears in impact `strongly_connected_components: [["lms.t.a","lms.t.b"]]` ✓ — reported, not rejected, exactly per dots v1 |
| Unresolved normative target, source `active` | `LMS010` **error**, exit 1 ✓ |
| Unresolved normative target, source `draft` | `LMS011` **warning**, exit 0 ✓ — matches dots v1's "unresolved target on an *active* normative edge is a validation error" |
| Duplicate YAML key in frontmatter | Rejected: `OKF007` parse failure via the strict loader ✓ (spec §4: consumers MAY reject duplicate keys) |
| Status-only change (draft→active, same body) | **No change recorded** — see defect D2 |
| Title-only change | **No change recorded** — see defect D2 |
| Body-link-only reference, target body changed | Linker receives a `reference_only` impact record — see defect D3 |

## 2. Memo ↔ ZIP consistency — SOUND

Every `### FILE:` block in the memo was extracted programmatically and diffed against the ZIP contents: **all 16 files byte-identical** (the design document appears twice in the memo, §2 and §3; both copies identical to the ZIP file). The only variance is `tools/okf/tests/__init__.py` (empty file vs a single newline inside a fenced block — content-free). Stated line counts in the memo match the files exactly (design doc 303, common.py 181, validate.py 120, build_graph.py 239, test_okf.py 81, workflow 102). There is one canonical text of the answer; nothing exists in two divergent versions.

## 3. Part A — design completion — CORRECT-IN-PART

All six required contents are present in the filed design document (`docs/design/DOC_KNOWLEDGE_GRAPH.md`):

- **A1** — §3 field tables for bundle index, standard OKF fields (incl. the nested-field contract table), and LMS extensions; stable-ID format/minting/immutability; status transition graph with authority per transition; closed five-kind relation enum with a profile-version extension rule. ✓
- **A2** — §4 field-by-field contracts for `graph.json`, `coverage.json`, generated `index.md`, `impact.json`; `build-receipt.json` named and explicitly excluded from the byte-identical set; determinism rules stated as checkable requirements (sorted keys, LF, no timestamps/env/host paths in deterministic outputs). ✓
- **A3** — §5 ten-step algorithm: stable-ID diff with the commissioned cause list, rename-vs-delete+add rule (same ID + basename test, no similarity guessing), union reverse adjacency, per-cause BFS with per-cause visited set, `supersedes` → replacement-review records with no auto-relinking, `cites`/body links 1-hop, SCC bundling, supersedes cycle as validation error, incomplete-never-"no impact". ✓
- **A4** — §6 catalogue: OKF001–OKF008 and LMS001–LMS016, each with severity, exact condition, and exact message shape. **All 24 codes are implemented in the code** (verified by reading `common.py`/`validate.py` and by the probes). ✓
- **A5** — §7 CI architecture + the workflow file (see §4/§6 below). ✓
- **A6** — §8 runbook with entry/exit criteria per phase and §9 acceptance checklist; memo §4 maps every criterion to a test and a failure signature. ✓

Why not SOUND: two design-level blemishes.

- The **status transition graph is governance prose only**. §3.3 states who may move a document between states, and §0 lists "explicit status transition graph" as an amendment — but no artifact in the package can detect or report a transition: the validator is single-snapshot, and the impact diff has no status/metadata cause (defect D2). Within the commissioned A3 cause list this is faithful; as a governance system it means the one act the profile most cares about (a human promoting `draft → active`, or an improper `archived → active`) leaves no trace in the impact report.
- **§5 step 5 misdescribes the implementation** for body links (defect D3).

## 4. Part B — implementation — CORRECT-IN-PART

All five required files delivered at the commission's expected paths, complete and runnable, none exceeding the ~400-line convention (largest: design doc 303 lines; code max 239):

- **B1 builder** `tools/okf/build_graph.py` — one command; inventories, parses, validates (refuses on validation errors), emits all five deterministic outputs + receipt. Implements the §5 algorithm as specified: ID-keyed diff (rename = same ID + changed basename; moved = same basename), edge-tuple diff including section anchors, union reverse adjacency over `depends_on`/`implements`/`validates` only, per-cause BFS emitting shortest path + distance, `supersedes` excluded from propagation and emitted as replacement reviews naming old-ID references, `cites` + body links as non-propagated one-hop records, SCC over the union non-supersedes graph, `analysis_status: incomplete` whenever either snapshot has unmigrated/parse-error documents.
- **B2 validator** `tools/okf/validate.py` — standalone, runs before the build in CI; all 24 catalogue codes implemented, including the active/inactive severity split for unresolved targets (LMS010/LMS011) and reciprocal supersedes consistency (LMS012: target must be `superseded`).
- **B3 workflow** `.github/workflows/okf-graph.yml` — see §6.
- **B4 tests + fixtures** — the suite proves all seven commissioned behaviors (rename, deletion, edge removal, duplicate ID, supersedes cycle, unmigrated→incomplete, byte-identical rerun). Caveat: defect D4 (shipped fixture dirs unused and mutually identical; the tests build their fixture trees inline).
- **B5 design document** — filed-ready at dots' recommended path.
- **Language decision** — explicit, as the commission demanded: Python per the S6 generator precedent; PyYAML is **not** silently assumed — `PyYAML==6.0.3` is pinned in `requirements-okf.txt` and installed in CI. The justification (Python's standard library has no YAML parser; the repo's deterministic-generator precedent is Python) is sound. One imprecision: the memo calls this "YAML 1.2 frontmatter parsing" — PyYAML is a YAML 1.1 parser (defect D6).

Load-bearing semantics spot-check summary (all verified by execution, §1): rename/move distinction ✓ · reverse propagation over normative kinds only ✓ · supersedes excluded from propagation + cycle rejection ✓ · duplicate ID rejection ✓ · unmigrated → incomplete, never "no impact" ✓ · per-cause BFS with shortest paths ✓ · one-hop references never propagated ✓ · deleted depended-on document impacts its former dependents ✓ (union graph includes base-only edges).

## 5. OKF v0.3 spec conformance — SOUND (with disclosed divergences)

Checked against `SOURCES/okf-spec-v0.3.md` (which §7 shows is byte-identical to upstream `SPEC.md` at the current head commit):

- `type` is the only always-required concept key in OKF (§4 of the spec: "A concept that has only `type` is fully conformant") — the profile's schema and the code's concept detection (`concept = bool(fm.type)`) match exactly. Title/description optional in both. ✓
- Unknown keys: spec mandates consumers MUST NOT reject unknown keys and reserves the `x-` prefix for producers — the validator accepts unknown keys, and the profile's `x-lms-*` naming follows the spec's own convention. ✓
- `index.md`/`log.md` are reserved at all levels and must not be treated as concepts — the inventory skips both at any depth. ✓
- Broken links: spec says consumers MUST accept them — the validator emits a warning (LMS014), never an error, and the builder never promotes them. ✓
- Duplicate keys: producers MUST NOT write them; consumers MAY reject — the strict loader rejects. ✓
- Timestamps: spec requires accepting quoted strings and YAML-native timestamps — the validator preserves nested standard fields rather than rejecting native date values (Q11 scope). ✓

Two deliberate, disclosed profile divergences — both are dots v1 decisions, not silent deviations:

1. **Identity layer.** OKF's own Concept ID is the file path (§2 of the spec). The profile adds an opaque `x-lms-id` as the graph's identity because path identity cannot survive moves/renames — the core requirement of dots v1. It does not redefine any OKF field; it is an extension key, which the spec expressly permits. An OKF-native consumer still sees a conformant bundle.
2. **Bundle-root `okf_version` upgraded from SHOULD to required.** The spec says producers SHOULD put a bundle-root `index.md` with `okf_version`; the profile makes it a validation error (OKF008) when missing/wrong. A profile may be stricter for its own governance; the design doc states the rule openly (§3.1).

## 6. Boundary sweep — SOUND

All eight hard boundaries in commission §4 hold:

1. **Merge gate untouched.** The workflow is additive, `permissions: contents: read`, pinned action SHAs, and the design doc (§7) states it must not become a required check. It does not edit, rename, replace, or shadow `ci.yml` / `policy.yml` / `roadmap-telemetry.yml`. ✓
2. **No self-retriggering.** Triggers are path-scoped to source inputs (`docs/design/**`, `tools/okf/**`, `requirements-okf.txt`, the workflow itself); outputs are written only under `$RUNNER_TEMP` and uploaded as artifacts; nothing is committed, so no generated path can fire the workflow. ✓
3. **No auto-editing.** Builder writes only to `--out`; validator writes only stdout/stderr + exit code (verified by reading both, and by the test runs leaving the tree unchanged). ✓
4. **No secrets, no network.** No credential material anywhere (see §8); the code contains no network calls at all (grep for urlopen/requests/socket/http.client: none; `resource` fields are never dereferenced). ✓
5. **Graph confers no authority.** Stated in the design doc's header and §11; status changes are human-only and automation "MUST NOT change it". ✓
6. **Repo conventions.** Files ≤303 lines; decision write path stated explicitly (design §10 + memo §3: `decisions/rows/<slug>.tsv`, with a re-check instruction). ✓ (Freshness of that premise: §7.)
7. **Public-repo hygiene.** Fixtures are synthetic (`lms.fixture.*`, "Synthetic fixture"); no real document bodies. ✓
8. **Spec pinning honesty.** Q8 returned as an unresolved blank — **no hash was invented**. ✓ (Candidate evidence now exists: §7.)

Workflow snapshot mechanics (correcting the record): the PR job materializes **explicit** snapshots — `git archive` of `github.event.pull_request.base.sha` and `head.sha` into `$RUNNER_TEMP` — as dots v1 and A5 require. It does **not** use `HEAD~1` or any relative revision. One robustness gap remains in that mechanism (defect D1).

## 7. Premise freshness — CORRECT-IN-PART

- **Q10 / S8 (decisions mechanism) — the memo's premise is stale, in the safe direction.** The memo and design §10 assume "rows as write source ratified, generated-index half not yet in force" and instruct a re-check. **This audit discharges that re-check:** on fresh main (`4627b4d2`) the mechanism has fully landed — `decisions/rows/` holds 62 row files, and `scripts/decisions-index.py`, `.github/workflows/decisions-index.yml`, and `ci/policy/test_decisions_index.py` all exist. Consequence for landing: both OKF PRs record their decision as a new `decisions/rows/` file and must **not** append to `decisions.tsv` (now the generated index). The design doc §10 text should be refreshed at filing time to state the landed mechanism, not the transitional one.
- **Q5 (bundle scope) — decided against a corpus that has since grown.** At packaging (main `efe40a58`) `docs/design` held 90 files; on fresh main it holds 116 entries / 58 Markdown files. The pilot targets `DESIGN.md`, `ARCHITECTURE.md`, `BUILD_DRAFT.md` are all still present, and no `docs/design/index.md` exists yet (pilot not landed — consistent with the memo). But three directories are **unclassified** by the profile's scope table: `astra-round4-original/` (2 md), `astra-sk03-original/` (1 md), and `ui/` (1 md). Under the delivered code they are concept candidates; with no OKF frontmatter they join the unmigrated set (40 candidate files, all unmigrated pre-pilot), so every impact analysis reports `incomplete` until they are classified. That behavior is honest, but the landing needs a scope-classification decision (defect D8). `original/` (4 md) is correctly the excluded singular name, matching the code.
- **Q8 (spec pin) — candidate verified.** Upstream `open-knowledge-format/open-knowledge-format` main HEAD is `527e81aff55992be21507e97004286789126f88c` (2026-11-18, "Update SPEC.md"), and `SPEC.md` at that commit is **byte-identical** to the commission's embedded copy (sha256 `a1fcc51be23fce5c1e4e198f0a71af6046a5286503959caa4009311f74fac3f1`, 53,835B, both sides). So pinning that commit pins exactly the text this design was built against — no equivalence is being invented; it was measured. Recording the pin is a one-line design-doc addition; **approving the pin remains an owner decision** (dots, as design author, is the natural reviewer).

## 8. Identifier scan — SOUND

Pattern scan (student number, user name, Canvas course IDs, account emails, key/token shapes) over the memo and the entire package: **zero hits**. The only matches for "token" are the English words "opaque token" (Q2) and "write-capable token" (Q9) in the §Blanks table. Fixtures use synthetic IDs only.

---

## Defects, ordered by severity

- **D1 — Medium · CI robustness (workflow).** The PR-impact job checks out `head.sha` with `fetch-depth: 0` and then runs `git archive "$BASE_SHA"`. Full history of the head ref does not guarantee the *current* base tip's objects are present (base may have advanced past the branch point with commits outside the head's ancestry), in which case `git archive` fails and the job errors. The failure is loud, not silent, and affects only the advisory artifact — but it will recur in a fast-moving repo. Fix in the implementation PR: explicitly `git fetch origin "$BASE_SHA" "$HEAD_SHA"` (or fetch the base ref) before archiving.
- **D2 — Medium · Design blind spot (metadata-only changes invisible).** A change confined to frontmatter metadata — `x-lms-status` (e.g. `draft → active`, or an improper `archived → active`), `title`, `description`, `tags`, `type` — produces `changes: []` with `analysis_status: "complete"` (probes A/A2/E), even though `tree_sha256` changes and `graph.json` differs. The code is faithful to the commissioned A3 cause list, so this is a design limitation, not an implementation bug — but the impact report is the review surface for exactly these governance acts. Recommend a profile amendment (a `metadata_changed` cause carrying field-level old/new for status at minimum) before or immediately after landing; it is a small, additive change to `snapshot()`/`impact()`.
- **D3 — Low–Medium · Design doc misdescribes the code (body links).** Design §5 step 5 says body links "are not assigned stable-ID impacts by the current builder". The builder **does** assign them `reference_only` impact records (probe B) — which is what commission A3 requires ("`cites` and plain body links as 1-hop reference only") and what memo §0 states. The code is right; the filed sentence is wrong. Correct the sentence in the filing PR.
- **D4 — Low · Shipped fixtures are dead weight.** `tools/okf/tests/fixtures/base/` and `head/` are identical trees and are never referenced by `test_okf.py` (the tests construct their trees inline via `put()`/`doc()` helpers). The memo's "fixture validator and builder were run" claim is true (this audit reproduced it), but the shipped fixture dirs prove no base/head difference and will mislead a reader. In the implementation PR: wire one shipped-fixture comparison into a test, or delete the dirs.
- **D5 — Low · Output-contract drift.** (a) Impact `sections` is always `[]` and `edge_added`/`edge_removed` change records drop the section anchors that the edge diff itself compares — A3's record spec includes sections, so population is partial. (b) Graph nodes carry a `body_link_targets` field that design §4.1 does not list. Both are small; reconcile doc and code in the landing PRs.
- **D6 — Low · "YAML 1.2" imprecision.** PyYAML implements YAML 1.1, not the spec's "YAML 1.2 mapping with the core schema". Practical consequence for a curated corpus is narrow (unquoted `yes`/`no`/`on`/`off` scalars in string fields parse as booleans and are rejected, e.g. `title: yes` → OKF002; quoting avoids it), and the pinning decision itself is sound. Add one line to design §11 limits at filing so the approximation is on record.
- **D7 — Low · Observation (workflow validate job).** The `validate` job checks out the default PR merge commit while the impact job validates the head tree — the two jobs validate slightly different trees when base has moved. Harmless (both are advisory), but aligning the validate job to `head.sha` would make the pair consistent.
- **D8 — Medium-Low · Freshness (scope classification).** `astra-round4-original/`, `astra-sk03-original/`, and `ui/` are unclassified by the Q5 scope decision (see §7). Without a classification they sit in the unmigrated residual indefinitely and every impact stays `incomplete`. Recommendation for the owner/dots: treat `astra-*-original/` like `original/` (frozen originals — excluded), and classify `ui/` explicitly (it holds Studio-B UI work; inventory-only is the consistent choice alongside `ui-research/`).

## Landing plan

Sequencing constraint (from memo §5, confirmed by the code): the workflow's validate step fails while `docs/design/index.md` is missing (OKF008), so the bundle index and pilot frontmatter must land **before or with** the workflow — hence the answer's recommended split, which this audit endorses.

### PR (a) — Specification / migration PR

Contents:
- File `docs/design/DOC_KNOWLEDGE_GRAPH.md` from the package, with three filing-time edits: (i) correct the §5 step-5 body-link sentence (D3); (ii) add the Q8 pin line naming commit `527e81aff55992be21507e97004286789126f88c` — included for owner approval in review (blocker 1); (iii) refresh §10 to the landed decisions mechanism (rows/ write path + generated index) and add the D6 line to §11.
- Add `docs/design/index.md` (`okf_version: "0.3"`, `x-lms-profile: "1"`) — the bundle root (blocker 4, first half).
- Pilot registration in place, no moves: mint stable IDs and add profile frontmatter to `DESIGN.md`, `ARCHITECTURE.md`, `BUILD_DRAFT.md`, and register `DOC_KNOWLEDGE_GRAPH.md` itself as `draft`; relations only where explicit design evidence supports them (runbook Phase 2).
- One decision row under `decisions/rows/`; do not touch `decisions.tsv`.
- Scope-classification for D8 can ride this PR if the owner/dots decide quickly; otherwise it is a named follow-up and coverage simply reports the residual honestly.

Blockers discharged by (a): #4 (pilot metadata/index — with (b) completing the pair), #3 (already discharged by this audit's re-check; (a) records the landed mechanism), #1 if the owner approves the pin line in review.

### PR (b) — Implementation / CI PR

Contents:
- `tools/okf/**`, `requirements-okf.txt`, `.github/workflows/okf-graph.yml` from the package, with the D1 fix (explicit fetch of both SHAs before `git archive`) and the D4 fixture disposition (wire in or remove).
- One decision row under `decisions/rows/`; do not touch `decisions.tsv`.
- Lands after (a) merges, so the first workflow run sees a conformant bundle (index present, pilot registered); the remaining unmigrated corpus reports as coverage, not as a validator failure.
- D2 (`metadata_changed` cause) is recommended as a fast follow-up unit rather than a blocker for (b), unless the owner wants it in the first implementation.

Blockers discharged by (b): #4 completed (workflow live against a conformant bundle).

### Remaining owner decisions (not discharged by either PR)

- **Q8 pin approval** — the candidate commit is verified (§7); approving the pin is the owner's call (evidence is complete; nothing technical is missing).
- **Q11 validation depth** — ship v1 with structural parsing + profile-owned validation (the memo's default; exhaustive nested OKF checks as a later hardening item), or require exhaustive nested-field validation in the first implementation PR. PR (b) can land under the default without rework; choosing "exhaustive first" delays (b) by that build.
- **D8 scope classification** — `astra-*-original/` and `ui/` treatment (recommendation in D8).
- **D2 amendment timing** — fold `metadata_changed` into PR (b) or land as an immediate follow-up.

No PRs were opened by this audit lane.
