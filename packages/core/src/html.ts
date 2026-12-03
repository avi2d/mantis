import { parse, parseFragment, type DefaultTreeAdapterTypes } from "parse5";

type Node = DefaultTreeAdapterTypes.Node;

function* descendants(node: Node): Generator<Node> {
  yield node;
  if ("childNodes" in node) {
    for (const child of node.childNodes) yield* descendants(child);
  }
}

export function* htmlElements(source: string): Generator<DefaultTreeAdapterTypes.Element> {
  for (const node of descendants(parseFragment(source))) if ("tagName" in node) yield node;
}

export type TextPart = { readonly text: string; readonly line: number };

export const excludedElements: ReadonlySet<string> = new Set(["code", "kbd", "pre", "samp", "script", "style", "template"]);
const boundaries = new Set([
  "address", "article", "aside", "blockquote", "br", "caption", "dd", "div", "dl", "dt", "fieldset",
  "figcaption", "figure", "footer", "form", "h1", "h2", "h3", "h4", "h5", "h6", "head", "header",
  "hr", "li", "main", "nav", "ol", "option", "p", "section", "table", "td", "th", "title", "tr", "ul",
]);

function* htmlParts(node: Node, lineOffset: number): Generator<TextPart | "boundary"> {
  const line = (node.sourceCodeLocation?.startLine ?? 1) + lineOffset;
  if ("value" in node) yield { text: node.value, line };
  if ("tagName" in node && excludedElements.has(node.tagName)) {
    yield { text: " ", line };
    return;
  }
  const boundary = "tagName" in node && boundaries.has(node.tagName);
  if (boundary) yield "boundary";
  if ("childNodes" in node) {
    for (const child of node.childNodes) yield* htmlParts(child, lineOffset);
  }
  if (boundary) yield "boundary";
}

export function* htmlText(source: string, firstLine = 1): Generator<readonly TextPart[]> {
  let parts: TextPart[] = [];
  for (const part of htmlParts(parse(source, { sourceCodeLocationInfo: true }), firstLine - 1)) {
    if (part === "boundary") {
      if (parts.length > 0) yield parts;
      parts = [];
    } else parts.push(part);
  }
  if (parts.length > 0) yield parts;
}
