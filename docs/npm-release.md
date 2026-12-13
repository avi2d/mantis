---
kind: how-to
---
# Publish Core and Browser to npm

Prepare the release in a pull request.
Merging it does not publish either package.

## Steps

1. Set the same new stable version in [the root manifest](../package.json), [Core](../packages/core/package.json) and [Browser](../packages/browser/package.json).
1. Add a section above the previous release in [CHANGELOG.md](../CHANGELOG.md).
   Use the version as the heading, for example `## 1.2.3`.
   GitHub uses the section body as the release notes.
1. Run `bun install --lockfile-only` and include `bun.lock` with the manifests and changelog in your pull request.
1. After the merge, wait for `ci` to pass on the commit at the tip of `main`.
1. In GitHub Actions, open [Publish to npm](https://github.com/avi2d/mantis/actions/workflows/main.yml) and select **Run workflow**.
   Choose `main` and enter the version without a `v` prefix.
1. Check that the [GitHub release](https://github.com/avi2d/mantis/releases) points to the selected commit and both packages have the new version on npm.

If the publish job stops after uploading one package, select **Re-run failed jobs** on the same run.
The job reuses the original archives and skips an uploaded package only if its checksum matches.
