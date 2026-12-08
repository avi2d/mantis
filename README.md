# Mantis

Mantis is a Bun workspace for separately installable checks packages for TypeScript repositories.
Core checks committed files for banned comments, broken Markdown links, policy violations in declared docs and code, duplicate growth with jscpd, secrets, and Bun lockfile advisories.
Browser runs axe-core, keyboard, contrast, motion, asset, weight, shift, and pixel checks, and optional repository hooks in headless Chromium against declared routes in a built site.
The release workflow publishes Browser and Core to npm.
The `core-release` workflow also publishes Core as a commit-pinned tarball on GitHub Releases.
Shared stays private, and Core and Browser bundle it.

## Before you begin

- Bun at the version in `.bun-version`.
- Git.

## Install

To install the workspace dependencies:

1. Run `bun install --frozen-lockfile` from the workspace root.

## Check the workspace

Mantis owns and edits `.github/workflows/ci.yml`.
The Checks kit does not generate it.
The `static` job passes the pull request base as `MANTIS_BASE`.
The `browser-macos` job runs on pushes to `main` and manual dispatches, not on pull requests.

Run the checks from the workspace root:

- Run `bun run lint` for Oxlint, Core, and the remaining Checks rules.
- Run `bun run lint:core` to run only Core from `packages/core`.
  Core reads the gate selection from `mantis.core.json` at `HEAD`.
  Set `MANTIS_BASE` to compare against a base ref.
  With `MANTIS_BASE` unset, both lint scripts compare against `origin/main` when that ref exists and `HEAD` is not on it, and check the committed tree otherwise.
  `scripts/lint-base.sh` holds this fallback for Mantis's own lint scripts only, and `bun run mantis lint` without `--base` still checks the committed tree.
- Run `bun run typecheck` for TypeScript and the Checks Effect diagnostics.
- Run `bun run test` for the Checks test runner.
- Run `bun run check:checks-contract` to reproduce the observations about the published Checks package.
- Run `bun run check:browser-pack` to install the Browser tarball with npm, download Chromium, and check the installed command against the pilot fixtures.
- Run `bun run check:browser-adapters` to print a report-only comparison of the installed Browser commands.
- Run `bun run check:core-pack` to install the Core tarball with npm outside the workspace and exercise the installed command.

## Check committed files with Core

1. Run `npm install --save-dev @avi2dg/mantis`.
1. From a Git repository root with a commit, run `bunx --no-install mantis check comments`.

To pin Core to one Mantis commit instead, [install it from a Core release](docs/core-command.md#install-from-a-core-release).

To run the comments and docs gates together, commit `mantis.core.json` with `{"lint":{"profile":"standards"}}` and run `mantis lint`.
To run a different set of gates, list their names in `lint.gates`.
See the [Core command reference](docs/core-command.md) for scope, rules, and exits.
To check pull request descriptions in GitHub Actions, run the [pull request description check](docs/core-command.md#pull-request-description).
To select Mantis rules in your own Oxlint config, use the [optional Oxlint preset](docs/core-command.md#native-oxlint-preset).
To extend Mantis rules in your own Stylelint config, use the [optional Stylelint preset](docs/core-command.md#native-stylelint-preset).
To report unused exports with Knip, use the [optional Knip preset](docs/core-command.md#native-knip-preset).
To report import cycles with dependency-cruiser, use the [optional dependency-cruiser preset](docs/core-command.md#native-dependency-cruiser-preset).

## Check a built site with Browser

1. Run `npm install --save-dev @avi2dg/mantis-browser`.
1. Run `bunx --no-install mantis-browser install` to download headless Chromium.
1. Build your site and declare its built files in `mantis.browser.json`.
1. Run `bunx --no-install mantis-browser check` from your repository root.

Set `viewport` in `mantis.browser.json` to run the built-in checks at a different size.
The keyboard check is on by default.
Set `"keyboard": false` to turn it off or use `keyboard.exclude` to omit elements by CSS selector in `mantis.browser.json`.
The contrast check is on by default.
Set `"contrast": false` to turn it off or use `contrast.exclude` to omit elements by CSS selector in `mantis.browser.json`.
The motion check is on by default.
Set `"motion": false` to turn it off or use `motion.exclude` to omit elements by CSS selector in `mantis.browser.json`.
To check initial-load errors and requests, choose an [asset policy](docs/browser-pilot.md#assets) in `mantis.browser.json`.
The weight check runs only when `weight` sets a budget.
Set `weight.total` or a budget for one type such as `weight.image` in bytes in `mantis.browser.json`.
The shift check runs only when `shift` sets a maximum score.
Set the maximum layout shift score a route may reach in `mantis.browser.json`.
The pixel check runs only when `pixel` sets the baseline folder and the maximum share of differing pixels.
Set the folder holding per platform baselines and the share a route may differ in `mantis.browser.json`.
Run `mantis-browser check --pixel-update` to write the baselines for the current platform.

See the [Browser plan and exit codes](docs/browser-pilot.md#browser-command) for route mapping, viewport, keyboard, contrast, motion, asset, weight, shift, and pixel rules, hooks, and flags.

## Where things are

| Path | What it holds |
| --- | --- |
| `packages/browser` | The `@avi2dg/mantis-browser` package. |
| `packages/core` | The `@avi2dg/mantis` package. |
| `packages/shared` | Git and command result helpers that Core and Browser bundle. |

The package plan also names Test and CI Actions.
Neither has a workspace package.

## Related topics

- [Browser pilot acceptance criteria](docs/browser-pilot.md)
- [Checks browser contract](docs/checks-browser-contract.md)
- [Core acceptance](docs/core-acceptance.md)
