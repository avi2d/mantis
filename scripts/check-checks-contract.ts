import { deepStrictEqual, equal, ok } from "node:assert/strict";
import { mkdtempSync, realpathSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { packWorkspacePackage } from "./pack-workspace";

const root = realpathSync(Bun.fileURLToPath(new URL("../", import.meta.url)));
const temp = realpathSync(tmpdir());
if (temp === root || temp.startsWith(root + sep)) {
  console.error("Checks contract proof needs a TMPDIR outside the workspace.");
  process.exit(1);
}

const scratch = mkdtempSync(join(temp, "checks-contract-"));
const stop = new AbortController();
const compareMantis = process.argv.includes("--compare-mantis");
const consumer = join(scratch, "consumer");
const project = join(consumer, "project");
const mantisConsumer = join(scratch, "mantis-consumer");
const env = {
  ...process.env,
  CI: "true",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  GITHUB_EVENT_NAME: "",
  GITHUB_EVENT_PATH: "",
};

async function run(args: readonly string[], cwd = project, overrides: Record<string, string> = {}) {
  stop.signal.throwIfAborted();
  const started = performance.now();
  const child = Bun.spawn([...args], { cwd, env: { ...env, ...overrides }, stdout: "pipe", stderr: "pipe", signal: stop.signal });
  const [exit, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  return { exit, stdout, stderr, elapsed: Math.round(performance.now() - started) };
}

async function command(args: readonly string[], cwd = project) {
  const result = await run(args, cwd);
  equal(result.exit, 0, `${args.join(" ")}\n${result.stdout}\n${result.stderr}`);
  return result.stdout.trim();
}

const git = (...args: string[]) => command(["git", ...args]);
const browser = join(consumer, "node_modules/.bin/checks-browser");
const workflows = join(consumer, "node_modules/.bin/checks-workflows");
const config = join(project, "checks.browser.config.ts");
const mantis = join(mantisConsumer, "node_modules/.bin/mantis-browser");
const mantisConfig = join(project, "mantis.browser.json");
const plan = {
  site: "site",
  routes: [{ path: "/", locale: "en" }],
  viewports: [{ name: "desktop", width: 800, height: 600 }],
  states: [{ name: "default" }],
  targets: [{ name: "body", selector: "body" }],
  checks: ["links"],
};

async function writePlan(value: unknown) {
  await Bun.write(config, `export default ${JSON.stringify(value)};\n`);
}

type Outcome = Awaited<ReturnType<typeof run>>;
type ExpectedReport = { readonly exit: 0 | 1 | 2; readonly stream: "stdout" | "stderr"; readonly text: string };

function checkReport(name: string, result: Outcome, { exit, stream, text }: ExpectedReport) {
  equal(result.exit, exit, `${name}: exit\n${result.stdout}\n${result.stderr}`);
  ok(result[stream].startsWith("browser:"), `${name}: missing browser: prefix\n${result[stream]}`);
  ok(result[stream].includes(text), `${name}: missing ${JSON.stringify(text)}\n${result[stream]}`);
  equal(result[stream === "stdout" ? "stderr" : "stdout"], "", `${name}: unexpected output stream`);
}

async function browserCase(name: string, args: readonly string[], expected: ExpectedReport, overrides: Record<string, string> = {}) {
  const result = await run([process.execPath, browser, ...args], project, overrides);
  checkReport(name, result, expected);
  console.log(`PASS Checks: ${name} (exit ${result.exit}, ${expected.stream}, ${result.elapsed} ms)\n${result[expected.stream].trimEnd()}`);
}

async function compareBrowser(name: string, args: readonly string[], expected: ExpectedReport, options: {
  readonly mantisArgs?: readonly string[];
  readonly checksEnv?: Record<string, string>;
} = {}) {
  if (!compareMantis) {
    await browserCase(name, args, expected, options.checksEnv);
    return;
  }
  const checks = await run([process.execPath, browser, ...args], project, options.checksEnv);
  const mantisResult = await run([process.execPath, mantis, "check", ...(options.mantisArgs ?? args)]);
  console.log(JSON.stringify({
    fixture: name,
    runtime: process.execPath,
    checks,
    mantis: mantisResult,
    differences: {
      exit: checks.exit !== mantisResult.exit,
      stdout: checks.stdout !== mantisResult.stdout,
      stderr: checks.stderr !== mantisResult.stderr,
      elapsedMs: mantisResult.elapsed - checks.elapsed,
    },
  }, null, 2));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function record(value: unknown) {
  if (!isRecord(value)) throw new Error("Expected an object in generated workflow");
  return value;
}

function steps(job: unknown) {
  const value = record(job)["steps"];
  if (!Array.isArray(value)) throw new Error("Expected steps in generated workflow");
  return value.map((step: unknown) => record(step));
}

async function readWorkflow(name: string) {
  const value: unknown = Bun.YAML.parse(await Bun.file(join(project, ".github/workflows", name)).text());
  return record(value);
}

async function statusContexts(kind: "code" | "site") {
  const ci = await readWorkflow("ci.yml");
  const jobs = record(ci["jobs"]);
  const gate = record(jobs["checks"]);
  equal(gate["name"] ?? "checks", "checks");
  equal(gate["if"], "always()");
  deepStrictEqual(gate["needs"], kind === "site" ? ["changes", "static", "site", "unit", "browser"] : ["changes", "static", "unit"]);
  const title = record((await readWorkflow("pr-title.yml"))["jobs"]);
  const contexts = [...steps(gate), ...steps(title["title"])]
    .filter((step) => step["run"] === "bunx checks-ci commit-status")
    .map((step) => {
      const context = record(step["env"])["CONTEXT"];
      if (typeof context !== "string") throw new Error("Expected a status context");
      return context;
    });
  deepStrictEqual([...new Set(contexts)].sort(), ["checks", "commitlint"]);
  if (kind === "site") {
    ok(steps(jobs["browser"]).some((step) => step["id"] === "test" && step["run"] === "bunx checks-browser --pr"));
  }
  console.log(`PASS generated ${kind} required status contexts: checks, commitlint`);
}

function interrupt(code: number) {
  if (stop.signal.aborted) return;
  process.exitCode = code;
  stop.abort();
}

const onInterrupt = () => interrupt(130);
const onTerminate = () => interrupt(143);
process.on("SIGINT", onInterrupt);
process.on("SIGTERM", onTerminate);

try {
  await mkdir(project, { recursive: true });
  const archive = join(scratch, "checks-0.122.0.tgz");
  const response = await fetch("https://registry.npmjs.org/@avi2dg/checks/-/checks-0.122.0.tgz", { signal: stop.signal });
  if (!response.ok) throw new Error(`Checks tarball: HTTP ${response.status}`);
  await Bun.write(archive, response);
  await Bun.write(join(consumer, "package.json"), JSON.stringify({
    name: "checks-contract-consumer",
    private: true,
    dependencies: { "@avi2dg/checks": `file:${archive}`, effect: "4.1.6" },
  }));
  await command([process.execPath, "install", "--ignore-scripts"], consumer);
  if (compareMantis) {
    const mantisArchive = join(scratch, "browser.tgz");
    await packWorkspacePackage("browser", mantisArchive, stop.signal);
    await mkdir(mantisConsumer);
    await Bun.write(join(mantisConsumer, "package.json"), JSON.stringify({
      private: true, dependencies: { "@avi2dg/mantis-browser": `file:${mantisArchive}` },
    }));
    await command([process.execPath, "install", "--ignore-scripts"], mantisConsumer);
  }
  await git("-c", "init.templateDir=", "init", "--quiet", "--initial-branch=main");
  await git("config", "--local", "user.name", "Contract fixture");
  await git("config", "--local", "user.email", "contract@example.invalid");
  await git("config", "--local", "commit.gpgsign", "false");
  await Bun.write(join(project, "package.json"), JSON.stringify({ name: "checks-contract-fixture", private: true, scripts: { test: "checks-test" } }));
  await Bun.write(join(project, "README.md"), "# Contract fixture\n");
  await git("add", "README.md");
  await git("commit", "--quiet", "-m", "docs: create contract fixture");
  const base = await git("rev-parse", "HEAD");
  await git("update-ref", "refs/remotes/origin/main", base);
  await Bun.write(join(project, "README.md"), "# Contract fixture\n\nDocumentation change.\n");
  await git("add", "README.md");
  await git("commit", "--quiet", "-m", "docs: change fixture");
  const head = await git("rev-parse", "HEAD");
  const event = join(scratch, "event.json");
  await Bun.write(event, JSON.stringify({ pull_request: { number: 1, title: "docs: change fixture", base: { ref: "main" }, head: { sha: head } } }));

  await compareBrowser("docs-only PR skips instead of requiring a plan", ["--pr"],
    { exit: 0, stream: "stdout", text: "changes only top-level and docs/ Markdown, so no page was checked" },
    {
      mantisArgs: [`--base=${base}`], checksEnv: { GITHUB_EVENT_NAME: "pull_request", GITHUB_EVENT_PATH: event },
    });
  if (!compareMantis) {
    await browserCase("unknown flag is refused", ["--help"], { exit: 2, stream: "stderr", text: "usage:" });
    await browserCase("zero shard is refused", ["--shard=0/2"], { exit: 2, stream: "stderr", text: "usage:" });
  }
  await compareBrowser("missing plan is refused instead of reporting a skip", [],
    { exit: 2, stream: "stderr", text: "no browser plan" });
  if (!compareMantis) {
    await writePlan({ ...plan, unexpected: true });
    await browserCase("unknown config key is refused", [], { exit: 2, stream: "stderr", text: "unexpected" });
    await writePlan({ ...plan, site: "unbuilt" });
    await browserCase("missing build is refused", [], { exit: 2, stream: "stderr", text: "build the site" });
  }

  await mkdir(join(project, "site"));
  await Bun.write(join(project, "site/index.html"), "<!doctype html><html lang=en><title>Fixture</title><body>Fixture</body></html>");
  const shard = ["--shard=2/2"];
  const mantisPlan = { site: plan.site, routes: [{ path: "/", file: "index.html" }] };
  await writePlan({ ...plan, routes: [{ path: "/missing/", locale: "en" }] });
  await Bun.write(mantisConfig, JSON.stringify({ ...mantisPlan, routes: [{ path: "/missing/", file: "missing/index.html" }] }));
  await compareBrowser("empty shard fails instead of hiding a missing route", shard,
    { exit: 1, stream: "stdout", text: "route /missing/ serves no page" });
  await writePlan(plan);
  await Bun.write(mantisConfig, JSON.stringify(mantisPlan));
  await compareBrowser("empty shard skips without claiming a page was checked", shard,
    { exit: 0, stream: "stdout", text: "this shard holds no check, so no page was checked" });
  const hooks = "./bad-hooks.ts";
  await Bun.write(join(project, hooks), "export default [];\n");
  await writePlan({ ...plan, hooks });
  await Bun.write(mantisConfig, JSON.stringify({ ...mantisPlan, hooks }));
  await compareBrowser("empty shard with a hook that exports no checks", shard,
    { exit: 2, stream: "stderr", text: "exports no checks a runner can call" });

  if (!compareMantis) {
    await command([process.execPath, workflows, "--write"]);
    await statusContexts("code");
    await rm(join(project, ".github"), { recursive: true });
    await command([process.execPath, workflows, "--write", "--pages", "contract", "--domain", "contract.example", "--production", "example/contract"]);
    await statusContexts("site");
  }
} catch (error) {
  if (!stop.signal.aborted) throw error;
} finally {
  await rm(scratch, { recursive: true, force: true });
  process.off("SIGINT", onInterrupt);
  process.off("SIGTERM", onTerminate);
}
