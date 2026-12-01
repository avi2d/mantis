#!/usr/bin/env bun
import { realpathSync, statSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { parseArgs } from "node:util";
import { printCommandResult, readGitScope, type CommandResult } from "@avi2dg/mantis-shared";

const PLAN = "mantis.browser.json";
const USAGE = "usage: mantis-browser [--base=<git-ref>] [--shard=<index>/<count>]";

type Shard = { readonly index: number; readonly count: number };

function readShard(value: string): Shard | undefined {
  const match = /^([1-9][0-9]*)\/([1-9][0-9]*)$/.exec(value);
  if (match === null) return undefined;
  const index = Number(match[1]);
  const count = Number(match[2]);
  return Number.isSafeInteger(count) && index <= count ? { index, count } : undefined;
}

function readArgs(args: readonly string[]) {
  try {
    const { values } = parseArgs({
      args: [...args],
      options: { base: { type: "string" }, shard: { type: "string" } },
    });
    const shard = values.shard === undefined ? undefined : readShard(values.shard);
    if (values.base === "" || (values.shard !== undefined && shard === undefined)) return undefined;
    return { base: values.base, shard };
  } catch {
    return undefined;
  }
}

type Route = { readonly path: string; readonly file: string };

type Plan = {
  readonly site: string;
  readonly routes: readonly Route[];
  readonly hooks: string | undefined;
};

type InvalidPlan = { readonly error: string };

function isRoute(value: unknown): value is string {
  return typeof value === "string" && /^\/(?:[^/?#\\\0]+\/)*[^/?#\\\0]*$/.test(value)
    && value.split("/").every((segment) => segment !== "." && segment !== "..");
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isWithinSite(site: string, file: string): boolean {
  const fromSite = relative(site, file);
  return !isAbsolute(fromSite) && fromSite !== ".." && !fromSite.startsWith(`..${sep}`);
}

function routeEntry(index: number, path: string): string {
  return `routes[${index}] (${JSON.stringify(path)})`;
}

function outsideSite(index: number, { path, file }: Route): string {
  return `${routeEntry(index, path)} file ${JSON.stringify(file)} is outside the site directory`;
}

function readRoute(value: unknown, index: number, site: string): Route | InvalidPlan {
  if (!isObject(value) || Object.keys(value).some((key) => key !== "path" && key !== "file")) {
    return { error: `routes[${index}] needs a route object with path and file` };
  }
  const { path, file } = value;
  if (!isRoute(path)) return { error: `routes[${index}] needs a valid route path` };
  if (typeof file !== "string" || file.length === 0 || file.includes("\0") || isAbsolute(file)) {
    return { error: `${routeEntry(index, path)} needs a nonempty relative file path` };
  }
  const route = { path, file };
  if (!isWithinSite(site, `${site}${sep}${file}`)) return { error: outsideSite(index, route) };
  return route;
}

function readPlan(value: unknown, directory: string): Plan | InvalidPlan {
  if (!isObject(value) || Object.keys(value).some((key) => key !== "site" && key !== "routes" && key !== "hooks")) {
    return { error: "expected a plan with site, routes, and optional hooks" };
  }
  const { site, routes, hooks } = value;
  if (typeof site !== "string" || site.length === 0 || site.includes("\0")) {
    return { error: "site needs a nonempty directory path" };
  }
  if (!Array.isArray(routes) || routes.length === 0) return { error: "routes needs at least one route object" };
  if (hooks !== undefined && (typeof hooks !== "string" || hooks.length === 0)) {
    return { error: "hooks needs a nonempty file path" };
  }
  const siteDirectory = resolve(directory, site);
  const entries: readonly unknown[] = routes;
  const routePlans: Route[] = [];
  for (const [index, entry] of entries.entries()) {
    const route = readRoute(entry, index, siteDirectory);
    if ("error" in route) return route;
    routePlans.push(route);
  }
  return { site: siteDirectory, routes: routePlans, hooks };
}

function result(kind: CommandResult["kind"], message: string): CommandResult {
  return { kind, report: `mantis-browser: ${message}` };
}

function isDocsPath(path: string): boolean {
  return path.toLowerCase().endsWith(".md") && (!path.includes("/") || path.startsWith("docs/"));
}

async function run(args: readonly string[], directory: string): Promise<CommandResult> {
  const options = readArgs(args);
  if (options === undefined) return result("refused", USAGE);
  const scope = readGitScope(directory, options.base);
  if (scope.kind === "changed" && scope.paths.length > 0 && scope.paths.every(isDocsPath)) {
    return result("skipped", "only repository documentation changed; no page was checked");
  }

  const config = Bun.file(join(directory, PLAN));
  let data: unknown;
  try {
    if (!await config.exists()) return result("refused", `missing browser plan: ${PLAN}`);
    data = await config.json();
  } catch {
    return result("refused", `cannot read ${PLAN} as JSON`);
  }
  const plan = readPlan(data, directory);
  if ("error" in plan) return result("refused", `invalid browser plan: ${PLAN}: ${plan.error}`);
  if (plan.hooks !== undefined) return result("refused", `browser hook scripts are not supported: ${plan.hooks}`);

  const { site } = plan;
  const shard = options.shard;
  if (shard === undefined || shard.index <= plan.routes.length) {
    return result("refused", "this pilot does not run browser checks");
  }

  return checkEmptyShard(site, plan.routes, shard);
}

function checkEmptyShard(site: string, routes: readonly Route[], shard: Shard): CommandResult {
  let builtSite: string;
  try {
    if (!statSync(site, { throwIfNoEntry: false })?.isDirectory()) {
      return result("refused", "build the site before checking an empty shard");
    }
    builtSite = realpathSync(site);
  } catch {
    return result("refused", "cannot read the built site");
  }

  const missing: string[] = [];
  for (const [index, route] of routes.entries()) {
    const entry = `${JSON.stringify(route.path)} (file ${JSON.stringify(route.file)})`;
    try {
      const file = realpathSync(`${site}${sep}${route.file}`);
      if (!isWithinSite(builtSite, file)) {
        return result("refused", `invalid browser plan: ${PLAN}: ${outsideSite(index, route)}`);
      }
      if (statSync(file).isFile()) continue;
    } catch (error) {
      if (!isObject(error) || (error.code !== "ENOENT" && error.code !== "ENOTDIR")) {
        return result("refused", `cannot read the built file for route ${entry}`);
      }
    }
    missing.push(entry);
  }
  if (missing.length > 0) return result("finding", `routes without pages: ${missing.join(", ")}`);
  return result("skipped", `shard ${shard.index} of ${shard.count} has no route; no page was checked`);
}

if (import.meta.main) process.exitCode = printCommandResult(await run(process.argv.slice(2), process.cwd()));
