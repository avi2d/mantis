import GithubSlugger from "github-slugger";
import type { RootContent } from "mdast";
import { posix } from "node:path";
import { htmlElements } from "../text/html";

export const markdownFile = (path: string): boolean => /\.md$/i.test(path);

export function headingText(heading: RootContent): string {
  if (heading.type === "text" || heading.type === "inlineCode") return heading.value;
  if (heading.type === "image" || heading.type === "imageReference") return heading.alt ?? "";
  if (!("children" in heading)) return "";
  return heading.children.map(headingText).join("");
}

export type MarkdownLink = { readonly url: string; readonly line: number; readonly kind: "link" | "image" };

export function markdownLinks(nodes: readonly RootContent[]): MarkdownLink[] {
  const definitions = new Map<string, string>();
  for (const node of nodes) {
    if (node.type === "definition" && !definitions.has(node.identifier)) definitions.set(node.identifier, node.url);
  }
  return nodes.flatMap((node) => {
    const link = markdownLink(node, definitions);
    return link ? [link] : [];
  });
}

function markdownLink(node: RootContent, definitions: ReadonlyMap<string, string>): MarkdownLink | undefined {
  const line = node.position?.start.line ?? 1;
  if (node.type === "link" || node.type === "image") return { url: node.url, line, kind: node.type };
  if (node.type !== "linkReference" && node.type !== "imageReference") return undefined;
  const url = definitions.get(node.identifier);
  if (url === undefined) return undefined;
  return { url, line, kind: node.type === "linkReference" ? "link" : "image" };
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
    const target = decodeURIComponent(location.replace(/\?.*$/s, ""));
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
