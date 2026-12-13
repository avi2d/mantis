---
kind: explanation
---
# Mantis architecture

How can a project use one check without adopting the rest of Mantis?
Keep packages separate when their runtimes differ, and separate a rule from how the caller supplies its input.
The same comment rule can judge a proposed edit and a committed change, but only one caller needs Git.

## One rule, two callers

A developer changes a number in a function that already has a documentation block.
A check for new blocks should say nothing.
If the developer removes the backticks around a template literal and exposes a documentation block, the check should point to it even if the line itself did not change.
Both cases require the surrounding source.

[Core](../packages/core/src/comments.ts) reads the paths and texts from Git and applies the project's generated file exclusions.
[Subquo](https://github.com/avi2d/subquo/blob/ca3c1f719c06c98213edff685633ec3b4b30f44b/scripts/comments.ts) supplies its own inputs and policy.
Both use the same [comment comparison](https://github.com/avi2d/mantis/blob/651455fa3071fe8c7de60cc5e4823adc2e634653/src/comments.ts).
The comparison needs neither Git nor a decision about whether to block a write.

The [in-memory editor trial](https://github.com/avi2d/mantis/blob/651455fa3071fe8c7de60cc5e4823adc2e634653/docs/adr/001-comment-edits.md) uses that internal implementation.
It is not a public API of the [Core package](../packages/core/package.json).
Harness owns the decision to allow a write.

## Evidence from consumers

These observations use the installed Core release from commit `fdf0fc8` on macOS.
The Orc comparison uses that release instead of Orc's pinned build.
It does not describe the result of Orc's CI job.

| Consumer | Input | Observation |
| --- | --- | --- |
| Harness at `9097e24` | `mantis lint` with the standards profile | Core checked 42 source files and six Markdown files. |
| Harness at `9097e24` | A proposed TypeScript file in an empty directory | The extension created a temporary Git repository, imported two commits and ran Core. Three calls took 540, 192 and 191 ms. The target stayed empty. |
| Dotfiles at `6bbd88d` | `mantis check comments --base HEAD^` and `mantis check docs --base HEAD^` | Comments checked three files. Docs compared 37 Markdown files. |
| Orc at `dd593117` | `mantis lint --base HEAD^` | Comments checked four files. Repetition scanned 1,352 files at the head and 1,351 at the base. Neither found new violations. |
| Orc at `dd593117` | `mantis lint --base HEAD` | Repetition scanned the same 1,352 files twice. The other three checks skipped. |

The Harness calls supplied `export const x = 1;` as the contents of a new `p.ts` in one process.
The measurements include the extension and the CLI, not just parsing.
They do not establish how much time a different interface would save.

A separate Git fixture exposed two limits.
With only comments enrolled, setting `cssSize.inputs` to a number made `mantis check comments` exit 2 before it read the source.
A broken Markdown link passed `mantis check docs` both before and after staging, then failed at the same path after commit.
The first result follows from decoding the entire config.
The second follows from reading `HEAD`, which protects CI from local edits but cannot check an edit before a write.

## Personal checks

An agent can supply a file as it was before the task, including unsaved or uncommitted changes, and the proposed version.
The [personal checks trial](personal-checks.md) shows why a pair of diagnostic locations alone cannot tell whether an edit introduced a problem.
The caller owns the baseline and must account for concurrent edits.

A diagnostic answers a different question from a behavior test.
In [a TypeScript and Python trial](quality-evidence.md), both implementations passed static checks while disagreeing on the same JSON inputs.
The project defines the contract. The caller can test it in both runtimes without making either one a dependency of the other.

## Package boundaries

Core loads the selected checks on demand.
Its optional peers let a repository use comments without installing a duplicate scanner or a native linter.
A package per rule would give every consumer more versions to coordinate without removing a required runtime.

A native preset is different from a check that Mantis executes.
The native tool reads its config, chooses files and reports findings.
Mantis can supply common rules without taking over the tool's command.
The project still chooses its roots, exclusions and invocation.

Fetching a library for an agent to read does not judge a project rule.
It belongs with the agent's tools, not in Core or a project's install step.
Downloading a scanner for an explicitly selected check serves a different purpose: the check cannot run without it.

## Input boundaries

A file rule needs a path, content and its own settings.
A change check also needs enough context to distinguish a new violation from an existing one.
For comments, parsing only the added lines would mistake text inside strings for comments.
Core reads both versions from Git and passes the full text to the comment checker.
An editor already has both versions in memory.
It can use the same checker without creating commits.

A repository rule can need much more.
A deleted heading can break a link in an unchanged document.
A new file can duplicate an old file.
A secret added and removed in separate commits can disappear from the final diff.
A shared filter that passes only changed files to every rule would miss these cases.

## Result boundaries

Core distinguishes a pass from a skip inside a check.
Its command summary uses the same successful result kind for both.
Exit 0 alone cannot tell an editor or CI report whether any input was checked.

A caller also needs to distinguish a finding from a check that could not finish.
For example, an unreadable input must not count as a clean edit.
A run can contain both findings and a refusal.
Rendering text before the caller sees the individual outcomes loses that distinction unless the caller parses the text.

## Decided by the person

- Keep shared rules in Mantis and project policy in the consuming repository.
- Keep dependency source retrieval with agent tools rather than adding it to Mantis.
- Try comment comparisons in memory without committing to a public interface.

## Decided by the agent

- Compare installed Core on the same inputs across consumers to separate package differences from project differences.
- Include a comparison against `HEAD` itself to distinguish repeated work from work needed to detect a change.

## Open questions

These acceptance checks describe work to verify, not guarantees in the current release.

| Proposal | Acceptance check |
| --- | --- |
| Let Harness check edits in memory and decide whether to allow each write. | Compare the same edits through Harness and the committed CLI. Match rule, path and line for new, unchanged and multiline comments. Cover generated paths and tracker prefixes explicitly. |
| Validate the selected settings for a single check. Retain strict whole-config validation in CI. | An unrelated invalid CSS setting cannot block a comment check. Invalid comment settings still refuse it, and full validation catches both errors and unknown keys. |
| Preserve pass, skip, finding and refusal until output. Keep the existing CLI exit codes. | Distinguish an empty selection from a clean file. Preserve findings when another check refuses to run. |
| Reuse one repetition report when both revisions have identical scan inputs. | Count scanner invocations on identical trees. Keep the refusal for an empty scan and compare findings on additions, deletions, renames and policy changes. |

The repetition comparison can remove a measured duplicate scan without changing the public interface.
A persistent cache or plugin system would add invalidation or compatibility rules before these examples establish a need for either.

## Related topics

- [Vision](../VISION.md)
- [Core command](core-command.md)
- [Historical Core pilot](core-acceptance.md)
