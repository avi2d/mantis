#!/usr/bin/env bash
set -euo pipefail

base=${MANTIS_BASE:-}
if [[ -z "$base" ]] && git show-ref --verify --quiet refs/remotes/origin/main; then
  base=refs/remotes/origin/main
fi
if [[ -n "$base" ]]; then
  ancestor=$(git merge-base -- "$base" HEAD)
  if [[ "$ancestor" != "$(git rev-parse HEAD)" ]]; then
    printf '%s\n' "$ancestor"
  fi
fi
