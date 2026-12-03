import { runGit } from "@avi2dg/mantis-shared";

export type ScopeChoice = { readonly kind: "tree" } | { readonly kind: "change"; readonly base: string };

type Entry = { readonly mode: string; readonly oid: string };

export type Snapshot = {
  readonly entries: ReadonlyMap<string, Entry>;
  readonly read: (entry: Entry) => string;
  readonly scope:
    | { readonly kind: "tree" }
    | { readonly kind: "change"; readonly previous: ReadonlyMap<string, Entry | undefined>;
      readonly changedLines: (before: Entry, after: Entry) => readonly ChangedLines[] };
};

export type ChangedLines =
  | { readonly kind: "added"; readonly first: number; readonly last: number }
  | { readonly kind: "removed"; readonly after: number };

const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

function gitText(directory: string, args: readonly string[], problem: string): string {
  let result: ReturnType<typeof runGit>;
  try {
    result = runGit(directory, ["--no-replace-objects", ...args]);
  } catch {
    throw new Error(problem);
  }
  if (!result.success) throw new Error(problem);
  try {
    return utf8.decode(result.stdout);
  } catch {
    throw new Error(`${problem} Git output is not UTF-8.`);
  }
}

function nulFields(text: string): string[] {
  if (text === "") return [];
  if (!text.endsWith("\0")) throw new Error("Git returned an incomplete path list.");
  return text.slice(0, -1).split("\0");
}

function readTree(directory: string, commit: string): ReadonlyMap<string, Entry> {
  const entries = new Map<string, Entry>();
  const tree = gitText(directory, ["ls-tree", "-r", "-z", "--full-tree", commit], "Could not read the committed tree.");
  for (const field of nulFields(tree)) {
    const match = /^(\d+) (?:blob|commit) ([a-f\d]+)\t([\s\S]+)$/.exec(field);
    if (!match) throw new Error("Git returned an invalid tree entry.");
    const [, mode, oid, path] = match;
    entries.set(path, { mode, oid });
  }
  return entries;
}

export function regularFile(entry: Entry): boolean {
  return entry.mode === "100644" || entry.mode === "100755";
}

function readChanges(directory: string, ancestor: string, head: string, before: ReadonlyMap<string, Entry>) {
  const fields = nulFields(gitText(directory, [
    "diff", "--no-ext-diff", "--no-textconv", "--no-relative", "--ignore-submodules=none",
    "--find-renames", "-l0", "--name-status", "-z", ancestor, head, "--",
  ], "Could not read the change scope diff."));
  const previous = new Map<string, Entry | undefined>();
  for (let i = 0; i < fields.length;) {
    const status = fields[i++];
    const oldPath = fields[i++];
    const newPath = status.startsWith("R") ? fields[i++] : oldPath;
    if (!oldPath || !newPath || !/^(?:[ADMT]|R\d+)$/.test(status)) {
      throw new Error("Git returned an invalid change entry.");
    }
    if (status !== "D") previous.set(newPath, before.get(oldPath));
  }
  return previous;
}

function blobChanges(directory: string, before: Entry, after: Entry): ChangedLines[] {
  if (before.oid === after.oid) return [];
  const patch = gitText(directory, [
    "diff", "--no-ext-diff", "--no-textconv", "--no-color", "--no-indent-heuristic",
    "--diff-algorithm=myers", "--unified=0", "--inter-hunk-context=0", "--text", before.oid, after.oid, "--",
  ], "Could not read changed lines.");
  const changes: ChangedLines[] = [];
  for (const match of patch.matchAll(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/gm)) {
    const start = Number(match[1]);
    const count = Number(match[2] || "1");
    changes.push(count === 0 ? { kind: "removed", after: start } : { kind: "added", first: start, last: start + count - 1 });
  }
  return changes;
}

export function readSnapshot(directory: string, choice: ScopeChoice): Snapshot {
  const prefix = gitText(directory, ["rev-parse", "--show-prefix"], "Run at the Git repository root with Git available.");
  const inside = gitText(directory, ["rev-parse", "--is-inside-work-tree"], "Could not locate the Git worktree.");
  if (prefix !== "\n" || inside !== "true\n") throw new Error("Run at the Git repository root.");
  const head = gitText(directory, ["rev-parse", "--verify", "HEAD^{commit}"], "HEAD does not resolve to a commit.").trim();
  const read = ({ oid }: Entry) => gitText(directory, ["cat-file", "blob", oid], "Could not read a committed file.");
  if (choice.kind === "tree") {
    return { entries: readTree(directory, head), read, scope: { kind: "tree" } };
  }

  const base = gitText(directory, ["rev-parse", "--verify", "--end-of-options", `${choice.base}^{commit}`],
    `Base ${JSON.stringify(choice.base)} does not resolve to a commit.`).trim();
  if (gitText(directory, ["rev-parse", "--is-shallow-repository"], "Could not verify the repository history.") === "true\n") {
    throw new Error("Change scope needs full Git history; fetch the missing history.");
  }
  const ancestors = gitText(directory, ["merge-base", "--all", "--", base, head],
    "Could not find a merge base between the base and HEAD.").trim().split("\n");
  const [ancestor] = ancestors;
  if (!ancestor) throw new Error("Could not find a merge base between the base and HEAD.");
  if (ancestors.length !== 1) throw new Error("More than one merge base exists between the base and HEAD.");
  return {
    entries: readTree(directory, head),
    read,
    scope: {
      kind: "change",
      previous: readChanges(directory, ancestor, head, readTree(directory, ancestor)),
      changedLines: (before, after) => blobChanges(directory, before, after),
    },
  };
}
