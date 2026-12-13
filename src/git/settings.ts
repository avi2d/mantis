import { GitInputError, readBlobs } from "./objects";
import type { Entry } from "./snapshot";

export const settings = "mantis.core.json";

export function readConfig(directory: string, entry: Entry | undefined) {
  if (!entry) return { kind: "absent" } as const;
  if (!entry.regular) throw new GitInputError(settings + " must be a regular file.");
  const text = readBlobs(directory, new Set([entry.id])).get(entry.id);
  if (text === undefined) throw new GitInputError("Could not read " + settings + " as UTF-8.");
  try {
    const value: unknown = JSON.parse(text);
    return { kind: "loaded", value } as const;
  } catch {
    return { kind: "malformed", problem: settings + " is not valid JSON." } as const;
  }
}
