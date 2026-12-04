#!/usr/bin/env bash
set -euo pipefail

ancestor=$(bash "$(dirname -- "${BASH_SOURCE[0]}")/lint-base.sh")
range=(HEAD)
if [[ -n "$ancestor" ]]; then
  range=("$ancestor" HEAD)
fi

bunx --no-install checks-lint-coverage
bunx --no-install checks-commit-identity "${range[@]}"
bunx --no-install checks-effect-scope --check
bunx --no-install checks-no-plain-js
bunx --no-install checks-ci-wiring
bunx --no-install checks-plain-steps
bunx --no-install checks-docs "${range[@]}"
bunx --no-install checks-repetition "${range[@]}"
bunx --no-install checks-graphwalk "${range[@]}"
bunx --no-install checks-quarantine-clock "${range[@]}"
