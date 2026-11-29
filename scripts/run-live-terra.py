#!/usr/bin/env python3
"""Run the B02.6 live Terra rehearsal with the stored OpenAI credential.

Mirrors bin/pi-openai.py: fetches a surrogate for the custom.openai connection
at launch time and passes it as OPENAI_API_KEY. The real key never touches
disk, chat, or logs; the egress proxy swaps the surrogate for the real
credential on requests to api.openai.com.
"""
import os
import sys

sys.path.insert(0, "/opt/muse/skills/custom-connector-setup/bin")
from dynamic_credentials import dynamic_credential_entry  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def main() -> int:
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
