#!/usr/bin/env bash
set -euo pipefail

url=$1
source_commit=$2
version="0.0.0-g${source_commit}"
asset="avi2dg-mantis-${version}.tgz"
temp=$(mktemp -d)
trap 'rm -rf "$temp"' EXIT
cd "$temp"

curl --disable --fail --silent --show-error --location --retry 3 \
  --remote-name-all "$url" "$url.sha256" "$url.provenance.json"
published_digest=$(<"$asset.sha256")
actual_digest=$(sha256sum "$asset")
if [[ "$published_digest" != "$actual_digest" ]]; then
  printf 'Digest mismatch for %s. Expected %s, got %s.\n' "$url" "$published_digest" "$actual_digest" >&2
  exit 1
fi
printf '%s\n' "$actual_digest"
jq -e --arg commit "$source_commit" '.sourceCommit == $commit' "$asset.provenance.json"
jq '.' "$asset.provenance.json"
integrity="sha512-$(openssl dgst -sha512 -binary "$asset" | openssl base64 -A)"

mkdir consumer
cd consumer
jq -n --arg url "$url" '{private: true, devDependencies: {"@avi2dg/mantis": $url}}' > package.json
bun install --lockfile-only --ignore-scripts --cache-dir "$temp/resolve-cache"
bun -e '
  const [url, integrity] = process.argv.slice(1);
  const entry = Bun.JSONC.parse(await Bun.file("bun.lock").text()).packages["@avi2dg/mantis"];
  if (entry?.[0] !== "@avi2dg/mantis@" + url || entry.at(-1) !== integrity) {
    throw new Error("Bun did not lock the URL and integrity of the verified tarball");
  }
  console.log(entry[0], integrity);
' "$url" "$integrity"
test ! -e node_modules
cp bun.lock "$temp/resolved.lock"
bun install --frozen-lockfile --ignore-scripts --cache-dir "$temp/frozen-cache"
cmp bun.lock "$temp/resolved.lock"
jq -e --arg version "$version" \
  '.name == "@avi2dg/mantis" and .private == true and .version == $version' node_modules/@avi2dg/mantis/package.json
test ! -e node_modules/@avi2dg/mantis-shared

bunx --no-install mantis --help | tee "$temp/help.log"
grep -F 'mantis: usage: mantis check <gate>' "$temp/help.log"

git init --quiet
git config user.name 'Mantis consumer fixture'
git config user.email 'mantis-fixture@example.invalid'
printf '[details](details.md)\n' > README.md
printf '# Details\n' > details.md
git add README.md details.md
git commit --quiet -m 'Add a link to a tracked file'
bunx --no-install mantis check docs | tee "$temp/valid.log"
grep -F 'no findings' "$temp/valid.log"

git rm --quiet details.md
git commit --quiet -m 'Delete the linked file'
exit_code=0
bunx --no-install mantis check docs > "$temp/broken.log" 2>&1 || exit_code=$?
tee < "$temp/broken.log"
test "$exit_code" = 1
grep -F 'README.md:1:' "$temp/broken.log"
