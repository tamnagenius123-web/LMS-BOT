---
x-lms-scope: excluded
---
# LMS-BOT OKF v0.3 — Delta memo and implementation handoff

## §0 Executive summary

**Decision:** Adopt dots v1 as the baseline; amend its open points into an implementable profile and provide a runnable Python implementation package. This is a proposal package only. No repository PR, merge, workflow run, or deployment is claimed.

**Architecture:** Markdown+YAML remains authoritative. Graph, index, coverage, impact, and receipt are derivatives. Stable IDs are opaque and immutable. Normative edges reverse-propagate; `cites` and body links are one-hop references; `supersedes` generates a separate review record and never auto-relinks.

**Implementation delivered:** `common.py`, standalone `validate.py`, `build_graph.py`, pinned dependency manifest, additive Actions workflow, seven tests, synthetic base/head fixtures, and the completed design document. The test suite was executed in this packaging environment: 7 tests passed. The fixture validator and builder were also run successfully. This is local verification, not repository CI evidence.

**Dots v1 disposition:**
- Adopted: OKF v0.3 base, source-of-truth rule, stable identity, five relation semantics, two-snapshot diff, union reverse traversal, supersedes review separation, incomplete-analysis behavior, artifact-only v1, staged migration.
- Amended: opaque manual IDs; closed relation enum for profile v1; explicit status transition graph; explicit section slug convention; move/rename distinction by stable ID and basename; one-hop body-link references; PyYAML pin; precise schemas and validator codes; Actions-only artifact contract.
- Rejected: any inference that path-derived identity is acceptable; any promotion of ordinary Markdown links to normative dependencies; any automatic supersession relinking; any generated-file writeback in v1.

**Seeded blanks:** Q1–Q7 and Q9–Q10 are decided in this memo. Q8 remains unresolved because the embedded source does not include the exact OKF commit hash. Additional implementation limits are recorded under §Blanks.

## §1 Design completion summary

- **A1:** Bundle metadata, OKF fields, LMS extensions, stable-ID rules, relation contract, status transitions, and section anchors are specified in §2.
- **A2:** `graph.json`, `coverage.json`, `impact.json`, generated `index.md`, deterministic encoding/sorting, and out-of-band receipt are specified in §2.
- **A3:** Exact stable-ID diff, move/rename rules, reverse-adjacency union, per-cause BFS, one-hop references, replacement review, SCCs, and incomplete status are specified in §2.
- **A4:** Validation codes OKF001–OKF008 and LMS001–LMS016, including severities and message shapes, are specified in §2.
- **A5:** Read-only PR impact job, main/manual full build, artifact names, pinned toolchain/actions, and no-write permissions are specified in §2 and the workflow file.
- **A6:** Four migration phases and the acceptance checklist are specified in §2.

## §2 The completed design document

The following file is the complete filing-ready design document.

### FILE: docs/design/DOC_KNOWLEDGE_GRAPH.md
```markdown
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
5. `cites` edges are emitted as one-hop reference-only impacts; they are not recursively traversed. Body links are non-normative and are not assigned stable-ID impacts by the current builder; broken body links are validator warnings.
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

The implementation units assume `decisions/rows/<slug>.tsv` as the write path, because the supplied S8 state note says the owner ratified rows as the write source while the `decisions.tsv` generated-index half is not yet in force. The code package itself does not write either ledger. The implementation PR must add its one stamped five-field row under `decisions/rows/`, following the currently policy-valid row-file shape. This assumes the transitional S8 fact remains current at landing; re-check fresh main before the PR.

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
- The supplied source material does not provide the exact OKF spec commit hash. Pinning must be completed before implementation PR approval.
```

## §3 Implementation package

**Language decision.** Python is selected because Source S6 is the repository's existing deterministic generator, uses the standard library, and is invoked by the telemetry workflow in Source S5. The OKF builder follows that precedent. Unlike S6, this implementation needs YAML 1.2 frontmatter parsing; PyYAML is not in the standard library, so `PyYAML==6.0.3` is explicitly pinned in `requirements-okf.txt` and installed in CI. No parser dependency is implicit.

**Module split.** `common.py` owns parsing, profile constants, canonical JSON, inventory, and shared validation. `validate.py` is independently executable. `build_graph.py` owns snapshots, graph/impact construction, and output writing. The split keeps parser/contract definitions single-sourced. The tests exercise observable behavior and generated bytes.

**Decision-record write path.** The implementation itself does not write the decision ledger. Its implementation PR assumes `decisions/rows/<slug>.tsv`, because Source S8 says the owner ratified rows as the write source while the generated `decisions.tsv` index is not yet in force. Re-check fresh main before landing.

Purpose: complete implementation or fixture; path `docs/design/DOC_KNOWLEDGE_GRAPH.md`; 303 lines.

### FILE: docs/design/DOC_KNOWLEDGE_GRAPH.md
```markdown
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
5. `cites` edges are emitted as one-hop reference-only impacts; they are not recursively traversed. Body links are non-normative and are not assigned stable-ID impacts by the current builder; broken body links are validator warnings.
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

The implementation units assume `decisions/rows/<slug>.tsv` as the write path, because the supplied S8 state note says the owner ratified rows as the write source while the `decisions.tsv` generated-index half is not yet in force. The code package itself does not write either ledger. The implementation PR must add its one stamped five-field row under `decisions/rows/`, following the currently policy-valid row-file shape. This assumes the transitional S8 fact remains current at landing; re-check fresh main before the PR.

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
- The supplied source material does not provide the exact OKF spec commit hash. Pinning must be completed before implementation PR approval.
```
Purpose: complete implementation or fixture; path `tools/okf/common.py`; 181 lines.

### FILE: tools/okf/common.py
```python
#!/usr/bin/env python3
"""Shared contracts and parsing for the LMS-BOT OKF profile."""
from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path, PurePosixPath
from typing import Any

import yaml

PROFILE = "1"
RELATIONS = {"depends_on", "implements", "validates", "supersedes", "cites"}
NORMATIVE = {"depends_on", "implements", "validates"}
STATUSES = {"draft", "active", "superseded", "archived"}
ID_RE = re.compile(r"^lms\.[a-z0-9][a-z0-9._-]{0,61}$")
ANCHOR_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
SKIP_DIRS = {".git", ".github", "__pycache__"}
EXCLUDED_PREFIXES = (
    "original/",
    "demo-snippets/",
    "roadmap-progress/",
    "audit/",
    "ui-research/",
    "sk03-design/",
)
INVENTORY_ONLY_PREFIXES = ("audit/", "ui-research/", "sk03-design/")

class DuplicateKeyError(ValueError):
    pass

class StrictLoader(yaml.SafeLoader):
    pass

def _mapping(loader: StrictLoader, node: yaml.MappingNode, deep: bool = False):
    out = {}
    for key_node, value_node in node.value:
        key = loader.construct_object(key_node, deep=deep)
        if not isinstance(key, (str, int, float, bool)):
            raise DuplicateKeyError("mapping keys must be scalar")
        if key in out:
            raise DuplicateKeyError(f"duplicate YAML key: {key}")
        out[key] = loader.construct_object(value_node, deep=deep)
    return out

StrictLoader.add_constructor(yaml.resolver.BaseResolver.DEFAULT_MAPPING_TAG, _mapping)

def canonical_json(value: Any) -> bytes:
    return (json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":")) + "\n").encode("utf-8")

def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()

def parse_document(path: Path, relpath: str) -> dict[str, Any]:
    raw = path.read_bytes()
    if raw.startswith(b"\xef\xbb\xbf"):
        raise ValueError("UTF-8 BOM is not permitted")
    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError as exc:
        raise ValueError(f"not UTF-8: {exc}") from exc
    lines = text.splitlines()
    if not lines or lines[0] != "---":
        return {"path": relpath, "raw": raw, "concept": False, "reason": "missing frontmatter"}
    try:
        end = lines.index("---", 1)
    except ValueError:
        raise ValueError("frontmatter closing delimiter not found")
    fm_text = "\n".join(lines[1:end])
    try:
        fm = yaml.load(fm_text, Loader=StrictLoader)
    except Exception as exc:
        raise ValueError(f"frontmatter YAML parse failed: {exc}") from exc
    if fm is None:
        fm = {}
    if not isinstance(fm, dict):
        raise ValueError("frontmatter must be a YAML mapping")
    body = "\n".join(lines[end + 1:])
    return {"path": relpath, "raw": raw, "frontmatter": fm, "body": body,
            "concept": bool(fm.get("type")), "body_sha256": sha256(body.encode("utf-8"))}

def heading_anchors(body: str) -> set[str]:
    counts: dict[str, int] = {}
    result = set()
    for line in body.splitlines():
        m = re.match(r"^#{1,6}\s+(.+?)\s*#*\s*$", line)
        if not m:
            continue
        text = re.sub(r"`([^`]*)`", r"\1", m.group(1)).lower()
        text = re.sub(r"[^\w\s-]", "", text, flags=re.UNICODE)
        slug = re.sub(r"[\s]+", "-", text).strip("-")
        n = counts.get(slug, 0)
        counts[slug] = n + 1
        result.add(slug if n == 0 else f"{slug}-{n}")
    return result

def validate_frontmatter(doc: dict[str, Any], bundle_root: Path) -> list[dict[str, str]]:
    if not doc.get("concept"):
        return []
    fm, path = doc["frontmatter"], doc["path"]
    errors = []
    def issue(code: str, message: str, severity: str = "error"):
        errors.append({"severity": severity, "code": code, "path": path, "message": message})
    if not isinstance(fm.get("type"), str) or not fm["type"].strip():
        issue("OKF001", "type must be a non-empty string")
    for key in ("title", "description"):
        if key in fm and fm[key] is not None and not isinstance(fm[key], str):
            issue("OKF002", f"{key} must be a string")
    tags = fm.get("tags", [])
    if isinstance(tags, str):
        tags = [tags]
    if tags is not None and (not isinstance(tags, list) or any(not isinstance(x, str) for x in tags)):
        issue("OKF003", "tags must be a string or list of strings")
    sources = fm.get("sources", [])
    if isinstance(sources, dict):
        sources = [sources]
    if sources is not None:
        if not isinstance(sources, list):
            issue("OKF004", "sources must be a mapping or list of mappings")
        else:
            for i, source in enumerate(sources):
                if not isinstance(source, dict) or not isinstance(source.get("resource"), str) or not source["resource"]:
                    issue("OKF005", f"sources[{i}].resource is required and must be a non-empty string")
    if fm.get("x-lms-profile") != PROFILE:
        issue("LMS001", 'x-lms-profile must equal "1"')
    ident = fm.get("x-lms-id")
    if not isinstance(ident, str) or not ID_RE.fullmatch(ident):
        issue("LMS002", "x-lms-id must match lms.<lowercase-alphanumeric>[a-z0-9._-], 5..66 chars")
    status = fm.get("x-lms-status")
    if status not in STATUSES:
        issue("LMS003", "x-lms-status must be draft|active|superseded|archived")
    relations = fm.get("x-lms-relations", [])
    if relations is None:
        relations = []
    if not isinstance(relations, list):
        issue("LMS004", "x-lms-relations must be a list")
    else:
        for i, rel in enumerate(relations):
            if not isinstance(rel, dict):
                issue("LMS005", f"x-lms-relations[{i}] must be a mapping")
                continue
            if rel.get("kind") not in RELATIONS:
                issue("LMS006", f"x-lms-relations[{i}].kind must be one of {','.join(sorted(RELATIONS))}")
            if not isinstance(rel.get("target"), str) or not ID_RE.fullmatch(rel.get("target", "")):
                issue("LMS007", f"x-lms-relations[{i}].target must be a stable LMS ID")
            for section in ("source_section", "target_section"):
                value = rel.get(section)
                if value is not None and (not isinstance(value, str) or not ANCHOR_RE.fullmatch(value)):
                    issue("LMS008", f"x-lms-relations[{i}].{section} must be a lowercase heading slug")
                elif section == "source_section" and value is not None and value not in heading_anchors(doc.get("body", "")):
                    issue("LMS015", f"x-lms-relations[{i}].source_section anchor #{value} not found")
    if "okf_version" in fm:
        issue("OKF006", "okf_version is bundle-root index metadata, not concept frontmatter")
    return errors

def inventory(root: Path) -> tuple[list[dict[str, Any]], list[str]]:
    docs, unmigrated = [], []
    root_real = root.resolve()
    for path in sorted(root.rglob("*.md")):
        if path.is_symlink() or not path.resolve().is_relative_to(root_real):
            continue
        rel = path.relative_to(root).as_posix()
        if any(part.startswith(".") for part in PurePosixPath(rel).parts) or any(rel.startswith(p) for p in EXCLUDED_PREFIXES):
            continue
        if path.name in {"index.md", "log.md"}:
            continue
        try:
            doc = parse_document(path, rel)
            if not doc.get("concept"):
                unmigrated.append(rel)
            else:
                docs.append(doc)
        except ValueError as exc:
            unmigrated.append(rel)
            docs.append({"path": rel, "parse_error": str(exc), "concept": False})
    return docs, unmigrated

def write_json(path: Path, value: Any):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(canonical_json(value))
```
Purpose: complete implementation or fixture; path `tools/okf/validate.py`; 120 lines.

### FILE: tools/okf/validate.py
```python
#!/usr/bin/env python3
"""Standalone validator for the LMS-BOT OKF v1 profile."""
from __future__ import annotations
import argparse
import re
import sys
from collections import defaultdict
from pathlib import Path
from urllib.parse import unquote, urlsplit

from common import (NORMATIVE, RELATIONS, STATUSES, inventory, parse_document,
                    validate_frontmatter, heading_anchors)

LINK_RE = re.compile(r"!?\[[^\]]*\]\(([^)\s]+)(?:\s+[^)]*)?\)")

def validate_bundle(root: Path) -> tuple[list[dict[str, str]], list[str]]:
    docs, unmigrated = inventory(root)
    errors: list[dict[str, str]] = []
    parsed = []
    ids: dict[str, str] = {}
    for doc in docs:
        if doc.get("parse_error"):
            errors.append({"severity":"error","code":"OKF007","path":doc["path"],
                           "message":f"frontmatter parse failure: {doc['parse_error']}"})
            continue
        errors.extend(validate_frontmatter(doc, root))
        fm = doc["frontmatter"]
        ident = fm.get("x-lms-id")
        if isinstance(ident, str):
            if ident in ids:
                errors.append({"severity":"error","code":"LMS009","path":doc["path"],
                               "message":f"duplicate x-lms-id {ident}; first seen at {ids[ident]}"})
            else:
                ids[ident] = doc["path"]
        parsed.append(doc)
    # Bundle root metadata is mandatory for this profile.
    index = root / "index.md"
    try:
        root_doc = parse_document(index, "index.md")
        version = root_doc.get("frontmatter", {}).get("okf_version")
        if version != "0.3":
            errors.append({"severity":"error","code":"OKF008","path":"index.md",
                           "message":f'okf_version mismatch: expected "0.3", got {version!r}'})
    except (OSError, ValueError) as exc:
        errors.append({"severity":"error","code":"OKF008","path":"index.md",
                       "message":f'bundle index missing or invalid; expected okf_version "0.3": {exc}'})
    # Stable-ID lookup and edge target validation.
    by_id = {d["frontmatter"].get("x-lms-id"): d for d in parsed
             if isinstance(d["frontmatter"].get("x-lms-id"), str)}
    supersedes = defaultdict(set)
    for doc in parsed:
        fm = doc["frontmatter"]
        source_id = fm.get("x-lms-id")
        for rel in fm.get("x-lms-relations") or []:
            if not isinstance(rel, dict):
                continue
            target = rel.get("target")
            kind = rel.get("kind")
            if target not in by_id:
                severity = "error" if kind in NORMATIVE and fm.get("x-lms-status") == "active" else "warning"
                code = "LMS010" if severity == "error" else "LMS011"
                errors.append({"severity":severity,"code":code,"path":doc["path"],
                               "message":f"unresolved {kind} target {target!r}"})
            elif isinstance(rel.get("target_section"), str):
                if rel["target_section"] not in heading_anchors(by_id[target].get("body", "")):
                    errors.append({"severity":"error","code":"LMS016","path":doc["path"],
                                   "message":f"target_section anchor #{rel['target_section']} not found in {target}"})
            if kind == "supersedes" and isinstance(target, str):
                supersedes[source_id].add(target)
                old = by_id.get(target)
                if old and old["frontmatter"].get("x-lms-status") != "superseded":
                    errors.append({"severity":"error","code":"LMS012","path":doc["path"],
                                   "message":f"supersedes target {target} must have x-lms-status: superseded"})
    # Any supersedes cycle is fatal.
    visiting, visited = set(), set()
    def visit(node):
        if node in visiting:
            return True
        if node in visited:
            return False
        visiting.add(node)
        cyc = any(visit(n) for n in sorted(supersedes.get(node, ())))
        visiting.remove(node)
        visited.add(node)
        return cyc
    for ident in sorted(supersedes):
        if visit(ident):
            errors.append({"severity":"error","code":"LMS013","path":by_id.get(ident, {}).get("path",""),
                           "message":"supersedes cycle detected"})
            break
    # Body links are navigational only; broken links warn and are never promoted.
    known_paths = {d["path"] for d in parsed}
    for doc in parsed:
        for target in LINK_RE.findall(doc.get("body","")):
            parsed_url = urlsplit(target)
            if parsed_url.scheme or target.startswith("#") or target.startswith("//"):
                continue
            raw = unquote(parsed_url.path)
            if not raw:
                continue
            resolved = (Path(doc["path"]).parent / raw).as_posix()
            if raw.startswith("/"):
                resolved = raw.lstrip("/")
            if resolved not in known_paths and not (root / resolved).exists():
                errors.append({"severity":"warning","code":"LMS014","path":doc["path"],
                               "message":f"broken body link {target!r}; body links are non-normative"})
    return errors, unmigrated

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--root", type=Path, required=True)
    args = ap.parse_args()
    errors, unmigrated = validate_bundle(args.root.resolve())
    for item in errors:
        print(f"{item['severity'].upper()} {item['code']} {item['path']}: {item['message']}")
    print(f"validated; errors={sum(x['severity']=='error' for x in errors)} warnings={sum(x['severity']=='warning' for x in errors)} unmigrated={len(unmigrated)}")
    return 1 if any(x["severity"] == "error" for x in errors) else 0

if __name__ == "__main__":
    sys.exit(main())
```
Purpose: complete implementation or fixture; path `tools/okf/build_graph.py`; 239 lines.

### FILE: tools/okf/build_graph.py
```python
#!/usr/bin/env python3
"""Deterministic LMS-BOT OKF graph builder and snapshot impact analyzer."""
from __future__ import annotations
import argparse
import hashlib
import json
import os
import re
import subprocess
import sys
from urllib.parse import unquote, urlsplit
from collections import defaultdict, deque
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from common import NORMATIVE, RELATIONS, canonical_json, inventory, sha256, write_json
from validate import validate_bundle

SCHEMA = "lms-okf-graph/1"
LINK_RE = re.compile(r"!?\[[^\]]*\]\(([^)\s]+)(?:\s+[^)]*)?\)")

def snapshot(root: Path) -> dict[str, Any]:
    docs, unmigrated = inventory(root)
    nodes, parse_errors = {}, []
    for doc in docs:
        if doc.get("parse_error"):
            parse_errors.append({"path":doc["path"],"message":doc["parse_error"]})
            continue
        fm = doc["frontmatter"]
        ident = fm.get("x-lms-id")
        if not isinstance(ident, str):
            parse_errors.append({"path":doc["path"],"message":"missing stable ID"})
            continue
        rels = []
        for rel in fm.get("x-lms-relations") or []:
            if isinstance(rel, dict) and rel.get("kind") in RELATIONS and isinstance(rel.get("target"), str):
                rels.append({k:rel[k] for k in ("kind","target","source_section","target_section") if k in rel})
        body_links = []
        for target in LINK_RE.findall(doc.get("body","")):
            if target.startswith(("http:", "https:", "mailto:", "#", "//")):
                continue
            body_links.append(target)
        nodes[ident] = {"id":ident,"path":doc["path"],"type":fm.get("type"),
            "title":fm.get("title") or Path(doc["path"]).stem,
            "description":fm.get("description") or "",
            "tags":sorted(fm.get("tags") if isinstance(fm.get("tags"),list) else ([fm.get("tags")] if isinstance(fm.get("tags"),str) else [])),
            "status":fm.get("x-lms-status"),"body_sha256":doc["body_sha256"],
            "relations":sorted(rels,key=lambda x:(x["kind"],x["target"],x.get("source_section",""),x.get("target_section",""))),
            "body_links":sorted(set(body_links))}
    path_to_id = {node["path"]: ident for ident, node in nodes.items()}
    for ident, node in nodes.items():
        resolved_links = []
        for target in node["body_links"]:
            parsed = urlsplit(target)
            if parsed.scheme or target.startswith("//"):
                continue
            raw = unquote(parsed.path)
            if not raw:
                continue
            resolved = raw.lstrip("/") if raw.startswith("/") else (Path(node["path"]).parent / raw).as_posix()
            target_id = path_to_id.get(resolved)
            if target_id:
                resolved_links.append(target_id)
        node["body_link_targets"] = sorted(set(resolved_links))
    tree_entries = []
    for p in sorted(root.rglob("*")):
        if p.is_file() and not p.is_symlink() and p.resolve().is_relative_to(root.resolve()):
            rel=p.relative_to(root).as_posix()
            if any(part.startswith(".") for part in Path(rel).parts):
                continue
            tree_entries.append({"path":rel,"sha256":sha256(p.read_bytes())})
    tree_sha = sha256(canonical_json(tree_entries))
    return {"nodes":nodes,"unmigrated":sorted(set(unmigrated)),
            "parse_errors":sorted(parse_errors,key=lambda x:x["path"]),
            "tree_sha256":tree_sha,"tree":tree_entries}

def edges(snap):
    result=set()
    for ident,node in snap["nodes"].items():
        for rel in node["relations"]:
            result.add((ident,rel["kind"],rel["target"],rel.get("source_section"),rel.get("target_section")))
    return result

def tarjan(nodes, adj):
    index=0; stack=[]; on=set(); idx={}; low={}; out=[]
    def visit(v):
        nonlocal index
        idx[v]=low[v]=index; index+=1; stack.append(v); on.add(v)
        for w in sorted(adj.get(v,())):
            if w not in idx:
                visit(w); low[v]=min(low[v],low[w])
            elif w in on: low[v]=min(low[v],idx[w])
        if low[v]==idx[v]:
            comp=[]
            while True:
                w=stack.pop(); on.remove(w); comp.append(w)
                if w==v: break
            if len(comp)>1 or v in adj.get(v,set()):
                out.append(sorted(comp))
    for v in sorted(nodes):
        if v not in idx: visit(v)
    return sorted(out)

def impact(base, head):
    b,h=base["nodes"],head["nodes"]
    be,he=edges(base),edges(head)
    ids=set(b)|set(h)
    changes=[]
    for ident in sorted(ids):
        if ident not in b: changes.append({"id":ident,"cause":"added","old_path":None,"new_path":h[ident]["path"]})
        elif ident not in h: changes.append({"id":ident,"cause":"deleted","old_path":b[ident]["path"],"new_path":None})
        else:
            old,new=b[ident],h[ident]
            if old["path"] != new["path"]:
                changes.append({"id":ident,"cause":"renamed" if Path(old["path"]).name != Path(new["path"]).name else "moved",
                    "old_path":old["path"],"new_path":new["path"]})
            if old["body_sha256"] != new["body_sha256"]:
                changes.append({"id":ident,"cause":"body_changed","old_path":old["path"],"new_path":new["path"]})
    for edge in sorted(he-be):
        changes.append({"id":edge[0],"cause":"edge_added","edge":{"source":edge[0],"kind":edge[1],"target":edge[2]}})
    for edge in sorted(be-he):
        changes.append({"id":edge[0],"cause":"edge_removed","edge":{"source":edge[0],"kind":edge[1],"target":edge[2]}})
    # Reverse adjacency from both snapshots. Normative edges propagate target -> source.
    rev=defaultdict(set); ref=defaultdict(set); supersedes=defaultdict(set)
    for snap in (base,head):
        for source,node in snap["nodes"].items():
            for rel in node["relations"]:
                target,kind=rel["target"],rel["kind"]
                if kind in NORMATIVE: rev[target].add(source)
                elif kind=="supersedes": supersedes[target].add(source)
                elif kind=="cites": ref[target].add(source)
            for body_target in node.get("body_link_targets", []):
                ref[body_target].add(source)
    changed={c["id"] for c in changes}
    records=[]
    for cause in changes:
        start=cause["id"]; queue=deque([(start,[start],0)]); best={start:0}
        while queue:
            node,path,d=queue.popleft()
            if d and node != start:
                records.append({"cause":cause,"impact_id":node,"impact_path":path,"distance":d,
                    "sections":[],"base_tree_sha256":base["tree_sha256"],"head_tree_sha256":head["tree_sha256"]})
            for nxt in sorted(rev.get(node,())):
                if nxt not in best or d+1<best[nxt]:
                    best[nxt]=d+1; queue.append((nxt,path+[nxt],d+1))
        # cites are a single hop and never recursively propagated.
        for nxt in sorted(ref.get(start,())):
            records.append({"cause":cause,"impact_id":nxt,"impact_path":[start,nxt],"distance":1,
                "sections":[],"base_tree_sha256":base["tree_sha256"],"head_tree_sha256":head["tree_sha256"],
                "reference_only":True})
    replacements=[]
    for old_id,new_ids in sorted(supersedes.items()):
        if old_id in changed or any(n in changed for n in new_ids):
            for new_id in sorted(new_ids):
                replacements.append({"old_id":old_id,"new_id":new_id,
                    "old_path":(h.get(old_id) or b.get(old_id) or {}).get("path"),
                    "new_path":(h.get(new_id) or b.get(new_id) or {}).get("path"),
                    "old_id_references":[x for x in sorted(set(b)|set(h))
                        if any(r["target"]==old_id for r in (b.get(x) or h.get(x) or {}).get("relations",[]))]})
    union_nodes=set(b)|set(h)
    adj=defaultdict(set)
    for snap in (base,head):
        for source,node in snap["nodes"].items():
            for rel in node["relations"]:
                if rel["kind"] != "supersedes" and rel["target"] in union_nodes:
                    adj[source].add(rel["target"])
    scc=tarjan(union_nodes,adj)
    incomplete=bool(base["unmigrated"] or head["unmigrated"] or base["parse_errors"] or head["parse_errors"])
    return {"schema":"lms-okf-impact/1","analysis_status":"incomplete" if incomplete else "complete",
        "base_tree_sha256":base["tree_sha256"],"head_tree_sha256":head["tree_sha256"],
        "changes":changes,"impacts":sorted(records,key=lambda r:(r["cause"]["id"],r["cause"]["cause"],r["distance"],r["impact_id"])),
        "replacement_reviews":replacements,"strongly_connected_components":scc,
        "unmigrated":{"base":base["unmigrated"],"head":head["unmigrated"],
                      "parse_errors_base":base["parse_errors"],"parse_errors_head":head["parse_errors"]},
        "note":"No supersedes auto-relinking; body links are non-normative."}

def make_index(nodes):
    lines=["# LMS-BOT design knowledge graph","","Generated from document frontmatter. Source Markdown remains authoritative.",""]
    groups=defaultdict(list)
    for node in nodes.values(): groups[node["type"]].append(node)
    for typ in sorted(groups):
        lines += [f"## {typ}",""]
        for n in sorted(groups[typ],key=lambda x:(x["title"].casefold(),x["id"])):
            lines.append(f"- [{n['title']}]({n['path']}) — {n['description']} `{n['id']}`")
        lines.append("")
    return ("\n".join(lines).rstrip()+"\n").encode("utf-8")

def build(root:Path,out:Path,base_root:Path|None=None,head_root:Path|None=None):
    errors,unmigrated=validate_bundle(root)
    fatal=[e for e in errors if e["severity"]=="error"]
    if fatal:
        raise ValueError("validation failed: "+"; ".join(e["message"] for e in fatal))
    current=snapshot(root)
    graph={"schema":SCHEMA,"okf_version":"0.3","profile_version":"1",
        "tree_sha256":current["tree_sha256"],"nodes":[current["nodes"][k] for k in sorted(current["nodes"])],
        "edges":[{"source":e[0],"kind":e[1],"target":e[2],"source_section":e[3],"target_section":e[4]}
                 for e in sorted(edges(current))]}
    from common import EXCLUDED_PREFIXES, INVENTORY_ONLY_PREFIXES
    inventory_only = sorted(x["path"] for x in current["tree"]
                            if any(x["path"].startswith(prefix) for prefix in INVENTORY_ONLY_PREFIXES))
    coverage={"schema":"lms-okf-coverage/1","total_markdown_candidates":sum(1 for x in current["tree"] if x["path"].endswith(".md")),
        "registered_concepts":len(current["nodes"]),"unmigrated_count":len(current["unmigrated"]),
        "unmigrated":current["unmigrated"],"parse_errors":current["parse_errors"],
        "inventory_only":inventory_only,"excluded_prefixes":list(EXCLUDED_PREFIXES)}
    if base_root and head_root:
        report=impact(snapshot(base_root),snapshot(head_root))
    else:
        report={"schema":"lms-okf-impact/1","analysis_status":"not_requested",
                "changes":[],"impacts":[],"replacement_reviews":[]}
    out.mkdir(parents=True,exist_ok=True)
    write_json(out/"graph.json",graph)
    (out/"index.md").write_bytes(make_index(current["nodes"]))
    write_json(out/"coverage.json",coverage)
    write_json(out/"impact.json",report)
    summary=["# Change impact summary","",f"Analysis: **{report['analysis_status']}**","",
             f"Changes: {len(report.get('changes',[]))}",f"Impacted documents: {len({x['impact_id'] for x in report.get('impacts',[])})}",
             f"Replacement reviews: {len(report.get('replacement_reviews',[]))}",""]
    (out/"impact-summary.md").write_text("\n".join(summary),encoding="utf-8",newline="\n")
    # Receipt is intentionally outside the deterministic output set.
    receipt={"started_at":datetime.now(timezone.utc).isoformat(),
        "base_commit":os.environ.get("OKF_BASE_SHA"),"head_commit":os.environ.get("OKF_HEAD_SHA"),
        "output_set":["graph.json","index.md","coverage.json","impact.json","impact-summary.md"]}
    write_json(out/"build-receipt.json",receipt)

def main():
    ap=argparse.ArgumentParser()
    ap.add_argument("--root",type=Path,required=True)
    ap.add_argument("--out",type=Path,required=True)
    ap.add_argument("--base-root",type=Path)
    ap.add_argument("--head-root",type=Path)
    a=ap.parse_args()
    if bool(a.base_root)!=bool(a.head_root): ap.error("--base-root and --head-root must be supplied together")
    try: build(a.root.resolve(),a.out.resolve(),a.base_root,a.head_root)
    except Exception as exc:
        print(f"ERROR: {exc}",file=sys.stderr); return 1
    return 0

if __name__=="__main__": sys.exit(main())
```
Purpose: complete implementation or fixture; path `tools/okf/__init__.py`; 1 lines.

### FILE: tools/okf/__init__.py
```python
"""LMS-BOT OKF tooling."""
```
Purpose: complete implementation or fixture; path `tools/okf/README.md`; 9 lines.

### FILE: tools/okf/README.md
```markdown
# OKF tooling

Install from repository root with `python -m pip install -r requirements-okf.txt`.

- Validate: `python tools/okf/validate.py --root docs/design`
- Build: `python tools/okf/build_graph.py --root docs/design --out /tmp/okf-out`
- Tests: `python -m unittest discover -s tools/okf/tests -v`

The builder performs no network access. Outputs are written only to the requested output directory.
```
Purpose: complete implementation or fixture; path `tools/okf/tests/__init__.py`; 0 lines.

### FILE: tools/okf/tests/__init__.py
```python

```
Purpose: complete implementation or fixture; path `tools/okf/tests/test_okf.py`; 81 lines.

### FILE: tools/okf/tests/test_okf.py
```python
import json
import shutil
import tempfile
import unittest
from pathlib import Path

import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from build_graph import build, impact, snapshot
from validate import validate_bundle

def put(root, path, text):
    p=root/path; p.parent.mkdir(parents=True,exist_ok=True); p.write_text(text,encoding="utf-8")

def index(root):
    put(root,"index.md",'---\nokf_version: "0.3"\n---\n# Bundle\n')

def doc(ident, body="Body", relations=None, status="active", title="Doc"):
    rels=json.dumps(relations or [])
    return f"""---
type: Design
title: {title}
description: Synthetic fixture
tags: [test]
sources: []
x-lms-profile: "1"
x-lms-id: {ident}
x-lms-status: {status}
x-lms-relations: {rels}
---
# Heading

{body}
"""

class OKFTests(unittest.TestCase):
    def setUp(self):
        self.tmp=Path(tempfile.mkdtemp())
        self.base=self.tmp/"base"; self.head=self.tmp/"head"
        self.base.mkdir(); self.head.mkdir(); index(self.base); index(self.head)
    def tearDown(self): shutil.rmtree(self.tmp)
    def test_rename_preserves_id(self):
        put(self.base,"old.md",doc("lms.design.alpha"))
        put(self.head,"new.md",doc("lms.design.alpha"))
        report=impact(snapshot(self.base),snapshot(self.head))
        self.assertTrue(any(c["cause"] in {"moved","renamed"} for c in report["changes"]))
    def test_deleted_dependency_is_impacted(self):
        put(self.base,"source.md",doc("lms.design.source"))
        put(self.base,"consumer.md",doc("lms.design.consumer",relations=[{"kind":"depends_on","target":"lms.design.source"}]))
        put(self.head,"consumer.md",doc("lms.design.consumer",relations=[{"kind":"depends_on","target":"lms.design.source"}]))
        report=impact(snapshot(self.base),snapshot(self.head))
        self.assertTrue(any(x["impact_id"]=="lms.design.consumer" for x in report["impacts"]))
    def test_edge_removal_detected(self):
        put(self.base,"a.md",doc("lms.design.a",relations=[{"kind":"validates","target":"lms.design.b"}]))
        put(self.base,"b.md",doc("lms.design.b"))
        put(self.head,"a.md",doc("lms.design.a")); put(self.head,"b.md",doc("lms.design.b"))
        report=impact(snapshot(self.base),snapshot(self.head))
        self.assertTrue(any(c["cause"]=="edge_removed" for c in report["changes"]))
    def test_duplicate_id_rejected(self):
        put(self.base,"a.md",doc("lms.design.same")); put(self.base,"b.md",doc("lms.design.same"))
        errors,_=validate_bundle(self.base)
        self.assertTrue(any(e["code"]=="LMS009" for e in errors))
    def test_supersedes_cycle_rejected(self):
        put(self.base,"a.md",doc("lms.design.a",relations=[{"kind":"supersedes","target":"lms.design.b"}],status="active"))
        put(self.base,"b.md",doc("lms.design.b",relations=[{"kind":"supersedes","target":"lms.design.a"}],status="superseded"))
        errors,_=validate_bundle(self.base)
        self.assertTrue(any(e["code"]=="LMS013" for e in errors))
    def test_unmigrated_marks_incomplete(self):
        put(self.base,"legacy.md","# no metadata\n"); put(self.head,"legacy.md","# no metadata\n")
        report=impact(snapshot(self.base),snapshot(self.head))
        self.assertEqual(report["analysis_status"],"incomplete")
    def test_identical_build_outputs(self):
        put(self.base,"a.md",doc("lms.design.a"))
        out1=self.tmp/"out1"; out2=self.tmp/"out2"
        build(self.base,out1); build(self.base,out2)
        names=["graph.json","index.md","coverage.json","impact.json","impact-summary.md"]
        self.assertEqual({n:(out1/n).read_bytes() for n in names},
                         {n:(out2/n).read_bytes() for n in names})

if __name__=="__main__": unittest.main()
```
Purpose: complete implementation or fixture; path `tools/okf/tests/fixtures/base/index.md`; 4 lines.

### FILE: tools/okf/tests/fixtures/base/index.md
```markdown
---
okf_version: "0.3"
---
# Synthetic fixture
```
Purpose: complete implementation or fixture; path `tools/okf/tests/fixtures/base/protocol.md`; 14 lines.

### FILE: tools/okf/tests/fixtures/base/protocol.md
```markdown
---
type: Design
title: Synthetic protocol
description: Fixture only
tags: [synthetic]
sources: []
x-lms-profile: "1"
x-lms-id: lms.fixture.protocol
x-lms-status: active
x-lms-relations: []
---
# Contract

Synthetic text.
```
Purpose: complete implementation or fixture; path `tools/okf/tests/fixtures/base/consumer.md`; 17 lines.

### FILE: tools/okf/tests/fixtures/base/consumer.md
```markdown
---
type: Design
title: Synthetic consumer
description: Fixture only
tags: [synthetic]
sources: []
x-lms-profile: "1"
x-lms-id: lms.fixture.consumer
x-lms-status: active
x-lms-relations:
  - kind: depends_on
    target: lms.fixture.protocol
    target_section: contract
---
# Consumer

Synthetic dependency.
```
Purpose: complete implementation or fixture; path `tools/okf/tests/fixtures/head/index.md`; 4 lines.

### FILE: tools/okf/tests/fixtures/head/index.md
```markdown
---
okf_version: "0.3"
---
# Synthetic fixture
```
Purpose: complete implementation or fixture; path `tools/okf/tests/fixtures/head/protocol.md`; 14 lines.

### FILE: tools/okf/tests/fixtures/head/protocol.md
```markdown
---
type: Design
title: Synthetic protocol
description: Fixture only
tags: [synthetic]
sources: []
x-lms-profile: "1"
x-lms-id: lms.fixture.protocol
x-lms-status: active
x-lms-relations: []
---
# Contract

Synthetic text.
```
Purpose: complete implementation or fixture; path `tools/okf/tests/fixtures/head/consumer.md`; 17 lines.

### FILE: tools/okf/tests/fixtures/head/consumer.md
```markdown
---
type: Design
title: Synthetic consumer
description: Fixture only
tags: [synthetic]
sources: []
x-lms-profile: "1"
x-lms-id: lms.fixture.consumer
x-lms-status: active
x-lms-relations:
  - kind: depends_on
    target: lms.fixture.protocol
    target_section: contract
---
# Consumer

Synthetic dependency.
```
Purpose: complete implementation or fixture; path `requirements-okf.txt`; 1 lines.

### FILE: requirements-okf.txt
```text
PyYAML==6.0.3
```
Purpose: complete implementation or fixture; path `.github/workflows/okf-graph.yml`; 102 lines.

### FILE: .github/workflows/okf-graph.yml
```yaml
name: okf-document-graph

on:
  pull_request:
    paths:
      - "docs/design/**"
      - "tools/okf/**"
      - "requirements-okf.txt"
      - ".github/workflows/okf-graph.yml"
  push:
    branches: [main]
    paths:
      - "docs/design/**"
      - "tools/okf/**"
      - "requirements-okf.txt"
      - ".github/workflows/okf-graph.yml"
  workflow_dispatch:

permissions:
  contents: read

concurrency:
  group: okf-${{ github.event.pull_request.number || github.ref }}
  cancel-in-progress: true

jobs:
  validate:
    runs-on: ubuntu-24.04
    timeout-minutes: 10
    steps:
      - uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683
        with:
          fetch-depth: 0
      - uses: actions/setup-python@a26af69be951a213d495a4c3e4e4022e16d87065
        with:
          python-version: "3.12.8"
      - run: python -m pip install --disable-pip-version-check -r requirements-okf.txt
      - name: Validate current bundle
        run: python tools/okf/validate.py --root docs/design

  pull-request-impact:
    if: github.event_name == 'pull_request'
    needs: validate
    runs-on: ubuntu-24.04
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683
        with:
          fetch-depth: 0
          ref: ${{ github.event.pull_request.head.sha }}
      - uses: actions/setup-python@a26af69be951a213d495a4c3e4e4022e16d87065
        with:
          python-version: "3.12.8"
      - run: python -m pip install --disable-pip-version-check -r requirements-okf.txt
      - name: Materialize explicit base and head snapshots
        env:
          BASE_SHA: ${{ github.event.pull_request.base.sha }}
          HEAD_SHA: ${{ github.event.pull_request.head.sha }}
        run: |
          set -euo pipefail
          mkdir -p "$RUNNER_TEMP/okf-base" "$RUNNER_TEMP/okf-head"
          git archive "$BASE_SHA" docs/design | tar -x -C "$RUNNER_TEMP/okf-base"
          git archive "$HEAD_SHA" docs/design | tar -x -C "$RUNNER_TEMP/okf-head"
          echo "OKF_BASE_SHA=$BASE_SHA" >> "$GITHUB_ENV"
          echo "OKF_HEAD_SHA=$HEAD_SHA" >> "$GITHUB_ENV"
      - name: Build impact from explicit snapshots
        run: |
          python tools/okf/build_graph.py \
            --root docs/design \
            --base-root "$RUNNER_TEMP/okf-base/docs/design" \
            --head-root "$RUNNER_TEMP/okf-head/docs/design" \
            --out "$RUNNER_TEMP/okf-output"
      - uses: actions/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02
        with:
          name: okf-pr-impact-${{ github.event.pull_request.head.sha }}
          path: ${{ runner.temp }}/okf-output/
          if-no-files-found: error
          retention-days: 14

  full-snapshot:
    if: github.event_name == 'push' || github.event_name == 'workflow_dispatch'
    needs: validate
    runs-on: ubuntu-24.04
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683
        with:
          fetch-depth: 1
      - uses: actions/setup-python@a26af69be951a213d495a4c3e4e4022e16d87065
        with:
          python-version: "3.12.8"
      - run: python -m pip install --disable-pip-version-check -r requirements-okf.txt
      - name: Build full snapshot
        env:
          OKF_HEAD_SHA: ${{ github.sha }}
        run: python tools/okf/build_graph.py --root docs/design --out "$RUNNER_TEMP/okf-output"
      - uses: actions/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02
        with:
          name: okf-full-${{ github.sha }}
          path: ${{ runner.temp }}/okf-output/
          if-no-files-found: error
          retention-days: 30
```

## §4 Acceptance mapping

| Acceptance criterion | Test / fixture | Failure signature |
|---|---|---|
| Deterministic re-run | `test_identical_build_outputs`; synthetic base fixture | Any deterministic output byte differs |
| Rename preserves ID | `test_rename_preserves_id`; same ID in `old.md` / `new.md` | No `renamed` or `moved` cause, or ID changes |
| Deleted depended-on document detected | `test_deleted_dependency_is_impacted`; base-only protocol + consumer | Deleted cause absent or consumer not in impacts |
| Edge removal detected | `test_edge_removal_detected` | No `edge_removed` cause |
| Duplicate stable ID rejected | `test_duplicate_id_rejected` | Missing `LMS009` error |
| Supersedes cycle rejected | `test_supersedes_cycle_rejected` | Missing `LMS013` error |
| Unmigrated document marks incomplete | `test_unmigrated_marks_incomplete` | Status is not `incomplete` |
| Product CI unchanged | Workflow is additive; no edits to existing workflows | Existing `ci`/`policy` files or merge-gate semantics changed |
| Generated outputs cannot retrigger | Workflow uploads from `$RUNNER_TEMP`; no repository writes | A generated artifact creates a repository push/PR event |
| No source mutation / network | Builder writes only `--out`; source code contains no network client | Source tree modified or network request attempted |

## §5 CI integration statement

The workflow is additive and does not edit, rename, replace, shadow, or require `ci.yml`, `policy.yml`, or `roadmap-telemetry.yml`. The merge gate remains `ci` + `policy` green. Permissions are `contents: read`; no PAT, PR comment, source write, auto-merge, or commit operation exists. PR snapshots are materialized from explicit base/head SHAs. Main push and manual dispatch generate full-snapshot artifacts. Outputs are written under `$RUNNER_TEMP` and uploaded as Actions artifacts. Since no generated file is committed and artifact upload does not create a repository push event, generated outputs cannot retrigger this workflow. The workflow must be introduced in the same reviewed migration sequence that adds the required bundle index and pilot frontmatter; otherwise the initial validator correctly fails on the not-yet-migrated bundle.

## §6 Migration runbook

1. **No-change inventory.** Entry: approved scope and base SHA recorded. Inventory `docs/design/` without edits. Exclude `original/` as frozen history, `demo-snippets/` as code and roadmap source, and `roadmap-progress/` as generated outputs. Report `audit/`, `ui-research/`, and `sk03-design/` as inventory-only. Exit: scope and exclusions reviewed; source tree unchanged.
2. **Pilot registration.** Entry: Phase 1 inventory accepted. Register `DESIGN.md`, `ARCHITECTURE.md`, and `BUILD_DRAFT.md` in place; no moves. Add bundle-root `index.md` with `okf_version: "0.3"` and assign opaque stable IDs. Exit: validator passes, IDs are unique, anchors resolve, second build is byte-identical, and coverage exposes remaining unmigrated files.
3. **Family expansion.** Entry: pilot accepted. Add addenda, then CI/operations contracts, in family-sized PRs. Relations must be explicitly authored and target stable IDs. Exit: each family has a reviewer; active normative targets resolve; remaining unmigrated documents are visible.
4. **Answer landing.** Every new design answer is registered as `draft` first. Each adopted decision names canonical documents it amends. Every affected document gets exactly one disposition: **amended**, **no change (reason stated)**, or **follow-up PR (owner + basis named)**. A human maintainer promotes status; supersession is explicit and never auto-relinks. Exit: no affected document is undisposed and every follow-up has an owner and evidence basis.

## §7 Risks, limits, non-goals

The implementation is deterministic but not a semantic reasoner. It cannot infer missing dependencies from prose, determine whether a design decision is substantively correct, or decide whether a document should be active. Body-link extraction is conservative and does not cover all CommonMark reference-link forms. The current validator parses YAML and validates the profile-owned fields but does not exhaustively validate every optional nested OKF trust/computation field. Stable-ID replacement cannot be inferred when authors mint a new ID; such changes appear as delete+add. The exact OKF spec commit is not present in the embedded source, so pinning remains a pre-merge blocker. The package does not implement a serving UI, embeddings, database, runtime execution, user-specific wiki, automated migration, or generated-only PR.

## §Blanks

| ID / question | Options | Default assumed by this package | What breaks if owner chooses otherwise |
|---|---|---|---|
| Q1 — Generated outputs | Actions artifacts only; generated-only PR | Actions artifacts only | Committed output policy requires a separate reviewed writer workflow, allowlist, and loop-proof trigger |
| Q2 — Stable ID | Path slug; opaque token; other | Opaque `lms.` ID minted by author/maintainer | Path-derived IDs invalidate identity on moves; namespace change requires regex, fixtures, and migration |
| Q3 — YAML parser | Restricted grammar; pinned external parser | PyYAML 6.0.3 | Removing PyYAML requires a complete grammar and replacement parser tests |
| Q4 — Section anchors | Heading slugs; explicit custom IDs; no sections | GitHub-style heading slug | Different renderer rules require anchor algorithm and fixture changes |
| Q5 — Scope | Include; inventory-only; exclude | Exclude originals/demo-snippets/roadmap-progress; inventory-only audit/ui-research/sk03-design | Inclusion changes graph size, coverage semantics, and edge targets |
| Q6 — Relation kinds | Fixed enum; profile-versioned extension | Fixed five kinds in profile v1 | New kinds require version bump plus traversal, validation, and SCC semantics |
| Q7 — Supersession authority | Human-only; agent-proposed; reciprocal backlinks | Human status transition; replacement edge checked against old status; no backlink required | Backlinks add reciprocal consistency validation; delegated status requires an authority/audit model |
| Q8 — Exact OKF spec commit | Pin verified commit hash; pin release/tag | **No hash assumed; blank remains** | Reproducible spec pinning cannot be claimed until owner supplies/approves exact commit |
| Q9 — PR impact surface | Artifact only; PR comment | Artifact only | Comment requires write-capable token and violates least-privilege design |
| Q10 — Decision record | `decisions.tsv`; `decisions/rows/`; other | `decisions/rows/` per S8 transitional state | If owner reverts to TSV-only, implementation PR evidence must use that path; code is unaffected |
| Q11 — Nested OKF validation depth | Exhaustive OKF schema validation; structural parsing + profile validation | Structural YAML parse + profile-owned validation; nested standard fields preserved | Exhaustive validation adds scope/tests; current validator may accept malformed optional nested standard fields |
| Q12 — Inventory-only reporting | Paths only; counts + paths | Coverage lists inventory-only paths | Full metadata inventory requires a separate non-graph parser/report |

**Pre-merge blockers:** obtain and record the exact OKF spec commit; decide whether Q11's deeper standard-field validation is required in the first implementation PR; re-check Source S8's decision-write state on fresh main; land pilot metadata/index with the workflow so the first run has a conformant bundle.
