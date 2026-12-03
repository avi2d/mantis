import { regularFile, type Entry, type Snapshot } from "./snapshot";

type Inputs = {
  readonly key: string;
  readonly globs: readonly string[];
  readonly supports: (path: string) => boolean;
  readonly description: string;
};

export function budgetInputs(snapshot: Snapshot, input: Inputs, recheck: boolean): ReadonlyMap<string, string> {
  const candidates = [...snapshot.entries].filter(([path]) => input.supports(path));
  const selected = new Map<string, Entry>();
  for (const pattern of input.globs) {
    const glob = new Bun.Glob(pattern);
    const matches = candidates.filter(([path]) => glob.match(path));
    if (matches.length === 0) {
      throw new Error(`${input.key} pattern ${JSON.stringify(pattern)} matches no tracked ${input.description} file.`);
    }
    for (const [path, entry] of matches) {
      if (!regularFile(entry)) throw new Error(`${input.key} matched a non-regular file: ${JSON.stringify(path)}.`);
      if (snapshot.scope.kind === "tree" || recheck || snapshot.scope.previous.has(path)) selected.set(path, entry);
    }
  }
  return snapshot.read(selected);
}
