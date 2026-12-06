#!/usr/bin/env bash
set -euo pipefail

assets=$1
source_commit=$2
log=$(mktemp)
python3 -u -m http.server 0 --bind 127.0.0.1 --directory "$assets" > "$log" 2>&1 &
server=$!
trap 'kill "$server"; rm -f "$log"' EXIT
for ((i = 0; i < 30; i++)); do
  port=$(awk '/Serving HTTP/ {print $6; exit}' "$log")
  if [[ -n "$port" ]]; then break; fi
  sleep 0.1
done
test -n "$port"
bash "$(dirname -- "${BASH_SOURCE[0]}")/check-core-release.sh" "http://127.0.0.1:$port/avi2dg-mantis-0.0.0-g$source_commit.tgz" "$source_commit"
