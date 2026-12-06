#!/usr/bin/env bash
set -euo pipefail

asset_url=$1
build_run=$2
{
  echo "Core release: $asset_url"
  echo "Frozen install and CLI proof: $build_run"
} >> "$GITHUB_STEP_SUMMARY"
