import { equal, ok } from "node:assert/strict";
import { realpathSync } from "node:fs";
import { access, chmod, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, sep } from "node:path";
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
const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", NODE_PATH: "" };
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
  const child = Bun.spawn([...args], { cwd, env, signal: stop.signal, stdout: "pipe", stderr: "pipe" });
  const [exit, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  return { exit, stdout, stderr };
}

async function command(args: readonly string[], cwd: string) {
  const { exit, stdout, stderr } = await run(args, cwd);
  equal(exit, 0, `${args[0]} ${args[1]}\n${stdout}\n${stderr}`);
  return stdout.trim();
}

async function browserCase(name: string, args: readonly string[], exit: 0 | 1 | 2, stream: "stdout" | "stderr", expected: string) {
  const result = await run([bin, ...args], project);
  equal(result.exit, exit, `${name}\n${result.stdout}\n${result.stderr}`);
  const report = result[stream];
  ok(report.startsWith("mantis-browser:"), `${name}: missing command prefix\n${report}`);
  ok(report.includes(expected), `${name}: missing ${JSON.stringify(expected)}\n${report}`);
  equal(result[stream === "stdout" ? "stderr" : "stdout"], "", `${name}: unexpected output stream`);
  console.log(`PASS packed Mantis: ${name} (exit ${result.exit}, ${stream})\n${report.trimEnd()}`);
}

async function gateCase(name: string, args: readonly string[], exit: 0 | 1) {
  const gate = await run(["bash", "--noprofile", "--norc", "-eo", "pipefail", "-c", '"$@"', "browser-gate", bin, ...args], project);
  equal(gate.exit, exit, `${name}\n${gate.stdout}\n${gate.stderr}`);
  console.log(`PASS installed Browser gate: ${name} (shell exit ${gate.exit})`);
}

function git(...args: string[]) {
  return command([
    "git", "-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false",
    "-c", "user.name=Pack fixture", "-c", "user.email=pack@example.invalid", ...args,
  ], project);
}

async function checkStandaloneInstall(archive: string) {
  await Bun.write(join(consumer, "package.json"), JSON.stringify({ name: "mantis-browser-pack-consumer", private: true }));
  await command([process.execPath, "add", "--ignore-scripts", archive], consumer);
  const packageName = "@avi2dg/mantis-browser";
  const tree = await command([process.execPath, "pm", "ls", "--all"], consumer);
  const [, ...packages] = tree.split("\n");
  equal(packages.join("\n"), `└── ${packageName}@${archive}`, "Installed dependency tree contains more than the Browser tarball");
  console.log(tree);

  const installed = join(realpathSync(consumer), "node_modules", packageName);
  ok(realpathSync(bin).startsWith(installed + sep), "Browser bin resolves outside the consumer's installed package");
  const specifier = JSON.stringify(packageName);
  const resolved = "resolved-entry.txt";
  await Bun.write(join(consumer, "import.ts"), `import ${specifier};\nawait Bun.write(${JSON.stringify(resolved)}, import.meta.resolve(${specifier}));\n`);
  await command([process.execPath, "--no-install", "import.ts"], consumer);
  const entry = realpathSync(Bun.fileURLToPath(new URL(await Bun.file(join(consumer, resolved)).text())));
  ok(entry.startsWith(installed + sep), "Browser import resolves outside the consumer's installed package");
  console.log(`Browser bin and import resolve to ${packageName} in the scratch consumer.`);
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
  await gateCase("present built file does not fail the gate", shard, 0);
  await browserCase("omitting --shard refuses instead of selecting a shard", [], 2, "stderr", "mantis-browser: this pilot does not run browser checks");
  await Bun.write(config, JSON.stringify({ ...plan, routes: [{ path: "/about", file: "about/index.html" }] }));
  await browserCase("/about uses its file instead of treating the route as a file", shard, 0, "stdout", "no page was checked");
  await Bun.write(config, JSON.stringify({ ...plan, routes: [{ path: "/about/", file: "about/index.html" }] }));
  await browserCase("/about/ accepts its declared index.html", shard, 0, "stdout", "no page was checked");
  await Bun.write(config, JSON.stringify({ ...plan, routes: [{ path: "/about/", file: "about/declared.html" }] }));
  await browserCase(
    "missing declared file fails even when an inferred index.html exists",
    shard, 1, "stdout", 'routes without pages: "/about/" (file "about/declared.html")',
  );
  await gateCase("missing built file fails the gate instead of passing the job", shard, 1);
  await Bun.write(config, JSON.stringify({ ...plan, routes: [{ path: "/", file: "landing.html/child.html" }] }));
  await browserCase(
    "file below a regular file is reported as missing instead of a site read error",
    shard, 1, "stdout", 'routes without pages: "/" (file "landing.html/child.html")',
  );
  await checkInvalidRoutes(config, plan.site, shard);
  await checkUnreadableFile(config, plan.site, shard);
  await Bun.write(config, JSON.stringify({ ...plan, hooks: "./hooks.ts" }));
  await Bun.write(join(project, "hooks.ts"), "export default [];\n");
  await browserCase("unsupported hook refuses instead of skipping", shard, 2, "stderr", "browser hook scripts are not supported: ./hooks.ts");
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
} catch (error) {
  if (!stop.signal.aborted) throw error;
} finally {
  await rm(scratch, { recursive: true, force: true });
}
