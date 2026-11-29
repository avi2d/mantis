---
kind: reference
---
# Browser pilot acceptance criteria

The pilot proves the package boundary before it adds browser checks.

## Scaffold

- The Browser tarball imports by package name from a clean consumer outside the workspace.
- The [Checks browser record](checks-browser-contract.md) can be reproduced from the published Checks tarball.
- The workspace passes its CI checks with no change to Checks or its consumers.

## Adapter comparison

`bun run check:browser-adapters` installs the published Checks tarball and the locally packed Browser tarball in separate scratch consumers.
The commands read the same Git history, site files, and hook script.
The comparison prints the exit code, report stream, report, and elapsed time for each command.
The commands need not use the same wording.

| Input | Exit | Result both reports describe |
| --- | --- | --- |
| Docs-only Git change without a plan | 0 | No page was checked. |
| Empty shard with all declared pages present | 0 | The shard has no work. |
| Empty shard with a declared page missing | 1 | The report names the missing route. |
| No browser plan and no docs-only skip | 2 | A plan is required. |
| Hook script with no callable checks export | 2 | The hook is refused. |

Checks needs a pull request event for the docs-only skip.
`mantis-browser` takes the base ref through `--base` and compares the merge base with `HEAD`.
The skip applies when the diff is nonempty and every changed file is Markdown at the root or under `docs/`.
If Git cannot read the diff or reports more than one merge base, Browser reads the plan instead of skipping.

## Browser command

`mantis-browser` runs from the consumer's repository root after the consumer installs the Browser tarball.
It reads `mantis.browser.json` unless the Git scope allows a skip.
This example declares one built route at `dist/index.html`:

```json
{ "site": "dist", "routes": ["/"] }
```

With this plan, `mantis-browser --shard=2/2` reports an empty shard if the declared page exists.
The pilot counts one route per shard to tell whether a shard is empty.
It does not start a browser, run a build, or load hook scripts.
If a shard has work or the plan names `hooks`, the command refuses the run.

## Browser implementation

- Run the packed Browser package on real consumer inputs and verify the result against the consumer's stated requirements.
- When choosing between designs, compare setup steps and run time on the same inputs.

The Checks record is evidence, not a required interface or a parity gate.
Browser defines its own commands, config, reports, and CI entry points.
The pilot does not add Checks shims or aliases, and does not authorize publishing.
