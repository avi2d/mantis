---
kind: reference
---
# Core acceptance

This record covers the Manus `ci / static` pilot at the revisions below.
It describes a migration experiment, not requirements for new tools. Use [the vision](../VISION.md) to decide what belongs in Mantis.
The installed tarball passed on the job's real files and failed the pilot job on the same synthetic finding as Checks.
This verdict does not replace the whole job or approve publishing.

## Job and revision

The `static` job in [Manus CI](https://github.com/avi2d/manus/blob/a0b94415090e06da483b67e6553b9e74c4c27a5d/.github/workflows/ci.yml) validates workflows and source, checks that the build leaves no tracked changes, and typechecks.
The pilot used the head and base of the [Manus board components pull request](https://github.com/avi2d/manus/pull/20).
The [hosted static job](https://github.com/avi2d/manus/actions/runs/47335238513/job/145049095054) passed on that head.

| Input | Value |
| --- | --- |
| Manus head | `a0b94415090e06da483b67e6553b9e74c4c27a5d` |
| Manus base and merge base | `4110ade4ae73063eea8e2bfa4fad32e9715008be` |
| Checks | `@avi2dg/checks` from the [Manus lockfile](https://github.com/avi2d/manus/blob/a0b94415090e06da483b67e6553b9e74c4c27a5d/bun.lock) |
| Core | `@avi2dg/mantis@0.0.0` packed from Mantis `64b7e040b5deaf6d53df46df86bcff82b3468265` |
| Local tools | Linux x86-64, [Bun at the Manus pin](https://github.com/avi2d/manus/blob/a0b94415090e06da483b67e6553b9e74c4c27a5d/.bun-version), Git 2.54.0, and npm 11.19.1 |

The local run used a full disposable clone and pinned its `origin/main` to the pull request base.
Checks resolved that ref from a local pull request event file.
Core used the same base commit explicitly.
Neither run used a private secrets pack.
The local job did not call the draft cancellation step.

## Inputs and verdicts

The real diff added 14 paths, modified 17, and deleted one.
Checks ran all 16 applicable lint gates because the diff included the lockfile and config paths.
The Git diff, Git command traces, and gate reports distinguish the paths in the range from the files each gate read.

| Check | Checks on the real head | Core on the real head or pilot config |
| --- | --- | --- |
| Comments | Passed. The diff added 1,128 lines across 31 paths. The gate read 24 TypeScript files with added lines. | Passed. Core parsed the same 24 committed TypeScript files and judged comments touched by the diff. Neither gate read the deleted `src/ui.tsx`. |
| Docs | Passed. The gate judged two changed docs, references in ten living docs and agent files, and repository-wide structure. | Passed. Core compared local links in 11 committed Markdown files at the head with ten at the base. It did not enforce Checks' prose or repository layout rules. |
| CSS size | Passed. Checks read `src/board.css` from the clean checkout with its 400-line limit. | Passed. The pilot declared the same 400-line limit for the same 117-line committed file and used tree scope. Core does not choose a limit. |
| Native suppressions | Passed with zero counts at the head. Both native files were absent at both revisions. | Skipped with exit 0 and named the missing inputs. |
| Secrets | Passed. Checks scanned patches and messages for ten commits, including a two-parent merge, with the kit rules. | Passed on the same ten commits with Gitleaks' built-in rules. Core does not load private rules. |
| Advisories | Deferred. Checks selected `bun.lock` but left the scan to its scheduled run. | Passed. Core compared the two committed lockfiles using OSV-Scanner and the npm advisory database. It reported no new unacknowledged advisories. |

The Core gates in this comparison do not enroll gates based on a change shape or read a pull request event.
They read committed inputs rather than allowing working edits or untracked paths to select work.
The pilot did not assign document templates, configure a decision record index, or set a copy budget.
Manus did not declare a Checks copy policy or frontend syntax policy for this job.

## Job exits

| Local job | Clean input | Synthetic finding |
| --- | --- | --- |
| Original `static` commands | Exit 0 on the real pull request head. | Exit 1. `checks-comment-gate` was the only failed lint gate. |
| Core pilot commands | Exit 0 on the real head plus a commit that declared the pilot gates and CSS limit. | Exit 1. Core reported `comments [doc-block]` at the same path and line. |

The negative run used the same synthetic commit and base for both jobs.
The commit added a doc block at `src/components/ui/label.tsx:23` without changing executable code.
Oxlint passed before both comment gates rejected the file, so an unrelated failure did not explain either exit.

## Reproduce the comparison

1. Export `packages/core` and `packages/shared` from the Mantis revision above into a scratch workspace with `"workspaces":["packages/*"]`.
1. Run `bun install --ignore-scripts` in that workspace.
1. Run `npm pack --pack-destination "$scratch"` in the workspace's `packages/core`.
1. In a full disposable Manus clone, set `head` and `base` to the commits above.
1. Run `git checkout --detach "$head"` and `git update-ref refs/remotes/origin/main "$base"`.
1. Run `bun install --frozen-lockfile` in Manus.
1. Run `npm install --prefix "$PWD/.git/core-pilot" --no-save --no-audit --no-fund "$scratch/avi2dg-mantis-0.0.0.tgz"` in Manus.
1. Run the commands below from the clone root.

Set `scratch` to an absolute path outside both checkouts.
Use a scratch `HOME`, `TMPDIR`, and `XDG_CACHE_HOME` for the local checks.
Leave `CHECKS_SECRETS_PACK` and `OSV_SCANNER_LOCAL_DB_CACHE_DIRECTORY` unset.
The scanner downloads and the advisory database need network access.

```sh
export GITHUB_EVENT_NAME=pull_request
export GITHUB_EVENT_PATH="$scratch/manus-pr.json"
mantis="$PWD/.git/core-pilot/node_modules/.bin/mantis"
event() {
  jq -n --arg head "$(git rev-parse HEAD)" --arg base "$base" \
    '{pull_request:{number:20,base:{ref:"main",sha:$base},head:{sha:$head}}}' \
    > "$GITHUB_EVENT_PATH"
}
checks_job() {
  bunx --no-install checks-workflows &&
  bun run lint &&
  bun run build &&
  git diff --exit-code &&
  bun run typecheck
}
core_job() {
  bunx --no-install checks-workflows &&
  bunx --no-install oxlint &&
  "$mantis" lint --base "$base" &&
  "$mantis" check css-size --scope tree &&
  bun run build &&
  git diff --exit-code &&
  bun run typecheck
}
event
checks_job
for gate in comments docs suppressions secrets advisories; do
  "$mantis" check "$gate" --base "$base"
done
```

Commit this `mantis.core.json` in the disposable clone, then run `event` and `core_job`.

```json
{
  "lint": {
    "profile": "standards",
    "gates": ["suppressions", "secrets", "advisories"]
  },
  "cssSize": { "inputs": ["src/board.css"], "maxLines": 400 }
}
```

Add the synthetic finding with `printf '\n/%s%s\n' '** Synthetic comment finding. ' '*/' >> src/components/ui/label.tsx`.
Commit it using the identity in the Manus manifest so the Checks commit identity gate does not fail on the fixture.
Run `event`, then run `checks_job` and `core_job` separately and check for exit 1 from each.
Use `git diff --numstat "$base" "$head"` for the real range and `git ls-tree -r --name-only "$head"` for its tracked inputs.

## Installed package footprint

The package-only comparison used separate empty Bun projects.
Each installed just the package named below with `bun add`, including the dependencies and platform packages Bun resolved.
The counts include the selected package itself.
The byte totals sum the lengths of regular files in `node_modules`, not disk blocks, symlink targets, manifests outside `node_modules`, or scanner caches.

| Package | Installed package locations | Other package locations | Installed file bytes |
| --- | ---: | ---: | ---: |
| Checks 0.122.1 | 163 | 162 | 532,950,488 |
| Core tarball | 1 | 0 | 827,507 |

Count locations with `find "$modules" -type f -name package.json | grep -Ec '/node_modules/(@[^/]+/)?[^/]+/package\.json$'`, where `modules` is the absolute `node_modules` path.
Sum the same directory with `find "$modules" -type f -printf '%s\n' | awk '{s+=$1} END {printf "%.0f\n", s}'`.

The Core archive was 225,277 bytes and contained 37 files.
In the separate npm install, `npm ls --all --parseable` listed the consumer and Core, with no dependencies or optional peers installed.
The installed Core package directory in Manus held 827,412 file bytes.
These totals do not estimate the savings from removing Checks from Manus because Manus declares some of those peers itself.

## Paired command timings

The runs used the installed bins and the same clean Manus head and base.
Each run started a new process.
The first comments run was a first invocation, not a cold filesystem test.
The cold secrets runs started with separate empty scanner caches.
Warm secrets runs reused the binaries, both Gitleaks 8.30.1 with the same SHA-256.
The operating system's caches were not reset.

| Installed command | First or cold wall seconds | Warm wall seconds, in run order | Exit |
| --- | ---: | --- | ---: |
| `./node_modules/.bin/checks-comment-gate "$base" "$head"` | 0.53 | 0.58, 0.69, 0.52 | 0 |
| `"$mantis" check comments --base "$base"` | 0.31 | 0.31, 0.32, 0.36 | 0 |
| `./node_modules/.bin/checks-secrets "$base" "$head"` | 3.16 | 2.20, 2.45, 2.18 | 0 |
| `"$mantis" check secrets --base "$base"` | 3.61 | 1.78, 1.71, 1.83 | 0 |

Use `/usr/bin/time -f '%e' -o "$scratch/wall-seconds" command` for each invocation after returning the clone to the real head.
Use a new `HOME` for Checks and a new `XDG_CACHE_HOME` for Core before the first secrets invocation.
Keep those directories for the warm runs.
The paired runs measure these commands, not a speed gain for the job.
Checks deferred advisories, so there is no paired advisory scan timing.

## Decisions and remaining work

### Decided by the person

- Compare one real static job before accepting Core.
- Do not change the consumer's live job or publish the package.

### Decided by the agent

- Use Manus `ci / static` because its `checks-lint` step exercises both tree and range checks on the real pull request.
- Keep the native Oxlint, workflow validation, build, tracked diff, and typecheck steps in the pilot so the changed verdict comes from the Core command.
- Accept the compared Core gates because both jobs passed clean inputs and rejected the synthetic finding at the same path and line.

### What is left

- Prove that a future Core repetition gate detects growth with Manus's jscpd config on the base and head.
- Before removing its Checks step, Manus needs to keep or replace the policies the pilot did not run.
  These include test layout, commit identity, lint coverage, and unused code and import checks.

Manus's live job is unchanged.
No package was published.
