# Vision

Mantis helps developers spot problems in the change they are making.
A developer can use one tool, act on its findings and leave the rest of the project alone.

## What earns a place

Start with a change someone makes and a problem they encounter.
Prefer an existing tool when it answers the question directly.
A check in another toolkit is not a reason to build one here.

Show a change the tool should flag and a similar change it must leave alone.
For example, a new prohibited comment should be reported, but moving a function with an existing comment should not.
Verify both through the caller's actual workflow, using the installed artifact when the caller installs a package.

## Independent adoption

Each tool takes only the inputs it needs.
An editor can supply two versions of a file in memory. A link checker may need the whole documentation tree.
Keep the path from input to result short. Do not require unrelated tools, settings or a particular project layout.
A developer should be able to check a proposed edit without asking the project to adopt Mantis.

## Who decides

The project chooses its rules and exceptions.
A developer can apply [additional checks to their own edits](docs/personal-checks.md) without changing or weakening project policy.
Mantis applies them, explains what it found and where, and says when it could not check the input.
The caller decides whether to show a hint, stop a write or fail a job.
Mantis does not own the editor, build, deployment or release process.
