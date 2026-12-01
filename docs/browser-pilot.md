---
kind: reference
---
# Browser pilot acceptance criteria

The pilot proves the package boundary before it adds browser checks.

## Scaffold

- The Browser tarball installs in a clean consumer outside the workspace.
- The installed dependency tree contains only Browser, with no other Mantis package or Checks.
- The package import and bin resolve inside the installed copy.
- The [Checks browser record](checks-browser-contract.md) can be reproduced from the published Checks tarball.
- The workspace passes its CI checks with no change to Checks or its consumers.

## Adapter comparison

`bun run check:browser-adapters` installs the published Checks tarball and the locally packed Browser tarball in separate scratch consumers.
The commands read the same Git history, site files, and hook script.
Both commands run under the same Bun executable.
For each fixture, the comparison prints JSON containing both exit codes, standard output, standard error, and elapsed milliseconds.
The `differences` fields identify unequal exit codes and output streams, plus the Mantis-minus-Checks elapsed time.
Differences do not fail the comparison.
Setup or command-launch failures still fail the run.
The comparison is not part of `bun run build`.

The fixtures cover docs-only changes, missing plans, empty shards with and without missing pages, and a hook with no callable checks export.

Checks needs a pull request event for the docs-only skip.
`mantis-browser` takes the base ref through `--base` and compares the merge base with `HEAD`.
The skip applies when the diff is nonempty and every changed file is Markdown at the root or under `docs/`.
The `.md` extension is case-insensitive, but the `docs/` directory name is case-sensitive.
If Git cannot read the diff or reports more than one merge base, Browser reads the plan instead of skipping.

## Browser command

`mantis-browser` runs from the consumer's repository root after the consumer installs the Browser tarball.
It reads `mantis.browser.json` unless the Git scope allows a skip.
Each entry in `routes` pairs a URL `path` with its built `file`, relative to `site`.
The command checks the declared file without inferring a file from the URL or looking up the route on a host.
This example pairs `/` with `dist/landing.html`:

```json
{ "site": "dist", "routes": [{ "path": "/", "file": "landing.html" }] }
```

With this plan, `mantis-browser --shard=2/2` reports an empty shard if the declared page exists.
The pilot counts one route per shard to tell whether a shard is empty.
It does not start a browser, run a build, or load hook scripts.
If a shard has work or the plan names `hooks`, the command refuses the run.

`bun run check:browser-pack` invokes the installed `mantis-browser` bin directly and checks Browser's own requirements.
These assertions do not depend on the Checks command or comparison results.
The pack check also verifies that unknown flags and a zero shard index are refused with usage on standard error.

| Input | Exit | Browser report |
| --- | --- | --- |
| Docs-only Git change without a plan | 0 | Standard output explains that no page was checked. |
| Valid plan without hooks or a docs-only skip and no `--shard` | 2 | Standard error: `mantis-browser: this pilot does not run browser checks` |
| Empty shard with all declared pages present | 0 | Standard output explains that no page was checked. |
| Empty shard with a declared file missing | 1 | Standard output names the route and the declared file. |
| Empty shard with a declared file the command cannot access | 2 | Standard error names the route and the declared file. |
| Route entry that is not a `path` and `file` object, or whose file is empty, absolute, or leaves `site` through `..` | 2 | Standard error: `mantis-browser: invalid browser plan: mantis.browser.json` |
| No browser plan and no docs-only skip | 2 | Standard error names the missing plan. |
| Plan names a hook script | 2 | Standard error names the unsupported hook. |

The pack check runs the installed bin directly on the present and missing declared file fixtures and logs each raw exit.
It asserts exit 0 for a present file and exit 1 for a missing file.
This shows that the bin returns a failing exit a required CI step would surface.
No consumer CI job was observed failing on that exit.
The expected exit 1 passes the pack check.
The Linux `static` job runs `bun run build`, which runs the pack check and the independent published Checks contract check.
The `browser-macos` job runs the pack check on macOS.
The CI `checks` job requires both jobs to pass when they run.
CI does not require the Browser and Checks commands to agree.

## Browser implementation

- Run the packed Browser package on real consumer inputs and verify the result against the consumer's stated requirements.
- When choosing between designs, compare setup steps and run time on the same inputs.

The Checks record is evidence, not a required interface or a parity gate.
Browser defines its own commands, config, reports, and CI entry points.
The pilot does not add Checks shims or aliases, and does not authorize publishing.
