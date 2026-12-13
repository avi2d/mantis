---
kind: explanation
---
# Mantis architecture

How can an editor check an edit and CI check a commit without implementing the same rule twice?
Both supply evidence to one rule and receive the same structured result.
Only the caller that needs Git pays for it.

This is the design for the rebuild, not a description of a published interface.

## Reasoning

Harness creates a temporary repository and two commits to check a proposed edit with the published CLI.
The comment rule needs the text and the change, not the repository.
Separating those inputs from Git lets the editor call the rule directly while CI still checks committed evidence.

### From input to verdict

| Responsibility | Owns | Does not own |
| --- | --- | --- |
| Rule | The evidence it requires, the comparison and the findings | Git, file access, terminal output or permission to write |
| Input adapter | Reading a proposed edit, a committed tree, history or a built site | Choosing the project's exceptions or deciding the verdict |
| Execution | Selecting checks, validating their settings and sharing identical work within a run | Inferring policy from the repository layout |
| Interface | Mapping a caller's request to checks and presenting their results | Reimplementing the rule or parsing another interface's text |

These are responsibilities, not four packages.
Core serves file and repository checks.
Browser installs separately because a project checking comments has no use for Chromium.
Shared implementation stays private.
Native presets supply rules in the format a tool already reads.
The project runs the tool.

## The first rule across two callers

Harness needs to decide whether to allow a proposed edit, including outside a Git checkout.
It supplies the logical path, original and proposed text, and applicable settings.
The Git adapter supplies equivalent evidence for a committed change.
Neither caller needs the other to run.

The comment rule needs the full source to tell comments from strings.
Change scope judges new or modified comments, not every comment in a touched file.
Both callers must agree on changed comments, renames, generated paths, tracker keys, and license headers.
The same offending comment must yield the same rule, path and line.
Harness controls access to the original file and makes the write decision.

A single check validates its own settings.
A separate whole-configuration check rejects unknown keys and invalid settings in CI.
Malformed input or invalid settings for the requested check must never turn into a pass.

### Why validation depends on the question

`mantis check config` checks the optional `mantis.core.json` at `HEAD`.
The [configuration check](../src/config.ts) validates the settings defined by Core 0.3.0 without running the listed checks.
It reports malformed JSON or an invalid setting as a finding because the file itself is under review.
The command skips an absent file and refuses a file it cannot read.

`mantis check comments` uses the same [comment schema](../src/comments/settings.ts) but ignores unrelated sections.
It refuses malformed JSON or invalid comment settings because it cannot determine which policy applies.
An invalid CSS line limit does not prevent the [comment check](../src/comments/check.ts) from reporting a suppression.
The [settings tests](../tests/settings.test.ts) exercise both outcomes on the same input.
The [installed command tests](../tests/installed.test.ts) check that staging a fix does not change the result for a commit.

### Comment evidence

The logical path is relative to the project root and retains the actual directory and extension.
An adapter that uses a temporary name must not let it replace this path in policy decisions or findings.
The rule needs no physical path, repository root or permission to write.

| Request | Evidence | Expected scope |
| --- | --- | --- |
| Whole file | Path and full text | All comments in the file |
| Addition | Destination path and proposed text, with no original file | All comments in the new file |
| Edit | Path, original text and proposed text | Comments touched by additions, replacements or deletions within a multiline comment |
| Rename | Both paths and both texts | Reevaluate the destination policy and check the affected comments |
| Deletion | Original path and no destination | Skip because there is no proposed source |

An absent file and an empty file are distinct.
The [comparison](../src/comments/changes.ts) matches parsed comments by text, comment kind, and license status.
It uses surrounding code to tell repeated copies apart.
Deleting a line inside a comment changes it.
Editing code beside an otherwise unchanged comment does not.
Report the opening line of the comment in the proposed text, counting from one.
A parse error on an applicable file is a refusal.
An exact generated path can skip parsing only if the caller's effective policy allows the exclusion.
A skip is not permission to write.

### Why line changes alone miss violations

Removing the delimiters of a template literal can turn a line of string text into a suppression without touching that line.
Inserting code before a license block can turn the block into an ordinary documentation comment.
The [edit tests](../tests/comment-changes.test.ts) cover both cases.

The rule parses the proposed source first.
If there are no violations, it needs no original parse.
Otherwise, an edit to an applicable source needs a readable original to distinguish an old violation from a new one.
If that comparison is impossible, the rule refuses the check.
A rename from an excluded path to an applicable one requires a whole-file check.

### Comparison with the published CLI

Harness at `e8869cb` and the installed CLI agreed on eight of nine edits from the [Core package fixtures](https://github.com/avi2d/mantis/blob/13823df673e6c6cb55b840ebcbe7a5233e1bd9b6/scripts/core-pack-fixtures.ts).
Each Harness target lacked Git metadata and installed dependencies.
For the CLI, a separate repository held the same original and proposed text in consecutive commits.
The comparison used the write decision, or the rule, logical path and line for each violation.
Harness does not distinguish a pass from a skip at this boundary.

| Input | Observation |
| --- | --- |
| A suppression after a string containing the same text | Both reported only line 2. |
| A license header and a separate JSX text case | Both allowed each file. |
| A template expression and a comment carrying a record reference | Both reported three violations across two lines. |
| A configured tracker prefix | Both reported the pointer on line 1. |
| Unparseable source | Both refused. |
| An edit below an existing suppression | Neither reported the unchanged suppression. |
| An unparseable declaration listed as `types/generated.d.ts` | Git skipped it and Harness refused it. |
| The same declaration at `other/generated.d.ts` | Both refused. |

Harness forwards tracker prefixes but not the generated path list and uses a synthetic filename.
The two checks therefore received different policy and path inputs.
The same comparison with the installed rebuild at `1468254` and the Harness extension at `403e2e1` reproduced the difference.
Removing the generated path from the Git policy made both callers refuse the same declaration.
A repository's list of generated files does not grant permission to edit them.

## Evidence and cost

| Question | Required evidence | Mistake to reject |
| --- | --- | --- |
| Did the edit introduce a banned comment? | Full proposed source and the original for comparison when needed | Treating a string as a comment or reporting unchanged text |
| Did a link break? | Documents, headings and target paths at both revisions | Missing a broken link in an unchanged document |
| Did duplication grow? | Comparable reports for the selected inputs under the same policy | Scanning changed files alone and missing a match elsewhere |
| Did a commit expose a secret? | Every relevant patch, including merge changes | Looking only at the final diff |
| Did a built page regress? | The declared build, routes and browser settings | Skipping Markdown that produces a page |

A run may reuse a report only when the inputs, paths, settings and tool identity match.
Reusing a report must preserve refusals, including a scanner that analyzed no files.
A project's declared policy determines whether a route or file is irrelevant.

### What a comment run can share

The [Git adapter](../src/git/comments.ts) resolves `HEAD` once so the settings and source come from the same commit.
Change scope compares that commit with the unique merge base, even if the base branch has advanced.
Git supplies the old and new paths for a rename.
The adapter selects applicable files before requesting content and reads each distinct source blob once in a batch.

A Git blob identifies bytes, not a language.
The same bytes can be valid TSX but invalid TypeScript.
The [parser](../src/comments/source.ts) shares parsed comments or a parse failure only for the same text and language mode within one run.
Each file keeps its own path, exclusions, and comparison with the original.

The [reuse tests](../tests/comment-reuse.test.ts) count three parser calls for 32 files with three distinct TypeScript sources.
The [Git tests](../tests/git-comments.test.ts) check that 32 copies of a single source produce 32 separate findings with one parse.
They also cover a dirty checkout, renamed files, and invalid settings.

### When one duplicate scan is enough

The [repetition check](../src/git/repetition.ts) applies the committed `.jscpd.json` from `HEAD` to both trees.
It selects regular files under the configured paths and compares each path and Git blob ID.
A rename can change which filters apply, even when the file contents stay the same.
A change outside the selected paths needs no second scan.

The first scan still has to examine a file.
If the filters exclude every file at `HEAD`, the command refuses rather than reporting no growth.
The [installed scanner tests](../tests/installed-repetition.test.ts) count calls to the native runner and check the matching line ranges on both sides of a copy.

With `mantis check repetition --base HEAD`, the installed rebuild called jscpd 5.4.3 once where Core 0.3.0 called it twice.
Both examined 62 TypeScript files in Dotfiles at `6bbd88d` and 1,352 in Orc at `dd593117`.

### When a limit changes without a file edit

Lowering a limit can put an unchanged file over it.
The [Git adapter](../src/git/budget.ts) compares the settings for the requested check at the merge base and `HEAD`.
If the settings differ, it checks every selected file at `HEAD`.
An edit to an unrelated section does not widen the check.
Every input pattern must match a tracked file of the right kind.
Deleting the last match causes a refusal.

`mantis check css-size` counts physical lines, including blank lines.
A final line break ends the last line without adding another.
`mantis check copy` measures sentences in Markdown and HTML.
A link destination in Markdown can be visible text in HTML.
The [budget checks](../src/budget/check.ts) therefore share a measurement only within one format and keep each file's path.

### Why private terms come from the caller

A public repository cannot list the names it must keep out of its history.
`mantis check secrets --private-pack` reads a JSON object from standard input.
The [private pack](../src/scanners/private-pack.ts) accepts lists of strings under `names`, `domains`, `hosts`, `runners` and `ipRanges`.
Each IP entry names an IPv4 address or a CIDR range.
An empty or invalid pack stops the check even if the range has no commits.

The [Git adapter](../src/git/secrets.ts) adds the rules to the Gitleaks defaults in a temporary directory.
With `--base`, it checks patches and commit messages because removing a term in the next commit still leaves it in history.
A finding can expose a different private term in the filename.
The adapter hides that path and never prints the matched text.

### Why Markdown can change a page

A build can turn `docs/start.md` into the page at `/start/`.
Removing the text from a Markdown link leaves an anchor without an accessible name.
The [Browser package check](../scripts/check-browser-pack.ts) builds both versions and checks the installed command in Chromium.
The first page passes and the second reports `link-name`, even with `--base HEAD^`.

The [Browser command](../packages/browser/src/command.ts) reads and validates `mantis.browser.json` before considering a skip.
A project can list exact paths that cannot affect its build, for example `"skipIfOnlyChanged": ["docs/note.md"]`.
With `--base`, Browser skips only if the diff is nonempty and every changed path appears in that list.
Both names of a rename count.
An empty diff, missing history, or a request to update pixel baselines still runs the checks.

## Results

A check returns one outcome before any interface renders it.

| Outcome | Meaning |
| --- | --- |
| `passed` | The check examined applicable evidence and found no violation. |
| `skipped` | The check did not apply and supplied a reason. |
| `failed` | The check found one or more violations. |
| `refused` | The check could not finish and supplied a reason. |

A finding identifies the check, rule, problem and corrective action.
It includes a path and location when the evidence provides them.
A run retains every outcome, including findings from other checks when one refuses.
The CLI exits 2 for any refusal, otherwise 1 for any finding, otherwise 0.
Callers must not infer that a check ran from exit 0 alone.

The internal [result types](../src/result.ts) require a nonempty run and at least one finding for a failed check.
The enclosing outcome names the check once for all its findings.
The [terminal renderer](../src/cli/report.ts) puts refusals on standard error and the other outcomes on standard output.
If one file passes and another fails, the renderer counts the files that passed without declaring the check a success.
It escapes Unicode control and format characters and line and paragraph separators without changing the evidence.
For example, the renderer prints a zero width space in a filename as `\u{200b}`.
The [type checks](../tests/result.test.ts) need TypeScript, since Bun executes tests without checking types.
The [report tests](../tests/report.test.ts) exercise the stream and exit rules in both orders.

## Decisions

### Decided by the person

- Rebuild on a separate branch, starting with the vision and this design.
- Keep shared rules in Mantis and project policy with each consumer.
- Separate rules, inputs, execution and interfaces, with independent Core and Browser installs.
- Keep dependency source retrieval with agent tools.
- Design the prewrite check for comments before implementing a public interface.

### Decided by the agent

- Compare parsed comments because line changes alone miss changes in syntax and license status.
- Share syntax within a run rather than sharing a verdict across paths, since the path can change which policy applies.
- Compare against the published packages without installing them as dependencies of the rebuild.
- Match paths and blob IDs for duplicate scans because a filter can depend on the name or contents.
- Require explicit Browser exclusions because a Markdown file can produce a page.
- Read private terms from standard input to keep them out of committed settings and command arguments.
- Use the published package and consumer behavior as evidence because workspace tests cannot prove what a caller installs.

## Checks responsibility map

This is the agent's classification of the 47 commands and 32 export keys in the [Checks manifest](https://github.com/avi2d/checks/blob/0f0726c1303f06c6c86bd57a5df5796377493e96/package.json).
It assigns responsibilities, not a promise to reproduce every command or export.
A command that both checks and writes splits at the verdict.
The project owns the write.

### Commands

| Current command | Responsibility after the split |
| --- | --- |
| `checks-comment-gate`, `checks-css-size`, `checks-copy` | Core judges text and limits on supplied files. |
| `checks-docs`, `checks-adr-index` | Core checks links, declared templates and index consistency, while projects generate indexes and choose prose rules. |
| `checks-repetition`, `checks-suppressions-ratchet` | Core compares counts or reports from native scanners. |
| `checks-advisories`, `checks-secrets`, `checks-pr-text` | Core judges scanner results using private rules and pull request text supplied by CI. |
| `checks-commit-identity`, `checks-commit-title` | Optional checks judge commit metadata against the project's allowed identities and title rules. |
| `checks-effect-scope`, `checks-lint-coverage`, `checks-no-plain-js` | Optional checks compare declared paths with actual coverage without writing project config. |
| `checks-ci-wiring`, `checks-plain-steps`, `checks-no-mistakes-test` | Projects own workflow requirements until a second project needs the same validator. |
| `checks-test-layout`, `checks-quarantine-clock` | Optional checks judge test structure and expiry without running tests. |
| `checks-browser` | Browser checks pages built by the project, which owns product assertions. |
| `checks-frontend-syntax`, `checks-graphwalk` | Native linters and dependency tools run with optional presets. |
| `checks-lint` | Core runs selected checks while projects compose commands from different tools. |
| `checks-local-tests`, `checks-vendor` | Agent tools enforce execution permissions and retrieve dependency source. |
| `checks-test`, `checks-flake` | Test runners and CI execute suites and record seeds, independently of the skip reason rule. |
| `checks-mutation`, `checks-mutation-scope`, `checks-mutation-baseline`, `checks-mutation-merge` | The mutation tool and CI own runs, selection, stored baselines and shards. |
| `checks-mutation-compare`, `checks-subsumed-tests` | Mutation reporting owns comparisons until a consumer demonstrates a missing check. |
| `checks-ci`, `checks-workflows`, `checks-setup`, `checks-docs-only`, `checks-whole-tree-run` | Projects and CI own setup, workflow generation, change classification and issue management. |
| `checks-changelog`, `checks-release-notes`, `checks-release-report`, `checks-release-pr` | Release tooling owns changelogs, notes and release preparation. |
| `checks-release-preflight`, `checks-release-publish`, `checks-release-tag`, `checks-production-gate` | Release and deployment systems own publication prerequisites, tags and promotion. |

### Exports

| Current export | Owner and replacement boundary |
| --- | --- |
| `./config`, `./scripts/comment-matchers.ts`, `./scripts/prose-matchers.ts`, `./scripts/test-skips.ts`, `./templates/*` | Core exposes settings and rule results, including missing skip reasons, rather than internal matchers. |
| `./oxlint`, `./knip`, `./dependency-cruiser`, `./stylelint`, `./tsconfig.effect.json` | Optional presets for native tools. |
| `./knip-base.json`, `./dependency-cruiser.config.js` | Preset internals unless a consumer requires direct access. |
| `./browser-config`, `./browser-hooks.ts`, `./browser-checks.json`, `./screen-sizes.ts`, `./core/chrome-path.ts` | Browser checks the routes and viewports the project selects. |
| `./block-screens.ts`, `./site-test.ts` | Product test helpers belong to the test suite. |
| `./local-tests`, `./local-test-preload` | Agent and runner policies belong to the host. |
| `./testing/test.ts`, `./testing/run-effect.ts`, `./testing/test-report.ts`, `./stryker.preset.js` | Test and mutation tooling own execution and reporting. |
| `./delivery/gitleaks.ts`, `./delivery/gitleaks.toml` | The scanner adapter runs the scanner with policy supplied by the consumer. |
| `./core/git.ts`, `./core/main.ts`, `./core/bun-platform.ts`, `./core/command-output.ts`, `./dependencies/cache-root.ts` | Private adapter and runtime helpers, not a shared public utility package. |

The manifest cannot reveal imports that bypass package exports.
Dotfiles also refers directly to files under `@avi2dg/checks/src/delivery/`.
Each migration must search the consumer's code, scripts and workflows for those paths before removing Checks.

## Delivery and proof

| Order | Work | Evidence before moving on |
| --- | --- | --- |
| 1 | Map the existing Checks responsibilities. | Every command and export has an owner or an explicit open question. |
| 2 | Define the result contract. | A caller can distinguish a clean file from a skip and retain a finding alongside a refusal. |
| 3 | Design the independent comment rule. | Compare the same edits through Harness and Git, including a project without Git or Mantis installed. |
| 4 | Separate check settings from whole-config validation. | An invalid CSS setting cannot block comments, but full validation rejects it. |
| 5 | Remove redundant work. | Count scanner invocations on identical inputs and compare findings on additions, deletions, renames and policy changes. |
| 6 | Exercise installed artifacts. | Verify Harness edits, Dotfiles policies, Orc change scope and a site built from Markdown. |
| 7 | Migrate one consumer at a time. | Compare clean and failing inputs in the real job before removing the old check. |

## Related topics

- [Vision](../VISION.md)
- [Consumer measurements and reproduction cases](https://github.com/avi2d/mantis/blob/13823df673e6c6cb55b840ebcbe7a5233e1bd9b6/docs/architecture.md)
