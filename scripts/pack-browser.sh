#!/bin/sh
set -eu

root=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd -P)
archive=$1
staging=$(mktemp -d "$(dirname -- "$archive")/browser-package.XXXXXX")
trap 'rm -rf -- "$staging"' EXIT
trap 'exit 1' HUP INT TERM
mkdir -p "$staging/packages/browser" "$staging/packages/shared"
for package in browser shared; do
  cp -R "$root/packages/$package/src" "$root/packages/$package/package.json" "$staging/packages/$package/"
done
printf '%s\n' '{"private":true,"workspaces":["packages/*"]}' > "$staging/package.json"
(cd "$staging" && bun install --ignore-scripts)
(cd "$staging/packages/browser" && bun pm pack --filename "$archive")
