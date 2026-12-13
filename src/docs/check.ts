import type { Root } from "mdast";
import type { Finding } from "../result";
import { markdownNodes, parseMarkdown } from "../text/markdown";
import { headingText } from "../text/markdown";
import { localTarget, markdownAnchors, markdownLinks, type MarkdownLink } from "./links";
import { templateOutline, type TemplateName } from "./templates";

export function outlineFindings(document: Root, path: string, template: TemplateName): readonly Finding[] {
  const { title, sections } = templateOutline(template);
  const headings = document.children.filter((node) => node.type === "heading");
  const titles = headings.filter(({ depth }) => depth === 1);
  const findings: Finding[] = [];
  const add = (fix: string, line = 1) => { findings.push({ location: { path, line }, problem: "The outline does not match the template.", rule: "template-outline", fix }); };
  const actualTitle = titles[0];
  if (!actualTitle || titles.length !== 1 || !headingText(actualTitle).trim()) {
    add(`Use one level-one title for the ${template} template.`);
  } else if (title.kind === "fixed" && headingText(actualTitle) !== title.text) {
    add(`Use ${JSON.stringify(title.text)} as the title for the ${template} template.`, actualTitle.position?.start.line);
  }
  const subsections = headings.filter(({ depth }) => depth === 2).map(headingText);
  let last = -1;
  for (const { heading } of sections ?? []) {
    const first = subsections.indexOf(heading);
    if (first === -1) add(`Add the ${JSON.stringify(heading)} section required by the ${template} template.`);
    else if (first <= last) add(`Place the ${JSON.stringify(heading)} section in ${template} template order.`);
    else last = first;
  }
  return findings;
}

export function parsePage(text: string) {
  const root = parseMarkdown(text);
  const nodes = [...markdownNodes(root)];
  let anchors: ReadonlySet<string> | undefined;
  return { root, links: markdownLinks(nodes), get anchors() { return anchors ??= markdownAnchors(nodes); } };
}

export type Page = ReturnType<typeof parsePage>;
export type Documents = {
  readonly pages: ReadonlyMap<string, Page>;
  readonly targets: ReadonlyMap<string, { readonly regular: boolean }>;
};

function broken({ pages, targets }: Documents, path: string) {
  const page = pages.get(path);
  if (!page) return [];
  return page.links.filter(({ url }) => {
    const target = localTarget(url, path);
    if (target.kind !== "local") return target.kind === "invalid";
    if (target.path === ".") return Boolean(target.anchor);
    const entry = targets.get(target.path);
    if (!entry || !target.anchor) return !entry;
    if (!entry.regular) return true;
    const destination = pages.get(target.path);
    return destination !== undefined && !destination.anchors.has(target.anchor);
  });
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

export function linkFindings(current: Documents, path: string, previous: Documents | undefined, oldPath: string): Finding[] {
  const links = broken(current, path);
  if (!links.length) return [];
  return newlyBroken(links, previous ? broken(previous, oldPath) : []).map(({ url, line }) => ({
    rule: "broken-link", location: { path, line }, problem: "The link target is missing.",
    fix: `Resolve the local link ${JSON.stringify(url)} at HEAD.`,
  }));
}
