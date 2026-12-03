import { posix } from "node:path";
import type { Policies } from "./policy-settings";
import type { Finding, GateResult } from "./gate-result";
import { localTarget, markdownFile, markdownLinks, markdownNodes, parseMarkdown } from "./markdown";
import { settingsChanged } from "./settings-change";
import { regularFile, type Snapshot } from "./snapshot";

type IndexEntry = { readonly path: string; readonly line: number };

function readIndex(source: string, index: string, directory: string): readonly IndexEntry[] {
  const links = markdownLinks([...markdownNodes(parseMarkdown(source))]);
  return links.flatMap(({ url, line, kind }) => {
    if (kind !== "link") return [];
    const target = localTarget(url, index);
    if (target.kind !== "local" || target.path === index || !markdownFile(target.path)
      || posix.dirname(target.path) !== directory) return [];
    return [{ path: target.path, line }];
  });
}

function inventoryFindings(records: ReadonlySet<string>, links: readonly IndexEntry[], index: string): readonly Finding[] {
  const findings: Finding[] = [];
  const seen = new Set<string>();
  let last: string | undefined;
  for (const { path, line } of links) {
    const quoted = JSON.stringify(path);
    if (!records.has(path)) {
      findings.push({ path: index, line, rule: "unexpected-record", fix: `Remove the entry for ${quoted}.` });
      continue;
    }
    if (seen.has(path)) {
      findings.push({ path: index, line, rule: "duplicate-record", fix: `List ${quoted} only once.` });
      continue;
    }
    if (last !== undefined && last > path) {
      findings.push({ path: index, line, rule: "record-order", fix: "List records in path order." });
    }
    last = path;
    seen.add(path);
  }
  for (const path of records) {
    if (!seen.has(path)) findings.push({
      path: index, line: 1, rule: "missing-record", fix: `Add a link to ${JSON.stringify(path)}.`,
    });
  }
  return findings;
}

function inventory(entries: Snapshot["entries"], directory: string, index: string): Snapshot["entries"] {
  return new Map([...entries].filter(([path, entry]) =>
    path !== index && markdownFile(path) && posix.dirname(path) === directory && regularFile(entry)));
}

function inventoryChanged(current: Snapshot["entries"], previous: Snapshot["entries"]): boolean {
  return current.size !== previous.size || Array.from(current).some(([path, entry]) => {
    const old = previous.get(path);
    return old?.oid !== entry.oid || old.mode !== entry.mode;
  });
}

export function checkAdrIndex(snapshot: Snapshot, config: Pick<Policies, "adrIndex">): GateResult {
  const policy = config.adrIndex;
  if (!policy) throw new Error("Declare adrIndex.directory and adrIndex.index in mantis.core.json.");
  const { directory, index } = policy;
  if (![...snapshot.entries.keys()].some((path) => path.startsWith(directory + "/"))) {
    throw new Error(`adrIndex.directory must name a tracked directory: ${JSON.stringify(directory)}.`);
  }
  const entry = snapshot.entries.get(index);
  if (!entry || !regularFile(entry)) {
    throw new Error(`adrIndex.index must name a tracked regular file: ${JSON.stringify(index)}.`);
  }
  const records = inventory(snapshot.entries, directory, index);
  const { scope } = snapshot;
  if (scope.kind === "change" && !scope.previous.has(index) && !settingsChanged(snapshot, "adrIndex", policy)
    && !inventoryChanged(records, inventory(scope.before, directory, index))) {
    return { kind: "skip", detail: "skipped; no change to the declared index or records" };
  }
  const source = snapshot.read(new Map([[index, entry]])).get(index);
  if (source === undefined) throw new Error(`Could not read index ${JSON.stringify(index)} at HEAD.`);
  const findings = inventoryFindings(new Set(records.keys()), readIndex(source, index, directory), index);
  if (findings.length > 0) return { kind: "finding", findings };
  return { kind: "pass", detail: `checked ${records.size} ${records.size === 1 ? "record" : "records"}; no findings` };
}
