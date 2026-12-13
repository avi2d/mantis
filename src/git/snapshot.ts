import { fields, gitText, GitInputError } from "./objects";

const oid = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

function resolveHead(directory: string) {
  const info = gitText(directory, [
    "rev-parse", "--show-prefix", "--is-inside-work-tree", "--verify", "HEAD^{commit}",
  ], "Run at the root of a Git worktree with a committed HEAD.");
  const [prefix, inside, head, end, ...extra] = info.split("\n");
  if (prefix !== "" || inside !== "true" || !head || !oid.test(head) || end !== "" || extra.length) {
    throw new GitInputError("Run at the root of a Git worktree with a committed HEAD.");
  }
  return head;
}

export type Scope = { readonly kind: "tree" } | { readonly kind: "change"; readonly base: string };
export type Entry = { readonly mode: string; readonly regular: boolean; readonly id: string };
type Blob = { readonly path: string; readonly id: string };
type File = Blob & { readonly original?: Blob };

function regular(mode: string) {
  return mode === "100644" || mode === "100755";
}

function readTree(directory: string, revision: string, only?: string) {
  const entries = new Map<string, Entry>();
  const args = only ? ["-z", "--full-tree", revision, "--", only] : ["-rtz", "--full-tree", revision];
  const tree = gitText(directory, ["ls-tree", ...args], "Could not read the committed tree.");
  for (const field of fields(tree)) {
    const [, mode, id, path] = /^(\d+) (?:blob|commit|tree) ([a-f0-9]+)\t(.+)$/s.exec(field) ?? [];
    if (!mode || !id || !oid.test(id) || !path || entries.has(path)) {
      throw new GitInputError("Git returned an invalid tree entry.");
    }
    entries.set(path, { mode, get regular() { return regular(mode); }, id });
  }
  return entries;
}

export function headEntry(directory: string, path: string) {
  return readTree(directory, resolveHead(directory), path).get(path);
}

function mergeBase(directory: string, base: string, head: string) {
  const history = "Change scope requires full Git history.";
  if (gitText(directory, ["rev-parse", "--is-shallow-repository"], history) !== "false\n") {
    throw new GitInputError(history);
  }
  const problem = "Could not resolve the base commit.";
  const tip = gitText(directory, ["rev-parse", "--verify", "--end-of-options", base + "^{commit}"], problem).trim();
  if (!oid.test(tip)) throw new GitInputError(problem);
  const unique = "Change scope requires one common merge base.";
  const ancestor = gitText(directory, ["merge-base", "--all", "--", tip, head], unique).trim();
  if (!oid.test(ancestor)) throw new GitInputError(unique);
  return ancestor;
}

export function changedPaths(directory: string, base: string) {
  const head = resolveHead(directory);
  return pathsBetween(directory, mergeBase(directory, base, head), head);
}

function pathsBetween(directory: string, ancestor: string, head: string) {
  return fields(gitText(directory, [
    "diff", "--name-only", "--no-renames", "-z", "--no-relative", "--no-ext-diff",
    "--no-textconv", "--ignore-submodules=none", ancestor, head, "--",
  ], "Could not read committed paths."));
}

function changes(directory: string, base: string, head: string) {
  const problem = "Could not read committed changes.";
  const output = gitText(directory, [
    "diff", "--raw", "--no-abbrev", "--find-renames", "-l0", "-z", "--no-relative",
    "--no-ext-diff", "--no-textconv", "--ignore-submodules=none", base, head, "--",
  ], problem);
  const records = fields(output);
  const files: File[] = [];
  for (let i = 0; i < records.length;) {
    const header = records[i++];
    const [, from, to, previous, id, status] =
      /^:(\d{6}) (\d{6}) ([a-f0-9]+) ([a-f0-9]+) ([ADMT]|R\d{1,3})$/.exec(header ?? "") ?? [];
    const oldPath = records[i++];
    const path = status?.startsWith("R") ? records[i++] : oldPath;
    if (!from || !to || !previous || !id || !oid.test(previous) || !oid.test(id) || !path || !oldPath) {
      throw new GitInputError(problem);
    }
    if (!regular(to)) continue;
    files.push(regular(from) ? { path, id, original: { path: oldPath, id: previous } } : { path, id });
  }
  return files;
}

export function inputTree(directory: string, scope: Scope | Trees, policyPath: string) {
  if ("head" in scope) {
    if (scope.kind === "tree") return scope;
    const paths = new Set(scope.files.map(file => file.path));
    return { kind: "change", head: scope.head, changed: paths, previous: scope.before.get(policyPath) } as const;
  }
  const revision = resolveHead(directory);
  const head = readTree(directory, revision);
  if (scope.kind === "tree") return { kind: "tree", head } as const;

  const base = mergeBase(directory, scope.base, revision);
  const changed = new Set(pathsBetween(directory, base, revision));
  const previous = changed.has(policyPath)
    ? readTree(directory, base, policyPath).get(policyPath)
    : head.get(policyPath);
  return { kind: "change", head, changed, previous } as const;
}

export function committedTrees(directory: string, scope: Scope) {
  const revision = resolveHead(directory);
  const head = readTree(directory, revision);
  if (scope.kind === "tree") return { kind: "tree", head } as const;

  const base = mergeBase(directory, scope.base, revision);
  const before = base === revision ? head : readTree(directory, base);
  let files: File[] | undefined;
  let renamedFrom: Map<string, string> | undefined;
  return {
    kind: "change", head, before, revision, base,
    get files() {
      return files ??= base === revision ? [] : changes(directory, base, revision);
    },
    get renamedFrom() {
      if (!renamedFrom) {
        renamedFrom = new Map();
        for (const { path, original } of this.files) {
          if (original && path !== original.path) renamedFrom.set(path, original.path);
        }
      }
      return renamedFrom;
    },
  } as const;
}

export type Trees = ReturnType<typeof committedTrees>;
export type Tree = ReadonlyMap<string, Entry>;

export function changed(trees: Trees, path: string) {
  if (trees.kind === "tree") return true;
  const before = trees.before.get(path);
  const after = trees.head.get(path);
  return before?.id !== after?.id || before?.mode !== after?.mode;
}

export function snapshot(directory: string, scope: Scope | Trees, configPath: string) {
  if (scope.kind === "change") {
    if ("head" in scope) return { config: scope.head.get(configPath), files: scope.files };
    const head = resolveHead(directory);
    const base = mergeBase(directory, scope.base, head);
    const config = readTree(directory, head, configPath).get(configPath);
    return { config, files: changes(directory, base, head) };
  }
  const tree = "head" in scope ? scope.head : readTree(directory, resolveHead(directory));
  const files: File[] = [];
  for (const [path, entry] of tree) {
    if (entry.regular) files.push({ path, id: entry.id });
  }
  return { config: tree.get(configPath), files };
}
