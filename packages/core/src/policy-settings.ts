import { Schema } from "effect";
import { templateNames } from "./templates";

export const RepoPath = Schema.String.check(
  Schema.isPattern(/^(?!\/|[A-Za-z]:)(?!(?:[^/]+\/)*\.{1,2}(?:\/|$))[^/\\]+(?:\/[^/\\]+)*$/),
);

const InputGlob = RepoPath.check(Schema.isPattern(/^(?![!])[^{}[\]]+$/));
const InputGlobs = Schema.Array(InputGlob).check(Schema.isMinLength(1));
const PositiveInteger = Schema.Int.check(Schema.isGreaterThanOrEqualTo(1));

const TemplateAssignment = Schema.Struct({
  path: RepoPath,
  template: Schema.Literals(templateNames),
});

export const DocsSettings = Schema.Struct({
  templates: Schema.optionalKey(Schema.Array(TemplateAssignment).check(Schema.makeFilter(
    (assignments: readonly (typeof TemplateAssignment.Type)[]) =>
      new Set(assignments.map(({ path }) => path)).size === assignments.length || "Use one template per document.",
  ))),
});

export const CopySettings = Schema.Struct({
  inputs: InputGlobs,
  maxSentenceWords: PositiveInteger,
});

export const CssSizeSettings = Schema.Struct({
  inputs: InputGlobs,
  maxLines: PositiveInteger,
});

export const AdrIndexSettings = Schema.Struct({
  directory: RepoPath,
  index: RepoPath,
});
