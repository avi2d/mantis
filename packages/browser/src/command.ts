#!/usr/bin/env bun
import { dirname, isAbsolute, join, normalize, resolve, sep } from "node:path";
import { parseArgs } from "node:util";
import { terminalText } from "../../../src/cli/terminal";
import { GitInputError } from "../../../src/git/objects";
import { changedPaths } from "../../../src/git/snapshot";
import { isAssetPlan, type AssetPlan } from "./assets";
import { isPixelPlan, type PixelPlan } from "./pixel";
import { readSite, routePathname, type Route } from "./site";
import { isShiftPlan } from "./shift";
import { DEFAULT_VIEWPORT, isViewport, type Viewport } from "./viewport";
import { isWeightPlan, type WeightBudget } from "./weight";

const PLAN = "mantis.browser.json";
const INVALID_PLAN = `invalid browser plan: ${PLAN}`;
const USAGE = "usage: mantis-browser install | mantis-browser check [--base=<git-ref>] [--shard=<index>/<count>] [--pixel-update]";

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
      options: { base: { type: "string" }, shard: { type: "string" }, "pixel-update": { type: "boolean" } },
    });
    const shard = values.shard === undefined ? undefined : readShard(values.shard);
    if (values.base === "" || (values.shard !== undefined && shard === undefined)) return undefined;
    return { base: values.base, shard, pixelUpdate: values["pixel-update"] ?? false };
  } catch {
    return undefined;
  }
}

type TogglePlan = false | { readonly exclude?: readonly string[] };

type Plan = {
  readonly site: string;
  readonly routes: readonly Route[];
  readonly skipIfOnlyChanged?: readonly string[];
  readonly hooks?: string;
  readonly keyboard?: TogglePlan;
  readonly contrast?: TogglePlan;
  readonly motion?: TogglePlan;
  readonly assets?: AssetPlan;
  readonly weight?: WeightBudget;
  readonly shift?: number;
  readonly pixel?: PixelPlan;
  readonly viewport?: Viewport;
};

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isRoutePath(value: unknown): value is string {
  if (typeof value !== "string" || !/^\/(?:[^/?#\\\0]+\/)*[^/?#\\\0]*$/.test(value)) return false;
  if (value.includes("\t") || value.includes("\n") || value.includes("\r") || value.endsWith(" ")) return false;
  try {
    return value.split("/").every((segment) => {
      const decoded = decodeURIComponent(segment);
      return decoded !== "." && decoded !== "..";
    });
  } catch {
    return false;
  }
}

function isSiteFile(value: unknown): value is string {
  if (typeof value !== "string" || value.length === 0 || value.includes("\0") || isAbsolute(value)) return false;
  const fromSite = normalize(value);
  return fromSite !== ".." && !fromSite.startsWith(`..${sep}`);
}

function isRouteEntry(value: unknown): value is Route {
  return isObject(value) && Object.keys(value).every((key) => key === "path" || key === "file")
    && isRoutePath(value.path) && isSiteFile(value.file);
}

function isTogglePlan(value: unknown): value is TogglePlan {
  if (value === false) return true;
  if (!isObject(value) || Object.keys(value).some((key) => key !== "exclude")) return false;
  const { exclude } = value;
  return exclude === undefined || (Array.isArray(exclude)
    && exclude.every((selector) => typeof selector === "string" && selector.trim() !== "" && !selector.includes("\0")));
}

function isSkipList(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.length > 0 && new Set(value).size === value.length
    && value.every(path => typeof path === "string" && path !== PLAN && !/[\\\0]/u.test(path)
      && path.split("/").every(segment => segment !== "" && segment !== "." && segment !== ".."));
}

function isPlan(value: unknown): value is Plan {
  if (!isObject(value)) return false;
  const { site, routes, hooks, keyboard, contrast, motion, assets, weight, shift, pixel, viewport } = value;
  return Object.keys(value).every((key) => key === "site" || key === "routes" || key === "hooks" || key === "keyboard" || key === "contrast" || key === "motion" || key === "assets" || key === "weight" || key === "shift" || key === "pixel" || key === "viewport" || key === "skipIfOnlyChanged")
    && (value.skipIfOnlyChanged === undefined || isSkipList(value.skipIfOnlyChanged))
    && typeof site === "string" && site.length > 0 && !site.includes("\0")
    && Array.isArray(routes) && routes.length > 0 && routes.every(isRouteEntry)
    && new Set(routes.map(({ path }) => routePathname(path))).size === routes.length
    && (hooks === undefined || (typeof hooks === "string" && hooks.length > 0 && !hooks.includes("\0")))
    && (keyboard === undefined || isTogglePlan(keyboard))
    && (contrast === undefined || isTogglePlan(contrast))
    && (motion === undefined || isTogglePlan(motion))
    && (assets === undefined || isAssetPlan(assets))
    && (weight === undefined || isWeightPlan(weight))
    && (shift === undefined || isShiftPlan(shift))
    && (pixel === undefined || isPixelPlan(pixel))
    && (viewport === undefined || isViewport(viewport));
}

type CheckResult = {
  readonly kind: "passed" | "skipped" | "finding" | "refused";
  readonly report: string;
};

function result(kind: CheckResult["kind"], message: string, ...rest: string[]): CheckResult {
  return { kind, report: terminalText(["mantis-browser: " + message, ...rest]) };
}

function printCommandResult({ kind, report }: CheckResult) {
  if (kind === "refused") {
    console.error(report);
    return 2;
  }
  console.log(report);
  return kind === "finding" ? 1 : 0;
}

function onlyExcludedPaths(directory: string, base: string, paths: readonly string[]) {
  try {
    const changed = changedPaths(directory, base);
    const excluded = new Set(paths);
    return changed.length > 0 && changed.every(path => excluded.has(path));
  } catch (error) {
    if (error instanceof GitInputError) return false;
    throw error;
  }
}

function checkExclusions(toggle: TogglePlan | undefined): readonly string[] | undefined {
  if (toggle === false) return undefined;
  return toggle?.exclude ?? [];
}

async function run(args: readonly string[], directory: string): Promise<CheckResult> {
  const options = readArgs(args);
  if (options === undefined) return result("refused", USAGE);
  const config = Bun.file(join(directory, PLAN));
  let plan: unknown;
  try {
    if (!await config.exists()) return result("refused", `missing browser plan: ${PLAN}`);
    plan = await config.json();
  } catch {
    return result("refused", `cannot read ${PLAN} as JSON`);
  }
  if (!isPlan(plan)) return result("refused", INVALID_PLAN);

  try {
    if (options.base && !options.pixelUpdate && plan.skipIfOnlyChanged
      && onlyExcludedPaths(directory, options.base, plan.skipIfOnlyChanged)) {
      return result("skipped", "only paths listed in skipIfOnlyChanged changed; no page was checked");
    }
    const site = await readSite(resolve(directory, plan.site), plan.routes);
    if (site.kind === "missing") return result("finding", `routes without pages: ${site.entries.join(", ")}`);

    const shard = options.shard;
    const routes = shard === undefined
      ? plan.routes
      : plan.routes.filter((_, index) => index % shard.count === shard.index - 1);
    if (shard !== undefined && routes.length === 0) {
      return result("skipped", `shard ${shard.index} of ${shard.count} has no route; no page was checked`);
    }

    const { checkRoutes } = await import("./check");
    const outcome = await checkRoutes(site.site, routes, directory, {
      hookScript: plan.hooks,
      keyboardExclusions: checkExclusions(plan.keyboard),
      contrastExclusions: checkExclusions(plan.contrast),
      motionExclusions: checkExclusions(plan.motion),
      assets: plan.assets ?? false,
      weightBudget: plan.weight,
      shiftBudget: plan.shift,
      pixelPlan: plan.pixel,
      pixelUpdate: options.pixelUpdate,
      viewport: plan.viewport ?? DEFAULT_VIEWPORT,
    });
    if (outcome.kind === "invalid-plan") return result("refused", INVALID_PLAN);
    const [first, ...rest] = outcome.findings;
    if (first !== undefined) return result("finding", first, ...rest);
    const checked = routes.map(({ path }) => JSON.stringify(path)).join(", ");
    return result("passed", "checked routes: " + checked);
  } catch (error) {
    return result("refused", error instanceof Error ? error.message : String(error));
  }
}

async function install() {
  const cli = join(dirname(Bun.fileURLToPath(import.meta.resolve("playwright-core/package.json"))), "cli.js");
  const child = Bun.spawn([process.execPath, cli, "install", "chromium", "--only-shell"], {
    stdout: "inherit",
    stderr: "inherit",
  });
  return await child.exited === 0 ? 0 : 2;
}

async function main(args: readonly string[]) {
  const [command, ...flags] = args;
  if (command === "install" && flags.length === 0) {
    try {
      return await install();
    } catch (error) {
      return printCommandResult(result("refused", `cannot install Chromium: ${error instanceof Error ? error.message : String(error)}`));
    }
  }
  const outcome = command === "check" ? await run(flags, process.cwd()) : result("refused", USAGE);
  return printCommandResult(outcome);
}

if (import.meta.main) process.exitCode = await main(process.argv.slice(2));
