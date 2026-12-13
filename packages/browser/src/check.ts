import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { AxeBuilder } from "@axe-core/playwright";
import { chromium, type Browser, type Page } from "playwright-core";
import { watchAssets, type AssetPlan } from "./assets";
import type { Checks, HookFinding } from "./hooks";
import { checkIncompleteContrast, createFocusedContrast } from "./contrast";
import { checkKeyboard } from "./keyboard";
import { collectMotion } from "./motion";
import { checkPixel, PIXEL_SETTLE_MS, type PixelPlan } from "./pixel";
import { validateSelectors } from "./selectors";
import { watchShift, type ShiftRead } from "./shift";
import { findWeightExcess, watchWeight, type WeightBudget, type WeightRead } from "./weight";
import { serveSite, type BuiltSite, type Route } from "./site";
import type { Viewport } from "./viewport";

type UncheckedHook = (...args: Parameters<Checks>) => unknown;
type PageSettings = {
  readonly keyboardExclusions: readonly string[] | undefined;
  readonly contrastExclusions: readonly string[] | undefined;
  readonly motionExclusions: readonly string[] | undefined;
  readonly assets: AssetPlan;
  readonly weightBudget: WeightBudget | undefined;
  readonly shiftBudget: number | undefined;
  readonly pixelPlan: PixelPlan | undefined;
  readonly pixelUpdate: boolean;
  readonly viewport: Viewport;
};
type PageOptions = PageSettings & { readonly checks: UncheckedHook | undefined };
type Findings = { readonly kind: "checked"; readonly findings: readonly string[] }
  | { readonly kind: "invalid-plan" };

function isHook(value: unknown): value is UncheckedHook {
  return typeof value === "function";
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isHookFinding(value: unknown): value is HookFinding {
  return isObject(value) && typeof value.rule === "string" && value.rule.length > 0
    && typeof value.element === "string" && value.element.length > 0
    && (value.message === undefined || typeof value.message === "string");
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

async function loadHook(directory: string, script: string) {
  try {
    const module: unknown = await import(pathToFileURL(resolve(directory, script)).href);
    const checks = isObject(module) ? module.checks : undefined;
    if (!isHook(checks)) throw new Error("expected a named checks function");
    return checks;
  } catch (error) {
    throw new Error(`cannot load browser hooks ${JSON.stringify(script)}: ${errorMessage(error)}`, { cause: error });
  }
}

function weightFindings(route: Route, { transfers, unmeasured }: WeightRead, budget: WeightBudget): readonly string[] {
  const excesses = findWeightExcess(transfers, budget).map((excess) => {
    const largest = excess.largest.map(({ name, bytes }) => `${name} ${bytes} bytes`).join(", ");
    return formatFinding(route, "weight", JSON.stringify(excess.largest.at(0)?.name ?? "document"),
      `${excess.scope} ${excess.measured} bytes over budget ${excess.budget} bytes; largest ${largest}`);
  });
  return [...excesses, ...unmeasured.map((name) =>
    formatFinding(route, "weight-unmeasured", JSON.stringify(name), "response body was not read by load plus the settle"))];
}

function shiftFindings(route: Route, read: ShiftRead, budget: number): readonly string[] {
  if (read.score <= budget) return [];
  const movers = read.movers.map(({ element, share }) => `${element} ${share}`).join(", ");
  const detail = movers === "" ? "" : `; moved ${movers}`;
  return [formatFinding(route, "shift", JSON.stringify(read.movers.at(0)?.element ?? "document"),
    `score ${read.score} over budget ${budget}${detail}`)];
}

async function finishLoadMeasurements(
  route: Route,
  weightWatch: { readonly budget: WeightBudget; readonly finish: () => Promise<WeightRead> } | undefined,
  shiftWatch: { readonly budget: number; readonly finish: () => Promise<ShiftRead> } | undefined,
): Promise<readonly string[]> {
  const [weight, shift] = await Promise.all([
    weightWatch === undefined ? [] : weightWatch.finish().then((read) => weightFindings(route, read, weightWatch.budget)),
    shiftWatch === undefined ? [] : shiftWatch.finish().then((read) => shiftFindings(route, read, shiftWatch.budget)),
  ]);
  return [...weight, ...shift];
}

function createMotionRecorder(route: Route) {
  const seen = new Set<string>();
  const reports: string[] = [];
  const record = (entries: readonly { readonly element: string; readonly message?: string }[]) => {
    for (const { element, message } of entries) {
      const key = element + "|" + (message ?? "");
      if (seen.has(key)) continue;
      seen.add(key);
      reports.push(formatFinding(route, "motion", JSON.stringify(element), message));
    }
  };
  return { record, reports };
}

async function readLoadMotion(
  page: Page,
  record: (entries: readonly { readonly element: string; readonly message?: string }[]) => void,
  motionExclusions: readonly string[] | undefined,
): Promise<boolean> {
  if (motionExclusions === undefined) return true;
  if (!await validateSelectors(page, motionExclusions)) return false;
  record(await collectMotion(page, motionExclusions));
  return true;
}

function formatFinding(route: Route, rule: string, element: string, message?: string) {
  return `route ${JSON.stringify(route.path)}, rule ${JSON.stringify(rule)}, element ${element}${message ? `: ${message}` : ""}`;
}

async function checkHook(page: Page, route: Route, checks: UncheckedHook) {
  let findings: unknown;
  try {
    findings = await checks(page);
  } catch (error) {
    return [formatFinding(route, "hook", '"document"', errorMessage(error))];
  }
  const entries = Array.isArray(findings) ? Array.from(findings) : undefined;
  if (!entries?.every(isHookFinding)) throw new Error("browser hook checks must return an array of findings");
  return entries.map(({ rule, element, message }) => formatFinding(route, rule, JSON.stringify(element), message));
}

async function readPixelFindings(
  page: Page,
  route: Route,
  directory: string,
  pixelPlan: PixelPlan | undefined,
  pixelUpdate: boolean,
  viewport: Viewport,
  settled: boolean,
): Promise<readonly string[]> {
  if (pixelPlan === undefined) return [];
  if (!settled) await page.waitForTimeout(PIXEL_SETTLE_MS);
  return (await checkPixel(page, route, directory, pixelPlan, pixelUpdate, viewport))
    .map(({ rule, element, message }) => formatFinding(route, rule, JSON.stringify(element), message));
}

type ContrastRead =
  | { readonly kind: "invalid-plan" }
  | { readonly kind: "checked"; readonly findings: readonly string[]; readonly focused: ReturnType<typeof createFocusedContrast> | undefined };

async function readContrast(
  page: Page,
  route: Route,
  analyzed: Awaited<ReturnType<AxeBuilder["analyze"]>>,
  contrastExclusions: readonly string[] | undefined,
): Promise<ContrastRead> {
  const { violations, incomplete } = analyzed;
  if (contrastExclusions === undefined) return { kind: "checked", findings: [], focused: undefined };
  if (!await validateSelectors(page, contrastExclusions)) return { kind: "invalid-plan" };
  const candidates: (readonly (string | readonly string[])[])[] = incomplete.flatMap(({ id, nodes }) =>
    id === "color-contrast" ? nodes.map(({ target }) => target) : []);
  const plain = candidates.filter((target): target is readonly string[] => target.every((part) => typeof part === "string"));
  const decided = await checkIncompleteContrast(page, plain, contrastExclusions);
  const findings = decided.map(({ rule, target, message }) => formatFinding(route, rule, JSON.stringify(target), message));
  for (const shadow of candidates.filter((candidate) => !candidate.every((part) => typeof part === "string"))) {
    findings.push(formatFinding(route, "contrast-undecided", JSON.stringify(shadow), "contrast could not be decided from the rendered page"));
  }
  const focused = createFocusedContrast(page, contrastExclusions, new Set([
    ...violations.flatMap(({ id, nodes }) =>
      id === "color-contrast" ? nodes.map(({ target }) => JSON.stringify(target)) : []),
    ...decided.map(({ target }) => JSON.stringify(target)),
  ]));
  return { kind: "checked", findings, focused };
}

async function checkPage(
  page: Page,
  url: URL,
  route: Route,
  directory: string,
  { checks, keyboardExclusions, contrastExclusions, motionExclusions, assets, weightBudget, shiftBudget, pixelPlan, pixelUpdate, viewport }: PageOptions,
): Promise<Findings> {
  const shiftWatch = shiftBudget === undefined ? undefined : { budget: shiftBudget, ...await watchShift(page) };
  const weightWatch = weightBudget === undefined ? undefined : { budget: weightBudget, ...watchWeight(page) };
  const readAssets = assets === false ? undefined : watchAssets(page, assets, url.origin);
  const response = await page.goto(new URL(route.path, url).href);
  if (!response?.ok()) {
    throw new Error(`cannot open route ${JSON.stringify(route.path)} (HTTP ${response?.status() ?? "no response"})`);
  }
  const { record: recordMotion, reports: motionReports } = createMotionRecorder(route);
  const [load, assetFindings] = await Promise.all([
    (async () => {
      if (!await readLoadMotion(page, recordMotion, motionExclusions)) return undefined;
      const measurements = await finishLoadMeasurements(route, weightWatch, shiftWatch);
      const settled = weightWatch !== undefined || shiftWatch !== undefined;
      const pixels = await readPixelFindings(page, route, directory, pixelPlan, pixelUpdate, viewport, settled);
      return { measurements, pixels };
    })(),
    readAssets?.() ?? [],
  ]);
  if (load === undefined) return { kind: "invalid-plan" } as const;
  const analyzed = await new AxeBuilder({ page }).analyze();
  const findings = analyzed.violations.flatMap(({ id, help, nodes }) =>
    nodes.map(({ target }) => formatFinding(route, id, JSON.stringify(target), help)));
  findings.push(...assetFindings.map(({ rule, element, message }) => formatFinding(route, rule, JSON.stringify(element), message)));
  findings.push(...load.measurements, ...load.pixels);
  if (checks !== undefined) findings.push(...await checkHook(page, route, checks));
  const contrast = await readContrast(page, route, analyzed, contrastExclusions);
  if (contrast.kind === "invalid-plan") return contrast;
  findings.push(...contrast.findings);
  const focused = contrast.focused;
  if (keyboardExclusions !== undefined) {
    const keyboard = await checkKeyboard(page, keyboardExclusions, focused?.visit,
      motionExclusions === undefined ? undefined : async () => {
        recordMotion(await collectMotion(page, motionExclusions, "focus"));
      });
    if (keyboard.kind === "invalid-selector") return { kind: "invalid-plan" } as const;
    findings.push(...keyboard.findings.map(({ rule, element }) => formatFinding(route, rule, JSON.stringify(element))));
    findings.push(...(focused?.findings ?? []).map(({ rule, target, message }) => formatFinding(route, rule, JSON.stringify(target), message)));
  }
  findings.push(...motionReports);
  return { kind: "checked", findings } as const;
}

async function launchBrowser() {
  try {
    return await chromium.launch();
  } catch (error) {
    const message = errorMessage(error);
    if (message.includes("Executable doesn't exist at ")) {
      throw new Error("cannot start Chromium. Run mantis-browser install to download it.", { cause: error });
    }
    throw new Error("cannot start Chromium: " + message, { cause: error });
  }
}

async function checkRoute(
  browser: Browser,
  url: URL,
  route: Route,
  directory: string,
  options: PageOptions,
): Promise<Findings> {
  const context = await browser.newContext({ reducedMotion: "reduce", viewport: options.viewport });
  try {
    return await checkPage(await context.newPage(), url, route, directory, options);
  } catch (error) {
    throw new Error(`could not check route ${JSON.stringify(route.path)}: ${errorMessage(error)}`, { cause: error });
  } finally {
    await context.close();
  }
}

export async function checkRoutes(
  site: BuiltSite,
  routes: readonly Route[],
  directory: string,
  { hookScript, ...settings }: PageSettings & { readonly hookScript: string | undefined },
): Promise<Findings> {
  const checks = hookScript === undefined ? undefined : await loadHook(directory, hookScript);
  const server = serveSite(site);
  try {
    const browser = await launchBrowser();
    try {
      const findings: string[] = [];
      for (const route of routes) {
        const outcome = await checkRoute(browser, server.url, route, directory, { checks, ...settings });
        if (outcome.kind === "invalid-plan") return outcome;
        findings.push(...outcome.findings);
      }
      return { kind: "checked", findings } as const;
    } finally {
      await browser.close();
    }
  } finally {
    await server.stop(true);
  }
}
