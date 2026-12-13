---
kind: adr
---
# Start with comment edits outside Git

2026-12-13

## Status

Accepted for an internal trial.

## Context

A developer changes a number in a TypeScript file that already contains a documentation block.
The [Harness editor](https://github.com/avi2d/harness/blob/403e2e142af349c112e7448abac5a511a1122ce0/packages/pi/extensions/comments.ts) creates two commits to check the edit.
With Git on the search path, the edit passes.
Without Git, the same edit fails at `spawnSync git`.
The editor already has both texts.

A search of the added lines cannot tell a comment from a string.
Removing the delimiters around a template literal can turn unchanged text into a comment.

## Decision

### Decided by the person

- Start from developer needs rather than a list of existing checks.
- Leave the public interface for a separate decision.

### Decided by the agent

- Try comment edits first because an editor can answer this question without a repository.
- Keep the original path because a project can exempt one generated file without exempting others with the same name.
- Compare parsed comments so a change to the number alone produces no finding, but a newly exposed comment does.
