import { Schema } from "effect";

export const CommentSettings = Schema.Struct({
  trackerKeyPrefixes: Schema.optionalKey(Schema.Array(Schema.String.check(Schema.isPattern(/^[A-Za-z][A-Za-z0-9_-]*$/u)))),
});

export type CommentSettings = typeof CommentSettings.Type;
