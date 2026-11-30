# OKF tooling

Install from repository root with `python -m pip install -r requirements-okf.txt`.

- Validate: `python tools/okf/validate.py --root docs/design`
- Build: `python tools/okf/build_graph.py --root docs/design --out /tmp/okf-out`
- Tests: `python -m unittest discover -s tools/okf/tests -v`

The builder performs no network access. Outputs are written only to the requested output directory.

The impact report records `metadata_changed` for semantic changes to the graph node's
description, status, tags, title, or type. Its `fields` map carries the previous and
new values; YAML formatting and tag ordering alone do not generate an impact cause.
The audited Round 4 and SK03 originals are excluded from graph coverage, and
`ui/` is listed as inventory-only. Unclassified directories still contribute to
`incomplete` when their documents have not been migrated.
