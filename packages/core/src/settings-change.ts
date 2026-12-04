import { isDeepStrictEqual } from "node:util";
import type { Policies } from "./policy-settings";
import { regularFile, type Snapshot } from "./snapshot";

export const configPath = "mantis.core.json";

function configField(source: string, key: keyof Policies): unknown {
  let value: unknown;
  try {
    value = JSON.parse(source);
  } catch {
    return undefined;
  }
  if (typeof value !== "object" || value === null || !Object.hasOwn(value, key)) return undefined;
  return Object.getOwnPropertyDescriptor(value, key)?.value;
}

export function previousSetting(snapshot: Snapshot, key: keyof Policies): unknown {
  if (snapshot.scope.kind === "tree") return undefined;
  const before = snapshot.scope.before.get(configPath);
  if (!before || !regularFile(before)) return undefined;
  const source = snapshot.read(new Map([[configPath, before]])).get(configPath);
  if (source === undefined) throw new Error(`Could not read ${configPath} at the merge base.`);
  return configField(source, key);
}

export function settingsChanged<Key extends keyof Policies>(snapshot: Snapshot, key: Key, current: Policies[Key]): boolean {
  if (snapshot.scope.kind === "tree") return true;
  const before = snapshot.scope.before.get(configPath);
  const head = snapshot.entries.get(configPath);
  if (before?.oid === head?.oid && before?.mode === head?.mode) return false;
  return !isDeepStrictEqual(previousSetting(snapshot, key), current);
}
