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

type Entry = { readonly regular: boolean; readonly id: string };

function readTree(directory: string, revision: string) {
  const entries = new Map<string, Entry>();
  const tree = gitText(directory, ["ls-tree", "-rz", "--full-tree", revision], "Could not read the committed tree.");
  for (const field of fields(tree)) {
    const [, mode, id, path] = /^(\d+) (?:blob|commit) ([a-f0-9]+)\t(.+)$/s.exec(field) ?? [];
    if (!mode || !id || !oid.test(id) || !path || entries.has(path)) {
      throw new GitInputError("Git returned an invalid tree entry.");
    }
    entries.set(path, { regular: mode === "100644" || mode === "100755", id });
  }
  return entries;
}

export function committedTree(directory: string) {
  return readTree(directory, resolveHead(directory));
}
