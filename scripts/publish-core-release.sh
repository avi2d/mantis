#!/usr/bin/env bash
set -euo pipefail

tag="core-0.0.0-g$SOURCE_COMMIT"
asset="avi2dg-mantis-0.0.0-g$SOURCE_COMMIT.tgz"
archive="$RUNNER_TEMP/core-assets/$asset"
tag_ref="repos/$GH_REPO/git/ref/tags/$tag"

if ! gh release view "$tag" --json databaseId; then
  # Release creation ignores --target for a tag that already exists.
  if ! gh api "$tag_ref"; then
    gh api --method POST "repos/$GH_REPO/git/refs" -f ref="refs/tags/$tag" -f sha="$SOURCE_COMMIT"
  fi
  test "$(gh api "$tag_ref" --jq .object.sha)" = "$SOURCE_COMMIT"
  gh release create "$tag" --verify-tag --draft --prerelease --latest=false \
    --title "Mantis Core 0.0.0-g$SOURCE_COMMIT" --notes "Source: $SOURCE_COMMIT. Build: $BUILD_RUN."
fi
test "$(gh api "$tag_ref" --jq .object.sha)" = "$SOURCE_COMMIT"
release="repos/$GH_REPO/releases/$(gh release view "$tag" --json databaseId --jq .databaseId)"
gh api "$release" > "$RUNNER_TEMP/release.json"
if jq -e .draft "$RUNNER_TEMP/release.json"; then
  jq -e '.author.login == "github-actions[bot]"' "$RUNNER_TEMP/release.json"
  for file in "$archive" "$archive.sha256" "$archive.provenance.json"; do
    name=$(basename "$file")
    uploaded=$(jq -r --arg name "$name" '.assets[] | select(.name == $name) | .digest' "$RUNNER_TEMP/release.json")
    if [[ -z "$uploaded" ]]; then
      gh release upload "$tag" "$file"
    elif [[ "$uploaded" != "sha256:$(sha256sum "$file" | cut -d ' ' -f 1)" ]]; then
      echo "::error::Draft release $tag holds $name with digest $uploaded, which differs from this build. No assets were replaced."
      exit 1
    fi
  done
  gh release edit "$tag" --draft=false --latest=false
fi
if [[ "$(gh api "$release" --jq .immutable)" != true ]]; then
  echo "::error::Core release $tag is not an immutable published release. No assets were replaced."
  exit 1
fi
echo "url=$GITHUB_SERVER_URL/$GH_REPO/releases/download/$tag/$asset" >> "$GITHUB_OUTPUT"
