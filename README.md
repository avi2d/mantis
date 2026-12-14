# Mantis

Mantis helps developers spot problems in a change. See [the vision](VISION.md) for what belongs in Mantis and [the architecture](docs/architecture.md) for how tools get their inputs.
Use the Core CLI to check a whole tree or compare changes against a base commit.

## Install

Install Git, Node.js 24 and the Bun version in `.bun-version`.
Run `bun install --frozen-lockfile` from the workspace root.

## Check the workspace

Run these commands from the workspace root:

- `bun run lint`
- `bun run typecheck`
- `bun run test` for the tests in [tests/](tests/)
- `bun run check:core-pack` for the package tests in [scripts/](scripts/)

To run only Core, use `bun run lint:core`.
The [base selection script](scripts/lint-base.sh) uses `MANTIS_BASE` or falls back to `origin/main`.
If the base already contains `HEAD` or there is no default base, Core checks the committed tree.

## Review selected files with Oxlint

For local feedback, run `bun run personal scripts/personal.ts` or send an edit through stdin.
See [personal review](docs/personal-review.md) for running it from another project without installing anything there.
This checks whole files, not authorship. It does not replace project checks.

## Check committed files with Core

1. Run `npm install --save-dev @avi2dg/mantis`.
1. From a Git repository root with a commit, run `bunx --no-install mantis check comments`.

To pin Core to one Mantis commit instead, [install it from a Core release](docs/core-command.md#install-from-a-core-release).

To run the comments and docs gates together, commit `mantis.core.json` with `{"lint":{"profile":"standards"}}` and run `mantis lint`.
See the [Core command reference](docs/core-command.md) for other checks, scopes and presets.

## Where things are

| Path | What it holds |
| --- | --- |
| `packages/core` | The `@avi2dg/mantis` package. |
| `packages/shared` | Git and command result helpers bundled into Core. |

## Related topics

- [Publish Core to npm](docs/npm-release.md)
- [Historical Core pilot](docs/core-acceptance.md)
