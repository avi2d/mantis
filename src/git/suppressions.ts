import { verdict, type Run } from "../result";
import { growth, readCounts } from "../suppressions";
import { GitInputError, readBlobs } from "./objects";
import type { Tree, Trees } from "./snapshot";

const files = ["oxlint-suppressions.json", "stylelint-suppressions.json"];

export function checkSuppressions(directory: string, trees: Trees): Run {
  const check = "suppressions";
  const before = trees.kind === "change" ? trees.before : undefined;
  const ids = new Set<string>();
  for (const path of files) {
    for (const tree of [trees.head, before]) {
      const entry = tree?.get(path);
      if (entry?.regular) ids.add(entry.id);
    }
  }
  const texts = readBlobs(directory, ids);
  function counts(tree: Tree | undefined, path: string, revision: string) {
    const entry = tree?.get(path);
    if (!entry) return undefined;
    const label = path + " at " + revision;
    if (!entry.regular) throw new GitInputError(label + " must be a regular file.");
    const result = readCounts(texts.get(entry.id) ?? "");
    if (!result) throw new GitInputError(label + " must contain nonnegative integer counts by file and rule.");
    return result;
  }
  const findings = files.flatMap(path => {
    const current = counts(trees.head, path, "HEAD");
    const previous = counts(before, path, "the merge base");
    if (!current) return [];
    return growth(path, current, previous, trees.kind === "change" ? trees.renamedFrom : new Map());
  });
  if (!ids.size) return [{ check, status: "skipped", reason: "No tracked native suppression files." }];
  return [verdict(check, findings.sort((a, b) => {
    const left = a.location?.path ?? "";
    const right = b.location?.path ?? "";
    return left < right ? -1 : left > right ? 1 : 0;
  }))];
}
