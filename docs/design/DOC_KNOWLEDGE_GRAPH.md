---
type: Specification
title: "LMS-BOT Document Knowledge Graph — OKF v0.3 Profile"
description: "OKF v0.3 profile for the stable-ID document knowledge graph over the docs/design bundle."
tags: [okf, document-graph]
x-lms-profile: "1"
x-lms-id: lms.design.knowledge-graph
x-lms-status: draft
---

# LMS-BOT Document Knowledge Graph — OKF v0.3 Profile

- **Status:** Proposed implementation specification
- **Profile:** `x-lms-profile: "1"`
- **Bundle root:** `docs/design/`
- **Format authority:** Open Knowledge Format v0.3
- **Source of truth:** Git Markdown and YAML frontmatter
- **Generated derivatives:** `graph.json`, generated `index.md`, `coverage.json`, impact reports
- **Authority rule:** No generated derivative approves, supersedes, or speaks for a source document.

## 1. Purpose and design decisions

This profile turns the design-document corpus into a stable-ID document graph. The graph supports deterministic inventory, typed document relations, and base/head change-impact analysis. It is not the LMS learner's Neural Wiki, evidence vault, runtime memory, or an authorization system.

Dots v1 is adopted for: Markdown+YAML as source; OKF v0.3; the `x-lms-` profile namespace; the five proposed relation kinds; stable identity across moves; two-snapshot impact analysis; reverse propagation; separate supersession review; artifact-only CI; and staged migration.

Amendments to v1:

1. Stable IDs are opaque, human-minted identifiers, not path-derived slugs. Path-derived IDs break on rename.
2. The profile enum is closed at five kinds for profile version 1. Unknown kinds fail validation rather than silently acquiring semantics.
3. Status transitions and supersession consistency are explicit below.
4. Section anchors are explicit GitHub-style heading slugs, checked against both snapshots when available.
5. A rename is detected as an ID-preserving path change; same basename means move, changed basename means rename. A delete+add with different IDs is not guessed to be a rename.
6. Body links are reported as navigational references only. They are never promoted into normative edges.
7. PyYAML is an explicit pinned dependency. No hand-written partial YAML parser is used.
8. Generated outputs remain Actions artifacts in v1; no generated-only PR is created.

## 2. Bundle scope and structure

`docs/design/` is the bundle root. Its source `index.md` MUST carry `okf_version: "0.3"` in frontmatter. `index.md` and `log.md` at any depth are reserved OKF files, not concepts.

| Scope | Treatment | Reason |
|---|---|---|
| Top-level design Markdown and selected addenda/contracts | Concept candidates | Canonical design knowledge |
| `original/` | Excluded | Frozen historical originals; retained as history, not current graph sources |
| `demo-snippets/` | Excluded | Code, tests, package metadata, roadmap board; not design concepts for this bundle |
| `roadmap-progress/` | Excluded | Generated outputs |
| `audit/` | Inventory-only, not graph nodes | Audit evidence is selective support, not canonical design corpus |
| `ui-research/` | Inventory-only, not graph nodes | Research captures remain outside normative design graph pending curation |
| `sk03-design/` | Inventory-only, not graph nodes | Separate design package pending explicit inclusion decision |
| Dot-prefixed paths and symlink targets outside root | Excluded | OKF bundle boundary and filesystem safety |

The current implementation excludes the six listed prefixes from concept parsing. The inventory/coverage report lists the exclusion policy. Inventory-only family contents are not silently interpreted as concepts. Inclusion requires a profile revision or an explicit scope amendment.

## 3. Frontmatter schema

OKF permits unknown extension keys and does not register `type` values. This profile preserves that rule. The validator checks fields used by this profile and the standard fields needed by the document corpus; it does not attempt to enforce every optional OKF computation-family sub-schema.

### 3.1 Bundle-root `index.md`

| Field | YAML type | Req. | Default | Validation | Example |
|---|---|---:|---|---|---|
| `okf_version` | string | Yes | none | Exact string `"0.3"` | `okf_version: "0.3"` |
| `title` | string | No | none | Human-readable bundle title | `title: LMS-BOT design` |
| `description` | string | No | none | One-sentence scope | `description: Canonical LMS-BOT design documents.` |
| `license` | string | No | none | SPDX expression or bundle path per OKF | `license: MIT` |
| `x-lms-profile` | string | No | none | If present, `"1"` | `x-lms-profile: "1"` |

### 3.2 Standard OKF concept fields

| Field | YAML type | Req. | Default | Validation | Example |
|---|---|---:|---|---|---|
| `type` | string | Yes for concept | none | Non-empty; unknown values accepted | `type: Design` |
| `title` | string | No | filename stem | String | `title: Gateway architecture` |
| `description` | string | No | empty | String, preferably one sentence | `description: Defines gateway boundaries.` |
| `resource` | string | No | none | URI/path; never dereferenced by builder | `resource: /references/gateway.yaml` |
| `tags` | string or list[string] | No | empty | Scalar means one tag; no comma splitting | `tags: [gateway, runtime]` |
| `sources` | mapping or list[mapping] | No | empty | Each entry requires non-empty `resource`; optional `id`, `title`, `author`, `usage_count`, `last_modified` | `sources: [{resource: https://example.invalid/spec}]` |
| `generated` | mapping | No | absent | OKF shape `{by, at}`; not required by LMS profile | `generated: {by: human:editor, at: "2026-11-30T00:00:00Z"}` |
| `verified` | mapping or list[mapping] | No | absent | OKF events `{by, at}`; validator preserves unknown nested fields | `verified: {by: human:reviewer, at: "2026-11-30T00:00:00Z"}` |
| `status` | string | No | OKF `stable` | OKF lifecycle value; distinct from `x-lms-status` | `status: stable` |
| `superseded_by` | string | No | absent | OKF path/URI; distinct from profile relation | `superseded_by: /new-design.md` |
| `stale_after` | string/date | No | absent | RFC 3339 date or date-time per OKF | `stale_after: "2027-01-01T00:00:00Z"` |
| `usage_window` | mapping | No | absent | OKF `{from,to}` timestamps | `usage_window: {from: "2026-11-01", to: "2026-11-30"}` |
| `runtime` | string | Conditional | none | Required by OKF only for `Attested Computation` | `runtime: python` |
| `parameters` | list[mapping] | No | empty | OKF `{name,type,required?}` entries | `parameters: [{name: date, type: date}]` |
| `computation` | string | No | absent | Path/URI per OKF | `computation: /references/run.py` |
| `executor` | mapping | No | absent | OKF executor contract; resource/receipt | `executor: {resource: /run.md, receipt: [run_id]}` |
| `attester` | mapping | No | absent | OKF attester contract; resource | `attester: {resource: /verify.py}` |

The standard fields above remain subject to the full OKF v0.3 specification. The LMS validator does not reject unknown OKF fields or unknown `type` values. It does not implement an attested-computation runtime.

**Nested standard-field contracts (OKF v0.3).** These are part of the profile's authoring contract even where v1 validation currently performs structural rather than exhaustive semantic checks.

| Path | YAML type | Required within parent | Default / rule | Example |
|---|---|---:|---|---|
| `sources[].resource` | string | Yes | URL, bundle path, or scope descriptor | `resource: /policy.md` |
| `sources[].id` | string | No | Stable footnote join key | `id: policy-v1` |
| `sources[].title` | string | No | Display label | `title: Policy` |
| `sources[].author` | string | No | OKF actor convention | `author: team:platform` |
| `sources[].usage_count` | integer/number | No | Non-negative use count | `usage_count: 12` |
| `sources[].last_modified` | RFC3339 string/date | No | Source modification time | `last_modified: "2026-11-20"` |
| `usage_window.from` | RFC3339 string/date | Pair | Start of measurement window | `from: "2026-11-01"` |
| `usage_window.to` | RFC3339 string/date | Pair | End of measurement window | `to: "2026-11-30"` |
| `generated.by` | string | Yes within generated | Actor | `by: human:editor` |
| `generated.at` | RFC3339 string/date | No | Meaningful content-change time | `at: "2026-11-30T00:00:00Z"` |
| `verified[].by` | string | Yes per event | Actor | `by: process:ci` |
| `verified[].at` | RFC3339 string/date | Yes per event | Verification time | `at: "2026-11-30T00:00:00Z"` |
| `parameters[].name` | string | Yes per entry | Runtime parameter name | `name: start_date` |
| `parameters[].type` | string | Yes per entry | Runtime-specific type | `type: date` |
| `parameters[].required` | boolean | No | `false` | `required: true` |
| `executor.resource` | string | No | Path/URI to execution instructions | `resource: /run.md` |
| `executor.receipt` | list[string] | No | Receipt field names | `receipt: [run_id]` |
| `attester.resource` | string | No | Path/URI to deterministic attester | `resource: /attest.py` |

All timestamps use the RFC 3339 date or date-time profile specified by OKF v0.3. PyYAML parses YAML; v1 validates the profile-owned fields and relation structure. Exhaustive nested OKF type/range checks are a separately identified hardening item and must not reject unknown extension keys.

### 3.3 LMS profile extensions

| Field | YAML type | Req. | Default | Validation | Example |
|---|---|---:|---|---|---|
| `x-lms-profile` | string | Yes | none | Exact `"1"` | `x-lms-profile: "1"` |
| `x-lms-id` | string | Yes | none | Regex `lms\.[a-z0-9][a-z0-9._-]{1,62}`; 5–66 chars; globally unique in bundle | `x-lms-id: lms.design.gateway` |
| `x-lms-status` | string | Yes | none | `draft`, `active`, `superseded`, `archived` | `x-lms-status: active` |
| `x-lms-relations` | list[mapping] | No | `[]` | Each item has `kind`, `target`; optional section slugs | `x-lms-relations: [{kind: depends_on, target: lms.design.protocol}]` |

**Stable-ID policy.** IDs are opaque within the `lms.` namespace, minted by the author/maintainer when a concept is first registered. A suggested convention is `lms.<family>.<short-name>`, but the suffix is not derived or recomputed from a path. The ID is immutable across directory moves, filename changes, title changes, and content edits. A genuinely new concept receives a new ID. Reusing a deleted ID is prohibited. Duplicate IDs are fatal.

**Status authority and transitions.**

- `draft → active`: human maintainer after review and acceptance.
- `draft → archived`: human maintainer when abandoned.
- `active → superseded`: human maintainer only, with a corresponding incoming `supersedes` edge from the replacement.
- `active → archived`: human maintainer only, with rationale in the PR.
- `superseded → archived`: human maintainer only, after retention/review.
- `superseded → active` and `archived → active` are not ordinary transitions. They require an explicit correction PR and owner decision.
- Automation may validate and report status, but MUST NOT change it.

For every `A --supersedes--> B` edge, A is the replacement and B is the old document. B MUST have `x-lms-status: superseded`. The reverse backlink is not required because it would duplicate the same assertion and create a second maintenance point. A supersedes cycle is fatal. No target references are automatically rewritten.

**Relation item contract.**

| Key | Type | Required | Rule |
|---|---|---:|---|
| `kind` | string | Yes | Exactly one of `depends_on`, `implements`, `validates`, `supersedes`, `cites` |
| `target` | string | Yes | Stable `x-lms-id`, not a path |
| `source_section` | string | No | Heading slug in the source document |
| `target_section` | string | No | Heading slug in the target document |

The relation enum is closed in profile v1. New kinds require a profile-version increment and a specified traversal/validation semantic. `depends_on`, `implements`, and `validates` are normative reverse-propagation edges. `supersedes` is a separate replacement-review edge. `cites` is one-hop reference only.

**Section anchors.** Use lowercase GitHub-style heading slugs: lowercase heading text, punctuation removed, whitespace converted to hyphens, duplicate headings suffixed `-1`, `-2`, etc. The builder does not guess anchors from prose. `source_section` and `target_section` must match a heading in the corresponding source/head snapshot. A heading rename that invalidates an anchor is a validation error; update the relation in the same reviewed change.

## 4. Deterministic output contracts

All deterministic outputs are UTF-8, LF line endings, JSON with sorted object keys, no insignificant spaces, no timestamps, no environment variables, and no host-specific paths. Arrays are sorted by stable key. Integers are decimal JSON integers; no floating-point values are emitted. Hashes are lowercase hexadecimal SHA-256.

### 4.1 `graph.json`

Top-level fields: `schema` (`lms-okf-graph/1`), `okf_version`, `profile_version`, `tree_sha256`, `nodes`, `edges`.

Node fields: `id`, `path`, `type`, `title`, `description`, `tags`, `status`, `body_sha256`, `relations`, `body_links`.

Edge fields: `source`, `kind`, `target`, `source_section`, `target_section`.

Nodes sort by `id`; edges sort by `(source,kind,target,source_section,target_section)`; tags sort lexically; relations sort by `(kind,target,source_section,target_section)`.

### 4.2 `coverage.json`

Fields: `schema` (`lms-okf-coverage/1`), `total_markdown_candidates`, `registered_concepts`, `unmigrated_count`, `unmigrated`, `parse_errors`, `excluded_prefixes`, `inventory_only`. Paths and errors sort lexically. Unmigrated means a Markdown candidate has no usable OKF concept frontmatter or cannot be parsed; it does not mean irrelevant.

### 4.3 Generated `index.md`

The generated derivative contains a title, a source-of-truth notice, then one section per `type` sorted lexically. Each entry is sorted by `(title.casefold(), id)` and includes title, relative source path, description, and stable ID. It is written to the output directory, not over `docs/design/index.md`.

### 4.4 `impact.json`

Fields: `schema` (`lms-okf-impact/1`), `analysis_status`, `base_tree_sha256`, `head_tree_sha256`, `changes`, `impacts`, `replacement_reviews`, `strongly_connected_components`, `unmigrated`, `note`.

Each impact record contains `cause`, `impact_id`, `impact_path`, `distance`, `sections`, `base_tree_sha256`, and `head_tree_sha256`. `sections` is an empty array when no section-level path can be established. A record may additionally carry `reference_only: true`. Causes include stable-ID-keyed `added`, `deleted`, `moved`, `renamed`, `body_changed`, `edge_added`, and `edge_removed`.

### 4.5 Build receipt

`build-receipt.json` carries `started_at`, `base_commit`, `head_commit`, and the deterministic output filenames. It is explicitly **outside** the byte-identical output set. The receipt is operational metadata and is not included in `graph.json`, `coverage.json`, `impact.json`, or generated `index.md`.

## 5. Snapshot and impact algorithm

Inputs are two exact roots, base and head. CI materializes them from explicit Git SHAs. A snapshot consists of a sorted tree listing (path and SHA-256 of each file) and parsed document contents. The tree digest is SHA-256 over canonical JSON of the sorted listing.

1. Parse all in-scope Markdown files in each snapshot. Build `ID → {path, frontmatter, body hash, relations, headings}`. A parse failure or in-scope non-concept document is retained in `unmigrated`; it is never interpreted as no impact.
2. Diff by stable ID:
   - Only in head: `added`.
   - Only in base: `deleted`.
   - In both with changed path and same basename: `moved`.
   - In both with changed path and changed basename: `renamed`.
   - In both with changed body SHA: `body_changed`.
   - Edge-set difference: `edge_added` and `edge_removed`, comparing complete tuples including relation kind, target, and section anchors.
   - A path that disappears and a different ID appears is `deleted + added`; no content-similarity heuristic guesses a rename.
3. Build reverse adjacency separately for base and head. For each normative edge `source → target`, add `target → source` to the reverse graph. Union the reverse adjacency sets.
4. For each change cause, BFS from the cause ID over the union graph. The cause itself has distance 0 and is not repeated as an impacted document. Every newly visited dependent is emitted with its shortest path and distance. The visited set is per cause, so two independent causes can each explain the same impacted document.
5. `cites` edges are emitted as one-hop reference-only impacts; they are not recursively traversed. Body links are non-normative: when a body link resolves to a registered concept, the builder emits a one-hop `reference_only` impact record for the linking document; body links are never promoted to normative edges and are never recursively traversed, and broken body links are validator warnings.
6. `supersedes` edges are not part of normative reverse propagation. If either endpoint changes, emit a replacement-review record naming old ID, new ID, paths, and documents that still reference the old ID. Never auto-relink.
7. Compute strongly connected components on the union of typed non-supersedes relation graphs. Components of size greater than one, or self-loops, are bundled in `strongly_connected_components`. A cycle in `supersedes` is a validation error and prevents a successful build.
8. If either snapshot contains unmigrated or unparseable in-scope Markdown, set `analysis_status: incomplete`, list the paths and errors, and retain all computable impacts. Never report “no impact” as a complete conclusion.
9. If a target is missing, preserve the edge change and validation finding. Do not infer the target's identity from its path or body text.
10. For a deleted cause, traverse the union graph, so dependents present only in base remain visible. For an edge removal, the removed edge is itself a cause; traversal over the union still reaches former dependents.

## 6. Validation rules and message contracts

Messages are deterministic: `SEVERITY CODE path: message`.

| Code | Severity | Exact condition / message |
|---|---|---|
| OKF001 | Error | Concept `type` absent, non-string, or empty: `type must be a non-empty string` |
| OKF002 | Error | `title` or `description` non-string: `<field> must be a string` |
| OKF003 | Error | `tags` not string/list of strings: `tags must be a string or list of strings` |
| OKF004 | Error | `sources` not mapping/list: `sources must be a mapping or list of mappings` |
| OKF005 | Error | Source entry lacks resource: `sources[i].resource is required and must be a non-empty string` |
| OKF006 | Error | `okf_version` occurs in concept frontmatter: `okf_version is bundle-root index metadata, not concept frontmatter` |
| OKF007 | Error | Frontmatter cannot parse: `frontmatter parse failure: <parser detail>` |
| OKF008 | Error | Root index missing/invalid/version differs: `okf_version mismatch: expected "0.3", got <value>` |
| LMS001 | Error | Profile missing/wrong: `x-lms-profile must equal "1"` |
| LMS002 | Error | ID invalid: `x-lms-id must match lms.<lowercase-alphanumeric>[a-z0-9._-], 5..66 chars` |
| LMS003 | Error | Status outside enum: `x-lms-status must be draft\|active\|superseded\|archived` |
| LMS004 | Error | Relations not list: `x-lms-relations must be a list` |
| LMS005 | Error | Relation not mapping: `x-lms-relations[i] must be a mapping` |
| LMS006 | Error | Kind outside enum: `x-lms-relations[i].kind must be one of cites,depends_on,implements,supersedes,validates` |
| LMS007 | Error | Invalid target ID: `x-lms-relations[i].target must be a stable LMS ID` |
| LMS008 | Error | Invalid section slug: `x-lms-relations[i].<section> must be a lowercase heading slug` |
| LMS009 | Error | Duplicate ID: `duplicate x-lms-id <id>; first seen at <path>` |
| LMS010 | Error | Unresolved target on active normative edge: `unresolved <kind> target '<id>'` |
| LMS011 | Warning | Unresolved target on non-normative or inactive edge: same message shape |
| LMS012 | Error | Supersedes target not marked superseded: `supersedes target <id> must have x-lms-status: superseded` |
| LMS013 | Error | Supersedes cycle: `supersedes cycle detected` |
| LMS014 | Warning | Broken Markdown link: `broken body link '<target>'; body links are non-normative` |
| LMS015 | Error | Source anchor missing: `x-lms-relations[i].source_section anchor #<slug> not found` |
| LMS016 | Error | Target anchor missing: `target_section anchor #<slug> not found in <id>` |

Unknown OKF keys and unknown OKF `type` values are accepted. Unknown LMS relation kinds are rejected because the profile enum is closed. Body links are never promoted to relations. The validator performs no network access.

## 7. CI architecture

Workflow: `.github/workflows/okf-graph.yml`. It is additive and is not a required merge check.

- PR: read-only checkout; materialize explicit base/head `docs/design` trees using `git archive`; run validation; produce `okf-pr-impact-<head-sha>` Actions artifact.
- Push to main and manual dispatch: validate and produce `okf-full-<sha>` artifact containing `graph.json`, generated `index.md`, `coverage.json`, `impact.json` (not requested for full snapshot), summary, and receipt.
- Permissions: `contents: read` only. No PAT, PR comment, source write, auto-merge, or commit.
- Toolchain: Ubuntu 24.04 runner; Python 3.12.8; PyYAML 6.0.3; Actions pinned to full commit SHAs in workflow.
- Trigger paths include source documents and implementation inputs only. The workflow writes only to `$RUNNER_TEMP` and uploads Actions artifacts. Artifact creation does not produce a repository push event; no generated paths are committed, so a generated output cannot trigger this workflow.
- Existing `ci.yml`, `policy.yml`, and `roadmap-telemetry.yml` are not edited. Merge gate remains `ci` + `policy` green. This workflow must not be added to branch protection as a required check.

## 8. Migration runbook

### Phase 1 — no-change inventory

Entry: approved scope and current main SHA recorded. Run a read-only tree inventory. Exclude `original/` as frozen history; exclude `demo-snippets/` and `roadmap-progress/` as code/generated material. Record `audit/`, `ui-research/`, and `sk03-design/` as inventory-only. Do not edit or move files.

Exit: inventory report and exclusion rationale reviewed; source tree unchanged.

### Phase 2 — pilot registration

Register in place, with no moves: `DESIGN.md`, `ARCHITECTURE.md`, `BUILD_DRAFT.md`. Add bundle-root `index.md` with `okf_version: "0.3"`. Mint three stable IDs; populate required profile fields; add only relations supported by explicit design evidence. Run validator and builder.

Exit: no duplicate IDs, no supersedes cycles, valid anchors, deterministic second run, pilot coverage visible. No path moves.

### Phase 3 — expand by family

Register addenda first, then CI/operations contracts. Add one family per reviewable PR. Every relation must name a target stable ID and a semantic kind. Do not infer `depends_on` from ordinary prose links. Unmigrated files remain visible in coverage and force incomplete impact status.

Exit: each family has an owner/reviewer, all registered IDs are unique, all normative targets resolve, and coverage has an explicit residual list.

### Phase 4 — answer landing and impact disposition

For each newly completed design answer:
1. Register the answer as `draft` before adoption.
2. Run base/head impact analysis.
3. For every adopted decision, name the canonical documents it amends.
4. For each affected document, record exactly one disposition: **amended**, **no change** (reason stated), or **follow-up PR** (owner and basis named).
5. A human maintainer promotes the answer to `active` only after review. If it replaces an older concept, mark the old document `superseded` and add the explicit `supersedes` relation. Never auto-relink.
6. Prefer updating the answer and canonical documents in the same reviewed PR when the decision is ready.

Exit: no affected document is left without exactly one disposition; follow-up work has an owner and evidence basis.

## 9. Acceptance checklist

- [ ] Identical inputs produce byte-identical deterministic outputs.
- [ ] Move/rename preserves stable ID and is detected.
- [ ] Deletion of a depended-on document is detected; former dependents are reported.
- [ ] Edge addition and edge removal are detected.
- [ ] Duplicate stable IDs are rejected.
- [ ] Supersedes cycles are rejected.
- [ ] Unmigrated/unparseable documents mark impact analysis incomplete.
- [ ] Product CI and merge gate remain unchanged.
- [ ] Generated artifacts cannot retrigger the workflow.
- [ ] Builder has no network access and never writes source documents.
- [ ] Supersession never auto-relinks old references.

## 10. Repository decision-recording assumption

Decisions are recorded as one stamped five-field row file per decision under `decisions/rows/` — the write source of truth (owner-ratified C-1 hybrid, 2026-11-30). `decisions.tsv` is the CI-generated read-only index of those row files, produced by `scripts/decisions-index.py` (workflow `.github/workflows/decisions-index.yml`) and must never be edited by hand; the policy checker enforces that recorded history only grows and that row files keep the stamped five-field shape. The OKF code package itself writes neither ledger. Each OKF landing PR adds its own row file under `decisions/rows/`. (Verified on main at this filing: the row directory, the generator, the workflow, and the policy test `ci/policy/test_decisions_index.py` are all present.)

## 11. Limits and non-goals

- No semantic inference from document prose; relation authoring is human-curated.
- No network link dereferencing.
- No automatic document edits, ID minting, status transitions, supersession relinking, or PR comments.
- No runtime serving, search UI, embeddings, graph database, or learner memory integration.
- No attempt to parse every optional OKF family deeply; PyYAML parses YAML, while this profile validates the subset it owns.
- Body-link parsing is deliberately conservative and does not cover every CommonMark reference-link form.
- A stable-ID change is represented as delete+add unless the same ID survives. The tool does not guess identity from similar titles or bodies.
- SCCs are diagnostic; normative cycles are reported but not automatically rejected. Supersedes cycles are rejected.
- Section slug behavior is a profile convention; if the repository changes heading-rendering rules, update the profile and tests.
- The OKF spec pin is a CANDIDATE, pending owner approval — not a decided pin. Candidate: upstream `open-knowledge-format/open-knowledge-format` commit `527e81aff55992be21507e97004286789126f88c` (2026-11-18). Measured evidence (OKF audit, 2026-11-30): `SPEC.md` at that commit is byte-identical to the copy this profile was designed against (sha256 `a1fcc51be23fce5c1e4e198f0a71af6046a5286503959caa4009311f74fac3f1`, 53,835 bytes). Pinning that commit pins exactly the designed-against text; the pin takes effect only when the owner approves it.
