import { inflateSync } from "node:zlib";
import type { ElementHandle, Frame, Page } from "playwright-core";

export type ContrastFinding = {
  readonly rule: "contrast" | "contrast-undecided";
  readonly target: readonly string[];
  readonly message: string;
};

type Decision = { readonly kind: "skip" | "pass" | "undecided" }
  | { readonly kind: "fail"; readonly ratio: number; readonly threshold: number };

function parseChannel(value: string) {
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
  const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(value);
  if (hex === null) return undefined;
  return [Number.parseInt(hex[1], 16), Number.parseInt(hex[2], 16), Number.parseInt(hex[3], 16), 1];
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

function paeth(left: number, above: number, diagonal: number) {
  const estimate = left + above - diagonal;
  const nearLeft = Math.abs(estimate - left);
  const nearAbove = Math.abs(estimate - above);
  const nearDiagonal = Math.abs(estimate - diagonal);
  if (nearLeft <= nearAbove && nearLeft <= nearDiagonal) return left;
  return nearAbove <= nearDiagonal ? above : diagonal;
}

function inflatePng(blocks: readonly Uint8Array[]): Uint8Array | undefined {
  try {
    const flat = new Uint8Array(blocks.reduce((total, block) => total + block.length, 0));
    let at = 0;
    for (const block of blocks) {
      flat.set(block, at);
      at += block.length;
    }
    return inflateSync(flat);
  } catch {
    return undefined;
  }
}

function predictPixel(filter: number, left: number, above: number, diagonal: number) {
  if (filter === 0) return 0;
  if (filter === 1) return left;
  if (filter === 2) return above;
  if (filter === 3) return (left + above) >> 1;
  if (filter === 4) return paeth(left, above, diagonal);
  return undefined;
}

function unfilterRow(line: Uint8Array, bytes: number, previous: Uint8Array, filter: number): Uint8Array<ArrayBuffer> | undefined {
  const current = new Uint8Array(new ArrayBuffer(line.length));
  for (let index = 0; index < line.length; index += 1) {
    const left = index >= bytes ? current[index - bytes] : 0;
    const above = previous[index];
    const diagonal = index >= bytes ? previous[index - bytes] : 0;
    const predict = predictPixel(filter, left, above, diagonal);
    if (predict === undefined) return undefined;
    current[index] = (line[index] + predict) & 255;
  }
  return current;
}

function unfilterPng(raw: Uint8Array, width: number, height: number, bytes: number): Uint8Array | undefined {
  const stride = width * bytes;
  if (raw.length !== height * (stride + 1)) return undefined;
  const pixels = new Uint8Array(width * height * 4);
  let previous = new Uint8Array(stride);
  for (let row = 0; row < height; row += 1) {
    const current = unfilterRow(raw.subarray(row * (stride + 1) + 1, (row + 1) * (stride + 1)), bytes, previous, raw[row * (stride + 1)]);
    if (current === undefined) return undefined;
    previous = current;
    for (let column = 0; column < width; column += 1) {
      const pixel = (row * width + column) * 4;
      pixels[pixel] = current[column * bytes];
      pixels[pixel + 1] = current[column * bytes + 1];
      pixels[pixel + 2] = current[column * bytes + 2];
      pixels[pixel + 3] = bytes === 4 ? current[column * bytes + 3] : 255;
    }
  }
  return pixels;
}

// A dependency would widen the packed tree the pack check pins, so screenshots decode here.
function readImageHeader(view: DataView, offset: number, data: Uint8Array) {
  return {
    width: view.getUint32(offset + 8),
    height: view.getUint32(offset + 12),
    depth: data[8],
    color: data[9],
    interlace: data[12],
  };
}

function readPngChunks(input: Uint8Array): {
  readonly width: number;
  readonly height: number;
  readonly color: number;
  readonly blocks: readonly Uint8Array[];
} | undefined {
  const signature = [137, 80, 78, 71, 13, 10, 26, 10];
  if (input.length < 8 || !signature.every((byte, index) => input[index] === byte)) return undefined;
  const view = new DataView(input.buffer, input.byteOffset, input.byteLength);
  const text = (at: number) => String.fromCharCode(input[at], input[at + 1], input[at + 2], input[at + 3]);
  const blocks: Uint8Array[] = [];
  let header: ReturnType<typeof readImageHeader> | undefined;
  let offset = 8;
  while (offset + 12 <= input.length) {
    const length = view.getUint32(offset);
    const kind = text(offset + 4);
    const data = input.subarray(offset + 8, offset + 8 + length);
    if (data.length !== length) return undefined;
    if (kind === "IHDR") header = readImageHeader(view, offset, data);
    else if (kind === "IDAT") blocks.push(data);
    else if (kind === "IEND") break;
    offset += 12 + length;
  }
  if (header === undefined || header.width === 0 || header.height === 0 || header.depth !== 8
    || (header.color !== 2 && header.color !== 6) || header.interlace !== 0) return undefined;
  return { width: header.width, height: header.height, color: header.color, blocks };
}

function decodePng(input: Uint8Array): { readonly width: number; readonly height: number; readonly pixels: Uint8Array } | undefined {
  const chunks = readPngChunks(input);
  if (chunks === undefined) return undefined;
  const bytes = chunks.color === 6 ? 4 : 3;
  const raw = inflatePng(chunks.blocks);
  if (raw === undefined) return undefined;
  const pixels = unfilterPng(raw, chunks.width, chunks.height, bytes);
  if (pixels === undefined) return undefined;
  return { width: chunks.width, height: chunks.height, pixels };
}

function medianBackground(pixels: Uint8Array, foreground: readonly [number, number, number]) {
  const red: number[] = [];
  const green: number[] = [];
  const blue: number[] = [];
  let foregroundPixels = 0;
  for (let at = 0; at < pixels.length; at += 4) {
    if (Math.max(Math.abs(pixels[at] - foreground[0]), Math.abs(pixels[at + 1] - foreground[1]), Math.abs(pixels[at + 2] - foreground[2])) <= 64) {
      foregroundPixels += 1;
      continue;
    }
    red.push(pixels[at]);
    green.push(pixels[at + 1]);
    blue.push(pixels[at + 2]);
  }
  if (red.length < 10 || foregroundPixels * 2000 < pixels.length / 4) return undefined;
  const middle = (values: readonly number[]) => {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
  };
  return [middle(red), middle(green), middle(blue)] as const;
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
  let shot: Uint8Array;
  try {
    shot = await page.screenshot({ clip, timeout: 10000 });
  } catch {
    return { kind: "undecided" };
  }
  const image = decodePng(shot);
  if (image === undefined) return { kind: "undecided" };
  const background = medianBackground(image.pixels, [foreground[0], foreground[1], foreground[2]]);
  if (background === undefined) return { kind: "undecided" };
  const threshold = thresholdFor(style.fontSize, style.fontWeight);
  const ratio = contrastRatio([foreground[0], foreground[1], foreground[2]], background);
  return ratio >= threshold ? { kind: "pass" } : { kind: "fail", ratio, threshold };
}

function formatDecision(ratio: number, threshold: number) {
  return `contrast ${ratio.toFixed(2)}:1 below ${threshold.toFixed(2)}:1`;
}

export async function validateContrastSelectors(page: Page, selectors: readonly string[]): Promise<boolean> {
  return page.evaluate((candidates) => {
    try {
      for (const selector of candidates) document.querySelectorAll(selector);
      return true;
    } catch (error) {
      if (error instanceof DOMException && error.name === "SyntaxError") return false;
      throw error;
    }
  }, selectors);
}

async function resolveTarget(page: Page, target: readonly string[]): Promise<ElementHandle | null> {
  let handle: ElementHandle | null = await page.locator(target[0]).first().elementHandle({ timeout: 2000 }).catch(() => null);
  if (handle === null) return null;
  for (const part of target.slice(1)) {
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
    const handle = target.length === 0 ? null : await resolveTarget(page, target);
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
  const descriptor = await bearer.evaluate((node) => {
    const describe = (target: Element): string => {
      if (target.id !== "") return "#" + CSS.escape(target.id);
      const parent = target.parentElement;
      if (parent === null) return target.localName;
      const siblings = Array.from(parent.children).filter((child) => child.localName === target.localName);
      return describe(parent) + " > " + target.localName + ":nth-of-type(" + (siblings.indexOf(target) + 1) + ")";
    };
    return node instanceof Element ? describe(node) : null;
  });
  if (descriptor === null || measured.has(descriptor)) return;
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
