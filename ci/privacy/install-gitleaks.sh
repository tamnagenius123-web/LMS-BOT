#!/usr/bin/env bash
set -euo pipefail
archive="$RUNNER_TEMP/gitleaks_8.30.1_linux_x64.tar.gz"
curl --silent --show-error --fail --location --retry 2 \
  https://github.com/gitleaks/gitleaks/releases/download/v8.30.1/gitleaks_8.30.1_linux_x64.tar.gz --output "$archive"
echo "551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb  $archive" | sha256sum --check --status
mkdir -p "$RUNNER_TEMP/lms-privacy-bin"
tar -xzf "$archive" -C "$RUNNER_TEMP/lms-privacy-bin" gitleaks
echo "GITLEAKS_BIN=$RUNNER_TEMP/lms-privacy-bin/gitleaks" >> "$GITHUB_ENV"
