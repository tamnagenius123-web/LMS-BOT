#!/usr/bin/env python3
"""Run the ST01 live conformance check with the stored credential.

Fetches a surrogate for the stored OpenRouter connection at launch time and
passes it as OPENROUTER_API_KEY. The real key never touches disk, chat, or
logs; the egress proxy swaps the surrogate for the real credential on
requests to openrouter.ai. The connection id defaults to "custom.openrouter"
— the connection the owner's proven transcription client (stt.py) resolves
through this helper; override with LMS_BOT_OPENROUTER_CONNECTION.

External dependency (not part of this repository, not vendored): a
`dynamic_credentials.py` module exporting `dynamic_credential_entry(connection,
field)`. Point LMS_BOT_CREDENTIAL_HELPER_DIR at the directory that contains it.
The paid call itself also needs LMS_BOT_LIVE_PAID=1 and LMS_BOT_ST01_AUDIO
naming the 600-second chunk file (see tests/live-st01-conformance-check.ts).
"""
import importlib.util
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HELPER_DIR_ENV = "LMS_BOT_CREDENTIAL_HELPER_DIR"
CONNECTION_ENV = "LMS_BOT_OPENROUTER_CONNECTION"
DEFAULT_CONNECTION = "custom.openrouter"


def load_credential_helper(env):
    """Return dynamic_credential_entry, or exit with a clear message when the helper is absent."""
    directory = env.get(HELPER_DIR_ENV, "")
    path = os.path.join(directory, "dynamic_credentials.py")
    if not directory or not os.path.isfile(path):
        raise SystemExit(
            f"run-live-st01-conformance: credential helper not found. Set {HELPER_DIR_ENV} to the directory "
            "containing dynamic_credentials.py (an external tool, not shipped in this repository)."
        )
    spec = importlib.util.spec_from_file_location("dynamic_credentials", path)
    if spec is None or spec.loader is None:
        raise SystemExit(f"run-live-st01-conformance: cannot load {path}")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.dynamic_credential_entry


def main() -> int:
    dynamic_credential_entry = load_credential_helper(os.environ)
    connection = os.environ.get(CONNECTION_ENV, DEFAULT_CONNECTION)
    entry = dynamic_credential_entry(connection, "access_token")
    surrogate = str(entry["surrogate"]).strip()
    if not surrogate:
        print("run-live-st01-conformance: empty credential surrogate", file=sys.stderr)
        return 1
    env = dict(os.environ)
    env["OPENROUTER_API_KEY"] = surrogate
    env["NODE_USE_ENV_PROXY"] = "1"
    os.chdir(ROOT)
    os.execvpe("node", ["node", "--import", "tsx", "tests/live-st01-conformance-check.ts"], env)
    return 1  # unreachable


if __name__ == "__main__":
    raise SystemExit(main())
