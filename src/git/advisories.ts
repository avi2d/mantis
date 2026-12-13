import { isDeepStrictEqual } from "node:util";
import { advisoryFindings } from "../advisories/report";
import { advisories } from "../advisories/settings";
import { verdict, type Run } from "../result";
import { scanLockfiles } from "../scanners/osv";
import { configPath } from "../settings";
import { GitInputError, readBlobBytes } from "./objects";
import { policyAt } from "./policy";
import { changed, type Trees } from "./snapshot";

export async function checkAdvisories(directory: string, trees: Trees): Promise<Run> {
  const check = "advisories";
  const head = trees.head.get("bun.lock");
  if (!head?.regular) throw new GitInputError("A tracked regular bun.lock at HEAD is required.");
  const base = trees.kind === "change" ? trees.before.get("bun.lock") : undefined;
  if (base && !base.regular) throw new GitInputError("bun.lock at the merge base must be a regular file.");
  const policy = policyAt(directory, trees.head, { advisories }).advisories;
  const previous = trees.kind === "change" && changed(trees, configPath)
    ? policyAt(directory, trees.before, { advisories }).advisories : policy;
  if (head.id === base?.id && isDeepStrictEqual(previous, policy)) {
    return [{ check, status: "skipped", reason: "bun.lock and acknowledgement policy did not change." }];
  }
  const bytes = readBlobBytes(directory, new Set(base ? [head.id, base.id] : [head.id]));
  function content(id: string) {
    const data = bytes.get(id);
    if (!data) throw new GitInputError("Could not read bun.lock.");
    return data;
  }
  const { after, before } = await scanLockfiles(content(head.id), base && content(base.id));
  const scope = trees.kind === "change" ? { kind: "change", previous: before } as const : { kind: "tree" } as const;
  const acknowledgements = { before: previous?.acknowledgements ?? [], after: policy?.acknowledgements ?? [] };
  return [verdict(check, advisoryFindings(after, scope, acknowledgements, new Date().toISOString().slice(0, 10)))];
}
