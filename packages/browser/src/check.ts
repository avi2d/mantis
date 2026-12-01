import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { AxeBuilder } from "@axe-core/playwright";
import { chromium, type Browser, type Page } from "playwright-core";
import type { Checks, HookFinding } from "./hooks";
import { checkIncompleteContrast, createFocusedContrast } from "./contrast";
import { checkKeyboard } from "./keyboard";
import { collectMotion } from "./motion";
import { validateSelectors } from "./selectors";
import { serveSite, type BuiltSite, type Route } from "./site";

type UncheckedHook = (...args: Parameters<Checks>) => unknown;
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

async function checkPage(
  page: Page,
  url: URL,
  route: Route,
  checks: UncheckedHook | undefined,
  keyboardExclusions: readonly string[] | undefined,
  contrastExclusions: readonly string[] | undefined,
  motionExclusions: readonly string[] | undefined,
): Promise<Findings> {
  const response = await page.goto(new URL(route.path, url).href);
  if (!response?.ok()) {
    throw new Error(`cannot open route ${JSON.stringify(route.path)} (HTTP ${response?.status() ?? "no response"})`);
  }
  const motionSeen = new Set<string>();
  const motionReports: string[] = [];
  const recordMotion = (entries: readonly { readonly element: string; readonly message?: string }[]) => {
    for (const { element, message } of entries) {
      const key = element + "|" + (message ?? "");
      if (motionSeen.has(key)) continue;
      motionSeen.add(key);
      motionReports.push(formatFinding(route, "motion", JSON.stringify(element), message));
    }
  };
  if (motionExclusions !== undefined) {
    if (!await validateSelectors(page, motionExclusions)) return { kind: "invalid-plan" } as const;
    recordMotion(await collectMotion(page, motionExclusions));
  }
  const { violations, incomplete } = await new AxeBuilder({ page }).analyze();
  const findings = violations.flatMap(({ id, help, nodes }) =>
    nodes.map(({ target }) => formatFinding(route, id, JSON.stringify(target), help)));
  if (checks !== undefined) findings.push(...await checkHook(page, route, checks));
  let focused: ReturnType<typeof createFocusedContrast> | undefined;
  if (contrastExclusions !== undefined) {
    if (!await validateSelectors(page, contrastExclusions)) return { kind: "invalid-plan" } as const;
    const candidates: (readonly (string | readonly string[])[])[] = incomplete.flatMap(({ id, nodes }) =>
      id === "color-contrast" ? nodes.map(({ target }) => target) : []);
    const plain = candidates.filter((target): target is readonly string[] => target.every((part) => typeof part === "string"));
    const decided = await checkIncompleteContrast(page, plain, contrastExclusions);
    findings.push(...decided.map(({ rule, target, message }) => formatFinding(route, rule, JSON.stringify(target), message)));
    for (const shadow of candidates.filter((candidate) => !candidate.every((part) => typeof part === "string"))) {
      findings.push(formatFinding(route, "contrast-undecided", JSON.stringify(shadow), "contrast could not be decided from the rendered page"));
    }
    focused = createFocusedContrast(page, contrastExclusions, new Set([
      ...violations.flatMap(({ id, nodes }) =>
        id === "color-contrast" ? nodes.map(({ target }) => JSON.stringify(target)) : []),
      ...decided.map(({ target }) => JSON.stringify(target)),
    ]));
  }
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
    throw new Error(`cannot start Chromium. If it is not installed, run mantis-browser install.\n${errorMessage(error)}`, { cause: error });
  }
}

async function checkRoute(
  browser: Browser,
  url: URL,
  route: Route,
  checks: UncheckedHook | undefined,
  keyboardExclusions: readonly string[] | undefined,
  contrastExclusions: readonly string[] | undefined,
  motionExclusions: readonly string[] | undefined,
): Promise<Findings> {
  const context = await browser.newContext({ reducedMotion: "reduce" });
  try {
    return await checkPage(await context.newPage(), url, route, checks, keyboardExclusions, contrastExclusions, motionExclusions);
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
  { hookScript, keyboardExclusions, contrastExclusions, motionExclusions }: {
    readonly hookScript: string | undefined;
    readonly keyboardExclusions: readonly string[] | undefined;
    readonly contrastExclusions: readonly string[] | undefined;
    readonly motionExclusions: readonly string[] | undefined;
  },
): Promise<Findings> {
  const checks = hookScript === undefined ? undefined : await loadHook(directory, hookScript);
  const server = serveSite(site);
  try {
    const browser = await launchBrowser();
    try {
      const findings: string[] = [];
      for (const route of routes) {
        const outcome = await checkRoute(browser, server.url, route, checks, keyboardExclusions, contrastExclusions, motionExclusions);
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
