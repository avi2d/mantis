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
Both callers must agree on changed ranges, renames, generated paths, tracker keys and license headers.
The same offending comment must yield the same rule, path and line.
Harness controls access to the original file and makes the write decision.

A single check validates its own settings.
A separate whole-configuration check rejects unknown keys and invalid settings in CI.
Malformed input or invalid settings for the requested check must never turn into a pass.

## Evidence and cost

| Question | Required evidence | Mistake to reject |
| --- | --- | --- |
| Did the edit introduce a banned comment? | Full source and changed ranges | Treating a string as a comment or reporting unchanged text |
| Did a link break? | Documents, headings and target paths at both revisions | Missing a broken link in an unchanged document |
| Did duplication grow? | Comparable reports for the selected inputs under the same policy | Scanning changed files alone and missing a match elsewhere |
| Did a commit expose a secret? | Every relevant patch, including merge changes | Looking only at the final diff |
| Did a built page regress? | The declared build, routes and browser settings | Skipping Markdown that produces a page |

A run may reuse a report only when the inputs, paths, settings and tool identity match.
Reusing a report must preserve refusals, including a scanner that analyzed no files.
A project's declared policy determines whether a route or file is irrelevant.
Start with reuse inside one run, not a persistent cache.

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

## Decisions

### Decided by the person

- Rebuild on a separate branch, starting with the vision and this design.
- Keep shared rules in Mantis and project policy with each consumer.
- Separate rules, inputs, execution and interfaces, with independent Core and Browser installs.
- Keep dependency source retrieval with agent tools.
- Design the prewrite check for comments before implementing a public interface.

### Decided by the agent

- Keep the previous implementation in Git history as a comparison point, not a dependency of the rebuild.
- Use the published package and consumer behavior as evidence because workspace tests cannot prove what a caller installs.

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
