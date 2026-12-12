import { deepEqual, equal, ok, rejects } from "node:assert/strict";
import { chmod, lstat, mkdir, mkdtemp, realpath, rename, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, dirname, isAbsolute, join, relative, sep } from "node:path";
import {
  assertCase, batchFixture, changesFixture, commentsFixture, configFixture, generatedFixture, historyFixture, recordPointersFixture, snapshotFixture,
  type CaseResult, type FixtureRepo,
} from "./core-pack-fixtures";
import { advisoryFixture } from "./core-advisory-fixtures";
import { adrIndexFixture } from "./core-adr-fixtures";
import { copyFixture, cssSizeFixture } from "./core-budget-fixtures";
import { dependencyCruiserFixture } from "./core-dependency-cruiser-fixtures";
import { docsFixture, templatesFixture } from "./core-docs-fixtures";
import { knipFixture } from "./core-knip-fixtures";
import { oxlintFixture } from "./core-oxlint-fixtures";
import { prDescriptionFixture } from "./core-pr-description-fixtures";
import { repetitionFixture } from "./core-repetition-fixtures";
import { secretsFixture } from "./core-secrets-fixtures";
import { sourceFixture } from "./core-source-fixtures";
import { standardsFixture } from "./core-standards-fixtures";
import { stylelintFixture } from "./core-stylelint-fixtures";
import { suppressionsFixture } from "./core-suppressions-fixtures";
import { packWorkspacePackage } from "./pack-workspace";

const workspace = await realpath(join(import.meta.dir, ".."));
const scratchRoot = await realpath(tmpdir());
const where = relative(workspace, scratchRoot);
if (where !== ".." && !where.startsWith(`..${sep}`) && !isAbsolute(where)) {
  throw new Error("Core pack check needs a TMPDIR outside the workspace.");
}
const scratch = await mkdtemp(join(scratchRoot, "mantis-core-"));
const consumer = join(scratch, "consumer");
const installed = join(consumer, "node_modules/@avi2dg/mantis");
const bin = join(consumer, "node_modules/.bin/mantis");
const archive = join(scratch, "mantis.tgz");
const signal = AbortSignal.timeout(300_000);
const env = {
  ...process.env,
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  XDG_CACHE_HOME: join(scratch, "cache"),
  PLAYWRIGHT_BROWSERS_PATH: join(scratch, "browsers"),
};

async function run(args: readonly string[], cwd: string, extraEnv: Readonly<Record<string, string>> = {}): Promise<CaseResult> {
  const child = Bun.spawn([...args], { cwd, env: { ...env, ...extraEnv }, signal, stdout: "pipe", stderr: "pipe" });
  const [exit, stdout, stderr] = await Promise.all([
    child.exited, new Response(child.stdout).text(), new Response(child.stderr).text(),
  ]);
  return { exit, stdout, stderr };
}

async function command(args: readonly string[], cwd: string): Promise<string> {
  const { exit, stdout, stderr } = await run(args, cwd);
  equal(exit, 0, `${args[0]} ${args[1]}\n${stdout}\n${stderr}`);
  return stdout.trim();
}

const templateNames = ["adr", "changelog", "explanation", "how-to", "readme", "reference", "tutorial", "vision"];

async function inspectArchive() {
  const paths = (await command(["tar", "-tzf", archive], scratch)).split("\n").sort();
  const chunks = /^package\/dist\/(?:command|config|source|advisories|comments|docs|adr-index|copy|css-size|pr-description|repetition|secrets|suppressions)-[a-z0-9]+\.js$/;
  const fixed = ["package/package.json", "package/LICENSE", "package/dist/command.js", "package/dist/config.schema.json", "package/dist/dependency-cruiser.json",
    "package/dist/THIRD-PARTY-NOTICES.txt", "package/dist/oxlint.js", "package/dist/oxlint.d.ts",
    "package/dist/dependency-policy.js", "package/dist/dependency-policy.d.ts",
    "package/dist/knip.js", "package/dist/knip.d.ts",
    ...["bun-test", "data-shape", "effect-channel", "readability"].map((name) => `package/dist/oxlint-plugins/${name}.js`),
    "package/src/stylelint.json",
    ...templateNames.map((name) => `package/dist/templates/${name}.md`)].sort();
  deepEqual(paths.filter((path) => !chunks.test(path)), fixed, "archive exposes only the bin, schema, presets, templates, notices, and JS chunks");
  const lazy = paths.filter((path) => /^package\/dist\/(?:config|source|advisories|comments|docs|adr-index|copy|css-size|pr-description|repetition|secrets|suppressions)-/.test(path));
  equal(lazy.length, 12, "the config decoder, each gate, source, and the PR description check ship as lazy chunks");
  console.log(`Core archive: ${Bun.file(archive).size} bytes\n${paths.join("\n")}`);
  return lazy.map((path) => path.slice("package/".length));
}

async function install() {
  await mkdir(consumer);
  await Bun.write(join(consumer, "package.json"), '{"private":true}\n');
  await command(["npm", "install", "--offline", "--no-audit", "--no-fund", "--cache", join(scratch, "npm"), archive], consumer);
  const dependencies: unknown = JSON.parse(await command(["npm", "pkg", "get", "dependencies"], consumer));
  ok(typeof dependencies === "object" && dependencies !== null);
  deepEqual(Object.keys(dependencies), ["@avi2dg/mantis"], "Core is the only direct dependency");
  const graph = (await command(["npm", "ls", "--all", "--parseable"], consumer)).split("\n").sort();
  deepEqual(graph, [consumer, installed], "no package besides Core resolves in the default installation");
  const lifecycle: unknown = JSON.parse(await command(["npm", "pkg", "get", "scripts", "--prefix", installed], consumer));
  ok(typeof lifecycle === "object" && lifecycle !== null);
  deepEqual(Object.keys(lifecycle), ["prepack"], "the archive declares no install lifecycle scripts");
  await rejects(lstat(join(scratch, "browsers")), { code: "ENOENT" }, "npm must not bootstrap Chromium");
  await rejects(lstat(join(scratch, "cache")), { code: "ENOENT" }, "npm must not bootstrap a scanner");
  console.log(`Installed npm graph:\n${graph.map((path) => relative(consumer, path) || ".").join("\n")}`);
}

async function staticChunks(entry: string): Promise<ReadonlyMap<string, number>> {
  const transpiler = new Bun.Transpiler({ loader: "js" });
  const chunks = new Map<string, number>();
  const pending = new Set([entry]);
  for (const path of pending) {
    const file = Bun.file(join(installed, path));
    const source = (await file.text()).replace(/^#![^\n]*\n/, "");
    chunks.set(path, file.size);
    for (const { kind, path: specifier } of transpiler.scanImports(source)) {
      if (kind === "import-statement" && specifier.startsWith("./")) pending.add(join(dirname(path), specifier));
    }
  }
  return chunks;
}

async function checkPublicImports(lazyChunks: readonly string[]) {
  const schema = await command([process.execPath, "-e",
    'import schema from "@avi2dg/mantis/config.schema.json"; console.log(JSON.stringify(schema))'], consumer);
  const document: unknown = JSON.parse(schema);
  ok(typeof document === "object" && document !== null && "$schema" in document && "additionalProperties" in document);
  equal(document.$schema, "https://json-schema.org/draft/2020-12/schema");
  equal(document.additionalProperties, false);
  const templates = await command([process.execPath, "-e",
    `for (const name of process.argv.slice(1)) {
      const url = import.meta.resolve("@avi2dg/mantis/templates/" + name + ".md");
      const text = await Bun.file(new URL(url)).text();
      if (!text.startsWith("# ")) throw new Error("Missing template title: " + name);
      console.log(name);
    }`, ...templateNames], consumer);
  deepEqual(templates.split("\n"), templateNames, "all generic templates resolve through the installed package exports");
  const rawHtml = await command([process.execPath, "-e",
    `import { fromMarkdown } from "mdast-util-from-markdown";
    const found = {};
    const visit = (node, name) => {
      if (node.type === "html") found[name].push(node.value);
      for (const child of node.children ?? []) visit(child, name);
    };
    for (const [name, path] of process.argv.slice(1).map((arg) => arg.split("=", 2))) {
      found[name] = [];
      visit(fromMarkdown(await Bun.file(path).text()), name);
    }
    console.log(JSON.stringify(found));`,
    ...templateNames.map((name) => `${name}=${join(installed, "dist/templates", `${name}.md`)}`)], join(workspace, "packages/core"));
  deepEqual(JSON.parse(rawHtml), Object.fromEntries(templateNames.map((name) => [name, []])),
    "no packed template prompt parses as raw HTML that a Markdown renderer hides");
  const decoder = lazyChunks.find((path) => path.startsWith("dist/config-"));
  ok(decoder);
  const helpChunks = await staticChunks("dist/command.js");
  const decoderChunks = await staticChunks(decoder);
  const decoderBytes = [...decoderChunks].reduce((bytes, [path, size]) => bytes + (helpChunks.has(path) ? 0 : size), 0);
  console.log(`Installed config decoder beyond the help path: ${decoderBytes} bytes`);

  for (const path of lazyChunks) await rename(join(installed, path), join(installed, `${path}.held`));
  try {
    const actual = await run([bin, "--help"], consumer);
    assertCase("help does not read Git, decode config, or load the gate", actual, {
      exit: 0,
      stdout: "mantis: usage: mantis check <gate> | mantis check pr-description [body.md] | mantis source <package> <repository> <tag-template> [manifest] | mantis lint | mantis --help\n"
        + "Scope options: [--scope change|tree] [--base <git-ref>]\nGates: adr-index, advisories, comments, copy, css-size, docs, repetition, secrets, suppressions\n",
      stderr: "",
    });
  } finally {
    for (const path of lazyChunks) await rename(join(installed, `${path}.held`), join(installed, path));
  }
}

type FixtureEnv = Readonly<Record<string, string>>;

async function fixtureRepo(envFor: FixtureEnv | ((root: string) => FixtureEnv) = {}): Promise<FixtureRepo> {
  const project = await mkdtemp(join(consumer, "project-"));
  const extraEnv = typeof envFor === "function" ? envFor(project) : envFor;
  const git = (...args: string[]) => command([
    "git", "-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false",
    "-c", "user.name=Pack fixture", "-c", "user.email=pack@example.invalid", ...args,
  ], project);
  await git("init", "-q");
  const write: FixtureRepo["write"] = async (path, source) => { await Bun.write(join(project, path), source); };
  return {
    write,
    git,
    async commit(files) {
      for (const [path, source] of Object.entries(files)) await write(path, source);
      await git("add", "--", ...Object.keys(files));
      await git("commit", "-qm", "Add fixture");
    },
    async check(name, args, expected, maxGitProcesses) {
      const trace = join(scratch, "git-processes.jsonl");
      await rm(trace, { force: true });
      const runEnv = maxGitProcesses === undefined ? extraEnv : { ...extraEnv, GIT_TRACE2_EVENT: trace };
      assertCase(name, await run([bin, ...args], project, runEnv), expected);
      if (maxGitProcesses !== undefined) {
        const events = (await Bun.file(trace).text()).trim().split("\n");
        const starts = events.filter((line) => {
          const event: unknown = JSON.parse(line);
          return typeof event === "object" && event !== null && "event" in event && event.event === "start";
        }).length;
        console.log(`${name}: Git processes=${starts}, limit=${maxGitProcesses}`);
        ok(starts <= maxGitProcesses, `${name}: ${starts} Git processes exceeds ${maxGitProcesses}`);
      }
    },
  };
}

async function checkTruncatedGitOutput() {
  const realGit = Bun.which("git");
  ok(realGit, "Git is required for the installed-bin boundary fixture");
  const directory = join(scratch, "git-wrapper");
  await mkdir(directory);
  const wrapper = join(directory, "git");
  await Bun.write(wrapper, `#!${process.execPath}
const args = process.argv.slice(2);
const result = Bun.spawnSync([${JSON.stringify(realGit)}, ...args], { stdout: "pipe", stderr: "pipe" });
process.stderr.write(result.stderr);
process.stdout.write(args.includes("--batch") ? result.stdout.subarray(0, result.stdout.length - 1) : result.stdout);
process.exitCode = result.exitCode;
`);
  await chmod(wrapper, 0o755);
  const repo = await fixtureRepo({ PATH: `${directory}${delimiter}${process.env.PATH ?? ""}` });
  await repo.commit({ "source.ts": "export const value = 1;\n" });
  await repo.check("refuses a truncated Git batch instead of passing a partial scan", ["check", "comments"], {
    exit: 2, stdout: "", stderr: "mantis: comments (tree): Could not read a committed file.\n",
  });
  await repo.commit({ "mantis.core.json": '{"lint":{"gates":["comments"]}}' });
  await repo.check("refuses a truncated config batch before running lint", ["lint"], {
    exit: 2, stdout: "", stderr: "mantis: Could not read a committed file.\n",
  });
}

try {
  await packWorkspacePackage("core", archive, signal);
  const lazyChunks = await inspectArchive();
  await install();
  await checkPublicImports(lazyChunks);
  await sourceFixture(scratch, bin, run);
  await prDescriptionFixture(consumer, (args, extraEnv) => run([bin, ...args], consumer, extraEnv));
  await rm(join(installed, "dist/dependency-cruiser.json"));
  await rm(join(installed, "dist/dependency-policy.js"));
  await rm(join(installed, "dist/knip.js"));
  await rm(join(installed, "dist/oxlint.js"));
  await rm(join(installed, "dist/oxlint-plugins"), { recursive: true });
  await rm(join(installed, "src/stylelint.json"));
  for (const fixture of [generatedFixture, standardsFixture, templatesFixture, suppressionsFixture, cssSizeFixture, copyFixture, adrIndexFixture, docsFixture, recordPointersFixture, batchFixture, commentsFixture, snapshotFixture, changesFixture, configFixture, historyFixture]) {
    await fixture(await fixtureRepo());
  }
  await checkTruncatedGitOutput();
  await secretsFixture(scratch, fixtureRepo);
  await advisoryFixture(scratch, fixtureRepo);
  await oxlintFixture(scratch, archive, run);
  await stylelintFixture(scratch, archive, run);
  await knipFixture(scratch, archive, run);
  await dependencyCruiserFixture(scratch, archive, run);
  await repetitionFixture(scratch, archive, run);
} finally {
  await rm(scratch, { recursive: true, force: true });
}
