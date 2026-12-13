#!/usr/bin/env bash
set -euo pipefail

version=$1
if [[ ! "$version" =~ ^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ ]]; then
  echo "Expected a stable version such as 1.2.3." >&2
  exit 1
fi

for manifest in package.json packages/{core,browser}/package.json; do
  if ! jq -e --arg version "$version" '.version == $version' "$manifest" >/dev/null; then
    echo "Expected version $version in $manifest." >&2
    exit 1
  fi
done

notes=$(awk -v heading="## $version" '
  /^## / {
    if (found || $0 != heading) exit
    found = 1
    next
  }
  found && (started || NF) { print; started = 1 }
' CHANGELOG.md)
if ! grep -Ev '^(#|Released |[[:space:]]*$)' <<< "$notes" >/dev/null; then
  echo "Start CHANGELOG.md with ## $version and its release notes." >&2
  exit 1
fi
printf '%s\n' "$notes"
