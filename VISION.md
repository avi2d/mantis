# Vision

A repository can adopt a check without taking on unrelated tools.
Mantis serves maintainers who want a check to keep working as their repository changes.
Mantis owns what each check accepts, what it measures, and how it reports the result.

## Independent adoption

- Keep each check usable on its own, even when sharing code would make it easier to ship the tools together.

## Speed and simplicity

- Keep the path from input to result short, and let the caller's task decide which steps belong.

## Proof from the shipped artifact

- Verify a change with the artifact and inputs the caller uses, not just with code running in its own repository.

## Scope

- Mantis judges the declared policy but does not choose it for a repository.
- Product teams own their builds, routes, product assertions, and deployments.

A change aligns when it makes a check easier to adopt or faster to run without making its result harder to verify.
A change should be resisted when it couples unrelated checks, copies an interface without need, or takes a decision from the product.
