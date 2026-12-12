import { Schema } from "effect";
import { RepoPath } from "./policy-settings";

export const CommentSettings = Schema.Struct({
  generatedFiles: Schema.optionalKey(Schema.Array(RepoPath)),
  trackerKeyPrefixes: Schema.optionalKey(Schema.Array(Schema.String.check(Schema.isPattern(/^[A-Za-z][A-Za-z0-9_-]*$/u)))),
});

export type CommentSettings = typeof CommentSettings.Type;
