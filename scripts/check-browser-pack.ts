import { equal, ok } from "node:assert/strict";
import { realpathSync } from "node:fs";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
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
const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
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
  console.log(`PASS packed Mantis: ${name} (exit ${exit}, ${stream})\n${report.trimEnd()}`);
}

function git(...args: string[]) {
  return command([
    "git", "-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false",
    "-c", "user.name=Pack fixture", "-c", "user.email=pack@example.invalid", ...args,
  ], project);
}

async function checkInstalledImport(archive: string) {
  await Bun.write(join(consumer, "package.json"), JSON.stringify({ name: "mantis-browser-pack-consumer", private: true }));
  await command([process.execPath, "add", "--ignore-scripts", archive], consumer);
  const packageName = "@avi2dg/mantis-browser";
  const specifier = JSON.stringify(packageName);
  const resolved = "resolved-entry.txt";
  await Bun.write(join(consumer, "import.ts"), `import ${specifier};\nawait Bun.write(${JSON.stringify(resolved)}, import.meta.resolve(${specifier}));\n`);
  await command([process.execPath, "--no-install", "import.ts"], consumer);
  const entry = realpathSync(Bun.fileURLToPath(new URL(await Bun.file(join(consumer, resolved)).text())));
  const installed = join(realpathSync(consumer), "node_modules", packageName);
  ok(entry.startsWith(installed + sep), "Browser resolved outside the consumer's installed package");
  console.log(`Imported ${packageName} from its tarball in an outside-workspace consumer.`);
}

async function checkPlan() {
  await mkdir(project);
  const config = join(project, "mantis.browser.json");
  const plan = { site: "site", routes: ["/"] };
  const shard = ["--shard=2/2"];
  await browserCase("missing plan refuses instead of skipping", [], 2, "stderr", "missing browser plan");
  await browserCase("unknown flag refuses instead of running", ["--help"], 2, "stderr", "usage:");
  await browserCase("zero shard refuses instead of skipping", ["--shard=0/2"], 2, "stderr", "usage:");
  await mkdir(join(project, "site"));
  await Bun.write(join(project, "site/index.html"), "<!doctype html><title>Fixture</title><body>Fixture</body>");
  await Bun.write(config, JSON.stringify({ ...plan, routes: ["/missing/"] }));
  await browserCase("empty shard does not hide a missing route", shard, 1, "stdout", "routes without pages: /missing/");
  await Bun.write(config, JSON.stringify(plan));
  await browserCase("empty shard does not claim a checked page", shard, 0, "stdout", "no page was checked");
  await Bun.write(config, JSON.stringify({ ...plan, hooks: "./hooks.ts" }));
  await Bun.write(join(project, "hooks.ts"), "export default [];\n");
  await browserCase("unsupported hook refuses instead of skipping", shard, 2, "stderr", "browser hook scripts are not supported: ./hooks.ts");
  await rm(config);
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
  for (const path of ["docs/guide.MD", "Docs/guide.md", "DOCS/guide.md"]) {
    const pathBase = await git("rev-parse", "HEAD");
    await mkdir(dirname(join(project, path)), { recursive: true });
    await Bun.write(join(project, path), "# Fixture\n");
    await git("add", path);
    await git("commit", "--quiet", "-m", "docs: add path fixture");
    if (path.startsWith("docs/")) {
      await browserCase("docs/ uppercase Markdown extension skips instead of requiring a plan", [`--base=${pathBase}`], 0, "stdout", "only repository documentation changed; no page was checked");
    } else {
      await browserCase(`${path} refuses instead of taking docs-only skip`, [`--base=${pathBase}`], 2, "stderr", "missing browser plan");
    }
    await git("rm", "--quiet", path);
    await git("commit", "--quiet", "-m", "docs: remove path fixture");
  }
}

try {
  const archive = join(scratch, "browser.tgz");
  await packBrowser(archive, stop.signal);
  await mkdir(consumer);
  await checkInstalledImport(archive);
  await checkPlan();
  await checkDocsScope();
} catch (error) {
  if (!stop.signal.aborted) throw error;
} finally {
  await rm(scratch, { recursive: true, force: true });
}
