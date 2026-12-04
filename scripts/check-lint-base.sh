#!/usr/bin/env bash
set -euo pipefail

resolver=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)/lint-base.sh
repo=$(mktemp -d)
trap 'rm -rf -- "$repo"' EXIT
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
unset MANTIS_BASE

fixture() { git -C "$repo" "$@"; }
commit() {
  fixture -c user.name=fixture -c user.email=fixture@example.invalid commit -q --allow-empty -m "$1"
  fixture rev-parse HEAD
}
failed=0
expect() {
  local name=$1 want=$2 got
  shift 2
  got=$(cd -- "$repo" && env "$@" bash "$resolver")
  if [[ "$got" == "$want" ]]; then
    printf 'ok: %s\n' "$name"
  else
    printf 'not ok: %s: expected %q, got %q\n' "$name" "$want" "$got"
    failed=1
  fi
}

fixture init -q -b feature
first=$(commit first)
second=$(commit second)

expect "checks the committed tree when origin/main is missing" "" MANTIS_BASE=
fixture update-ref refs/remotes/origin/main "$first"
expect "compares against origin/main instead of the committed tree when MANTIS_BASE is unset" "$first" MANTIS_BASE=
fixture update-ref refs/remotes/origin/main "$second"
expect "checks the committed tree instead of an empty range when HEAD is on origin/main" "" MANTIS_BASE=
expect "prefers MANTIS_BASE over origin/main" "$first" MANTIS_BASE="$first"

exit "$failed"
