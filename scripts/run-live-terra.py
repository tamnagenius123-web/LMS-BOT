#!/usr/bin/env python3
"""Run the B02.6 live Terra rehearsal with the stored OpenAI credential.

Fetches a surrogate for the custom.openai connection at launch time and passes
it as OPENAI_API_KEY. The real key never touches disk, chat, or logs; the egress
proxy swaps the surrogate for the real credential on requests to api.openai.com.

External dependency (not part of this repository, not vendored): a
`dynamic_credentials.py` module exporting `dynamic_credential_entry(connection,
field)`. Point LMS_BOT_CREDENTIAL_HELPER_DIR at the directory that contains it.
The paid call itself also needs LMS_BOT_LIVE_PAID=1 (see tests/live-terra-check.ts).
"""
import importlib.util
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HELPER_DIR_ENV = "LMS_BOT_CREDENTIAL_HELPER_DIR"


def load_credential_helper(env):
    """Return dynamic_credential_entry, or exit with a clear message when the helper is absent."""
    directory = env.get(HELPER_DIR_ENV, "")
    path = os.path.join(directory, "dynamic_credentials.py")
    if not directory or not os.path.isfile(path):
        raise SystemExit(
            f"run-live-terra: credential helper not found. Set {HELPER_DIR_ENV} to the directory "
            "containing dynamic_credentials.py (an external tool, not shipped in this repository)."
        )
    spec = importlib.util.spec_from_file_location("dynamic_credentials", path)
    if spec is None or spec.loader is None:
        raise SystemExit(f"run-live-terra: cannot load {path}")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.dynamic_credential_entry


def main() -> int:
    dynamic_credential_entry = load_credential_helper(os.environ)
    entry = dynamic_credential_entry("custom.openai", "access_token")
    surrogate = str(entry["surrogate"]).strip()
    if not surrogate:
        print("run-live-terra: empty credential surrogate", file=sys.stderr)
        return 1
    env = dict(os.environ)
    env["OPENAI_API_KEY"] = surrogate
    env["NODE_USE_ENV_PROXY"] = "1"
    os.chdir(ROOT)
    os.execvpe("node", ["node", "--import", "tsx", "tests/live-terra-check.ts"], env)
    return 1  # unreachable


if __name__ == "__main__":
    raise SystemExit(main())
