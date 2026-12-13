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

## Where the decision belongs

Oxlint already detects the violation. Keep using its rule.
A comparison needs source context to tell a moved finding from a new one.
When attribution is uncertain, show that uncertainty rather than silently accepting the change or blaming the agent.
An unreadable input is not a clean result.

The caller supplies the texts and personal policy, decides when to run the check and chooses how to respond.
The project's own checks still apply.
This experiment does not add a diagnostic matcher, a CLI option or a write restriction.

## Related topics

- [Vision](../VISION.md)
- [Input boundaries](architecture.md#input-boundaries)
