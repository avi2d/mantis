import type { ElementHandle, JSHandle, Page } from "playwright-core";

type DescribeElement = (target: Element) => string;

function describeElement(target: Element): string {
  if (target.id !== "") return "#" + CSS.escape(target.id);
  const parent = target.parentElement;
  if (parent === null) return target.localName;
  const siblings = Array.from(parent.children).filter((child) => child.localName === target.localName);
  return describeElement(parent) + " > " + target.localName + ":nth-of-type(" + (siblings.indexOf(target) + 1) + ")";
}

// The page function carries its own copy, because a serialized function sees none of this module.
export function loadDescribe(page: Page): Promise<JSHandle<DescribeElement>> {
  return page.evaluateHandle<DescribeElement>("(" + describeElement.toString() + ")");
}

export async function describeHandle(page: Page, element: ElementHandle<Element>): Promise<string> {
  const describe = await loadDescribe(page);
  try {
    return await element.evaluate((node, describeNode) => describeNode(node), describe);
  } finally {
    await describe.dispose();
  }
}
