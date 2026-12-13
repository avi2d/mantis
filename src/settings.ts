import * as v from "valibot";

export const configPath = "mantis.core.json";

export const jsonObject = v.custom<Record<string, unknown>>(value =>
  typeof value === "object" && value !== null && !Array.isArray(value));

export function section<const T extends v.ObjectEntries>(entries: T) {
  return v.exactOptional(v.pipe(jsonObject, v.strictObject(entries)));
}

export const repoPath = v.pipe(v.string(), v.regex(
  /^(?!\/|[A-Za-z]:)(?!(?:[^/]+\/)*\.{1,2}(?:\/|$))[^/\\\p{Cc}]+(?:\/[^/\\\p{Cc}]+)*$/u,
  "Use a path relative to the repository root without . or .. segments.",
));
