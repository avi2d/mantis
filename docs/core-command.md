---
kind: reference
---
# Core command

The `mantis` command runs Core gates with Bun.
Gates that check committed files also need Git and a repository root.

## Install from npm

Run this command in your repository:

```sh
npm install --save-dev @avi2dg/mantis
```

Commit `package.json` and your lockfile.
The release workflow publishes Core and Browser together under the Mantis release version, so Dependabot and Renovate can raise Core like any npm dependency.
Core declares no install scripts, so an install with scripts disabled works.

## Install from a Core release

To pin Core to one Mantis commit, install it from a versioned tarball in the public [Mantis releases](https://github.com/avi2d/mantis/releases).
Choose an immutable release tagged `core-0.0.0-g<SOURCE_COMMIT>`.
The full Git commit SHA is both in the tag and in the package version.

Set `CORE_COMMIT` to the full SHA from that release, then run these commands in your repository:

```sh
CORE_VERSION="0.0.0-g${CORE_COMMIT}"
CORE_URL="https://github.com/avi2d/mantis/releases/download/core-${CORE_VERSION}/avi2dg-mantis-${CORE_VERSION}.tgz"
bun add --dev "$CORE_URL"
```

Commit `package.json` and `bun.lock`.
The manifest pins the URL, and Bun records the tarball's SHA-512 integrity in `bun.lock`.
In CI, run `bun install --frozen-lockfile` before `bunx --no-install mantis --help` or any Core check.
Neither download needs a GitHub token.

The release also holds a `.tgz.sha256` file for verifying the downloaded tarball and a `.tgz.provenance.json` file with the source commit and build run.
The `public-install` job in that run checks the public bytes and runs the installed command in a separate runner.

### Publish a Core release

Enable immutable releases in the repository settings before running the `core-release` workflow on `main`.
The workflow packs the commit selected by that dispatch.
It fails if the published release is not immutable.
If the tag already has a published immutable release, the workflow checks the public install without replacing assets.
If a run leaves a draft release, use **Re-run failed jobs** on that run to reuse its packed files and build provenance.
The workflow uploads only missing assets and refuses to publish the draft if an uploaded asset differs from those files.
Check the `public-install` result before sharing the URL with a consumer.

## Commands

| Command | Work |
| --- | --- |
| `mantis check <gate>` | Runs only the named gate on committed files. |
| `mantis check pr-description [body.md]` | Checks the headings and any no-mistakes Validation record in a pull request description. |
| `mantis source <package> <repository> <tag-template> [manifest]` | Links a read-only Git checkout to `repos/<package>` for the installed package version. |
| `mantis lint` | Runs the union of the chosen profile and the gates named in `lint.gates`. Each gate runs once. An empty suite is a refusal. |
| `mantis --help` | Lists commands and gates without reading Git or config. |

## Scope

`mantis check <gate>` and `mantis lint` accept `--scope tree` or `--scope change` and `--base <ref>`.
Flags also accept `--scope=tree` and `--base=<ref>`.

Tree scope reads tracked files at `HEAD`, without staged, unstaged, or untracked changes.
Core uses tree scope when no base is supplied and refuses a base with explicit tree scope.

Change scope compares `HEAD` with the unique merge base of the base ref and `HEAD`.
A base alone selects change scope, and explicit change scope requires a base.
Core refuses unresolved refs, shallow history, unrelated histories, ambiguous merge bases, and unreadable diffs.

## Dependency source

Run this command at the repository root after installing the package:

```sh
mantis source effect https://github.com/Effect-TS/effect.git 'effect@{version}' packages/effect/package.json
```

Core reads the version from `node_modules/effect/package.json` and substitutes it for `{version}` in the tag.
Use an unscoped package name and an HTTPS or file URL.
The last argument names the manifest relative to the tagged repository root and defaults to `package.json`.
Ignore `repos/*` in Git and exclude the directory from tools that follow links.

Core records the first commit for each repository URL and tag under `$XDG_CACHE_HOME/mantis/sources`.
The cache home defaults to `~/.cache`.
A cached checkout needs no network access.
Core checks the commit, tag, package version and working tree, including ignored files.
It removes owner write access but rejects group or other write access.
Deleting the checkout alone keeps the recorded commit, so a moved tag still fails on the next fetch.

If Git cannot list remote tags on a cache miss, Core drops the link and exits 0.
Outside a Git checkout, Core skips the command and exits 0.
In either case, read the installed package under `node_modules`.
A missing tag, changed checkout or version mismatch drops the link and exits 2.
Core never replaces a regular file or directory at the link path.
Neither `mantis lint` nor installing Core runs this command.

## Pull request description

`mantis check pr-description` reads `pull_request.body` from the GitHub event file at `GITHUB_EVENT_PATH`.
To check a Markdown file instead, pass its path as the argument.
The check does not read Git or `mantis.core.json`, and `mantis lint` does not run it.

Each heading in the [PR format reference](https://github.com/avi2d/skills/blob/main/library/writing/references/pr-format/SKILL.md) must appear exactly once as a top-level Markdown heading of level two, in the listed order.
Other headings may appear between the required ones.
When present, a no-mistakes owned appendix must follow the author headings and contain one attestation naming a commit SHA as its head.
An appendix that opens with a `<details>` block summarised `Validation` must hold only that one closed block.
An appendix without that block, as current no-mistakes releases publish it, passes on its ownership markers, digest, and attestation.
The check reads ownership markers and the Validation summary only from top-level HTML blocks, so examples in code are ignored.
It reads Windows line endings, which GitHub web edits store, as plain newlines.
The check rejects duplicate, malformed, or edited ownership records using their SHA-256 digest.
The digest detects changes but does not authenticate the publisher or verify the attestation against the pull request head.
Exit 0 means the description passes.
Exit 1 lists heading or Validation record findings.
Exit 2 means the check could not read a Markdown file or a valid pull request event.
A null event body counts as an empty description.

To add the check to GitHub Actions, [install Core from npm](#install-from-npm) in a job with Bun available.
In your repository, run the command below in a workflow that triggers on `pull_request` events of types `opened`, `edited`, `synchronize`, and `reopened`.
GitHub sets `GITHUB_EVENT_PATH` for the job.

```sh
bunx --no-install mantis check pr-description
```

## Comments

The gate checks regular files with extensions `.js`, `.jsx`, `.mjs`, `.cjs`, `.ts`, `.tsx`, `.mts`, and `.cts`.
It reads the full file to tell comments from strings and reports only added or modified comments in change scope.
It ignores deleted files and unchanged comments in a rename.
Unreadable source is a refusal.

| Rule | What it reports |
| --- | --- |
| `suppression` | TypeScript suppression directives and disable or ignore directives for ESLint, Oxlint, Stylelint, Biome, Prettier, and jscpd. |
| `record-pointer` | Decision record references, issue and pull request references, and ticket keys with a configured prefix. |
| `doc-block` | Comments that open with `/**`, except license headers. |

Record pointers include uppercase `ADR-3` or `ADR 3`, `docs/adr` paths, `owner/repo#12`, and full issue or pull request URLs.
Issue numbers need a repository name or an issue context such as `issue #12`, `PR #12`, `fixes #12`, or `closes #12`.
The gate accepts ordinary prose such as `#000 on #fff`, `step #2 runs first`, and `adr 3 of the ladder`.

## Docs

The gate checks Markdown links and images in tracked `.md` files, including links that use reference definitions.
A relative path starts at the source file's directory, and a path that starts with `/` starts at the repository root.
Markdown fragments match GitHub heading anchors or explicit HTML anchors.
A link to a tracked submodule or symbolic link passes without a fragment and is broken with one.
The gate does not follow a symbolic link or read a submodule, so a path inside a submodule is broken.
The gate does not fetch external URLs or require any page by default.

Tree scope checks all local links.
Change scope reports newly broken links, including links in unchanged files that point at a deleted file or anchor.

To check a document's outline, assign a template to its path in `docs.templates`.
The gate checks the title and the required sections in template order.
Change scope checks the outline when the assigned document or the assignments change.
Both scopes refuse missing assigned documents.

The package exports Markdown files at `@avi2dg/mantis/templates/*.md`.
Available templates are `readme`, `changelog`, `adr`, `vision`, `explanation`, `how-to`, `reference`, and `tutorial`.
Each template shows its prompts in square brackets, such as `[Project name]`, for you to replace.
Installing Core does not copy templates into your repository.

## Decision record index

The `adr-index` gate checks the tracked index at `adrIndex.index` against the Markdown files directly in `adrIndex.directory`.
The index must link to each record once, in path order.
The index itself and nested files are not records.
Change scope checks the full index when the declaration, index, or records change.

## Copy

The `copy` gate checks the sentence length of text in declared tracked Markdown and HTML files.
It counts words in prose, not link destinations, code, styles, or scripts.
In Markdown, it also skips the text inside inline HTML `<code>`, `<kbd>`, and `<samp>` elements.
Each Markdown or HTML table cell is checked on its own.
It reads HTML as written and does not build a site or apply a stylesheet.
A sentence can use the full word limit.

Both scopes refuse an input pattern that matches no tracked file of the supported types.
Patterns use repository-relative paths with optional `*`, `**`, and `?` wildcards.
Change scope checks whole changed files and rechecks all selected files when the policy changes.

## CSS size

The `css-size` gate counts physical lines in declared tracked CSS files.
Empty files have zero lines, blank lines count, and a line ending after the last line does not add another line.
A file can use the full line limit.
The gate uses the same pattern and change-scope rules as `copy`.

## Native suppressions

The `suppressions` gate reads tracked `oxlint-suppressions.json` and `stylelint-suppressions.json` files at the repository root.
It does not run either linter or write suppression files.
Tree scope reports each positive count.
Change scope reports new or larger counts for each tool, file, and rule.
A file renamed in the change is compared with the counts at its old path.
A missing native file provides no counts.
If neither snapshot has a native file, the gate skips.

## Repetition

Install jscpd 5.4 alongside Core and commit a root `.jscpd.json`.
Run `mantis check repetition --base <ref>` to report files with more repeated lines than at the merge base.
Core counts each repeated line once per file and follows Git renames.
A decrease in one file does not cancel an increase in another.
Without a base, Core reports every file with repeated lines.
Each finding lists both file paths and line ranges for every matching pair in that file.

Core uses the jscpd settings at HEAD for both scans.
Set native scan options such as `path`, `format`, `ignore`, `minLines`, and `minTokens` there.
The `typescript` format does not include `.tsx` files.
List both `typescript` and `tsx` to scan both formats.

```json
{
  "path": ["src"],
  "format": ["typescript", "tsx"],
  "ignore": ["**/*.d.ts"]
}
```

Paths must stay inside the repository.
Core reports the file count and formats that jscpd analyzed at HEAD and, in change scope, at the merge base.
If no configured paths have regular files at HEAD, Core refuses before scanning and lists those paths.
If jscpd analyzes no files at HEAD, Core refuses the scan and shows the path and format filters.
The refusal also notes that ignore rules and size limits can exclude files.
A path missing at the merge base contributes no files.
Core scans committed regular files, not symlinks, submodules, or working edits.
Use `ignore` in `.jscpd.json` to exclude tracked files.
Core does not apply `.gitignore`.

Core chooses the JSON reporter and uses growth instead of jscpd's `threshold` or `exitCode`.
If jscpd fails, Core names the snapshot and shows the error when it can do so without printing source code.
Keys outside Core's scan and report options stop the gate.
Use the native jscpd command for other modes, such as semantic scans, history, or saved baselines.
Other Core gates do not need jscpd.

## Secrets

Run `mantis check secrets` to scan tracked HEAD files with Gitleaks.
Tree scope does not read the index, working edits, untracked files, or commit messages.
The gate does not follow symlinks or read submodule contents.

Run `mantis check secrets --base <ref>` to scan patches and messages in the commit range, including secrets added and later removed.
Core scans two-parent merge resolutions and refuses merges with more than two parents.
Use Git 2.36 or later for change scope.

The gate uses Gitleaks' built-in rules, not repository rules or private packs.
Findings name the rule and location without including the match.
On first use, Core downloads and verifies the pinned Gitleaks release.
It verifies the cached binary before reuse.
An unavailable binary or a failed scan is a refusal.

## Advisories

Run `mantis check advisories` to scan the committed root `bun.lock`.
Core refuses a missing lockfile or a lockfile that is not a regular file.
OSV-Scanner checks the resolved package versions against the OSV database.
It does not use the repository's OSV ignore policy or run dependency resolution.

Run `mantis check advisories --base <ref>` to report package and advisory ID pairs that are new since the merge base or no longer acknowledged.
The gate skips a range when neither `bun.lock` nor its acknowledgement policy changed.

To accept an advisory through a specific date, add an entry to `advisories.acknowledgements` in `mantis.core.json`.
Set `package`, `id`, `expiresOn` in `YYYY-MM-DD` format, and a nonblank `reason`.
Use one entry per package and advisory ID pair.
An acknowledgement lasts through the named UTC date.
If the advisory still applies after the date, Core reports the expired acknowledgement.

On first use, Core downloads and verifies the pinned OSV-Scanner release.
It verifies the cached binary before reuse.

OSV-Scanner runs in [offline mode](https://google.github.io/osv-scanner/usage/offline-mode/), so no package names or versions leave the machine.
Core has OSV-Scanner download the public npm advisory database into the Core cache.
Before each scan, OSV-Scanner compares the cached database with the published checksum and downloads it again when they differ.
To scan with your own local OSV database and no download, set `OSV_SCANNER_LOCAL_DB_CACHE_DIRECTORY`.
An unreachable or unusable database, an unavailable binary, or a failed scan is a refusal.

Core keeps the scanners and the database in `$XDG_CACHE_HOME/mantis-core`, or `~/.cache/mantis-core` when `XDG_CACHE_HOME` is not set.

## Config

Core reads optional `mantis.core.json` from `HEAD` in either scope.
It refuses unknown fields and duplicate gate names.

| Key | Value |
| --- | --- |
| `lint.profile` | The optional `standards` profile enrolls `comments` and `docs`. It adds no template assignments or tracker prefixes. |
| `lint.gates` | An array of gates to run with `mantis lint`. Run `mantis --help` for the available names. |
| `comments.generatedFiles` | Exact paths from the repository root, not globs. The comments check skips these files before parsing in both scopes. Other checks still read them. |
| `comments.trackerKeyPrefixes` | An array of prefixes such as `["TASK"]`. Each prefix starts with a letter and can contain ASCII letters, digits, underscores, and hyphens. |
| `adrIndex.directory` | The repository-relative directory that holds the records. |
| `adrIndex.index` | The repository-relative path to the Markdown index. |
| `advisories.acknowledgements` | Package and advisory ID pairs with an expiry date and a reason. |
| `copy.inputs` | A nonempty array of patterns for tracked `.md`, `.html`, or `.htm` files. |
| `copy.maxSentenceWords` | A positive integer word limit. |
| `cssSize.inputs` | A nonempty array of patterns for tracked `.css` files. |
| `cssSize.maxLines` | A positive integer line limit. |
| `docs.templates` | An array of `{ "path": "guide.md", "template": "reference" }` assignments. Assign each path at most once. |

The package exports the editor schema at `@avi2dg/mantis/config.schema.json`.

## Results

| Exit | Stream | Meaning |
| --- | --- | --- |
| 0 | stdout | Help, a pass, or a skip with its reason. |
| 1 | stdout | Findings with a rule, path, and fix. The output includes a line when the gate knows one. |
| 2 | stderr | A refusal with the reason the command could not finish. Lint still writes any findings to stdout. |

## Native Knip preset

The optional `@avi2dg/mantis/knip` export provides `unusedSymbols`.
The preset reports unused exports and unused exported types.
Install Knip 6.48 in your repository and run `npx --no-install knip`.
The `mantis` command does not run Knip.

For a project policy, use `defineConfig` from the same export in `knip.config.ts`.
The `typescript` preset checks unused files, exports and types and adds `dependency-cruiser.config.ts` as an entry.
The `bun-test` preset adds test entries under `tests/` that end in `.test.ts` or `.test.tsx`.
The helper combines these entries and checks with your own.

```ts
import { defineConfig } from "@avi2dg/mantis/knip";

export default defineConfig({ presets: ["typescript", "bun-test"], entry: ["src/index.ts"] });
```

For symbols alone, spread `unusedSymbols` into `knip.config.ts`.
Use Knip's [native configuration](https://knip.dev/reference/configuration) to choose the entry points and project files.

```ts
import { unusedSymbols } from "@avi2dg/mantis/knip";

export default {
  ...unusedSymbols,
  entry: ["src/index.ts"],
  project: ["src/**/*.ts"],
};
```

## Native Oxlint preset

The optional `@avi2dg/mantis/oxlint` export builds an Oxlint config.
Install Oxlint 1.95 in your repository to use the preset.
Run Oxlint with your own file arguments, ignores, and built-in rules.
The `mantis` command does not run Oxlint.

Select policies with `presets` or name individual rules in native overrides.
Native overrides run after preset overrides.

```ts
import { defineConfig } from "@avi2dg/mantis/oxlint";

export default defineConfig({
  presets: ["typescript", "effect", "bun-test"],
  effect: { excludeFiles: ["src/host/**"] },
});
```

| Preset | Checks |
| --- | --- |
| `typescript` | Type-aware TypeScript, data shape and complexity. Install `oxlint-tsgolint` for type information. |
| `effect` | Error channel escapes in TypeScript. Outside tests and `effect.excludeFiles`, also rejects throws, try blocks, synchronous Node calls, async functions, new promises and process exits. |
| `bun-test` | Requires an assertion in tests under `tests/` or files ending in `.test.ts` or `.test.tsx`. |
| `astro` | Checks Astro component logic and permits side-effect imports in components. |

The TypeScript preset limits source files to 400 lines and functions to 100 lines and 30 statements.
The cognitive complexity limit is 15 and the nesting depth limit is 4.
Tests allow 600 lines per file and 50 statements per function with no function length limit.

To select individual Mantis rules, put each one in an Oxlint override with explicit `files`.
Use `excludeFiles` to narrow an override.
To enable a rule, set its severity in the override's `rules`.
No Mantis rule is on by default.

```js
import { defineConfig } from "@avi2dg/mantis/oxlint";

export default defineConfig({
  ignorePatterns: ["dist/**"],
  overrides: [
    {
      files: ["src/**/*.ts"],
      rules: { "readability/cognitive-complexity": ["error", { max: 12 }] },
    },
    {
      files: ["tests/**/*.test.ts"],
      rules: { "bun-test/require-assertion": "error" },
    },
  ],
});
```

| Rules | What they check |
| --- | --- |
| `readability/cognitive-complexity` | A function or static block exceeds the positive integer `max` you supply. |
| `readability/thin-astro` | An Astro frontmatter or script block contains logic beyond imports, types, and prop reads. |
| `effect-channel/no-throw`, `effect-channel/no-try-catch` | Code throws or catches an exception outside the Effect error channel. |
| `effect-channel/no-error-channel-escape` | Selected Effect combinators discard errors or recover from defects and interruptions. |
| `data-shape/readonly-collection-param` | A mutable array, map, or set parameter is used without mutation. |
| `data-shape/schema-twin` | A TypeScript object type repeats independently declared fields of an Effect Schema. |
| `data-shape/no-reduce-accumulator-copy` | An array or object reducer copies its accumulator on each step. |
| `data-shape/no-shell-in-strings` | A string or a list of strings holds 5 or more lines that read as shell code. |
| `bun-test/require-assertion` | A selected Bun test has no `expect` matcher in its callback or a local helper. |

The plugins inspect syntax.
You do not need to install Effect, Astro, or a test runner to use them.

## Native dependency-cruiser preset

The optional `@avi2dg/mantis/dependency-cruiser` export is a native dependency-cruiser config.
It reports an error named `no-circular` when imports form a cycle.
It does not follow imports into `node_modules`, so a cycle inside an installed package is not reported.
Install dependency-cruiser 18.9 and run its CLI with your own paths and config.
The `mantis` command does not run dependency-cruiser.

To check TypeScript project boundaries, import the config helper instead of the cycle-only JSON preset.

```ts
import { defineConfig } from "@avi2dg/mantis/dependency-cruiser/config";

export default defineConfig({
  presets: ["typescript"],
  devOnly: ["^scripts/"],
  builtInModules: ["bun"],
});
```

The preset checks module and folder cycles, orphan modules, unresolved imports and inaccessible deep imports.
It rejects imports of development or undeclared dependencies and relative paths into other workspace packages or installed modules.
Tests and config files may import development dependencies.
Use `devOnly` and `orphans` to add path expressions for development code and standalone entry points.
Use `builtInModules` for modules supplied by the runtime.
The helper appends native `forbidden` rules and accepts resolver settings in `options`.

For cycle checks alone, import the JSON preset in `.dependency-cruiser.mjs`:

```js
import preset from "@avi2dg/mantis/dependency-cruiser" with { type: "json" };

export default {
  ...preset,
  options: { ...preset.options, exclude: { path: "^dist/" } },
};
```

Run `npx --no-install depcruise --config .dependency-cruiser.mjs src` to check the imports in `src`.

## Native Stylelint preset

The optional `@avi2dg/mantis/stylelint` export is a shared Stylelint config.
It uses built-in rules and requires Stylelint 17.16, with no plugins.
Install Stylelint in your repository and extend the preset from your `.stylelintrc.json`:

```json
{
  "extends": ["@avi2dg/mantis/stylelint"]
}
```

| Rule | What it reports |
| --- | --- |
| `color-no-invalid-hex` | A hex color with invalid digits or length. |
| `no-duplicate-selectors` | A selector repeated in the same context. |

Run Stylelint with your own file arguments and ignores.
To turn off a preset rule, set it to `null` in your config's `rules`.
The `mantis` command does not run Stylelint.

## Package check

`bun run check:core-pack` installs the archive in a scratch directory and reports its files, installed npm graph, and config decoder size.
The check runs the installed `mantis` bin without any preset files or optional peers.
Separate npm consumers run the installed Oxlint, Stylelint and dependency-cruiser with their packed presets.
Another consumer runs native jscpd and the installed `mantis check repetition` against the same duplicate fragments.
Another npm consumer runs the installed Knip with the packed preset.
The Linux job runs on pull requests, including docs-only changes.
The macOS job runs on `main`, not on pull requests.
The CI `checks` job requires both pack jobs when they run.
