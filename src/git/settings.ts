import { configPath } from "../settings";
import { GitInputError, readBlobs } from "./objects";
import type { Entry } from "./snapshot";

export function readConfig(directory: string, entry: Entry | undefined) {
  if (!entry) return { kind: "absent" } as const;
  if (!entry.regular) throw new GitInputError(configPath + " must be a regular file.");
  const text = readBlobs(directory, new Set([entry.id])).get(entry.id);
  if (text === undefined) throw new GitInputError("Could not read " + configPath + " as UTF-8.");
  try {
    const value: unknown = JSON.parse(text);
    return { kind: "loaded", value } as const;
  } catch {
    return { kind: "malformed", problem: configPath + " is not valid JSON." } as const;
  }
}
