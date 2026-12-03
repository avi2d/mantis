import { parseFragment, type DefaultTreeAdapterTypes } from "parse5";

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
