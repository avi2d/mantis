import GithubSlugger from "github-slugger";
import type { RootContent, Root } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { posix } from "node:path";
import { htmlElements } from "./html";

export const markdownFile = (path: string): boolean => /\.md$/i.test(path);

export function parseMarkdown(source: string): Root {
  const body = source.replace(/^\uFEFF?---[\t ]*\r?\n(?:[^\n]*\n)*?---[\t ]*(?:\r?\n|$)/,
    (block) => block.replace(/[^\r\n]/g, " "));
  return fromMarkdown(body);
}

export function* markdownNodes(root: Root | RootContent): Generator<RootContent> {
  if ("children" in root) {
    for (const child of root.children) {
      yield child;
      yield* markdownNodes(child);
    }
  }
}

function headingText(heading: RootContent): string {
  if (heading.type === "text" || heading.type === "inlineCode") return heading.value;
  if (heading.type === "image" || heading.type === "imageReference") return heading.alt ?? "";
  if (!("children" in heading)) return "";
  return heading.children.map(headingText).join("");
}

export type MarkdownLink = { readonly url: string; readonly line: number };

export function markdownLinks(nodes: readonly RootContent[]): MarkdownLink[] {
  const definitions = new Map<string, string>();
  for (const node of nodes) {
    if (node.type === "definition" && !definitions.has(node.identifier)) definitions.set(node.identifier, node.url);
  }
  const links: MarkdownLink[] = [];
  for (const node of nodes) {
    const line = node.position?.start.line ?? 1;
    if (node.type === "link" || node.type === "image") links.push({ url: node.url, line });
    if (node.type === "linkReference" || node.type === "imageReference") {
      const url = definitions.get(node.identifier);
      if (url !== undefined) links.push({ url, line });
    }
  }
  return links;
}

export function markdownAnchors(nodes: readonly RootContent[]): ReadonlySet<string> {
  const slugger = new GithubSlugger();
  const anchors = new Set<string>();
  for (const node of nodes) {
    if (node.type === "heading") anchors.add(slugger.slug(headingText(node)));
    if (node.type !== "html") continue;
    for (const element of htmlElements(node.value)) {
      const attributes = element.attrs.filter(({ name }) => name === "id" || (element.tagName === "a" && name === "name"));
      for (const { value } of attributes) anchors.add(value);
    }
  }
  return anchors;
}

type LinkTarget =
  | { readonly kind: "external" }
  | { readonly kind: "invalid" }
  | { readonly kind: "local"; readonly path: string; readonly anchor: string };

export function localTarget(url: string, sourcePath: string): LinkTarget {
  if (/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(url)) return { kind: "external" } as const;
  const hash = url.indexOf("#");
  const location = hash < 0 ? url : url.slice(0, hash);
  try {
    const target = decodeURIComponent(location.split("?", 1)[0]);
    const anchor = hash < 0 ? "" : decodeURIComponent(url.slice(hash + 1));
    const path = !target ? sourcePath
      : posix.normalize(target.startsWith("/") ? target.slice(1) : posix.join(posix.dirname(sourcePath), target))
        .replace(/\/$/, "");
    if (path === ".." || path.startsWith("../") || path.startsWith("/")) return { kind: "invalid" } as const;
    return { kind: "local", path, anchor } as const;
  } catch {
    return { kind: "invalid" } as const;
  }
}
