# Mantis

Mantis is a Bun workspace for separately installable checks packages for TypeScript repositories.
The Browser pilot compares a private command with the published Checks browser command.
Nothing in the workspace is published.

## Before you begin

- Bun at the version in `.bun-version`.
- Git.

## Install

To install the workspace dependencies:

1. Run `bun install --frozen-lockfile` from the workspace root.

## Check the workspace

Run the checks from the workspace root:

- Run `bun run lint` for Oxlint and Checks.
- Run `bun run typecheck` for TypeScript and the Checks Effect diagnostics.
- Run `bun run test` for the Checks test runner.
- Run `bunx checks-workflows` to check the generated workflows and local actions.
- Run `bun run check:checks-contract` to reproduce the observations about the published Checks package.
- Run `bun run check:browser-pack` to import packed Browser and check its installed command against the pilot requirements.
- Run `bun run check:browser-adapters` to print a report-only comparison of the installed Browser commands.

The generated CI static job runs `check:browser-pack` and `check:checks-contract` through `bun run build`.
The adapter comparison is not a CI gate.
None of these commands publishes a package or starts a browser.

## Where things are

| Path | What it holds |
| --- | --- |
| `packages/browser` | The private `@avi2dg/mantis-browser` package. |
| `packages/shared` | Git scope and command results. Browser bundles the code it uses from this private package. |

The package plan also names Core, Test, and Actions.
None has a workspace package yet.

## Related topics

- [Browser pilot acceptance criteria](docs/browser-pilot.md)
- [Checks browser contract](docs/checks-browser-contract.md)
