import { fields, gitText, GitInputError } from "./objects";

export function readHistory(directory: string, ancestor: string, head: string) {
  const problem = "Could not read the committed history.";
  const range = `${ancestor}..${head}`;
  const objectFormat = gitText(directory, ["rev-parse", "--show-object-format"], problem).trim();
  if (objectFormat !== "sha1" && objectFormat !== "sha256") throw new GitInputError(problem);
  const objects = gitText(directory, ["rev-parse", "--path-format=absolute", "--git-path", "objects"], problem).slice(0, -1);
  if (!objects.startsWith("/") || /[\p{C}]/u.test(objects)) throw new GitInputError(problem);

  const log = gitText(directory, ["log", "--full-history", "--no-show-signature", "-z", "--format=%H%n%P%n%B", range, "--"], problem);
  const messages = new Map<string, string>();
  const merges = new Set<string>();
  for (const record of fields(log)) {
    const match = /^([a-f\d]{40}|[a-f\d]{64})\n([a-f\d ]*)\n([\s\S]*)$/.exec(record);
    if (!match?.[1] || match[2] === undefined || match[3] === undefined) throw new GitInputError(problem);
    const [, commit, parents, message] = match;
    const parentCount = parents === "" ? 0 : parents.split(" ").length;
    if (parentCount > 2) throw new GitInputError("Cannot scan the resolution of a merge with more than two parents.");
    if (parentCount === 2) merges.add(commit);
    messages.set(commit, message);
  }
  return { range, objects, objectFormat, messages, merges } as const;
}
