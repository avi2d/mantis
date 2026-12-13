import { createCommentCheck } from "../comments/check";
import type { CheckResult, Run } from "../result";
import { GitInputError, readBlobs } from "./objects";
import { snapshot, type Entry, type Scope } from "./snapshot";

const check = "comments";
const settings = "mantis.core.json";

function unreadable(path: string): CheckResult {
  return { check, status: "refused", reason: "Could not read " + path + " as UTF-8." };
}

function readConfig(directory: string, entry: Entry | undefined): unknown {
  if (!entry) return {};
  if (!entry.regular) throw new GitInputError(settings + " must be a regular file.");
  const text = readBlobs(directory, new Set([entry.id])).get(entry.id);
  if (text === undefined) throw new GitInputError("Could not read " + settings + ".");
  try {
    return JSON.parse(text);
  } catch {
    throw new GitInputError(settings + " is not valid JSON.");
  }
}

export function checkGitComments(directory: string, scope: Scope = { kind: "tree" }): Run {
  try {
    const snapshotData = snapshot(directory, scope, settings);
    const run = createCommentCheck(readConfig(directory, snapshotData.config));
    if (run.status === "refused") return [run];
    const files = snapshotData.files.filter(file => run.appliesTo(file.path));
    const ids = new Set<string>();
    for (const { id, original } of files) {
      ids.add(id);
      if (original && run.appliesTo(original.path)) ids.add(original.id);
    }
    const texts = readBlobs(directory, ids);
    const results: CheckResult[] = [];
    for (const { path, id, original } of files) {
      const text = texts.get(id);
      if (text === undefined) {
        results.push(unreadable(path));
      } else if (original && run.appliesTo(original.path)) {
        const previous = texts.get(original.id);
        results.push(previous === undefined ? unreadable(original.path)
          : run.inspect({ path, text, original: { path: original.path, text: previous } }));
      } else {
        results.push(run.inspect({ path, text }));
      }
    }
    const [first, ...rest] = results;
    return first ? [first, ...rest] : [{ check, status: "skipped", reason: "No applicable source files." }];
  } catch (error) {
    if (!(error instanceof GitInputError)) throw error;
    return [{ check, status: "refused", reason: error.message }];
  }
}
