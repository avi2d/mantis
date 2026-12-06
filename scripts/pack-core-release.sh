#!/usr/bin/env bash
set -euo pipefail

source_commit=$1
output=$2
run_url=$3
test "$(git rev-parse HEAD)" = "$source_commit"
test -z "$(git status --porcelain --untracked-files=no)"
test ! -e packages/core/dist
mkdir "$output"

version="0.0.0-g${source_commit}"
asset="avi2dg-mantis-${version}.tgz"
manifest=packages/core/package.json

bun run --cwd packages/core prepack
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
mkdir "$stage/src"
cp -R packages/core/dist "$stage/"
cp packages/core/src/stylelint.json "$stage/src/"
jq -e --arg version "$version" \
  'select(.name == "@avi2dg/mantis" and .private == true) | .version = $version' "$manifest" > "$stage/package.json"
npm pack "$stage" --ignore-scripts --pack-destination "$output"

(
  cd "$output"
  sha256sum "$asset" | tee "$asset.sha256"
  jq -n --arg commit "$source_commit" --arg run "$run_url" \
    '{sourceCommit: $commit, buildRun: $run}' > "$asset.provenance.json"
)
