import type { RootContent } from "mdast";
import { excludedElements, htmlText, type TextPart } from "../text/html";
import { markdownNodes, parseMarkdown } from "../text/markdown";

const sentences = new Intl.Segmenter("und", { granularity: "sentence" });
const word = /[\p{L}\p{N}][\p{L}\p{M}\p{N}]*(?:['’-][\p{L}\p{N}][\p{L}\p{M}\p{N}]*)*/gu;
const inlineTag = /^<(\/?)([a-z][a-z\d-]*)[\s/>]/i;

function excludedTagDepth(depth: number, html: string): number {
  const tag = inlineTag.exec(html);
  if (!tag?.[2] || !excludedElements.has(tag[2].toLowerCase())) return depth;
  return tag[1] ? Math.max(0, depth - 1) : depth + 1;
}

function inlineParts(block: RootContent): TextPart[] {
  const parts: TextPart[] = [];
  let hidden = 0;
  for (const child of markdownNodes(block)) {
    const line = child.position?.start.line ?? 1;
    if (child.type === "html") {
      const depth = excludedTagDepth(hidden, child.value);
      if (depth > hidden) parts.push({ text: " ", line });
      hidden = depth;
    }
    if (hidden > 0) continue;
    if (child.type === "text") parts.push({ text: child.value, line });
    if (child.type === "break" || child.type === "inlineCode") parts.push({ text: " ", line });
  }
  return parts;
}

function* markdownText(source: string): Generator<readonly TextPart[]> {
  for (const node of markdownNodes(parseMarkdown(source))) {
    if (node.type === "html") yield* htmlText(node.value, node.position?.start.line ?? 1);
    if (node.type === "paragraph" || node.type === "heading" || node.type === "tableCell") yield inlineParts(node);
  }
}

function sentenceLine(parts: readonly TextPart[], start: number): number {
  let offset = start;
  for (const { text, line } of parts) {
    if (offset < text.length) return line + (text.slice(0, offset).match(/\r\n|[\r\n]/g)?.length ?? 0);
    offset -= text.length;
  }
  return parts.at(-1)?.line ?? 1;
}

function* longSentences(source: string, format: "html" | "markdown", limit: number) {
  const blocks = format === "markdown" ? markdownText(source) : htmlText(source);
  for (const parts of blocks) {
    const text = parts.map(part => part.text).join("").replace(/[\r\n]/g, " ");
    for (const { segment, index } of sentences.segment(text)) {
      const firstWord = segment.search(word);
      if (firstWord === -1) continue;
      const count = segment.match(word)?.length ?? 0;
      if (count > limit) yield { line: sentenceLine(parts, index + firstWord), count };
    }
  }
}

export function copyIssues(text: string, format: "markdown" | "html", limit: number) {
  return Array.from(longSentences(text, format, limit), ({ line, count }) => ({
    rule: "sentence-length",
    line,
    problem: `This sentence has ${count} words.`,
    fix: `Split it to fit the ${limit}-word limit.`,
  }));
}
