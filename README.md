# Mantis

Mantis provides two checks packages for TypeScript projects.
Core checks files in Git commits.
Browser checks a built site in headless Chromium.

## Install

Install Git, Node.js 24 and the Bun version in `.bun-version`.
Run `bun install --frozen-lockfile` from the workspace root.

## Check the workspace

Run these commands from the workspace root:

- `bun run lint`
- `bun run typecheck`
- `bun run test` for the tests in [tests/](tests/)
- `bun run check:browser-pack` and `bun run check:core-pack` for the package tests in [scripts/](scripts/)

To run only Core, use `bun run lint:core`.
The [base selection script](scripts/lint-base.sh) uses `MANTIS_BASE` or falls back to `origin/main`.
If the base already contains `HEAD` or there is no default base, Core checks the committed tree.

## Check committed files with Core

1. Run `npm install --save-dev @avi2dg/mantis`.
1. From a Git repository root with a commit, run `bunx --no-install mantis check comments`.

To pin Core to one Mantis commit instead, [install it from a Core release](docs/core-command.md#install-from-a-core-release).

To run the comments and docs gates together, commit `mantis.core.json` with `{"lint":{"profile":"standards"}}` and run `mantis lint`.
See the [Core command reference](docs/core-command.md) for other checks, scopes and presets.

## Check a built site with Browser

1. Run `npm install --save-dev @avi2dg/mantis-browser`.
1. Run `bunx --no-install mantis-browser install` to download headless Chromium.
1. Build your site and declare its built files in `mantis.browser.json`.
1. Run `bunx --no-install mantis-browser check` from your repository root.

See the [Browser plan and exit codes](docs/browser-pilot.md#browser-command) for routes, checks, hooks and flags.

## Where things are

| Path | What it holds |
| --- | --- |
| `packages/browser` | The `@avi2dg/mantis-browser` package. |
| `packages/core` | The `@avi2dg/mantis` package. |
| `packages/shared` | Git and command result helpers that Core and Browser bundle. |

## Related topics

- [Publish Core and Browser to npm](docs/npm-release.md)
- [Browser pilot acceptance criteria](docs/browser-pilot.md)
- [Core acceptance](docs/core-acceptance.md)
