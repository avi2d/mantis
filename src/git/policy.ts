import * as v from "valibot";
import { configPath, jsonObject } from "../settings";
import { GitInputError } from "./objects";
import { readConfig } from "./settings";
import type { Tree } from "./snapshot";

export function policyAt<T extends v.ObjectEntries>(directory: string, tree: Tree, sections: T) {
  const input = readConfig(directory, tree.get(configPath));
  if (input.kind === "malformed") throw new GitInputError(input.problem);
  const parsed = v.safeParse(v.pipe(jsonObject, v.object(sections)), input.kind === "loaded" ? input.value : {});
  if (!parsed.success) {
    const path = v.getDotPath(parsed.issues[0]);
    throw new GitInputError("Invalid setting at " + (path || configPath) + ". Run mantis check config.");
  }
  return parsed.output;
}

export function priorPolicy<T extends v.ObjectEntries>(directory: string, tree: Tree, sections: T) {
  try {
    return policyAt(directory, tree, sections);
  } catch (error) {
    if (!(error instanceof GitInputError)) throw error;
    return undefined;
  }
}
