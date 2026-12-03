import { posix } from "node:path";
import type { Policies } from "./policy-settings";
import { checkTemplates } from "./docs-templates";
import type { GateResult } from "./gate-result";
import { localTarget, markdownAnchors, markdownFile, markdownLinks, markdownNodes, parseMarkdown, type MarkdownLink } from "./markdown";
import { regularFile, type Snapshot } from "./snapshot";

type Entries = Snapshot["entries"];

function markdownDocuments(snapshot: Snapshot, entries: Entries) {
  const documents = new Map(Array.from(snapshot.read(new Map(
    [...entries].filter(([path, entry]) => markdownFile(path) && regularFile(entry)),
  )), ([path, text]) => [path, parseMarkdown(text)]));
  const directories = new Set(["."]);
  for (const path of entries.keys()) {
    for (let directory = posix.dirname(path); !directories.has(directory); directory = posix.dirname(directory)) {
      directories.add(directory);
    }
  }
  const anchors = new Map<string, ReadonlySet<string>>();
  function exists(target: ReturnType<typeof localTarget>): boolean {
    if (target.kind === "external") return true;
    if (target.kind === "invalid") return false;
    const entry = entries.get(target.path);
    if (!entry) return directories.has(target.path) && !target.anchor;
    if (!regularFile(entry)) return !target.anchor;
    const nodes = documents.get(target.path);
    if (!target.anchor || !nodes) return true;
    const ids = anchors.get(target.path) ?? markdownAnchors([...markdownNodes(nodes)]);
    anchors.set(target.path, ids);
    return ids.has(target.anchor);
  }
  return {
    documents,
    broken(path: string) {
      const document = documents.get(path);
      if (!document) return [];
      return markdownLinks([...markdownNodes(document)]).filter(({ url }) => !exists(localTarget(url, path)));
    },
  };
}

function newlyBroken(current: readonly MarkdownLink[], previous: readonly MarkdownLink[]): readonly MarkdownLink[] {
  const oldCounts = new Map<string, number>();
  for (const { url } of previous) oldCounts.set(url, (oldCounts.get(url) ?? 0) + 1);
  return current.filter(({ url }) => {
    const count = oldCounts.get(url) ?? 0;
    if (count === 0) return true;
    oldCounts.set(url, count - 1);
    return false;
  });
}

export function checkDocs(snapshot: Snapshot, config: Pick<Policies, "docs">): GateResult {
  const { scope } = snapshot;
  const current = markdownDocuments(snapshot, snapshot.entries);
  const findings = [...checkTemplates(snapshot, config.docs, current.documents)];
  const { size } = current.documents;
  if (size === 0) return { kind: "skip", detail: "skipped; no tracked Markdown files" };
  const previous = scope.kind === "change" ? markdownDocuments(snapshot, scope.before) : undefined;
  for (const path of current.documents.keys()) {
    const broken = current.broken(path);
    if (broken.length === 0) continue;
    const oldPath = scope.kind === "change" ? scope.renamedFrom.get(path) ?? path : path;
    for (const { url, line } of newlyBroken(broken, previous?.broken(oldPath) ?? [])) {
      findings.push({ path, line, rule: "broken-link", fix: `Resolve the local link ${JSON.stringify(url)} at HEAD.` });
    }
  }
  if (findings.length > 0) return { kind: "finding", findings };
  const verb = scope.kind === "change" ? "compared" : "checked";
  return { kind: "pass", detail: `${verb} ${size} Markdown ${size === 1 ? "file" : "files"}; no findings` };
}
