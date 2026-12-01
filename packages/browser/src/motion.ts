import type { Page } from "playwright-core";
import { loadDescribe } from "./describe";
import type { HookFinding } from "./hooks";

const MOTION_THRESHOLD_MS = 50;

type MotionEntry = { readonly element: string; readonly property: string; readonly duration: string };

function collectRunning(input: {
  readonly selectors: readonly string[];
  readonly threshold: number;
  readonly scope: "document" | "focus";
  readonly describe: (target: Element) => string;
}): readonly MotionEntry[] {
  const { selectors, threshold, scope, describe } = input;
  const motionProperty = /^(transform|translate|rotate|scale|offset(-.*)?|left|right|top|bottom|inset(-.*)?|width|height|min-width|min-height|max-width|max-height)$/;
  const timingKeys = new Set(["composite", "easing", "computedOffset", "offset"]);
  const toKebab = (name: string) => name.replace(/([A-Z])/g, (letter) => "-" + letter.toLowerCase()).toLowerCase();
  const keyframeProperties = (effect: KeyframeEffect) => {
    const properties = new Set<string>();
    for (const frame of effect.getKeyframes()) {
      for (const key of Object.keys(frame)) {
        if (!timingKeys.has(key) && motionProperty.test(toKebab(key))) properties.add(toKebab(key));
      }
    }
    return Array.from(properties).sort();
  };
  const runningDuration = (effect: KeyframeEffect) => {
    const { activeDuration, endTime, iterations } = effect.getComputedTiming();
    if (typeof activeDuration !== "number" || typeof endTime !== "number") return undefined;
    if (iterations === Infinity || endTime === Infinity) return "infinite";
    return activeDuration > threshold ? Math.round(activeDuration) + "ms" : undefined;
  };
  const entryOf = (animation: Animation): MotionEntry | undefined => {
    const effect = animation.effect;
    if (animation.playState !== "running" || !(effect instanceof KeyframeEffect)) return undefined;
    const target = effect.target;
    if (!(target instanceof Element) || selectors.some((selector) => target.matches(selector))) return undefined;
    const property = keyframeProperties(effect).at(0);
    if (property === undefined) return undefined;
    const duration = runningDuration(effect);
    return duration === undefined ? undefined : { element: describe(target), property, duration };
  };
  const animations = scope === "document" ? document.getAnimations() : document.activeElement?.getAnimations() ?? [];
  return animations.flatMap((animation) => entryOf(animation) ?? []);
}

export async function collectMotion(
  page: Page, selectors: readonly string[], scope: "document" | "focus" = "document",
): Promise<readonly HookFinding[]> {
  const describe = await loadDescribe(page);
  try {
    const entries = await page.evaluate(collectRunning, { selectors, threshold: MOTION_THRESHOLD_MS, scope, describe });
    return entries.map(({ element, property, duration }) => ({
      rule: "motion",
      element,
      message: property + " " + duration,
    }));
  } finally {
    await describe.dispose();
  }
}
