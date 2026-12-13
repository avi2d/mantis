import * as v from "valibot";

export const jsonObject = v.pipe(v.unknown(), v.check(value =>
  typeof value === "object" && value !== null && !Array.isArray(value)));

export const repoPath = v.pipe(v.string(), v.regex(
  /^(?!\/|[A-Za-z]:)(?!(?:[^/]+\/)*\.{1,2}(?:\/|$))[^/\\\p{Cc}]+(?:\/[^/\\\p{Cc}]+)*$/u,
));
