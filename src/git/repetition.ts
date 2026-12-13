import { checkRepetition, type Scan } from "../repetition/check";
import { filters, type Policy, policyFile, readPolicy, ScanError } from "../repetition/jscpd";
import { createScanner } from "../repetition/scan";
import type { Run } from "../result";
import { GitInputError, readBlobBytes, readBlobs } from "./objects";
import { committedTrees, type Entry, type Scope, type Trees } from "./snapshot";

type Tree = ReadonlyMap<string, Entry>;
type Files = ReadonlyMap<string, string>;

function policyAtHead(directory: string, head: Tree) {
  const entry = head.get(policyFile);
  if (!entry?.regular) throw new ScanError("Commit a regular " + policyFile + " at HEAD to check repetition.");
  const text = readBlobs(directory, new Set([entry.id])).get(entry.id);
  if (text === undefined) throw new ScanError("Could not read " + policyFile + " as UTF-8.");
  return readPolicy(text);
}

function select(tree: Tree, policy: Policy, revision: "HEAD" | "merge base") {
  const files = new Map<string, string>();
  const missing = new Set(policy.roots);
  for (const [path, entry] of tree) {
    if (!entry.regular) continue;
    for (const root of policy.roots) {
      if (root === "." || path === root || path.startsWith(root + "/")) {
        files.set(path, entry.id);
        missing.delete(root);
      }
    }
  }
  if (revision === "HEAD" && !files.size) {
    throw new ScanError("No configured paths have regular files at HEAD: " + JSON.stringify([...policy.roots]) + ".");
  }
  const [absent] = missing;
  if (revision === "HEAD" && absent) {
    throw new ScanError("Path " + JSON.stringify(absent) + " has no regular files at HEAD (" + filters(policy) + ").");
  }
  return files;
}

function identical(head: Files, base: Files) {
  if (head.size !== base.size) return false;
  for (const [path, id] of head) if (base.get(path) !== id) return false;
  return true;
}

function contents(directory: string, files: Files) {
  const blobs = readBlobBytes(directory, new Set(files.values()));
  const result = new Map<string, Uint8Array>();
  for (const [path, id] of files) {
    const bytes = blobs.get(id);
    if (!bytes) throw new GitInputError("Could not read " + path + ".");
    result.set(path, bytes);
  }
  return result;
}

const empty: Scan = { coverage: { sources: 0, formats: [] }, matches: [] };

export function checkGitRepetition(directory: string, scope: Scope | Trees): Run {
  const check = "repetition";
  try {
    const trees = "head" in scope ? scope : committedTrees(directory, scope);
    const policy = policyAtHead(directory, trees.head);
    const files = select(trees.head, policy, "HEAD");
    const scan = createScanner(policy);
    const head = scan(contents(directory, files), "HEAD");
    if (!head.coverage.sources) {
      throw new ScanError("jscpd analyzed no files at HEAD (" + filters(policy) + ").");
    }
    if (trees.kind === "tree") return [checkRepetition(head)];

    const prior = trees.before === trees.head ? files : select(trees.before, policy, "merge base");
    const base = identical(files, prior) ? head
      : prior.size ? scan(contents(directory, prior), "merge base") : empty;
    return [checkRepetition(head, { base, renamedFrom: trees.renamedFrom })];
  } catch (error) {
    if (!(error instanceof GitInputError || error instanceof ScanError)) throw error;
    return [{ check, status: "refused", reason: error.message }];
  }
}
