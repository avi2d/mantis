import { createHash } from "node:crypto";
import { mkdir, rm } from "node:fs/promises";
import { dirname, isAbsolute, join, normalize, sep } from "node:path";
import { PNG } from "pngjs";
import pixelmatch from "pixelmatch";
import type { Page } from "playwright-core";
import { routePathname, type Route } from "./site";

export const PIXEL_VIEWPORT = { width: 1280, height: 720 } as const;
const PIXEL_VIEWPORT_NAME = PIXEL_VIEWPORT.width + "x" + PIXEL_VIEWPORT.height;
export const PIXEL_SETTLE_MS = 500;

export type PixelPlan = {
  readonly baselines: string;
  readonly threshold: number;
};

export type PixelFinding = {
  readonly rule: "pixel" | "pixel-missing";
  readonly element: string;
  readonly message: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function isPixelPlan(value: unknown): value is PixelPlan {
  if (!isRecord(value) || Object.keys(value).length !== 2) return false;
  const { baselines, threshold } = value;
  if (typeof baselines !== "string" || baselines.length === 0 || baselines.includes("\0") || isAbsolute(baselines)) return false;
  const fromRepo = normalize(baselines);
  if (fromRepo === ".." || fromRepo.startsWith(".." + sep)) return false;
  return typeof threshold === "number" && Number.isFinite(threshold) && threshold >= 0 && threshold < 1;
}

function baselineFile(path: string): string {
  const key = createHash("sha256").update(routePathname(path)).digest("hex");
  return "route-" + key + "@" + PIXEL_VIEWPORT_NAME + ".png";
}

function outputFile(absolute: string, suffix: string): string {
  return absolute.slice(0, -".png".length) + suffix + ".png";
}

async function screenshot(page: Page): Promise<PNG> {
  const shot = await page.screenshot({ fullPage: true, animations: "disabled", timeout: 10000 });
  return PNG.sync.read(Buffer.from(shot));
}

function padded(image: PNG, width: number, height: number): PNG {
  if (image.width === width && image.height === height) return image;
  const next = new PNG({ width, height });
  next.data.fill(255);
  for (let row = 0; row < image.height; row += 1) {
    image.data.copy(next.data, row * width * 4, row * image.width * 4, (row + 1) * image.width * 4);
  }
  return next;
}

export async function checkPixel(
  page: Page,
  route: Route,
  directory: string,
  plan: PixelPlan,
  update: boolean,
): Promise<readonly PixelFinding[]> {
  const file = baselineFile(route.path);
  const absolute = join(directory, plan.baselines, process.platform, file);
  const relative = join(plan.baselines, process.platform, file);
  if (update) {
    const shot = await screenshot(page);
    await mkdir(dirname(absolute), { recursive: true });
    await Bun.write(absolute, PNG.sync.write(shot));
    await rm(outputFile(absolute, ".actual"), { force: true });
    await rm(outputFile(absolute, ".diff"), { force: true });
    return [];
  }
  if (!await Bun.file(absolute).exists()) {
    return [{
      rule: "pixel-missing",
      element: PIXEL_VIEWPORT_NAME,
      message: "missing baseline " + JSON.stringify(relative) + "; run with --pixel-update to write it",
    }];
  }
  const [actual, expected] = await Promise.all([
    screenshot(page),
    (async () => PNG.sync.read(Buffer.from(await Bun.file(absolute).bytes())))(),
  ]);
  const width = Math.max(actual.width, expected.width);
  const height = Math.max(actual.height, expected.height);
  const diff = new PNG({ width, height });
  const differing = pixelmatch(padded(actual, width, height).data, padded(expected, width, height).data, diff.data, width, height);
  const share = differing / (width * height);
  const sameSize = actual.width === expected.width && actual.height === expected.height;
  const actualAbsolute = outputFile(absolute, ".actual");
  const diffAbsolute = outputFile(absolute, ".diff");
  if (sameSize && share <= plan.threshold) {
    await rm(actualAbsolute, { force: true });
    await rm(diffAbsolute, { force: true });
    return [];
  }
  await Bun.write(actualAbsolute, PNG.sync.write(actual));
  await Bun.write(diffAbsolute, PNG.sync.write(diff));
  return [{
    rule: "pixel",
    element: PIXEL_VIEWPORT_NAME,
    message: (sameSize
      ? "share " + share.toFixed(6) + " over threshold " + plan.threshold
      : "size " + actual.width + "x" + actual.height + " differs from baseline " + expected.width + "x" + expected.height)
      + "; wrote actual " + JSON.stringify(outputFile(relative, ".actual"))
      + " and diff " + JSON.stringify(outputFile(relative, ".diff")),
  }];
}
