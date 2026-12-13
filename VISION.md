# Vision

A project can adopt one check and get the same verdict wherever it runs on the same evidence.
Mantis serves maintainers and tool authors who need to judge a change against a declared policy.
Mantis owns the rules, the evidence each rule needs and the result it returns.

## Independent adoption

- Let a caller choose one check without taking on unrelated tools, even when separate checks need separate proof.

## One rule across callers

- Keep rules independent of how callers gather evidence, even when each caller needs a different way to supply it.

## Work proportional to the question

- Reuse identical inputs and skip irrelevant work, but examine unchanged material when a narrower check could miss a violation.

## Honest results

- Distinguish a pass, a skip, a finding and a refusal, even when refusing incomplete evidence blocks a change.

## Proof from the shipped artifact

- Verify the result in the caller's environment rather than relying on tests of the implementation alone.

## Scope

- Projects choose their policies and exceptions.
- Other tools own how they run and how people configure them.
- Projects own how they build, test and release their work.
- Agent tools own how they obtain context and authorize edits.

A change aligns when it lets a caller reuse a rule with less setup or less work while preserving the verdict.
A change should be resisted when it requires unrelated tools, hides missing evidence or takes a policy decision away from the project.
