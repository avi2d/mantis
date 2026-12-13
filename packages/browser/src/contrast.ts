import { PNG } from "pngjs";
import type { ElementHandle, Frame, Page } from "playwright-core";
import { describeHandle } from "./describe";

export type ContrastFinding = {
  readonly rule: "contrast" | "contrast-undecided";
  readonly target: readonly string[];
  readonly message: string;
};

type Decision = { readonly kind: "skip" | "pass" | "undecided" }
  | { readonly kind: "fail"; readonly ratio: number; readonly threshold: number };

function parseChannel(value: string | undefined) {
  const channel = Number(value);
  return Number.isFinite(channel) ? Math.min(255, Math.max(0, channel)) : undefined;
}

function parseColor(value: string): readonly [number, number, number, number] | undefined {
  const rgba = /^rgba\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*\)$/.exec(value);
  if (rgba !== null) {
    const red = parseChannel(rgba[1]);
    const green = parseChannel(rgba[2]);
    const blue = parseChannel(rgba[3]);
    const alpha = Number(rgba[4]);
    if (red === undefined || green === undefined || blue === undefined || !Number.isFinite(alpha)) return undefined;
    return [red, green, blue, Math.min(1, Math.max(0, alpha))];
  }
  const rgb = /^rgb\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*\)$/.exec(value);
  if (rgb !== null) {
    const red = parseChannel(rgb[1]);
    const green = parseChannel(rgb[2]);
    const blue = parseChannel(rgb[3]);
    if (red === undefined || green === undefined || blue === undefined) return undefined;
    return [red, green, blue, 1];
  }
  if (!/^#[0-9a-f]{6}$/i.test(value)) return undefined;
  const hex = Number.parseInt(value.slice(1), 16);
  return [hex >> 16, (hex >> 8) & 255, hex & 255, 1];
}

function linearize(channel: number) {
  const scaled = channel / 255;
  return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
}

function luminance([red, green, blue]: readonly [number, number, number]) {
  return 0.2126 * linearize(red) + 0.7152 * linearize(green) + 0.0722 * linearize(blue);
}

function contrastRatio(foreground: readonly [number, number, number], background: readonly [number, number, number]) {
  const lighter = Math.max(luminance(foreground), luminance(background));
  const darker = Math.min(luminance(foreground), luminance(background));
  return (lighter + 0.05) / (darker + 0.05);
}

function thresholdFor(fontSize: string, fontWeight: string): 3 | 4.5 {
  const size = Number.parseFloat(fontSize);
  const weight = fontWeight === "bold" ? 700 : fontWeight === "normal" ? 400 : Number.parseInt(fontWeight, 10);
  return size >= 24 || (size >= 18.66 && weight >= 700) ? 3 : 4.5;
}

function medianBackground(pixels: Buffer, foreground: readonly [number, number, number]) {
  const red: number[] = [];
  const green: number[] = [];
  const blue: number[] = [];
  let foregroundPixels = 0;
  for (let at = 0; at < pixels.length; at += 4) {
    const r = pixels.readUInt8(at);
    const g = pixels.readUInt8(at + 1);
    const b = pixels.readUInt8(at + 2);
    if (Math.max(Math.abs(r - foreground[0]), Math.abs(g - foreground[1]), Math.abs(b - foreground[2])) <= 64) {
      foregroundPixels += 1;
      continue;
    }
    red.push(r);
    green.push(g);
    blue.push(b);
  }
  if (red.length < 10 || foregroundPixels * 2000 < pixels.length / 4) return undefined;
  const middle = (values: readonly number[]) => {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
  };
  const r = middle(red);
  const g = middle(green);
  const b = middle(blue);
  if (r === undefined || g === undefined || b === undefined) return undefined;
  return [r, g, b] as const;
}

async function decideElement(page: Page, handle: ElementHandle): Promise<Decision> {
  const style = await handle.evaluate((node) => {
    if (!(node instanceof Element)) return null;
    const css = getComputedStyle(node);
    return {
      color: css.color,
      fontSize: css.fontSize,
      fontWeight: css.fontWeight,
      text: node instanceof HTMLElement ? node.innerText : node.textContent,
    };
  });
  if (style === null || style.text.trim() === "") return { kind: "skip" };
  const foreground = parseColor(style.color);
  if (foreground === undefined) return { kind: "undecided" };
  if (foreground[3] <= 0) return { kind: "skip" };
  try {
    await handle.scrollIntoViewIfNeeded({ timeout: 2000 });
  } catch {
    return { kind: "undecided" };
  }
  await handle.evaluate((node) => {
    if (!(node instanceof Element)) return;
    for (const animation of node.getAnimations({ subtree: true })) {
      const end = animation.effect?.getComputedTiming().endTime;
      if (typeof end === "number" && !Number.isFinite(end)) continue;
      if (animation.playbackRate === 0) continue;
      try {
        animation.finish();
      } catch {
        continue;
      }
    }
  });
  const box = await handle.boundingBox();
  if (box === null) return { kind: "skip" };
  if (box.width < 2 || box.height < 2) return { kind: "undecided" };
  const viewport = page.viewportSize() ?? { width: 1280, height: 720 };
  const clip = {
    x: Math.round(Math.max(0, box.x)),
    y: Math.round(Math.max(0, box.y)),
    width: Math.round(Math.min(box.width, viewport.width - Math.max(0, box.x))),
    height: Math.round(Math.min(box.height, viewport.height - Math.max(0, box.y))),
  };
  if (clip.width < 2 || clip.height < 2) return { kind: "undecided" };
  let pixels: Buffer;
  try {
    const shot = await page.screenshot({ clip, timeout: 10000 });
    pixels = PNG.sync.read(shot).data;
  } catch {
    return { kind: "undecided" };
  }
  const background = medianBackground(pixels, [foreground[0], foreground[1], foreground[2]]);
  if (background === undefined) return { kind: "undecided" };
  const threshold = thresholdFor(style.fontSize, style.fontWeight);
  const ratio = contrastRatio([foreground[0], foreground[1], foreground[2]], background);
  return ratio >= threshold ? { kind: "pass" } : { kind: "fail", ratio, threshold };
}

function formatDecision(ratio: number, threshold: number) {
  return `contrast ${ratio.toFixed(2)}:1 below ${threshold.toFixed(2)}:1`;
}

async function resolveTarget(page: Page, target: readonly string[]): Promise<ElementHandle | null> {
  const [first, ...rest] = target;
  if (first === undefined) return null;
  let handle: ElementHandle | null = await page.locator(first).first().elementHandle({ timeout: 2000 }).catch(() => null);
  if (handle === null) return null;
  for (const part of rest) {
    if (await handle.evaluate((node) => node instanceof HTMLIFrameElement).catch(() => false)) {
      const frame: Frame | null = await handle.contentFrame().catch(() => null);
      const next: ElementHandle | null = frame === null ? null : await frame.locator(part).first().elementHandle({ timeout: 2000 }).catch(() => null);
      await handle.dispose();
      handle = next;
    } else {
      const next: ElementHandle | null = await handle.$(part).catch(() => null);
      await handle.dispose();
      handle = next;
    }
    if (handle === null) return null;
  }
  return handle;
}

export async function checkIncompleteContrast(
  page: Page,
  targets: readonly (readonly string[])[],
  exclusions: readonly string[],
): Promise<readonly ContrastFinding[]> {
  const findings: ContrastFinding[] = [];
  for (const target of targets) {
    const handle = await resolveTarget(page, target);
    if (handle === null) {
      findings.push({ rule: "contrast-undecided", target, message: "contrast could not be decided from the rendered page" });
      continue;
    }
    try {
      if (await handle.evaluate((node, candidates) => node instanceof Element && candidates.some((selector) => node.matches(selector)), exclusions)) continue;
      const decision = await decideElement(page, handle);
      if (decision.kind === "fail") findings.push({ rule: "contrast", target, message: formatDecision(decision.ratio, decision.threshold) });
      else if (decision.kind === "undecided") {
        findings.push({ rule: "contrast-undecided", target, message: "contrast could not be decided from the rendered page" });
      }
    } finally {
      await handle.dispose();
    }
  }
  return findings;
}

async function matchesExclusions(handle: ElementHandle, exclusions: readonly string[]): Promise<boolean> {
  return handle.evaluate((node, candidates) => node instanceof Element && candidates.some((selector) => node.matches(selector)), exclusions);
}

async function collectBearerHandles(element: ElementHandle<Element>): Promise<ElementHandle<Element>[]> {
  const bearers = await element.evaluateHandle((root) => {
    const ownText = (candidate: Element) => Array.from(candidate.childNodes)
      .some((node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? "").trim() !== "");
    const nested = root instanceof Element ? Array.from(root.querySelectorAll("*")) : [];
    return (root instanceof Element && ownText(root) ? [root] : []).concat(nested.filter(ownText));
  });
  try {
    const count = await bearers.evaluate((roots) => roots.length);
    const handles: ElementHandle<Element>[] = [];
    for (let index = 0; index < count; index += 1) {
      const candidate = await bearers.evaluateHandle((roots, position): Element | null => roots.at(position) ?? null, index);
      const bearer = candidate.asElement();
      if (bearer === null) await candidate.dispose(); else handles.push(bearer);
    }
    return handles;
  } finally {
    await bearers.dispose();
  }
}

async function measureBearer(page: Page, bearer: ElementHandle<Element>, exclusions: readonly string[], measured: Set<string>,
  resting: ReadonlySet<string> | undefined, findings: ContrastFinding[]): Promise<void> {
  if (await matchesExclusions(bearer, exclusions)) return;
  const descriptor = await describeHandle(page, bearer);
  if (measured.has(descriptor)) return;
  measured.add(descriptor);
  if (resting?.has(JSON.stringify([descriptor]))) return;
  const decision = await decideElement(page, bearer);
  if (decision.kind === "fail") {
    findings.push({ rule: "contrast", target: [descriptor], message: formatDecision(decision.ratio, decision.threshold) });
  } else if (decision.kind === "undecided") {
    findings.push({ rule: "contrast-undecided", target: [descriptor], message: "contrast could not be decided from the rendered page" });
  }
}

export function createFocusedContrast(page: Page, exclusions: readonly string[], resting?: ReadonlySet<string>): {
  readonly visit: (descriptor: string | null) => Promise<void>;
  readonly findings: ContrastFinding[];
} {
  const findings: ContrastFinding[] = [];
  const measured = new Set<string>();
  return {
    findings,
    visit: async (descriptor) => {
      if (descriptor === null) return;
      const active = await page.evaluateHandle<Element | null>(() => document.activeElement);
      try {
        const element = active.asElement();
        if (element === null) return;
        if (await matchesExclusions(element, exclusions)) return;
        const handles = await collectBearerHandles(element);
        for (const bearer of handles) {
          try {
            await measureBearer(page, bearer, exclusions, measured, resting, findings);
          } finally {
            await bearer.dispose();
          }
        }
      } finally {
        await active.dispose();
      }
    },
  };
}
