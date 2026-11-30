# OKF tooling

Install from repository root with `python -m pip install -r requirements-okf.txt`.

- Validate: `python tools/okf/validate.py --root docs/design`
- Build: `python tools/okf/build_graph.py --root docs/design --out /tmp/okf-out`
- Tests: `python -m unittest discover -s tools/okf/tests -v`

The builder performs no network access. Outputs are written only to the requested output directory.
