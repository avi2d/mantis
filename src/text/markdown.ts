import type { RootContent, Root } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmTableFromMarkdown } from "mdast-util-gfm-table";
import { gfmTable } from "micromark-extension-gfm-table";

export function parseMarkdown(source: string): Root {
  const body = source.replace(/^\uFEFF?---[\t ]*\r?\n(?:[^\n]*\n)*?---[\t ]*(?:\r?\n|$)/,
    (block) => block.replace(/[^\r\n]/g, " "));
  return fromMarkdown(body, { extensions: [gfmTable()], mdastExtensions: [gfmTableFromMarkdown()] });
}

export function* markdownNodes(root: Root | RootContent): Generator<RootContent> {
  if ("children" in root) {
    for (const child of root.children) {
      yield child;
      yield* markdownNodes(child);
    }
  }
}
