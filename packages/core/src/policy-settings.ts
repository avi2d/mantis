import { Schema } from "effect";

export const RepoPath = Schema.String.check(
  Schema.isPattern(/^(?!\/|[A-Za-z]:)(?!(?:[^/]+\/)*\.{1,2}(?:\/|$))[^/\\]+(?:\/[^/\\]+)*$/),
);

export const AdrIndexSettings = Schema.Struct({
  directory: RepoPath,
  index: RepoPath,
});
