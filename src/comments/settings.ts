import * as v from "valibot";
import { jsonObject, repoPath, section } from "../settings";

const prefix = v.pipe(v.string(), v.regex(
  /^[A-Za-z][A-Za-z0-9_-]*$/,
  "Start with a letter and use only ASCII letters, digits, underscores and hyphens.",
));
export const comments = section({
  generatedFiles: v.exactOptional(v.array(repoPath)),
  trackerKeyPrefixes: v.exactOptional(v.array(prefix)),
});

const selection = v.pipe(jsonObject, v.object({ comments }));

export function commentSettings(config: unknown) {
  const result = v.safeParse(selection, config);
  if (!result.success) return undefined;
  const settings = result.output.comments;
  const prefixes = settings?.trackerKeyPrefixes ?? [];
  return {
    generatedFiles: new Set(settings?.generatedFiles),
    tracker: prefixes.length === 0 ? undefined
      : new RegExp(`\\b(?:${prefixes.map(prefix => RegExp.escape(prefix)).join("|")})-\\d+\\b`),
  };
}
