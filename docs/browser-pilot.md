---
kind: reference
---
# Browser pilot acceptance criteria

The pilot proves the package boundary before it adds browser checks.

## Scaffold

- The Browser tarball imports by package name from a clean consumer outside the workspace.
- The [Checks browser record](checks-browser-contract.md) can be reproduced from the published Checks tarball.
- The workspace passes its CI checks with no change to Checks or its consumers.

## Browser implementation

- Run the packed Browser package on real consumer inputs and verify the result against the consumer's stated requirements.
- When choosing between designs, compare setup steps and run time on the same inputs.

The Checks record is evidence, not a required interface or a parity gate.
Browser defines its own commands, config, reports, and CI entry points.
The pilot does not add Checks shims or aliases, and does not authorize publishing.
