# Mantis

Mantis is a Bun workspace for separately installable checks packages for TypeScript repositories.
The Browser pilot currently has an empty entry point and a record of the Checks behavior it must match.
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
- Run `bun run check:checks-contract` to compare the packed Checks CLI results and generated status contexts with the recorded contract.
- Run `bun run check:browser-pack` to pack Browser and import it from a scratch consumer outside the workspace.

`bun run build` runs both the Browser pack check and the Checks contract proof in the generated CI static job.
The pack check installs a local tarball and does not publish or start a browser.

## Where things are

| Path | What it holds |
| --- | --- |
| `packages/browser` | The private `@avi2dg/mantis-browser` package. |
| `packages/shared` | A private package for code used by more than one workspace package. Browser does not depend on it. |

The package plan also names Core, Test, and Actions.
None has a workspace package yet.
Existing consumers keep using `@avi2dg/checks` until a replacement matches their normal commands and CI jobs.

## Related topics

- [Checks browser contract](docs/checks-browser-contract.md)
