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

function buildDomLib() {
  function collectRoots(): (Document | ShadowRoot)[] {
    const roots: (Document | ShadowRoot)[] = [document];
    for (let index = 0; index < roots.length; index += 1) {
      for (const element of Array.from(roots[index].querySelectorAll("*"))) {
        if (element.shadowRoot !== null) roots.push(element.shadowRoot);
        const view = element.ownerDocument.defaultView ?? window;
        if (element instanceof view.HTMLIFrameElement && element.contentDocument !== null) roots.push(element.contentDocument);
      }
    }
    return roots;
  }

  function frameHost(roots: readonly (Document | ShadowRoot)[], documentNode: Document): Element | null {
    for (const root of roots) {
      for (const frame of Array.from(root.querySelectorAll("iframe"))) {
        if (frame.contentDocument === documentNode) return frame;
      }
    }
    return null;
  }

  function outerHost(roots: readonly (Document | ShadowRoot)[], element: Element): Element | null {
    const root = element.getRootNode();
    const view = element.ownerDocument.defaultView ?? window;
    if (root instanceof view.ShadowRoot) return root.host;
    return root instanceof view.Document ? frameHost(roots, root) : null;
  }

  function hostChain(roots: readonly (Document | ShadowRoot)[], element: Element): Element[] {
    const chain: Element[] = [];
    let host = outerHost(roots, element);
    while (host !== null && !chain.includes(host)) {
      chain.push(host);
      host = outerHost(roots, host);
    }
    return chain;
  }

  function isExcluded(roots: readonly (Document | ShadowRoot)[], excluded: ReadonlySet<Element>, element: Element) {
    return excluded.has(element) || hostChain(roots, element).some((host) => excluded.has(host));
  }

  function localPath(element: Element): string {
    if (element.id !== "") return `#${CSS.escape(element.id)}`;
    const parent = element.parentElement;
    if (parent === null) return element.localName;
    const siblings = Array.from(parent.children).filter((child) => child.localName === element.localName);
    return `${localPath(parent)} > ${element.localName}:nth-of-type(${siblings.indexOf(element) + 1})`;
  }

  function describe(roots: readonly (Document | ShadowRoot)[], element: Element): string {
    const host = outerHost(roots, element);
    return host === null ? localPath(element) : `${describe(roots, host)} >> ${localPath(element)}`;
  }

  function isFocusable(roots: readonly (Document | ShadowRoot)[], excluded: ReadonlySet<Element>, element: Element) {
    return !element.matches(":disabled, input[type=hidden]")
      && element.closest("[inert]") === null
      && hostChain(roots, element).every((host) => host.closest("[inert]") === null)
      && !isExcluded(roots, excluded, element)
      && element.checkVisibility({ visibilityProperty: true });
  }

  function compositeWidget(roots: readonly (Document | ShadowRoot)[], element: Element) {
    let node: Element | null = element;
    while (node !== null) {
      const widget = node.closest('[role~="tablist"], [role~="toolbar"], [role~="menu"], [role~="menubar"], [role~="listbox"], [role~="radiogroup"], [role~="grid"], [role~="tree"], [role~="treegrid"]');
      if (widget !== null) return widget;
      node = outerHost(roots, node);
    }
    return null;
  }

  return { collectRoots, compositeWidget, describe, isExcluded, isFocusable };
}

function buildStopLib() {
  function isReachable(element: Element) {
    const view = element.ownerDocument.defaultView ?? window;
    return element.matches("a[href], button, input, select, textarea, details > summary:first-of-type")
      || ((element instanceof view.HTMLElement || element instanceof view.SVGElement) && element.tabIndex >= 0);
  }

  function childStop(current: Element): Element | null {
    try {
      const shadow = current.shadowRoot?.activeElement ?? null;
      if (shadow !== null) return shadow;
    } catch {
      return null;
    }
    const view = current.ownerDocument.defaultView ?? window;
    if (!(current instanceof view.HTMLIFrameElement)) return null;
    const documentNode = current.contentDocument;
    const entered = documentNode?.activeElement ?? null;
    const resting = entered === documentNode?.body || entered === documentNode?.documentElement;
    return documentNode !== null && entered !== null && (!resting || entered.matches(":focus")) ? entered : null;
  }

  function deepChain(): Element[] {
    const top = document.activeElement;
    if (top === null || ((top === document.body || top === document.documentElement) && !top.matches(":focus"))) return [];
    const chain = [top];
    let current = top;
    let inner = childStop(current);
    while (inner !== null) {
      chain.push(inner);
      current = inner;
      inner = childStop(current);
    }
    return chain;
  }

  function radioGroup(element: Element) {
    const view = element.ownerDocument.defaultView ?? window;
    if (!(element instanceof view.HTMLInputElement) || element.type !== "radio" || element.name === "") return undefined;
    const forms = Array.from(element.ownerDocument.forms);
    return JSON.stringify([element.name, element.form === null ? -1 : forms.indexOf(element.form)]);
  }

  return { deepChain, isReachable, radioGroup };
}

function startKeyboardScan({ selectors, focusMarks, dom, stops }: {
  selectors: readonly string[];
  focusMarks: ReturnType<typeof buildFocusMarks>;
  dom: ReturnType<typeof buildDomLib>;
  stops: ReturnType<typeof buildStopLib>;
}) {
  const maxStationaryTabs = 10;
  const roots = dom.collectRoots();
  const excluded = new Set<Element>();
  try {
    for (const selector of selectors) {
      for (const root of roots) {
        for (const element of root.querySelectorAll(selector)) excluded.add(element);
      }
    }
  } catch (error) {
    if (error instanceof DOMException && error.name === "SyntaxError") return null;
    throw error;
  }
  const initialStops = new Set(stops.deepChain());
  const candidates = new Map(
    roots.flatMap((root) => Array.from(root.querySelectorAll("a[href], button, input, select, textarea, details > summary:first-of-type, [tabindex]")))
      .filter((element) => dom.isFocusable(roots, excluded, element))
      .map((element): [Element, { reachable: boolean; marks: string[] | undefined }] => [element, {
        reachable: stops.isReachable(element),
        marks: initialStops.has(element) ? undefined : focusMarks(element),
      }]),
  );
  const visited = new Set<Element>();
  const visitedRadioGroups = new Set<string>();
  const findings: HookFinding[] = [];
  let previous = stops.deepChain().at(-1) ?? null;
  let skipBoundary = previous !== null;
  let stationaryTabs = 0;

  function observeFocus() {
    const chain = stops.deepChain();
    const active = chain.at(-1) ?? null;
    if (previous !== null && active !== previous && !dom.isExcluded(roots, excluded, previous)) {
      const candidate = candidates.get(previous);
      if (candidate !== undefined && candidate.marks === undefined) candidate.marks = focusMarks(previous);
    }
    const stationary = active === previous;
    stationaryTabs = stationary ? stationaryTabs + 1 : 0;
    previous = active;
    return { active, chain, stationary, trapped: stationaryTabs >= maxStationaryTabs };
  }

  function recordStop(chain: readonly Element[], active: Element) {
    for (const stop of chain) {
      visited.add(stop);
      const group = stops.radioGroup(stop);
      if (group !== undefined) visitedRadioGroups.add(group);
    }
    const before = candidates.get(active)?.marks;
    if (before !== undefined && !focusMarks(active).some((mark, index) => mark !== "" && mark !== before[index])) {
      findings.push({ rule: "keyboard-no-focus-indicator", element: dom.describe(roots, active) });
    }
  }

  function settleStationary(chain: readonly Element[], active: Element, trapped: boolean):
    "continue" | "nested" | "complete" | "incomplete" {
    if (!trapped) return chain.length > 1 ? "nested" : "continue";
    if (dom.isExcluded(roots, excluded, active)) return "incomplete";
    findings.push({ rule: "keyboard-trap", element: dom.describe(roots, active) });
    return "complete";
  }

  function atBoundary() {
    const done = !skipBoundary;
    skipBoundary = false;
    return done;
  }

  function activeDescriptor() {
    const active = stops.deepChain().at(-1) ?? null;
    return active === null ? null : dom.describe(roots, active);
  }

  const tabBudget = (candidates.size + 1) * (maxStationaryTabs + 1) + 10;
  return {
    atBoundary, activeDescriptor, candidates, findings, observeFocus, recordStop, settleStationary, tabBudget,
    visited, visitedRadioGroups,
    compositeWidget: (element: Element) => dom.compositeWidget(roots, element),
    describe: (element: Element) => dom.describe(roots, element),
    isExcluded: (element: Element) => dom.isExcluded(roots, excluded, element),
    radioGroup: stops.radioGroup,
  };
}

type Scan = ReturnType<typeof startKeyboardScan>;

function advance(scan: Scan): "continue" | "nested" | "complete" | "incomplete" {
  if (scan === null) return "incomplete";
  const { active, chain, stationary, trapped } = scan.observeFocus();
  if (active === null) return scan.atBoundary() ? "complete" : "continue";
  if (chain.length === 1 && active instanceof HTMLIFrameElement) {
    scan.visited.add(active);
    return "nested";
  }
  if (stationary) return scan.settleStationary(chain, active, trapped);
  if (scan.visited.has(active)) return "complete";
  scan.recordStop(chain, active);
  return chain.length > 1 ? "nested" : "continue";
}

function finish(scan: Scan, completed: boolean) {
  if (scan === null) return [];
  if (!completed) return scan.findings;
  const visitedWidgets = new Set(Array.from(scan.visited, scan.compositeWidget));
  for (const [element, { reachable }] of scan.candidates) {
    if (!reachable || scan.visited.has(element) || scan.isExcluded(element)) continue;
    const widget = scan.compositeWidget(element);
    const view = element.ownerDocument.defaultView ?? window;
    if ((element instanceof view.HTMLElement || element instanceof view.SVGElement) && element.tabIndex === -1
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
    const dom = await page.evaluateHandle(buildDomLib);
    try {
      const stops = await page.evaluateHandle(buildStopLib);
      try {
        const scan = await page.evaluateHandle(startKeyboardScan, { selectors, focusMarks, dom, stops });
        return await scanKeyboard(page, scan, visitor, beforeFocusMeasurement);
      } finally {
        await stops.dispose();
      }
    } finally {
      await dom.dispose();
    }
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
        await visitor?.(await scan.evaluate((state) => state?.activeDescriptor() ?? null));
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
