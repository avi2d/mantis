import { createCommentCheck } from "../comments/check";
import type { CheckResult, Run } from "../result";
import { GitInputError, readBlobs } from "./objects";
import { committedTree } from "./snapshot";

const check = "comments";
const settings = "mantis.core.json";

function readConfig(directory: string, tree: ReturnType<typeof committedTree>): unknown {
  const entry = tree.get(settings);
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

export function checkGitComments(directory: string): Run {
  try {
    const tree = committedTree(directory);
    const run = createCommentCheck(readConfig(directory, tree));
    if (run.status === "refused") return [run];
    const files = [...tree].filter(([path, entry]) => entry.regular && run.appliesTo(path));
    const texts = readBlobs(directory, new Set(files.map(([, entry]) => entry.id)));
    const results: CheckResult[] = [];
    for (const [path, entry] of files) {
      const text = texts.get(entry.id);
      results.push(text === undefined
        ? { check, status: "refused", reason: "Could not read " + path + " as UTF-8." }
        : run.inspect({ path, text }));
    }
    const [first, ...rest] = results;
    return first ? [first, ...rest] : [{ check, status: "skipped", reason: "No applicable source files." }];
  } catch (error) {
    if (!(error instanceof GitInputError)) throw error;
    return [{ check, status: "refused", reason: error.message }];
  }
}
