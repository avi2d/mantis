import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { AxeBuilder } from "@axe-core/playwright";
import { chromium, type Page } from "playwright-core";
import type { Checks, HookFinding } from "./hooks";
import { serveSite, type BuiltSite, type Route } from "./site";

type UncheckedHook = (...args: Parameters<Checks>) => unknown;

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

async function checkPage(page: Page, url: URL, route: Route, checks: UncheckedHook | undefined) {
  const response = await page.goto(new URL(route.path, url).href);
  if (!response?.ok()) {
    throw new Error(`cannot open route ${JSON.stringify(route.path)} (HTTP ${response?.status() ?? "no response"})`);
  }
  const { violations } = await new AxeBuilder({ page }).analyze();
  const findings = violations.flatMap(({ id, help, nodes }) =>
    nodes.map(({ target }) => formatFinding(route, id, JSON.stringify(target), help)));
  if (checks !== undefined) findings.push(...await checkHook(page, route, checks));
  return findings;
}

async function launchBrowser() {
  try {
    return await chromium.launch();
  } catch (error) {
    throw new Error(`cannot start Chromium. If it is not installed, run mantis-browser install.\n${errorMessage(error)}`, { cause: error });
  }
}

export async function checkRoutes(
  site: BuiltSite,
  routes: readonly Route[],
  directory: string,
  hookScript: string | undefined,
): Promise<readonly string[]> {
  const checks = hookScript === undefined ? undefined : await loadHook(directory, hookScript);
  const server = serveSite(site);
  try {
    const browser = await launchBrowser();
    try {
      const findings: string[] = [];
      for (const route of routes) {
        const context = await browser.newContext();
        try {
          const page = await context.newPage();
          findings.push(...await checkPage(page, server.url, route, checks));
        } catch (error) {
          throw new Error(`could not check route ${JSON.stringify(route.path)}: ${errorMessage(error)}`, { cause: error });
        } finally {
          await context.close();
        }
      }
      return findings;
    } finally {
      await browser.close();
    }
  } finally {
    await server.stop(true);
  }
}
