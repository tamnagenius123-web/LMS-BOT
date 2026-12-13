# OKF tooling

Install from repository root with `python -m pip install -r requirements-okf.txt`.

- Validate: `python tools/okf/validate.py --root docs/design`
- Build: `python tools/okf/build_graph.py --root docs/design --out /tmp/okf-out`
- Tests: `python -m unittest discover -s tools/okf/tests -v`

The builder performs no network access. Outputs are written only to the requested output directory.

## Impact causes

The impact analysis compares two snapshots by stable ID. It reports the
causes `added`, `deleted`, `moved`, `renamed`, `body_changed`,
`metadata_changed`, `edge_added` and `edge_removed`.

`metadata_changed` (audit D2) covers frontmatter changes that leave the
body untouched. Examples are `x-lms-status` going from draft to active,
a new `type` or `description`, or an unknown extension key. Every
frontmatter key counts as semantic except `x-lms-id` and
`x-lms-relations`, which are compared on their own
(`NONSEMANTIC_METADATA`). The change record lists each changed field
with its old and new value. Dependants are found through the same
normative traversal as for any other cause, so a metadata-only change
never reads as "no impact".

## Coverage classification

Audit D8 classifies paths under `docs/design/` explicitly. The frozen
Astra originals (`astra-round4-original/`, `astra-sk03-original/`) are
excluded from graph coverage alongside `original/`, and `ui/` is
listed as inventory-only next to `audit/`, `ui-research/` and
`sk03-design/`. Unclassified directories still contribute to
`incomplete` when their documents have not been migrated.
