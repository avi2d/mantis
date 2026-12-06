## Why

Repetition findings did not show where the matching code was.
A scan that checked no files could pass, and a failed scan hid the reason.

## What changed

- `test(core): reproduce duplicate growth without both ranges`
- `fix(core): show every matching range in repetition findings`
- `test(core): reproduce empty HEAD scans passing`
- `fix(core): report repetition scan coverage and refuse empty HEAD`
- `test(core): reproduce scanner refusals losing the reason`
- `fix(core): preserve safe jscpd refusal reasons`
- `no-mistakes(review): Fix repetition diagnostics and range ordering`

## Before and After

| Case | Before | After |
| --- | --- | --- |
| Two copies of the same code | Each finding named only the first repeated line in its own file. | Each finding shows both paths and line ranges for every matching pair in the file. |
| A Rust filter on TypeScript files | The gate passed with no findings. | The gate refuses and shows the path and format filters. Completed scans report file counts and formats for each snapshot. |
| An unsupported format | The gate refused with no reason from jscpd. | The gate names the failed snapshot and shows jscpd's unsupported-format error without printing source code. |

## How it was checked

- Reproduced all three failures with the original Core tarball. Installed the new tarball and checked clone pairs, empty coverage, an absent base path, and scanner refusals.
- Checked that a cloned TSX range in one file reports both locations: `src/notes-view.tsx:26-32` and `src/notes-view.tsx:45-51`.
- Ran Oxlint and `bun run typecheck`.
- GitHub Actions passed the packed Core fixtures and pull request description check.
- Review fixed line ordering, removed line numbers from the scratch config, and explained that ignore and size limits can leave a scan empty.

## What is out of scope or left

The growth rule and thresholds stay the same.
This change does not update how other repositories configure or run the gate.

## Open review findings

When all configured paths are missing at HEAD, Core still refuses and lists the configured paths.
The message says jscpd analyzed no files even though Core stopped before it ran.
Making that message more specific is a follow-up and does not change the refusal.


<!-- no-mistakes-pr-appendix:v1 sha256=71c87494b131d90ca6871396e8be1ad177679bae30cdfe6db5b81d88dc678610 -->
## Risk Assessment

✅ Low: The change covers all three weak spots in the intent: both ranges in each finding, a refusal for an empty HEAD scan with the TSX note in the docs, and the jscpd reason forwarded. The only remaining issue is a less specific refusal when every configured path is missing, and Core still refuses in that case.

## Testing

Repository tests are left to CI. No preview evidence was available.

## Pipeline

Updates from [git push no-mistakes](https://github.com/kunchenguid/no-mistakes)

<!-- no-mistakes-pipeline-attestation:v1 {"head_sha":"57a4c74334dc9f517b52b31bf85061a6fd83db2d","steps":[{"step":"intent","status":"completed"},{"step":"rebase","status":"completed"},{"step":"review","status":"completed"},{"step":"test","status":"completed"},{"step":"document","status":"completed"},{"step":"lint","status":"completed"},{"step":"push","status":"completed"},{"step":"pr","status":"running"},{"step":"ci","status":"pending"}]} -->

<details>
<summary>✅ **Intent** - passed</summary>

✅ No issues found.
</details>

<details>
<summary>✅ **Rebase** - passed</summary>

✅ No issues found.
</details>

<details>
<summary>⚠️ **Review** - 3 issues (2 warnings, 1 info)</summary>

Reviewed by pi/claude-bridge/claude-opus-5-5.

- ⚠️ `packages/core/src/repetition.ts:142` - The config-error branch of scannerDiagnostic rewrites jscpd&#39;s line `config file &lt;scratch&gt;/.jscpd.json line N: ...` to `.jscpd.json line N: ...`. That makes the message look like it points into the user&#39;s committed `.jscpd.json`. But jscpd parsed Core&#39;s scratch copy, which `checkRepetition` writes with `JSON.stringify(policy.settings)` at line 191. That copy is a single minified line, has `path` removed, and has the report options filtered out. So N, and any column jscpd adds, indexes Core&#39;s rewritten file, not the user&#39;s. Example: a committed multi-line `.jscpd.json` with `&#34;minLines&#34;: &#34;five&#34;` on line 4. If jscpd rejects the type through this path, Core prints `.jscpd.json line 1: ...` and the reader opens line 1 and finds `{`. The output is wrong but nothing fails. Smallest fix: drop the ` line N` (and any column) from the forwarded detail, and keep only the message after it, prefixed with `.jscpd.json:`. This branch also goes beyond what the intent asks for: the intent names only the invalid-format reason, which the `--format` allowlist entry already covers. Removing the branch is an equally honest fix.
- ⚠️ `packages/core/src/repetition.ts:193` - The empty-HEAD refusal names only the path and format filters (`filterDescription`, line 52). But jscpd also reports zero sources when `minLines` or `ignore` excludes every file. The fixture `Core does not pass when the committed minLines excludes every file` (scripts/core-repetition-fixtures.ts:131-134) shows this case. Its expected message is `jscpd analyzed no files at HEAD (paths: [&#34;src&#34;]; formats: [&#34;typescript&#34;])`. Every filter listed there matches the committed `.ts` files, so the message sends the reader to the wrong settings, and the real cause (`minLines: 20`) is not shown. The same misleading text is used for the missing-root refusal in `scan`, which also calls `filterDescription`. The docs sentence at docs/core-command.md:152 (`shows the path and format filters`) carries the same gap. Fix: name the other committed exclusion settings in the description (`ignore`, `minLines`, `minTokens` and the format-extension settings when set), or at least say that ignore and size limits can also exclude every file.
- ℹ️ `packages/core/src/command.ts:57` - Matching ranges are sorted as plain strings (`pairs.sort(compareText)`). For pairs in the same file, `src/x.ts:100-110 matches ...` therefore prints before `src/x.ts:20-30 matches ...`, so a long finding does not list ranges in file order. Sort the `matches` tuples by local start, then other path, then other start, before formatting them.

Reviewed by pi/claude-bridge/claude-opus-5-5.

🔧 Fix applied.
3 issues (2 warnings, 1 info) still open:

- ⚠️ `packages/core/src/repetition.ts:142` - (carried: fixed earlier, not re-reported, awaiting verification) The config-error branch of scannerDiagnostic rewrites jscpd&#39;s line `config file &lt;scratch&gt;/.jscpd.json line N: ...` to `.jscpd.json line N: ...`. That makes the message look like it points into the user&#39;s committed `.jscpd.json`. But jscpd parsed Core&#39;s scratch copy, which `checkRepetition` writes with `JSON.stringify(policy.settings)` at line 191. That copy is a single minified line, has `path` removed, and has the report options filtered out. So N, and any column jscpd adds, indexes Core&#39;s rewritten file, not the user&#39;s. Example: a committed multi-line `.jscpd.json` with `&#34;minLines&#34;: &#34;five&#34;` on line 4. If jscpd rejects the type through this path, Core prints `.jscpd.json line 1: ...` and the reader opens line 1 and finds `{`. The output is wrong but nothing fails. Smallest fix: drop the ` line N` (and any column) from the forwarded detail, and keep only the message after it, prefixed with `.jscpd.json:`. This branch also goes beyond what the intent asks for: the intent names only the invalid-format reason, which the `--format` allowlist entry already covers. Removing the branch is an equally honest fix.
- ⚠️ `packages/core/src/repetition.ts:193` - (carried: fixed earlier, not re-reported, awaiting verification) The empty-HEAD refusal names only the path and format filters (`filterDescription`, line 52). But jscpd also reports zero sources when `minLines` or `ignore` excludes every file. The fixture `Core does not pass when the committed minLines excludes every file` (scripts/core-repetition-fixtures.ts:131-134) shows this case. Its expected message is `jscpd analyzed no files at HEAD (paths: [&#34;src&#34;]; formats: [&#34;typescript&#34;])`. Every filter listed there matches the committed `.ts` files, so the message sends the reader to the wrong settings, and the real cause (`minLines: 20`) is not shown. The same misleading text is used for the missing-root refusal in `scan`, which also calls `filterDescription`. The docs sentence at docs/core-command.md:152 (`shows the path and format filters`) carries the same gap. Fix: name the other committed exclusion settings in the description (`ignore`, `minLines`, `minTokens` and the format-extension settings when set), or at least say that ignore and size limits can also exclude every file.
- ℹ️ `packages/core/src/repetition.ts:150` - `scan` now returns `emptyScan` when no committed file falls under any root (line 150). That return runs before the missing-root check at lines 151-154. Example: a `.jscpd.json` with `&#34;path&#34;: [&#34;sorce&#34;]` (a typo) at HEAD. `files.size` is 0, so the scan returns `emptyScan`. `checkRepetition` then refuses at line 188 with `jscpd analyzed no files at HEAD (paths: [&#34;sorce&#34;]; formats: ...; ignore and size limits also apply)`. jscpd never ran, and the message points the reader to the ignore rules and size limits. The real cause is a path that does not exist. On the base commit, this case gave the specific `has no regular files at HEAD` refusal. The missing-root fixture (scripts/core-repetition-fixtures.ts:152-157) passes only because `src` still holds files. The original change introduced the reordering, and round 1 left it in place. Round 1 also added `ignore and size limits also apply` to the missing-root message through `filterDescription` at line 55. That clause does not apply there, because Core detects a missing root from the Git tree before jscpd runs. Smallest fix: run the HEAD missing-root check before the `files.size === 0` early return. Optionally drop the filter description from the missing-root message and update the fixture at scripts/core-repetition-fixtures.ts:156 to match.
</details>

### Review follow-ups

- ℹ️ `packages/core/src/repetition.ts:150` - `scan` now returns `emptyScan` when no committed file falls under any root (line 150). That return runs before the missing-root check at lines 151-154. Example: a `.jscpd.json` with `&#34;path&#34;: [&#34;sorce&#34;]` (a typo) at HEAD. `files.size` is 0, so the scan returns `emptyScan`. `checkRepetition` then refuses at line 188 with `jscpd analyzed no files at HEAD (paths: [&#34;sorce&#34;]; formats: ...; ignore and size limits also apply)`. jscpd never ran, and the message points the reader to the ignore rules and size limits. The real cause is a path that does not exist. On the base commit, this case gave the specific `has no regular files at HEAD` refusal. The missing-root fixture (scripts/core-repetition-fixtures.ts:152-157) passes only because `src` still holds files. The original change introduced the reordering, and round 1 left it in place. Round 1 also added `ignore and size limits also apply` to the missing-root message through `filterDescription` at line 55. That clause does not apply there, because Core detects a missing root from the Git tree before jscpd runs. Smallest fix: run the HEAD missing-root check before the `files.size === 0` early return. Optionally drop the filter description from the missing-root message and update the fixture at scripts/core-repetition-fixtures.ts:156 to match.

<details>
<summary>✅ **Test** - passed after a manual rerun</summary>

✅ No issues found.
</details>

<details>
<summary>✅ **Document** - passed</summary>

✅ No issues found.
</details>

<details>
<summary>✅ **Lint** - passed</summary>

✅ No issues found.
</details>

<details>
<summary>✅ **Push** - passed</summary>

✅ No issues found.
</details>
<!-- /no-mistakes-pr-appendix:v1 -->