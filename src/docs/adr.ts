import { posix } from "node:path";
import type { Finding } from "../result";
import { markdownNodes, parseMarkdown } from "../text/markdown";
import { localTarget, markdownFile, markdownLinks } from "./links";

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

export function inventoryFindings(records: ReadonlySet<string>, source: string, index: string, directory: string) {
  const links = readIndex(source, index, directory);
  const findings: Finding[] = [];
  const seen = new Set<string>();
  let last: string | undefined;
  for (const { path, line } of links) {
    const quoted = JSON.stringify(path);
    if (!records.has(path)) {
      findings.push({ location: { path: index, line }, problem: "The index does not match the records.", rule: "unexpected-record", fix: `Remove the entry for ${quoted}.` });
      continue;
    }
    if (seen.has(path)) {
      findings.push({ location: { path: index, line }, problem: "The index does not match the records.", rule: "duplicate-record", fix: `List ${quoted} only once.` });
      continue;
    }
    if (last !== undefined && last > path) {
      findings.push({ location: { path: index, line }, problem: "The index does not match the records.", rule: "record-order", fix: "List records in path order." });
    }
    last = path;
    seen.add(path);
  }
  for (const path of records) {
    if (!seen.has(path)) findings.push({
      location: { path: index, line: 1 }, problem: "The record is missing from the index.", rule: "missing-record", fix: `Add a link to ${JSON.stringify(path)}.`,
    });
  }
  return findings.sort((a, b) => (a.location?.line ?? 0) - (b.location?.line ?? 0));
}
