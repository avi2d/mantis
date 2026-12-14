---
kind: how-to
---
# Review a file or unsaved edit with Oxlint

Use this local command to check specific TypeScript and JavaScript files before handing off a change.
It reports findings across the entire input, including existing issues. It does not identify who introduced them.
For example, it flags an explicit `any` parameter, but not a string containing the word "any".
It will also flag that parameter after an intact move. See [personal checks](personal-checks.md) for the distinction.

## Run from a checkout

Install Mantis's workspace dependencies once in the Mantis checkout, using the [workspace instructions](../README.md).
Use Node 24. From Mantis:

```sh
bun run personal scripts/personal.ts scripts/personal-lsp.ts
```

From another project, set MANTIS to the absolute path of that Mantis checkout. Run from the directory
containing the files, or a parent directory. No install or configuration in the reviewed project is required.

```sh
node "$MANTIS/scripts/personal.ts" src/input.ts src/view.tsx
node "$MANTIS/scripts/personal.ts" --json src/input.ts
printf '%s\n' 'function decode(value: any) { return value; }' | node "$MANTIS/scripts/personal.ts" --stdin ts
```

Pass explicit paths, not directories. The command rejects `..` path components before resolving the path.
For editor input use `--stdin ts`, `d.ts`, `tsx`, `js` or `jsx` instead of file arguments.
Use `d.ts` for TypeScript declarations such as `export const foo: any;`. File input preserves the `.d.ts` suffix automatically.
The command accepts UTF-8 up to 512 KiB per input. It refuses links, paths outside the working directory,
node_modules, .git and common credential filenames. It does not consult Git ignore rules. Do not select sensitive files or pipe secrets into the command.

## Check successive saves from a local agent

Start `node "$MANTIS/scripts/personal.ts" --stream` with no other arguments. Keep stdin open to reuse
one Oxlint server. Send one compact UTF-8 JSON object per line, ending each with LF:

```json
{"id":1,"language":"ts","text":"export function oldInput(x: any) { return x; }"}
{"id":2,"language":"ts","text":"export function oldInput(x: unknown) { return x; }"}
```

Use a positive safe integer for `id`, one of `ts`, `d.ts`, `tsx`, `js`, `jsx` for `language`, and the entire
file for `text` (up to 512 KiB of UTF-8, no NUL or unpaired surrogates). Read one line from stdout
per request, in order:

```json
{"id":1,"status":"checked","findings":[{"line":1,"column":29,"rule":"typescript(no-explicit-any)"}],"total":1}
{"id":2,"status":"checked","findings":[],"total":0}
```

Only the first five findings are returned. `total` counts all findings. Syntax errors and possible
inline suppressions yield `incomplete`, even if the list is empty. If Oxlint sends an unrecognized
diagnostic for the document, the reply is `incomplete` with `findings: []` and `total: 0`.
For example, after `const v = /abc` you can send the corrected `const v = /abc/` on the same stream.

Close stdin to stop the server (exit 0). Invalid requests, unterminated lines, transport failures
and replies for the wrong document URI or version end the stream with a nonzero exit.
Never treat a missing reply or an incomplete check as clean.

## Read the results

The advisory profile looks for explicit `any`, TypeScript suppression comments covered by
`ban-ts-comment`, debugger statements, async Promise executors, unsafe control flow in finally
and duplicate object keys. It does not load a TypeScript project, check types or apply fixes.
Use the project's normal checks as well.

Locations are one-based lines and UTF-16 columns. Outside stream mode, exit 0 means the review finished, even if findings
were reported. Exit 2 means usage or review was incomplete. A failed input does not discard findings
from the other files. With `--json`, read each result's `status` and `findings`, not just the exit code.
A possible inline disable directive is marked incomplete because it could hide a finding.

The command starts one local Oxlint language server per invocation, with its own configuration in
a temporary workspace. It sends text as virtual documents, not project paths. It closes the documents
and stops the server at the end. If the server dies, the command stops reading stdin without waiting
for EOF. SIGINT and SIGTERM during review abort the session and clean up the server and temporary workspace.
No source copy, baseline, watch service, Git hook or CI changes are needed.
File reads are sampled, not locked. If a changed file invalidates its result, rerun the command.
