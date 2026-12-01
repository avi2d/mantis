import type { Page } from "playwright-core";
import type { HookFinding } from "./hooks";

const MAX_TABS = 250;

function startKeyboardScan(selectors: readonly string[]) {
  const excluded = new Set<Element>();
  try {
    for (const selector of selectors) {
      for (const element of document.querySelectorAll(selector)) excluded.add(element);
    }
  } catch (error) {
    if (error instanceof DOMException && error.name === "SyntaxError") return null;
    throw error;
  }

  function describe(element: Element): string {
    if (element.id !== "") return `#${CSS.escape(element.id)}`;
    const parent = element.parentElement;
    if (parent === null) return element.localName;
    const siblings = Array.from(parent.children).filter((child) => child.localName === element.localName);
    return `${describe(parent)} > ${element.localName}:nth-of-type(${siblings.indexOf(element) + 1})`;
  }

  function isTransparent(color: string) {
    return color === "transparent" || /^(?:rgba|hsla)\(.*?,\s*0(?:\.0+)?%?\)$/.test(color)
      || /\/\s*0(?:\.0+)?%?\)$/.test(color);
  }

  function stroke(style: string, width: string, color: string) {
    return style !== "none" && style !== "hidden" && Number.parseFloat(width) > 0 && !isTransparent(color)
      ? `${style} ${width} ${color}`
      : "";
  }

  function focusMarks(element: Element) {
    const css = getComputedStyle(element);
    const shadows = css.boxShadow.match(/(?:\([^)]*\)|[^,()])+/g) ?? [];
    const visibleShadows = shadows.filter((shadow) => {
      const color = shadow.match(/[\w-]+\([^)]*\)/)?.[0] ?? "";
      const lengths = shadow.replace(color, "").match(/-?[\d.]+px/g) ?? [];
      return !isTransparent(color) && lengths.some((length) => Number.parseFloat(length) !== 0);
    });
    return [
      stroke(css.outlineStyle, css.outlineWidth, css.outlineColor),
      visibleShadows.join(","),
      stroke(css.borderTopStyle, css.borderTopWidth, css.borderTopColor),
      stroke(css.borderRightStyle, css.borderRightWidth, css.borderRightColor),
      stroke(css.borderBottomStyle, css.borderBottomWidth, css.borderBottomColor),
      stroke(css.borderLeftStyle, css.borderLeftWidth, css.borderLeftColor),
    ];
  }

  const nativeControls = "a[href], button, input, select, textarea, details > summary:first-of-type";
  const candidates = new Map(
    Array.from(document.querySelectorAll(`${nativeControls}, [tabindex]`))
      .filter((element) => !element.matches(":disabled, input[type=hidden]")
        && element.closest("[inert]") === null
        && element.checkVisibility({ visibilityProperty: true }))
      .map((element) => [element, {
        reachable: element.matches(nativeControls)
          || ((element instanceof HTMLElement || element instanceof SVGElement) && element.tabIndex >= 0),
        marks: element === document.activeElement || excluded.has(element) ? undefined : focusMarks(element),
      }]),
  );

  function radioGroup(element: Element) {
    if (!(element instanceof HTMLInputElement) || element.type !== "radio" || element.name === "") return undefined;
    return JSON.stringify([element.name, element.form === null ? -1 : Array.from(document.forms).indexOf(element.form)]);
  }

  function currentStop() {
    const element = document.activeElement;
    if (element === null || ((element === document.body || element === document.documentElement) && !element.matches(":focus"))) {
      return null;
    }
    return element;
  }

  const visited = new Set<Element>();
  const visitedRadioGroups = new Set<string>();
  const findings: HookFinding[] = [];
  let previous = currentStop();
  let skipBoundary = previous !== null;

  function observeFocus() {
    const active = currentStop();
    if (previous !== null && active !== previous && !excluded.has(previous)) {
      const candidate = candidates.get(previous);
      if (candidate !== undefined && candidate.marks === undefined) candidate.marks = focusMarks(previous);
    }
    const stationary = active === previous;
    previous = active;
    return { active, stationary };
  }

  function atBoundary() {
    const done = !skipBoundary;
    skipBoundary = false;
    return done;
  }

  return { atBoundary, candidates, describe, excluded, findings, focusMarks, observeFocus, radioGroup, visited, visitedRadioGroups };
}

type Scan = ReturnType<typeof startKeyboardScan>;

function advance(scan: Scan) {
  if (scan === null) return true;
  const { active, stationary } = scan.observeFocus();
  if (active === null) return scan.atBoundary();
  if (active instanceof HTMLIFrameElement || active.shadowRoot?.activeElement) return false;
  if (stationary) {
    if (!scan.excluded.has(active)) scan.findings.push({ rule: "keyboard-trap", element: scan.describe(active) });
    return true;
  }
  if (scan.visited.has(active)) return true;
  scan.visited.add(active);
  const group = scan.radioGroup(active);
  if (group !== undefined) scan.visitedRadioGroups.add(group);

  const before = scan.candidates.get(active)?.marks;
  if (before !== undefined && !scan.focusMarks(active).some((mark, index) => mark !== "" && mark !== before[index])) {
    scan.findings.push({ rule: "keyboard-no-focus-indicator", element: scan.describe(active) });
  }
  return false;
}

function finish(scan: Scan) {
  if (scan === null) return [];
  for (const [element, { reachable }] of scan.candidates) {
    if (!reachable || scan.visited.has(element) || scan.excluded.has(element)) continue;
    const group = scan.radioGroup(element);
    if (group !== undefined && scan.visitedRadioGroups.has(group)) continue;
    scan.findings.push({ rule: "keyboard-unreachable", element: scan.describe(element) });
  }
  return scan.findings;
}

type KeyboardResult = { readonly kind: "checked"; readonly findings: readonly HookFinding[] }
  | { readonly kind: "invalid-selector" };

export async function checkKeyboard(page: Page, selectors: readonly string[]): Promise<KeyboardResult> {
  const scan = await page.evaluateHandle(startKeyboardScan, selectors);
  try {
    if (selectors.length > 0 && await scan.evaluate((state) => state === null)) return { kind: "invalid-selector" } as const;
    for (let tab = 0; tab < MAX_TABS; tab++) {
      await page.keyboard.press("Tab");
      if (await scan.evaluate(advance)) break;
    }
    return { kind: "checked", findings: await scan.evaluate(finish) };
  } finally {
    await scan.dispose();
  }
}
