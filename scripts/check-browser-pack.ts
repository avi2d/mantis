import { deepStrictEqual, equal, ok, rejects } from "node:assert/strict";
import { realpathSync } from "node:fs";
import { access, chmod, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, sep } from "node:path";
import { contrastFixtures, contrastStyles } from "./browser-contrast-fixtures";
import { excludedTraps, keyboardFixtures, keyboardStyles } from "./browser-keyboard-fixtures";
import { motionFixtures } from "./browser-motion-fixtures";
import { packBrowser } from "./pack-browser";

const root = realpathSync(Bun.fileURLToPath(new URL("../", import.meta.url)));
const temp = realpathSync(tmpdir());
if (temp === root || temp.startsWith(root + sep)) {
  console.error("Browser pack check needs a TMPDIR outside the workspace.");
  process.exit(1);
}

const scratch = await mkdtemp(join(temp, "mantis-browser-"));
const consumer = join(scratch, "consumer");
const project = join(consumer, "project");
const bin = join(consumer, "node_modules/.bin/mantis-browser");
const browsers = join(scratch, "browsers");
const env = {
  ...process.env,
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  PLAYWRIGHT_BROWSERS_PATH: browsers,
};
const stop = new AbortController();

function interrupt(code: number) {
  if (stop.signal.aborted) return;
  process.exitCode = code;
  stop.abort();
}

process.on("SIGHUP", () => interrupt(129));
process.on("SIGINT", () => interrupt(130));
process.on("SIGTERM", () => interrupt(143));

async function run(args: readonly string[], cwd: string) {
  stop.signal.throwIfAborted();
  const started = performance.now();
  const child = Bun.spawn([...args], { cwd, env, signal: stop.signal, stdout: "pipe", stderr: "pipe" });
  const [exit, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  return { exit, stdout, stderr, elapsed: Math.round(performance.now() - started) };
}

async function command(args: readonly string[], cwd: string) {
  const { exit, stdout, stderr } = await run(args, cwd);
  equal(exit, 0, `${args[0]} ${args[1]}\n${stdout}\n${stderr}`);
  return stdout.trim();
}

async function browserCase(
  name: string, args: readonly string[], exit: 0 | 1 | 2, stream: "stdout" | "stderr", expected: string | readonly string[],
) {
  const result = await run([bin, "check", ...args], project);
  equal(result.exit, exit, `${name}\n${result.stdout}\n${result.stderr}`);
  const report = result[stream];
  ok(report.startsWith("mantis-browser:"), `${name}: missing command prefix\n${report}`);
  for (const line of typeof expected === "string" ? [expected] : expected) {
    ok(report.includes(line), `${name}: missing ${JSON.stringify(line)}\n${report}`);
  }
  equal(result[stream === "stdout" ? "stderr" : "stdout"], "", `${name}: unexpected output stream`);
  console.log(`PASS packed Mantis: ${name} (exit ${result.exit}, ${stream}, ${result.elapsed} ms)\n${report.trimEnd()}`);
  return result;
}

function git(...args: string[]) {
  return command([
    "git", "-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false",
    "-c", "user.name=Pack fixture", "-c", "user.email=pack@example.invalid", ...args,
  ], project);
}

async function checkStandaloneInstall(archive: string) {
  await Bun.write(join(consumer, "package.json"), JSON.stringify({ name: "mantis-browser-pack-consumer", private: true }));
  const npm = await run(["npm", "install", "--no-audit", "--no-fund", archive], consumer);
  equal(npm.exit, 0, `npm install\n${npm.stdout}\n${npm.stderr}`);
  await rejects(access(browsers), { code: "ENOENT" }, "npm install downloaded a browser");
  console.log(`PASS npm install without a browser download (${npm.elapsed} ms)`);

  const packageName = "@avi2dg/mantis-browser";
  const modules = join(realpathSync(consumer), "node_modules");
  const installed = join(modules, packageName);
  const direct = await command(["npm", "ls", "--depth=0", "--parseable"], consumer);
  deepStrictEqual(direct.split("\n").slice(1), [installed], "The consumer must install only the Browser tarball");
  const tree = await command(["npm", "ls", "--all", "--parseable"], consumer);
  const packages = tree.split("\n").slice(1).map((path) => path.slice(modules.length + 1));
  deepStrictEqual(packages.sort(), [packageName, "@axe-core/playwright", "axe-core", "playwright-core"].sort());

  ok(realpathSync(bin).startsWith(installed + sep), "Browser bin resolves outside the consumer's installed package");
  for (const name of [packageName, `${packageName}/hooks`]) {
    const specifier = JSON.stringify(name);
    const resolved = await command([
      process.execPath, "--no-install", "-e", `await import(${specifier}); console.log(import.meta.resolve(${specifier}));`,
    ], consumer);
    const entry = realpathSync(Bun.fileURLToPath(new URL(resolved)));
    ok(entry.startsWith(installed + sep), `${name} resolves outside the consumer's installed package`);
  }
  console.log("PASS bin, root import, and hooks import resolve inside the installed tarball");
}

async function checkPlan() {
  await mkdir(project);
  const config = join(project, "mantis.browser.json");
  const plan = { site: "site", routes: [{ path: "/", file: "landing.html" }] };
  const shard = ["--shard=2/2"];
  await browserCase("missing plan refuses instead of skipping", [], 2, "stderr", "missing browser plan");
  await browserCase("unknown flag refuses instead of running", ["--help"], 2, "stderr", "usage:");
  await browserCase("zero shard refuses instead of skipping", ["--shard=0/2"], 2, "stderr", "usage:");
  await mkdir(join(project, "site/about"), { recursive: true });
  await Bun.write(join(project, "site/landing.html"), "<!doctype html><title>Landing</title>");
  await Bun.write(join(project, "site/about/index.html"), "<!doctype html><title>About</title>");
  await Bun.write(config, JSON.stringify(plan));
  await browserCase("root uses landing.html instead of inferring index.html", shard, 0, "stdout", "no page was checked");
  await Bun.write(config, JSON.stringify({ ...plan, routes: [{ path: "/about", file: "about/index.html" }] }));
  await browserCase("/about uses its file instead of treating the route as a file", shard, 0, "stdout", "no page was checked");
  await Bun.write(config, JSON.stringify({ ...plan, routes: [{ path: "/about/", file: "about/index.html" }] }));
  await browserCase("/about/ accepts its declared index.html", shard, 0, "stdout", "no page was checked");
  await Bun.write(config, JSON.stringify({ ...plan, routes: [{ path: "/about/", file: "about/declared.html" }] }));
  await browserCase(
    "missing declared file fails even when an inferred index.html exists",
    shard, 1, "stdout", 'routes without pages: "/about/" (file "about/declared.html")',
  );
  await Bun.write(config, JSON.stringify({ ...plan, routes: [{ path: "/", file: "landing.html/child.html" }] }));
  await browserCase(
    "file below a regular file is reported as missing instead of a site read error",
    shard, 1, "stdout", 'routes without pages: "/" (file "landing.html/child.html")',
  );
  await checkInvalidRoutes(config, plan.site, shard);
  for (const keyboard of [true, "on", null, { extra: true }, { exclude: "#target" }, { exclude: [3] }, { exclude: [" "] }]) {
    await Bun.write(config, JSON.stringify({ ...plan, keyboard }));
    const { stderr } = await browserCase(
      `malformed keyboard plan ${JSON.stringify(keyboard)} refuses instead of skipping an empty shard`,
      shard, 2, "stderr", "invalid browser plan",
    );
    equal(stderr, "mantis-browser: invalid browser plan: mantis.browser.json\n");
  }
  for (const motion of [true, "on", null, { extra: true }, { exclude: "#target" }, { exclude: [3] }, { exclude: [" "] }]) {
    await Bun.write(config, JSON.stringify({ ...plan, motion }));
    const { stderr } = await browserCase(
      `malformed motion plan ${JSON.stringify(motion)} refuses instead of skipping an empty shard`,
      shard, 2, "stderr", "invalid browser plan",
    );
    equal(stderr, "mantis-browser: invalid browser plan: mantis.browser.json\n");
  }
  await checkUnreadableFile(config, plan.site, shard);
  await Bun.write(config, JSON.stringify({ ...plan, hooks: "./hooks.ts" }));
  await Bun.write(join(project, "hooks.ts"), "export default [];\n");
  await browserCase("hook without a named checks function refuses instead of skipping", [], 2, "stderr", "expected a named checks function");
  await rm(config);
}

function fixturePage(body: string) {
  return `<!doctype html><html lang="en"><head><title>Fixture</title><link rel="stylesheet" href="/style.css"></head><body><main><h1>Fixture</h1>${body}</main></body></html>`;
}

async function checkChromium() {
  const config = join(project, "mantis.browser.json");
  const plan = {
    site: "site",
    routes: [{ path: "/clean", file: "clean.html" }, { path: "/broken/", file: "unnamed-button.html" }],
  };
  await Bun.write(join(project, "site/style.css"), "main { color: navy; }");
  await Bun.write(join(project, "site/clean.html"), fixturePage(`<button>Start</button>
    <script>document.addEventListener("keydown", (event) => {
      if (event.key === "Tab") document.body.setAttribute("data-tabbed", "");
    });</script>`));
  await Bun.write(join(project, "site/unnamed-button.html"), fixturePage('<button id="nameless"></button>'));
  await Bun.write(config, JSON.stringify(plan));

  const cleanShard = ["--shard=1/2"];
  await browserCase("missing Chromium refuses instead of downloading during check", cleanShard, 2, "stderr", "cannot start Chromium");
  await rejects(access(browsers), { code: "ENOENT" }, "check downloaded a browser");
  const install = await run([bin, "install"], project);
  equal(install.exit, 0, `${install.stdout}\n${install.stderr}`);
  await access(browsers);
  console.log(`PASS cold Chromium install (${install.elapsed} ms)`);

  await browserCase("cold first check: clean shard ignores the second route", cleanShard, 0, "stdout", 'checked routes: "/clean"');
  const violation = 'route "/broken/", rule "button-name", element ["#nameless"]';
  await browserCase("second shard reports the unnamed button instead of passing", ["--shard=2/2"], 1, "stdout", violation);

  await Bun.write(join(project, "hooks.ts"), `
import type { Checks } from "@avi2dg/mantis-browser/hooks";

export const checks: Checks = async (page) => {
  if (new URL(page.url()).pathname === "/broken/") {
    await page.locator("#nameless").evaluate((button) => button.remove());
    return [];
  }
  if (await page.locator("[data-tabbed]").count()) throw new Error("Tab reached the page before the hook");
  const color = await page.locator("main").evaluate((main) => getComputedStyle(main).color);
  if (color !== "rgb(0, 0, 128)") throw new Error("Static stylesheet did not load");
  return [{ rule: "fixture-heading", element: "h1", message: "Fixture hook finding" }];
};
`);
  await Bun.write(config, JSON.stringify({ ...plan, hooks: "./hooks.ts" }));
  await browserCase("unsharded check runs the hook after axe and before Tab without dropping either finding", [], 1, "stdout", [
    'route "/clean", rule "fixture-heading", element "h1"',
    violation,
  ]);
  await rm(config);
}

async function checkKeyboard() {
  const config = join(project, "mantis.browser.json");
  await Bun.write(join(project, "site/style.css"), keyboardStyles);

  const routes = keyboardFixtures.map(({ path }) => ({ path, file: `${path.slice(1)}.html` }));
  for (const { path, name, body, expected } of keyboardFixtures) {
    const file = `${path.slice(1)}.html`;
    await Bun.write(join(project, "site", file), fixturePage(body));
    const plan = { site: "site", routes: [{ path, file }] };
    const clean = `checked routes: ${JSON.stringify(path)}`;
    const reported = expected.exit === 0
      ? clean
      : `route ${JSON.stringify(path)}, rule ${JSON.stringify(expected.rule)}, element ${JSON.stringify(expected.element)}`;
    await Bun.write(config, JSON.stringify(plan));
    const enabled = await browserCase(name, [], expected.exit, "stdout", reported);
    equal(enabled.stdout, `mantis-browser: ${reported}\n`);
    await Bun.write(config, JSON.stringify({ ...plan, keyboard: false }));
    const disabled = await browserCase(`keyboard off runs other checks on ${path}`, [], 0, "stdout", clean);
    console.log(`Keyboard timing ${path}: enabled ${enabled.elapsed} ms, disabled ${disabled.elapsed} ms, added ${enabled.elapsed - disabled.elapsed} ms`);
  }

  const plan = { site: "site", routes };
  await Bun.write(config, JSON.stringify({ ...plan, keyboard: { exclude: ["#unreachable", "#nested-unreachable", "#no-ring", "#trap"] } }));
  await browserCase("selectors suppress matching findings across routes without excluding routes", [], 0, "stdout",
    `checked routes: ${routes.map(({ path }) => JSON.stringify(path)).join(", ")}`);

  for (const { path, name, body } of excludedTraps) {
    const file = `${path.slice(1)}.html`;
    await Bun.write(join(project, "site", file), fixturePage(`<button>Before</button>${body}<button>After</button>`));
    await Bun.write(config, JSON.stringify({
      site: "site", routes: [{ path, file }], keyboard: { exclude: ["#excluded-trap"] },
    }));
    const reported = `checked routes: ${JSON.stringify(path)}`;
    const { stdout } = await browserCase(name, [], 0, "stdout", reported);
    equal(stdout, `mantis-browser: ${reported}\n`);
  }

  await Bun.write(config, JSON.stringify({ ...plan, keyboard: { exclude: ["["] } }));
  const { stderr } = await browserCase("invalid CSS selector refuses instead of checking without exclusions", [], 2, "stderr",
    "invalid browser plan");
  equal(stderr, "mantis-browser: invalid browser plan: mantis.browser.json\n");
  await rm(config);
}

async function checkContrast() {
  const config = join(project, "mantis.browser.json");
  await Bun.write(join(project, "site/style.css"), contrastStyles);

  const routes = contrastFixtures.map(({ path }) => ({ path, file: `${path.slice(1)}.html` }));
  for (const { path, name, body, expected } of contrastFixtures) {
    const plan = { site: "site", routes: [{ path, file: `${path.slice(1)}.html` }] };
    await Bun.write(join(project, "site", `${path.slice(1)}.html`), fixturePage(body));
    const clean = `checked routes: ${JSON.stringify(path)}`;
    const reported = expected.exit === 0
      ? clean
      : `route ${JSON.stringify(path)}, rule ${JSON.stringify(expected.rule)}, element ${JSON.stringify(expected.element)}`;
    await Bun.write(config, JSON.stringify(plan));
    const wanted = "message" in expected && typeof expected.message === "string" ? [reported, expected.message] : reported;
    const enabled = await browserCase(name, [], expected.exit, "stdout", wanted);
    if (expected.exit === 0) equal(enabled.stdout, `mantis-browser: ${reported}\n`);
    else equal(enabled.stdout.trim().split("\n").length, 1);
    await Bun.write(config, JSON.stringify({ ...plan, contrast: false }));
    const disabled = await browserCase(`contrast off runs other checks on ${path}`, [], 0, "stdout", clean);
    console.log(`Contrast timing ${path}: enabled ${enabled.elapsed} ms, disabled ${disabled.elapsed} ms, added ${enabled.elapsed - disabled.elapsed} ms`);
  }

  const plan = { site: "site", routes };
  await Bun.write(config, JSON.stringify({
    ...plan, contrast: { exclude: ["#contrast-image-low", "#contrast-gradient-low", "#contrast-focus-low", "#contrast-undecided-low"] },
  }));
  await browserCase("selectors suppress matching contrast findings without excluding routes", [], 0, "stdout",
    `checked routes: ${routes.map(({ path }) => JSON.stringify(path)).join(", ")}`);

  await Bun.write(config, JSON.stringify({ site: "site", routes: [{ path: "/contrast-focus", file: "contrast-focus.html" }], keyboard: false }));
  await browserCase("contrast without the keyboard walk does not report focused text", [], 0, "stdout",
    'checked routes: "/contrast-focus"');

  const shard = ["--shard=2/2"];
  const single = { site: "site", routes: routes.slice(0, 1) };
  for (const contrast of [true, "on", null, { extra: true }, { exclude: "#target" }, { exclude: [3] }, { exclude: [" "] }]) {
    await Bun.write(config, JSON.stringify({ ...single, contrast }));
    const { stderr } = await browserCase(
      `malformed contrast plan ${JSON.stringify(contrast)} refuses instead of skipping an empty shard`,
      shard, 2, "stderr", "invalid browser plan",
    );
    equal(stderr, "mantis-browser: invalid browser plan: mantis.browser.json\n");
  }
  await Bun.write(config, JSON.stringify({ ...plan, contrast: { exclude: ["["] } }));
  const { stderr } = await browserCase("invalid contrast selector refuses instead of checking without exclusions", [], 2, "stderr",
    "invalid browser plan");
  equal(stderr, "mantis-browser: invalid browser plan: mantis.browser.json\n");
  await rm(config);
}

async function checkMotion() {
  const config = join(project, "mantis.browser.json");
  const routes = motionFixtures.map(({ path }) => ({ path, file: `${path.slice(1)}.html` }));
  for (const { path, name, body, expected } of motionFixtures) {
    const plan = { site: "site", routes: [{ path, file: `${path.slice(1)}.html` }] };
    await Bun.write(join(project, "site", `${path.slice(1)}.html`), fixturePage(body));
    const clean = `checked routes: ${JSON.stringify(path)}`;
    const reported = expected.exit === 0
      ? clean
      : `route ${JSON.stringify(path)}, rule ${JSON.stringify(expected.rule)}, element ${JSON.stringify(expected.element)}`;
    await Bun.write(config, JSON.stringify(plan));
    const enabled = await browserCase(name, [], expected.exit, "stdout", reported);
    if (expected.exit === 0) equal(enabled.stdout, `mantis-browser: ${reported}\n`);
    else {
      equal(enabled.stdout.trim().split("\n").length, 1);
      ok(enabled.stdout.includes("transform"), `${name}: finding names the animated property\n${enabled.stdout}`);
    }
    await Bun.write(config, JSON.stringify({ ...plan, motion: false }));
    const disabled = await browserCase(`motion off runs other checks on ${path}`, [], 0, "stdout", clean);
    console.log(`Motion timing ${path}: enabled ${enabled.elapsed} ms, disabled ${disabled.elapsed} ms, added ${enabled.elapsed - disabled.elapsed} ms`);
  }

  const plan = { site: "site", routes };
  await Bun.write(config, JSON.stringify({
    ...plan, motion: { exclude: ["#motion-spinner", "#motion-panel", "#motion-slide"] },
  }));
  await browserCase("selectors suppress matching motion findings without excluding routes", [], 0, "stdout",
    `checked routes: ${routes.map(({ path }) => JSON.stringify(path)).join(", ")}`);

  const shard = ["--shard=2/2"];
  const single = { site: "site", routes: routes.slice(0, 1) };
  for (const motion of [true, "on", null, { extra: true }, { exclude: "#target" }, { exclude: [3] }, { exclude: [" "] }]) {
    await Bun.write(config, JSON.stringify({ ...single, motion }));
    const { stderr } = await browserCase(
      `malformed motion plan ${JSON.stringify(motion)} refuses instead of skipping an empty shard`,
      shard, 2, "stderr", "invalid browser plan",
    );
    equal(stderr, "mantis-browser: invalid browser plan: mantis.browser.json\n");
  }
  await Bun.write(config, JSON.stringify({ ...plan, motion: { exclude: ["["] } }));
  const { stderr } = await browserCase("invalid motion selector refuses instead of checking without exclusions", [], 2, "stderr",
    "invalid browser plan");
  equal(stderr, "mantis-browser: invalid browser plan: mantis.browser.json\n");
  await rm(config);
}

async function checkInvalidRoutes(config: string, site: string, shard: readonly string[]) {
  const invalid = "mantis-browser: invalid browser plan: mantis.browser.json";
  await Bun.write(config, JSON.stringify({ site, routes: [{ path: "/" }] }));
  await browserCase("route with no file refuses instead of falling back to index.html", shard, 2, "stderr", invalid);
  await Bun.write(config, JSON.stringify({ site, routes: [{ path: "/", file: "" }] }));
  await browserCase("route with an empty file refuses instead of checking the site directory", shard, 2, "stderr", invalid);
  await Bun.write(config, JSON.stringify({ site, routes: ["/"] }));
  await browserCase("legacy route string is refused instead of inferring a file", shard, 2, "stderr", invalid);

  await mkdir(join(project, "site-other"));
  await Bun.write(join(project, "site-other/outside.html"), "<!doctype html><title>Outside</title>");
  await Bun.write(config, JSON.stringify({ site, routes: [{ path: "/", file: "../site-other/outside.html" }] }));
  await browserCase("relative path into a sibling with the same prefix is refused instead of checked", shard, 2, "stderr", invalid);
  const absoluteFile = join(project, site, "landing.html");
  await Bun.write(config, JSON.stringify({ site, routes: [{ path: "/", file: absoluteFile }] }));
  await browserCase("absolute file is refused even when it names a file inside the site", shard, 2, "stderr", invalid);
}

async function accessIsDenied(file: string): Promise<boolean> {
  try {
    await access(file);
    return false;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "EACCES") return true;
    throw error;
  }
}

async function checkUnreadableFile(config: string, site: string, shard: readonly string[]) {
  const blocked = join(project, site, "locked");
  const file = join(blocked, "page.html");
  await mkdir(blocked);
  await Bun.write(file, "<!doctype html><title>Locked</title>");
  await Bun.write(config, JSON.stringify({ site, routes: [{ path: "/locked", file: "locked/page.html" }] }));
  await chmod(blocked, 0);
  try {
    if (!await accessIsDenied(file)) {
      console.log("SKIP packed Mantis: fixture permissions do not deny file access");
      return;
    }
    await browserCase(
      "unreadable built file refuses instead of reporting a missing page",
      shard, 2, "stderr", 'cannot read the built file for route "/locked" (file "locked/page.html")',
    );
  } finally {
    await chmod(blocked, 0o755);
  }
}

async function checkDocsScope() {
  await git("-c", "init.templateDir=", "init", "--quiet", "--initial-branch=main");
  await Bun.write(join(project, "README.md"), "# Fixture\n");
  await git("add", "README.md");
  await git("commit", "--quiet", "-m", "docs: create fixture");
  const base = await git("rev-parse", "HEAD");
  await Bun.write(join(project, "README.md"), "# Fixture\n\nDocumentation change.\n");
  await git("add", "README.md");
  await git("commit", "--quiet", "-m", "docs: change fixture");
  await browserCase("docs-only change does not require a plan", [`--base=${base}`], 0, "stdout", "only repository documentation changed; no page was checked");
  const docsCases = [
    {
      path: "docs/guide.MD",
      name: "docs/ uppercase Markdown extension skips instead of requiring a plan",
      exit: 0, stream: "stdout", report: "only repository documentation changed; no page was checked",
    },
    {
      path: "Docs/guide.md",
      name: "Docs/ refuses instead of taking the docs-only skip",
      exit: 2, stream: "stderr", report: "missing browser plan",
    },
    {
      path: "DOCS/guide.md",
      name: "DOCS/ refuses instead of taking the docs-only skip",
      exit: 2, stream: "stderr", report: "missing browser plan",
    },
  ] as const;
  for (const { path, name, exit, stream, report } of docsCases) {
    const pathBase = await git("rev-parse", "HEAD");
    await mkdir(dirname(join(project, path)), { recursive: true });
    await Bun.write(join(project, path), "# Fixture\n");
    await git("add", path);
    await git("commit", "--quiet", "-m", "docs: add path fixture");
    await browserCase(name, [`--base=${pathBase}`], exit, stream, report);
    await git("rm", "--quiet", path);
    await git("commit", "--quiet", "-m", "docs: remove path fixture");
  }
}

try {
  const archive = join(scratch, "browser.tgz");
  await packBrowser(archive, stop.signal);
  await mkdir(consumer);
  await checkStandaloneInstall(archive);
  await checkPlan();
  await checkDocsScope();
  await checkChromium();
  await checkKeyboard();
  await checkContrast();
  await checkMotion();
} catch (error) {
  if (!stop.signal.aborted) throw error;
} finally {
  await rm(scratch, { recursive: true, force: true });
}
