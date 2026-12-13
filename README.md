# Mantis

Mantis compares comments in two versions of a JavaScript or TypeScript file.
An editor can show the new findings without writing the proposed edit to disk.
This checkout contains an internal prototype, not a published package.

## Install

From the repository root, install the dependencies with Bun:

```sh
bun install --frozen-lockfile --ignore-scripts
```

## Try an edit

Run this example from the same directory:

```sh
bun -e '
import { inspectComments } from "./src/comments";
const path = "src/count.ts";
const original = { path, text: "// Issue #1\nexport const count = 1;" };
const text = original.text.replace("1;", "2;");
const policy = { rules: ["record-pointer"] };
console.log(inspectComments({ path, original, text }, policy));
console.log(inspectComments({ path, original, text: text + "\n// Issue #2" }, policy));
'
```

The first edit changes only the number.
The second introduces a reference on line 3.
Only the second report contains a finding.

## Run the tests

```sh
bun test
```

## Where things are

- [Comment comparison](src/changes.ts) and [rules](src/comments.ts)
- [Tests](tests/)
- [The repository script](scripts/check-comments.ts) runs with `bun run comments` against `HEAD`.
- [Vision](VISION.md) describes which tools belong in Mantis.
- [Start with comment edits outside Git](docs/adr/001-comment-edits.md) explains the first use case.
