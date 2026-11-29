#!/usr/bin/env bun
import { statSync } from "node:fs";
import { join, resolve } from "node:path";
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

type Plan = {
  readonly site: string;
  readonly routes: readonly string[];
  readonly hooks?: string;
};

function isRoute(value: unknown): value is string {
  return typeof value === "string" && /^\/(?:[^/?#\\\0]+\/)*[^/?#\\\0]*$/.test(value)
    && value.split("/").every((segment) => segment !== "." && segment !== "..");
}

function isPlan(value: unknown): value is Plan {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const site: unknown = Reflect.get(value, "site");
  const routes: unknown = Reflect.get(value, "routes");
  const hooks: unknown = Reflect.get(value, "hooks");
  return Object.keys(value).every((key) => key === "site" || key === "routes" || key === "hooks")
    && typeof site === "string" && site.length > 0
    && Array.isArray(routes) && routes.length > 0 && routes.every(isRoute)
    && (hooks === undefined || (typeof hooks === "string" && hooks.length > 0));
}

function result(kind: CommandResult["kind"], message: string): CommandResult {
  return { kind, report: `mantis-browser: ${message}` };
}

function isDocsPath(path: string): boolean {
  const lower = path.toLowerCase();
  return lower.endsWith(".md") && (!lower.includes("/") || lower.startsWith("docs/"));
}

async function run(args: readonly string[], directory: string): Promise<CommandResult> {
  const options = readArgs(args);
  if (options === undefined) return result("refused", USAGE);
  const scope = readGitScope(directory, options.base);
  if (scope.kind === "changed" && scope.paths.length > 0 && scope.paths.every(isDocsPath)) {
    return result("skipped", "only repository documentation changed; no page was checked");
  }

  const config = Bun.file(join(directory, PLAN));
  let plan: unknown;
  try {
    if (!await config.exists()) return result("refused", `missing browser plan: ${PLAN}`);
    plan = await config.json();
  } catch {
    return result("refused", `cannot read ${PLAN} as JSON`);
  }
  if (!isPlan(plan)) return result("refused", `invalid browser plan: ${PLAN}`);
  if (plan.hooks !== undefined) return result("refused", `browser hook scripts are not supported: ${plan.hooks}`);

  const site = resolve(directory, plan.site);
  const shard = options.shard;
  if (shard === undefined || shard.index <= plan.routes.length) {
    return result("refused", "this pilot does not run browser checks");
  }

  try {
    if (!statSync(site, { throwIfNoEntry: false })?.isDirectory()) {
      return result("refused", "build the site before checking an empty shard");
    }
    const missing = plan.routes.filter((route) => {
      const file = join(site, route.endsWith("/") ? `${route}index.html` : route);
      return !statSync(file, { throwIfNoEntry: false })?.isFile();
    });
    if (missing.length > 0) return result("finding", `routes without pages: ${missing.join(", ")}`);
  } catch {
    return result("refused", "cannot read the built site");
  }
  return result("skipped", `shard ${shard.index} of ${shard.count} has no route; no page was checked`);
}

if (import.meta.main) process.exitCode = printCommandResult(await run(process.argv.slice(2), process.cwd()));
