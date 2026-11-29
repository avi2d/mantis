---
kind: reference
---
# Checks browser contract

These observations come from the published `@avi2dg/checks` browser command.
The [Browser pilot criteria](browser-pilot.md) define what Mantis must prove.

## Baseline

Checks main at [`3de0125bff61b511d571da356c6e9e54f705f32d`](https://github.com/avi2d/checks/tree/3de0125bff61b511d571da356c6e9e54f705f32d) and the [npm tarball for version `0.122.0`](https://registry.npmjs.org/@avi2dg/checks/-/checks-0.122.0.tgz) agree on the browser bin, exports, and peers.
The npm registry records that commit as the version's `gitHead`.
The browser launcher, runner, argument parser, config reader, declaration, report code, and JSON Schema match byte for byte.

## Reproducing the observations

`bun run check:checks-contract` downloads the published `0.122.0` tarball and invokes its installed `checks-browser` and `checks-workflows` bins.
It installs Checks in a scratch consumer outside the workspace.
The proof refuses a `TMPDIR` inside the workspace and removes the fixtures on exit, including on `SIGINT` and `SIGTERM`.
It checks only the published Checks package, without launching Chrome.

| Fixture | Expected result |
| --- | --- |
| Docs-only pull request without a plan | Exit 0, standard output starts with `browser:` and explains that no page was checked. |
| Unknown flag or zero shard index | Exit 2, standard error starts with `browser:` and includes usage. |
| Missing plan or unknown config key | Exit 2, standard error starts with `browser:` and names the refused input. |
| Missing build directory | Exit 2, standard error starts with `browser:` and asks for the build. |
| Hook script with no callable checks export | Exit 2, standard error starts with `browser:` and names the refused module. |
| Empty shard with a missing declared route | Exit 1, standard output starts with `browser:` and names the missing route. |
| Empty shard without missing routes | Exit 0, standard output starts with `browser:` and explains that the shard holds no check. |

The proof also generates code and site workflows and compares their parsed required status contexts and gate dependencies.
It rejects a missing browser dependency in the site gate or a renamed `checks` or `commitlint` context.
It does not prove a completed browser walk, Chrome launch, hook execution, or rendered measurements.

## Command

```sh
checks-browser [--pr] [--shard=<index>/<count>] [<directory>]
```

This is the only browser bin in the package.
No browser install bin or subcommand ships with Checks.
The launcher is `dist/bin/quality/browser/browser.ts`.
The directory defaults to the working directory and names both the config root and the base for relative site and hook paths.

| Argument | Behavior |
| --- | --- |
| No flags | Runs the full viewport presets and checks all declared routes. |
| `--pr` | Reads the GitHub pull request event and the Git merge base. Uses anchor sizes for viewport presets and may narrow the routes through `affectedRoutes`. Keeps explicitly listed sizes. Uses full scope for release pull requests, non-pull-request runs, or unreadable pull request changes. |
| `--shard=<index>/<count>` | Selects a one-based shard. Keeps each route whole, except that one shard runs `look` across every route. Reads `timingsMs` when set. Reports a missing declared route in every shard. |

Each flag can appear once.
An unknown long flag, including `--help`, an invalid shard, or an extra directory prints usage and exits 2.

## Exports and files

| Consumer import | What it exposes |
| --- | --- |
| `@avi2dg/checks/browser-config` | The `BrowserConfig` type and `defineBrowserConfig`, which returns the configuration unchanged. |
| `@avi2dg/checks/browser-hooks.ts` | The `ProductCheck` type for a product-owned hook. |
| `@avi2dg/checks/browser-checks.json` | A starter declaration, not the JSON Schema or a supported config filename. |
| `@avi2dg/checks/screen-sizes.ts` | The viewport lists used by the runner. |
| `@avi2dg/checks/block-screens.ts`, `@avi2dg/checks/site-test.ts` | Separate helpers for consumer browser tests and capture. |

The tarball ships `dist/checks.browser.schema.json`.
The package export map does **not** expose a subpath for that file.
The schema describes the default export of the browser config.

## Config decoding

`readBrowserPlan` refuses a local `browser-checks.json` and asks the consumer to move the plan to `checks.browser.config.ts`.
It loads `checks.config.ts` for legacy settings, then imports the default settings object from `checks.browser.config.ts`.
The reader rejects unknown keys and decodes the plan with the Effect `Listed` schema through `decodeSettingAt`, with excess properties treated as errors.
`readDeclaration` checks that the plan's fields agree, opens the built site, expands presets, and checks the expanded plan.

The legacy flat keys `browser`, `browserRoutes`, `browserBuild`, and `browserTimings` in `checks.config.ts` still work with deprecation diagnostics.
Their destinations are the plan and the `affectedRoutes`, `buildCommand`, and `timingsMs` options in `checks.browser.config.ts`.
Defining a setting in both files is an error.
The reader decodes the optional fields when their paths use them, so an unsharded run does not validate `timingsMs`.

## Reports and exit codes

| Result | Exit | Output |
| --- | --- | --- |
| All checks pass | 0 | Standard output lists the check inventory and ends the report with a pass summary. |
| Finding | 1 | Standard output lists the inventory and the failure count, with each finding named. Missing routes, unmatched targets, and empty measurements can fail the run. |
| No browser work | 0 | Standard output explains the skip. Examples include a docs-only pull request, a test-only build proved identical, no affected route, or an empty shard with no missing routes. |
| Invalid config or arguments | 2 | Standard error starts with `browser:` and names the refused argument, missing plan, file, key, or decode error. No completed report. |
| Missing prerequisite | 2 | Standard error starts with `browser:` and names the missing build, hooks module, peer, or Chrome launch failure. No completed report. |

Each inventory row names the check, route, locale, viewport, and state.
The report lists axe contrast it could not measure as unverified, not as a finding.
After a completed walk, the runner prints a timing line for each measured route.
The final `browser: timingsMs` line gives the JSON for the sharding setting.
The command prints text rather than writing a report file.

## Browser dependencies

| Package in Checks `0.122.0` | When the runner loads it |
| --- | --- |
| `playwright-core@1.65.1` | When the runner launches Chrome. |
| `@axe-core/playwright@4.14.1` | When `axe` runs. |
| `html-validate@11.23.0` | When `html` or `nesting` runs. |

All three are optional peers of Checks, installed by the consumer for the checks it uses.
The runner uses system Chrome or the executable named by `CHROME_PATH`, not a bundled browser.
Outside CI, an agent run also needs `test.allowAgentRunsOutsideCI` set to `true` in `checks.config.ts`.

## Generated CI

A generated site workflow runs `bunx checks-browser --pr` in the `browser` job after downloading the built site.
The required status contexts are `checks` and `commitlint` in both generated code and site workflows.
The aggregate job keeps the `checks` name and posts that context explicitly for manual dispatches.
The title workflow posts `commitlint`, including after title edits.
The aggregate `checks` job reads the browser job result and fails if that job failed.
It accepts a skipped browser job only when the workflow allows that skip.
The workflow allows a skip for a docs-only change or a change that reaches no route.
No consumer workflow changes at this step.
