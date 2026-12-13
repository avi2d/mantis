import { posix } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { inventoryFindings } from "../docs/adr";
import { linkFindings, outlineFindings, parsePage, type Page } from "../docs/check";
import { markdownFile } from "../docs/links";
import { adrIndex, docs } from "../docs/settings";
import { verdict, type CheckResult, type Run } from "../result";
import { configPath } from "../settings";
import { GitInputError, readBlobs } from "./objects";
import { policyAt, priorPolicy } from "./policy";
import { changed, type Tree, type Trees } from "./snapshot";

function readDocuments(directory: string, trees: Trees) {
  const ids = new Set<string>();
  const revisions = trees.kind === "change" ? [trees.head, trees.before] : [trees.head];
  for (const tree of revisions) {
    for (const [path, entry] of tree) if (entry.regular && markdownFile(path)) ids.add(entry.id);
  }
  const texts = readBlobs(directory, ids);
  const parsed = new Map<string, Page>();
  function documents(targets: Tree) {
    const pages = new Map<string, Page>();
    for (const [path, entry] of targets) {
      if (!entry.regular || !markdownFile(path)) continue;
      const text = texts.get(entry.id);
      if (text === undefined) throw new GitInputError("Could not read " + path + " as UTF-8.");
      const page = parsed.get(entry.id) ?? parsePage(text);
      pages.set(path, page);
      parsed.set(entry.id, page);
    }
    return { pages, targets };
  }
  return { current: documents(trees.head), previous: trees.kind === "change" ? documents(trees.before) : undefined };
}

export function checkDocs(directory: string, trees: Trees): Run {
  const check = "docs";
  const policy = policyAt(directory, trees.head, { docs }).docs;
  const { current, previous } = readDocuments(directory, trees);
  const templates = new Map(policy?.templates?.map(({ path, template }) => [path, template]));
  for (const path of templates.keys()) {
    if (!current.pages.has(path)) {
      throw new GitInputError("docs.templates must name a tracked Markdown file: " + JSON.stringify(path) + ".");
    }
  }
  const recheck = trees.kind === "change" && templates.size > 0 && changed(trees, configPath)
    && !isDeepStrictEqual(policy, priorPolicy(directory, trees.before, { docs })?.docs);
  const results: CheckResult[] = [];
  for (const [path, page] of current.pages) {
    const template = templates.get(path);
    const findings = template && (recheck || changed(trees, path)) ? outlineFindings(page.root, path, template) : [];
    const oldPath = trees.kind === "change" ? trees.renamedFrom.get(path) ?? path : path;
    results.push(verdict(check, [...findings, ...linkFindings(current, path, previous, oldPath)]));
  }
  const [first, ...rest] = results;
  return first ? [first, ...rest] : [{ check, status: "skipped", reason: "No tracked Markdown files." }];
}

export function checkAdrIndex(directory: string, trees: Trees): Run {
  const check = "adr-index";
  const policy = policyAt(directory, trees.head, { adrIndex }).adrIndex;
  if (!policy) throw new GitInputError("Declare adrIndex.directory and adrIndex.index in mantis.core.json.");
  const { directory: folder, index } = policy;
  if (trees.head.get(folder)?.mode !== "040000") {
    throw new GitInputError("adrIndex.directory must name a tracked directory: " + JSON.stringify(folder) + ".");
  }
  const entry = trees.head.get(index);
  if (!entry?.regular) {
    throw new GitInputError("adrIndex.index must name a tracked regular file: " + JSON.stringify(index) + ".");
  }
  function records(tree: Tree) {
    return new Set([...tree].filter(([path, file]) => file.regular && path !== index
      && markdownFile(path) && posix.dirname(path) === folder).map(([path]) => path));
  }
  const paths = records(trees.head);
  if (trees.kind === "change" && !changed(trees, index)
    && (!changed(trees, configPath) || isDeepStrictEqual(policy, priorPolicy(directory, trees.before, { adrIndex })?.adrIndex))
    && ![...paths].some(path => changed(trees, path)) && isDeepStrictEqual(paths, records(trees.before))) {
    return [{ check, status: "skipped", reason: "No change to the declared index or records." }];
  }
  const source = readBlobs(directory, new Set([entry.id])).get(entry.id);
  if (source === undefined) throw new GitInputError("Could not read index " + JSON.stringify(index) + " at HEAD.");
  return [verdict(check, inventoryFindings(paths, source, index, folder))];
}
