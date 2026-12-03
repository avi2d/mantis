import type { JSHandle, Page } from "playwright-core";
import type { HookFinding } from "./hooks";

function buildFocusMarks() {
  function isTransparent(color: string) {
    return color === "transparent" || /^(?:rgba|hsla)\(.*?,\s*0(?:\.0+)?%?\)$/.test(color)
      || /\/\s*0(?:\.0+)?%?\)$/.test(color);
  }

  function stroke(style: string, width: string, color: string) {
    return style !== "none" && style !== "hidden" && Number.parseFloat(width) > 0 && !isTransparent(color)
      ? `${style} ${width} ${color}`
      : "";
  }

  function strokes(css: CSSStyleDeclaration) {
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

  function pseudoStrokes(element: Element, pseudo: "::before" | "::after") {
    const css = getComputedStyle(element, pseudo);
    if (css.content === "none" || css.content === "normal" || css.display === "none"
      || css.visibility !== "visible" || Number(css.opacity) === 0) return "";
    const marks = strokes(css);
    return marks.some((mark) => mark !== "") ? marks.join("|") : "";
  }

  function focusMarks(element: Element) {
    for (const animation of element.getAnimations({ subtree: true })) {
      if (!(animation.effect instanceof KeyframeEffect) || animation.effect.target !== element) continue;
      const end = animation.effect.getComputedTiming().endTime;
      if (typeof end === "number" && Number.isFinite(end) && animation.playbackRate !== 0) animation.finish();
    }
    const css = getComputedStyle(element);
    return [
      ...strokes(css),
      isTransparent(css.backgroundColor) ? "" : css.backgroundColor,
      isTransparent(css.color) ? "" : css.color,
      css.textDecorationLine === "none" ? "" : css.textDecorationLine,
      pseudoStrokes(element, "::before"),
      pseudoStrokes(element, "::after"),
    ];
  }

  return focusMarks;
}

function startKeyboardScan({ selectors, focusMarks }: {
  selectors: readonly string[];
  focusMarks: ReturnType<typeof buildFocusMarks>;
}) {
  const maxStationaryTabs = 10;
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

  function compositeWidget(element: Element) {
    return element.closest('[role~="tablist"], [role~="toolbar"], [role~="menu"], [role~="menubar"], [role~="listbox"], [role~="radiogroup"], [role~="grid"], [role~="tree"], [role~="treegrid"]');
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
  let stationaryTabs = 0;

  function observeFocus() {
    const active = currentStop();
    if (previous !== null && active !== previous && !excluded.has(previous)) {
      const candidate = candidates.get(previous);
      if (candidate !== undefined && candidate.marks === undefined) candidate.marks = focusMarks(previous);
    }
    const stationary = active === previous;
    stationaryTabs = stationary ? stationaryTabs + 1 : 0;
    previous = active;
    return { active, stationary, trapped: stationaryTabs >= maxStationaryTabs };
  }

  function atBoundary() {
    const done = !skipBoundary;
    skipBoundary = false;
    return done;
  }

  const tabBudget = (candidates.size + 1) * (maxStationaryTabs + 1) + 10;
  return { atBoundary, candidates, compositeWidget, describe, excluded, findings, focusMarks, observeFocus, radioGroup, tabBudget, visited, visitedRadioGroups };
}

type Scan = ReturnType<typeof startKeyboardScan>;

function advance(scan: Scan): "continue" | "nested" | "complete" | "incomplete" {
  if (scan === null) return "incomplete";
  const { active, stationary, trapped } = scan.observeFocus();
  if (active === null) return scan.atBoundary() ? "complete" : "continue";
  if (active instanceof HTMLIFrameElement || active.shadowRoot?.activeElement) {
    scan.visited.add(active);
    return "nested";
  }
  if (stationary) {
    if (!trapped) return "continue";
    if (scan.excluded.has(active)) return "incomplete";
    scan.findings.push({ rule: "keyboard-trap", element: scan.describe(active) });
    return "complete";
  }
  if (scan.visited.has(active)) return "complete";
  scan.visited.add(active);
  const group = scan.radioGroup(active);
  if (group !== undefined) scan.visitedRadioGroups.add(group);

  const before = scan.candidates.get(active)?.marks;
  if (before !== undefined && !scan.focusMarks(active).some((mark, index) => mark !== "" && mark !== before[index])) {
    scan.findings.push({ rule: "keyboard-no-focus-indicator", element: scan.describe(active) });
  }
  return "continue";
}

function finish(scan: Scan, completed: boolean) {
  if (scan === null) return [];
  if (!completed) return scan.findings;
  const visitedWidgets = new Set(Array.from(scan.visited, scan.compositeWidget));
  for (const [element, { reachable }] of scan.candidates) {
    if (!reachable || scan.visited.has(element) || scan.excluded.has(element)) continue;
    const widget = scan.compositeWidget(element);
    if ((element instanceof HTMLElement || element instanceof SVGElement) && element.tabIndex === -1
      && widget !== null && visitedWidgets.has(widget)) continue;
    const group = scan.radioGroup(element);
    if (group !== undefined && scan.visitedRadioGroups.has(group)) continue;
    scan.findings.push({ rule: "keyboard-unreachable", element: scan.describe(element) });
  }
  return scan.findings;
}

type KeyboardResult = { readonly kind: "checked"; readonly findings: readonly HookFinding[] }
  | { readonly kind: "invalid-selector" };

export type FocusVisitor = (descriptor: string | null) => Promise<void>;

export async function checkKeyboard(
  page: Page, selectors: readonly string[], visitor?: FocusVisitor, beforeFocusMeasurement?: () => Promise<void>,
): Promise<KeyboardResult> {
  const focusMarks = await page.evaluateHandle(buildFocusMarks);
  try {
    return await scanKeyboard(page, await page.evaluateHandle(startKeyboardScan, { selectors, focusMarks }), visitor, beforeFocusMeasurement);
  } finally {
    await focusMarks.dispose();
  }
}

async function scanKeyboard(
  page: Page, scan: JSHandle<Scan>, visitor?: FocusVisitor, beforeFocusMeasurement?: () => Promise<void>,
): Promise<KeyboardResult> {
  try {
    const tabBudget = await scan.evaluate((state) => state?.tabBudget);
    if (tabBudget === undefined) return { kind: "invalid-selector" };
    let completed = false;
    let nestedTabs = 0;
    const maxNestedTabs = 1000;
    for (let tab = 0; tab < tabBudget && nestedTabs < maxNestedTabs;) {
      await page.keyboard.press("Tab");
      await beforeFocusMeasurement?.();
      const outcome = await scan.evaluate(advance);
      if (outcome === "continue" || outcome === "complete") {
        const descriptor = await scan.evaluate((state) => {
          const active = document.activeElement;
          if (state === null || !(active instanceof Element)) return null;
          if ((active === document.body || active === document.documentElement) && !active.matches(":focus")) return null;
          return state.describe(active);
        });
        await visitor?.(descriptor);
      }
      if (outcome === "nested") {
        nestedTabs++;
        continue;
      }
      tab++;
      if (outcome !== "continue") {
        completed = outcome === "complete";
        break;
      }
    }
    return { kind: "checked", findings: await scan.evaluate(finish, completed) };
  } finally {
    await scan.dispose();
  }
}
