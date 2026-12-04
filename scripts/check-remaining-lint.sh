#!/usr/bin/env bash
set -euo pipefail

base=${MANTIS_BASE:-}
if [[ -z "$base" ]] && git show-ref --verify --quiet refs/remotes/origin/main; then
  base=refs/remotes/origin/main
fi
range=(HEAD)
if [[ -n "$base" ]]; then
  ancestor=$(git merge-base -- "$base" HEAD)
  if [[ "$ancestor" != "$(git rev-parse HEAD)" ]]; then
    range=("$ancestor" HEAD)
  fi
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
