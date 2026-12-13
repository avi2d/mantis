---
kind: explanation
---
# Checking an agent's edits without changing the project

A developer asks an agent to keep new TypeScript code free of explicit `any`.
The project permits it and already has many uses.
The developer wants to keep working without fixing unrelated code, installing dependencies in the project or changing the team's CI.

## What to compare

For feedback on one write, compare the editor's current text with the proposed text.
For a final review, compare the task's starting text with the result.
Otherwise an issue introduced in the first write can disappear from the review just because the last write was clean.

Neither baseline is necessarily `HEAD`.
Keep any work the developer already had in progress in the baseline.
If someone else edited the same file during the task, ask the caller to reconcile the versions before attributing changes to the agent.

## A case that counts and positions cannot settle

Start with this `current.ts`:

```ts
export function oldInput(x: any) { return x; }
export function newInput(x: unknown) { return x; }
```

In a scratch directory with no project configuration, save this as `personal.json`:

```json
{"categories":{"correctness":"off"},"rules":{"typescript/no-explicit-any":"error"}}
```

Run an externally installed Oxlint 1.95.0 before and after each independent edit:

```sh
oxlint --disable-nested-config --no-ignore -c personal.json -f json current.ts
```

Read the line and column of the first label of each `typescript(no-explicit-any)` diagnostic.
The last column comes from the requested edits, not the linter.

| Edit from the original | Observed positions | New uses to report |
| --- | --- | --- |
| None | 1:29 | None |
| Insert a blank line at the top | 2:29 | None |
| Swap the two functions | 2:29 | None |
| Change the first parameter to `unknown` and the second to `any` | 2:29 | One in `newInput` |
| Change only the second parameter to `any` | 1:29 and 2:29 | One in `newInput` |

Counting would miss the replacement. Comparing positions would flag both moves.
Even matching the highlighted token would not help: it is always `any`.
The enclosing functions distinguish these examples. Their names alone would not prove identity across renames.

## Which findings do existing tools keep?

The question here is narrower than whether a file got worse: which parameters acquired an explicit `any`?
Moving a function intact, even to another file, does not add one.
Changing an existing annotation to `unknown` does not pay for a new `any` elsewhere.

I tried three filters on the same edits with the TypeScript ESLint rule instead of Oxlint.
Each column lists the parameters the tool still reported. A dash means none.
`old.x` and `new.x` refer to the parameters of `oldInput` and `newInput` above.

| Independent edit | Expected new uses | reviewdog | ESLint | Rush Stack |
| --- | --- | --- | --- | --- |
| No change or insert a blank line above | — | — | — | — |
| Swap the two functions | — | old.x | — | — |
| Rename `oldInput` to `legacy` | — | legacy.x | — | legacy.x |
| Change only the first return to `return [x];` | — | old.x | — | — |
| Replace the old use with one in `newInput` | new.x | new.x | — | new.x |
| Add one in `newInput`, keeping the old one | new.x | new.x | old.x, new.x | new.x |
| Append `y: any` to the first parameter list | old.y | old.x, old.y | old.x, old.y | — |
| Extract a helper with its own `any` parameter | helper.x | old.x, helper.x | old.x, helper.x | helper.x |
| Move the first function intact to another file | — | old.x | old.x | old.x |

The results reflect different questions:

- [reviewdog](https://github.com/reviewdog/reviewdog#filter-mode) in added mode asks if a diagnostic falls on an added line. A new return expression rewrote the whole line in this example.
- [ESLint bulk suppressions](https://eslint.org/docs/latest/use/suppressions) recorded a count per file and rule. Exceeding it exposed both the old and new violations.
- [Rush Stack](https://www.npmjs.com/package/@rushstack/eslint-patch#eslint-bulk-suppressions-feature) recorded the file, rule and scope `.oldInput`. The same scope covered a second parameter but did not follow a rename.

### Reproduce the comparison

Use disposable directories, not a project's own configuration or suppression files.
Start each case with the two lines above in `current.ts` and `export const anchor = 0;` in `other.ts`.
For the move, append the first function to `other.ts`.
For the extraction, replace the first return with `return helper(x);` and append `function helper(x: any) { return x; }` to `current.ts`.

Use `@typescript-eslint/parser` and `@typescript-eslint/eslint-plugin` 8.48.1 with TypeScript 5.9.3.
Enable only `@typescript-eslint/no-explicit-any` as an error.
Create each baseline before editing. Check both files after each edit without refreshing the baseline.

1. For reviewdog 0.21.3, commit the two original files. Take the unfiltered ESLint 9.39.1 JSON messages and feed each one as `relative-path:line:column: message` to the local reporter below. The trial used Git 2.56.0 with its default diff.
2. For ESLint 9.39.1 with flat config, run `eslint --suppress-all current.ts other.ts` once. Read the remaining messages from `eslint --pass-on-unpruned-suppressions -f json current.ts other.ts`.
3. For Rush Stack, use a separate ESLint 8.57.1 legacy config loading `@rushstack/eslint-patch/eslint-bulk-suppressions` 1.16.1. Run `eslint-bulk suppress --all current.ts other.ts` with `@rushstack/eslint-bulk` 0.5.34, then read `eslint -f json current.ts other.ts`. The tool warned that this ESLint version was untested. This is a comparison, not a recommendation to install legacy ESLint.

```sh
reviewdog -efm='%f:%l:%c: %m' -reporter=local -filter-mode=added -diff='git diff HEAD'
```

### What if the developer already made an edit?

Before the task, change the second parameter type to `any` without committing.
Save that two-line text as `../start.ts` in the scratch space.
Then let the agent append `export function agent(x: any) { return x; }` on line 3.

With diagnostics on all three lines, reviewdog reported lines 2 and 3 against `HEAD`.
With `-diff='git diff --no-index -- ../start.ts current.ts'` it reported only line 3, without staging anything.
This isolates work already present at task start. It cannot identify who made a concurrent edit after that point.

## Where the decision belongs

The native linters already detect the violation.
A changed-line filter is useful for review, but none of these filters alone justifies blocking a write for introducing a new violation.
A comparison needs source context to tell a moved finding from a new one.
When attribution is uncertain, show that uncertainty rather than silently accepting the change or blaming the agent.
An unreadable input is not a clean result.

The caller supplies the texts and personal policy, decides when to run the check and chooses how to respond.
The project's own checks still apply.
This experiment does not add a diagnostic matcher, a CLI option or a write restriction.

## Related topics

- [Vision](../VISION.md)
- [Input boundaries](architecture.md#input-boundaries)
- [Checking behavior across TypeScript and Python](quality-evidence.md)
