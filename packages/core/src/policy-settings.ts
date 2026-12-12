import { Schema } from "effect";
import { AdvisorySettings } from "./advisory-settings";
import { templateNames } from "./templates";

export const RepoPath = Schema.String.check(
  Schema.isPattern(/^(?!\/|[A-Za-z]:)(?!(?:[^/]+\/)*\.{1,2}(?:\/|$))[^/\\\p{Cc}]+(?:\/[^/\\\p{Cc}]+)*$/u),
);

const InputGlob = RepoPath.check(Schema.isPattern(/^(?![!])[^{}[\]]+$/u));
const InputGlobs = Schema.Array(InputGlob).check(Schema.isMinLength(1));
const PositiveInteger = Schema.Int.check(Schema.isGreaterThanOrEqualTo(1));

const TemplateAssignment = Schema.Struct({
  path: RepoPath,
  template: Schema.Literals(templateNames),
});

const DocsSettings = Schema.Struct({
  templates: Schema.optionalKey(Schema.Array(TemplateAssignment).check(Schema.makeFilter(
    (assignments: readonly (typeof TemplateAssignment.Type)[]) =>
      new Set(assignments.map(({ path }) => path)).size === assignments.length || "Use one template per document.",
  ))),
});

const CopySettings = Schema.Struct({
  inputs: InputGlobs,
  maxSentenceWords: PositiveInteger,
});

const CssSizeSettings = Schema.Struct({
  inputs: InputGlobs,
  maxLines: PositiveInteger,
});

const AdrIndexSettings = Schema.Struct({
  directory: RepoPath,
  index: RepoPath,
});

export const policyFields = {
  adrIndex: Schema.optionalKey(AdrIndexSettings),
  advisories: Schema.optionalKey(AdvisorySettings),
  copy: Schema.optionalKey(CopySettings),
  cssSize: Schema.optionalKey(CssSizeSettings),
  docs: Schema.optionalKey(DocsSettings),
};

export type Policies = Schema.Struct.Type<typeof policyFields>;
