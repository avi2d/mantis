#!/usr/bin/env bash
set -euo pipefail

log=${1:?Pass the path to gates.log.}
mkdir -p "$(dirname -- "$log")"
exec > "$log" 2>&1

total=0
violated=false
failures=()

run_gate() {
  local gate=$1 result
  shift
  total=$((total + 1))
  if "$@"; then
    return
  else
    result=$?
  fi
  failures+=("$gate")
  if [[ "$result" == 1 ]]; then
    violated=true
  fi
}

run_gate checks-lint-coverage bunx --no-install checks-lint-coverage
run_gate mantis-suppressions bun run mantis check suppressions
run_gate checks-repetition bunx --no-install checks-repetition --whole-tree HEAD
run_gate checks-quarantine-clock bunx --no-install checks-quarantine-clock --whole-tree HEAD

# The Checks whole-tree report only recognizes these verdict forms.
if [[ "$violated" == true ]]; then
  rest=("${failures[@]:1}")
  printf 'checks-lint: %s of %s gate(s) failed: %s' "${#failures[@]}" "$total" "${failures[0]}"
  if ((${#rest[@]} > 0)); then
    printf ', %s' "${rest[@]}"
  fi
  printf '\n'
elif ((${#failures[@]} == 0)); then
  printf '%s gate(s) pass\n' "$total"
fi
