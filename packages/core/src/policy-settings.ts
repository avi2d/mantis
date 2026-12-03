import { Schema } from "effect";

export const RepoPath = Schema.String.check(
  Schema.isPattern(/^(?!\/|[A-Za-z]:)(?!(?:[^/]+\/)*\.{1,2}(?:\/|$))[^/\\]+(?:\/[^/\\]+)*$/),
);

const InputGlob = RepoPath.check(Schema.isPattern(/^(?![!])[^{}[\]]+$/));
const InputGlobs = Schema.Array(InputGlob).check(Schema.isMinLength(1));
const PositiveInteger = Schema.Int.check(Schema.isGreaterThanOrEqualTo(1));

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
