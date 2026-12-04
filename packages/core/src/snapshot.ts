import { runGit } from "@avi2dg/mantis-shared";

export type ScopeChoice = { readonly kind: "tree" } | { readonly kind: "change"; readonly base: string };

export type Entry = { readonly mode: string; readonly oid: string };

export type Snapshot = {
  readonly entries: ReadonlyMap<string, Entry>;
  readonly read: (entries: ReadonlyMap<string, Entry>) => ReadonlyMap<string, string>;
  readonly readBytes: (entries: ReadonlyMap<string, Entry>) => ReadonlyMap<string, Uint8Array>;
  readonly scope:
    | { readonly kind: "tree" }
    | { readonly kind: "change"; readonly before: ReadonlyMap<string, Entry>;
      readonly previous: ReadonlyMap<string, Entry | undefined>;
      readonly renamedFrom: ReadonlyMap<string, string>;
      readonly changedLines: (before: Entry, after: Entry) => readonly ChangedLines[];
      readonly history: () => ReturnType<typeof readHistory> };
};

export type ChangedLines =
  | { readonly kind: "added"; readonly first: number; readonly last: number }
  | { readonly kind: "removed"; readonly after: number };

const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

function gitOutput(directory: string, args: readonly string[], problem: string, input?: Uint8Array): Uint8Array {
  let result: ReturnType<typeof runGit>;
  try {
    result = runGit(directory, ["--no-replace-objects", ...args], input);
  } catch {
    throw new Error(problem);
  }
  if (!result.success) throw new Error(problem);
  return result.stdout;
}

function decode(bytes: Uint8Array, problem: string): string {
  try {
    return utf8.decode(bytes);
  } catch {
    throw new Error(`${problem} Git output is not UTF-8.`);
  }
}

function gitText(directory: string, args: readonly string[], problem: string): string {
  return decode(gitOutput(directory, args, problem), problem);
}

function readFiles(directory: string, entries: ReadonlyMap<string, Entry>): ReadonlyMap<string, Uint8Array> {
  if (entries.size === 0) return new Map();
  const problem = "Could not read a committed file.";
  const oids = new Set(Array.from(entries.values(), ({ oid }) => oid));
  const input = new TextEncoder().encode([...oids].join("\n") + "\n");
  const output = gitOutput(directory, ["cat-file", "--batch"], problem, input);
  const contents = new Map<string, Uint8Array>();
  let offset = 0;
  for (const oid of oids) {
    const end = output.indexOf(10, offset);
    if (end === -1) throw new Error(problem);
    const header = decode(output.subarray(offset, end), problem);
    const match = /^([a-f\d]+) blob (\d+)$/.exec(header);
    if (!match || match[1] !== oid) throw new Error(problem);
    const size = Number(match[2]);
    const first = end + 1;
    const last = first + size;
    if (!Number.isSafeInteger(size) || last >= output.length || output[last] !== 10) throw new Error(problem);
    contents.set(oid, output.subarray(first, last));
    offset = last + 1;
  }
  if (offset !== output.length) throw new Error(problem);
  return new Map(Array.from(entries, ([path, { oid }]) => {
    const source = contents.get(oid);
    if (source === undefined) throw new Error(problem);
    return [path, source];
  }));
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
  const renamedFrom = new Map<string, string>();
  for (let i = 0; i < fields.length;) {
    const status = fields[i++];
    const oldPath = fields[i++];
    const newPath = status.startsWith("R") ? fields[i++] : oldPath;
    if (!oldPath || !newPath || !/^(?:[ADMT]|R\d+)$/.test(status)) {
      throw new Error("Git returned an invalid change entry.");
    }
    if (status !== "D") previous.set(newPath, before.get(oldPath));
    if (oldPath !== newPath) renamedFrom.set(newPath, oldPath);
  }
  return { previous, renamedFrom };
}

function parseHunks(section: string, problem: string): ChangedLines[] {
  const changes: ChangedLines[] = [];
  for (const header of section.split("\n").filter((text) => text.startsWith("@@"))) {
    const match = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(header);
    if (!match) throw new Error(problem);
    const start = Number(match[1]);
    const count = Number(match[2] || "1");
    const last = start + count - 1;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(count) || !Number.isSafeInteger(last)
      || (count > 0 && start === 0)) throw new Error(problem);
    changes.push(count === 0 ? { kind: "removed", after: start } : { kind: "added", first: start, last });
  }
  return changes;
}

function readChangedLines(directory: string, ancestor: string, head: string) {
  const problem = "Could not read changed lines.";
  const patch = new TextDecoder("latin1").decode(gitOutput(directory, [
    "diff", "--no-ext-diff", "--no-textconv", "--no-color", "--no-relative", "--ignore-submodules=none",
    "--find-renames", "-l0", "--no-indent-heuristic", "--diff-algorithm=myers", "--unified=0",
    "--inter-hunk-context=0", "--text", "--full-index", "--submodule=short", ancestor, head, "--",
  ], problem));
  const ranges = new Map<string, readonly ChangedLines[]>();
  for (const section of patch.split(/^diff --git /m).slice(1)) {
    const index = /^index ([a-f\d]+)\.\.([a-f\d]+)(?: [0-7]+)?$/m.exec(section);
    if (!index) {
      if (/^@@ /m.test(section)) throw new Error(problem);
      continue;
    }
    ranges.set(`${index[1]}:${index[2]}`, parseHunks(section, problem));
  }
  return (before: Entry, after: Entry): readonly ChangedLines[] => {
    if (before.oid === after.oid) return [];
    const changes = ranges.get(`${before.oid}:${after.oid}`);
    if (!changes || changes.length === 0) throw new Error(problem);
    return changes;
  };
}

function readHistory(directory: string, ancestor: string, head: string) {
  const problem = "Could not read the committed history.";
  const range = `${ancestor}..${head}`;
  const objectFormat = gitText(directory, ["rev-parse", "--show-object-format"], problem).trim();
  if (objectFormat !== "sha1" && objectFormat !== "sha256") throw new Error(problem);
  const objects = gitText(directory, ["rev-parse", "--path-format=absolute", "--git-path", "objects"], problem).slice(0, -1);
  if (!objects.startsWith("/") || /[\p{C}]/u.test(objects)) throw new Error(problem);

  const log = gitText(directory, ["log", "--full-history", "--no-show-signature", "-z", "--format=%H%n%P%n%B", range, "--"], problem);
  const messages = new Map<string, string>();
  const merges = new Set<string>();
  for (const record of nulFields(log)) {
    const match = /^([a-f\d]{40}|[a-f\d]{64})\n([a-f\d ]*)\n([\s\S]*)$/.exec(record);
    if (!match) throw new Error(problem);
    const [, commit, parents, message] = match;
    const parentCount = parents === "" ? 0 : parents.split(" ").length;
    if (parentCount > 2) throw new Error("Cannot scan the resolution of a merge with more than two parents.");
    if (parentCount === 2) merges.add(commit);
    messages.set(commit, message);
  }
  return { range, objects, objectFormat, messages, merges } as const;
}

export function readSnapshot(directory: string, choice: ScopeChoice): Snapshot {
  const prefix = gitText(directory, ["rev-parse", "--show-prefix"], "Run at the Git repository root with Git available.");
  const inside = gitText(directory, ["rev-parse", "--is-inside-work-tree"], "Could not locate the Git worktree.");
  if (prefix !== "\n" || inside !== "true\n") throw new Error("Run at the Git repository root.");
  const head = gitText(directory, ["rev-parse", "--verify", "HEAD^{commit}"], "HEAD does not resolve to a commit.").trim();
  const readBytes: Snapshot["readBytes"] = (entries) => readFiles(directory, entries);
  const read: Snapshot["read"] = (entries) => new Map(Array.from(readBytes(entries), ([path, bytes]) =>
    [path, decode(bytes, "Could not read a committed file.")]));
  if (choice.kind === "tree") {
    return { entries: readTree(directory, head), read, readBytes, scope: { kind: "tree" } };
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
  const before = readTree(directory, ancestor);
  let changedLines: ReturnType<typeof readChangedLines> | undefined;
  return {
    entries: readTree(directory, head),
    read,
    readBytes,
    scope: {
      kind: "change",
      before,
      ...readChanges(directory, ancestor, head, before),
      history: () => readHistory(directory, ancestor, head),
      changedLines(oldEntry, newEntry) {
        changedLines ??= readChangedLines(directory, ancestor, head);
        return changedLines(oldEntry, newEntry);
      },
    },
  };
}
