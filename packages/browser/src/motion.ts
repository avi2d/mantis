import type { Page } from "playwright-core";
import type { HookFinding } from "./hooks";

export const MOTION_THRESHOLD_MS = 50;

type MotionEntry = { readonly element: string; readonly property: string; readonly duration: string };

function collectRunning(input: {
  readonly selectors: readonly string[];
  readonly threshold: number;
  readonly scope: "document" | "focus";
}): readonly MotionEntry[] {
  const selectors = input.selectors;
  const threshold = input.threshold;
  const isRecord = (value: unknown): value is Record<string, unknown> =>
    value !== null && typeof value === "object" && !Array.isArray(value);
  const isExcluded = (target: Element) => {
    for (const selector of selectors) {
      if (target.matches(selector)) return true;
    }
    return false;
  };
  const describe = (target: Element): string => {
    if (target.id !== "") return "#" + CSS.escape(target.id);
    const parent = target.parentElement;
    if (parent === null) return target.localName;
    const siblings = Array.from(parent.children).filter((child) => child.localName === target.localName);
    return describe(parent) + " > " + target.localName + ":nth-of-type(" + (siblings.indexOf(target) + 1) + ")";
  };
  const toKebab = (name: string) => name.replace(/([A-Z])/g, (letter) => "-" + letter.toLowerCase()).toLowerCase();
  const isMotionProperty = (name: string) => {
    const kebab = toKebab(name);
    if (kebab === "transform" || kebab === "translate" || kebab === "rotate" || kebab === "scale") return true;
    if (kebab === "offset" || kebab.indexOf("offset-") === 0) return true;
    if (kebab === "left" || kebab === "right" || kebab === "top" || kebab === "bottom") return true;
    if (kebab === "inset" || kebab.indexOf("inset-") === 0) return true;
    if (kebab === "width" || kebab === "height") return true;
    if (kebab === "min-width" || kebab === "min-height" || kebab === "max-width" || kebab === "max-height") return true;
    return false;
  };
  const entries: MotionEntry[] = [];
  const animations = input.scope === "document" ? document.getAnimations() : document.activeElement?.getAnimations() ?? [];
  for (const animation of animations) {
    if (animation.playState !== "running") continue;
    const effect = animation.effect;
    if (!(effect instanceof KeyframeEffect)) continue;
    const target = effect.target;
    if (!(target instanceof Element)) continue;
    if (isExcluded(target)) continue;
    let frames: unknown;
    try {
      frames = effect.getKeyframes();
    } catch {
      continue;
    }
    if (!Array.isArray(frames)) continue;
    const properties = new Set<string>();
    for (const frame of frames) {
      if (!isRecord(frame)) continue;
      for (const key of Object.keys(frame)) {
        if (key === "composite" || key === "easing" || key === "computedOffset") continue;
        const keyed: unknown = frame[key];
        if (key === "offset" && (typeof keyed === "number" || keyed === null || keyed === undefined)) continue;
        if (isMotionProperty(key)) properties.add(toKebab(key));
      }
    }
    if (properties.size === 0) continue;
    let timing: ComputedEffectTiming;
    try {
      timing = effect.getComputedTiming();
    } catch {
      continue;
    }
    const active = timing.activeDuration;
    const end = timing.endTime;
    if (typeof active !== "number" || typeof end !== "number") continue;
    const infinite = timing.iterations === Infinity || end === Infinity;
    if (!infinite && !(active > threshold)) continue;
    const property = Array.from(properties).sort()[0];
    const duration = infinite ? "infinite" : Math.round(active) + "ms";
    entries.push({ element: describe(target), property, duration });
  }
  return entries;
}

export async function collectMotion(
  page: Page, selectors: readonly string[], scope: "document" | "focus" = "document",
): Promise<readonly HookFinding[]> {
  const entries = await page.evaluate(collectRunning, { selectors, threshold: MOTION_THRESHOLD_MS, scope });
  return entries.map(({ element, property, duration }) => ({
    rule: "motion",
    element,
    message: property + " " + duration,
  }));
}
