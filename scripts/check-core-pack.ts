import { deepEqual, equal, ok, rejects } from "node:assert/strict";
import { lstat, mkdir, mkdtemp, realpath, rename, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, sep } from "node:path";
import {
  assertCase, changesFixture, commentsFixture, configFixture, historyFixture, snapshotFixture,
  type CaseResult, type FixtureRepo,
} from "./core-pack-fixtures";
import { packCore } from "./pack-core";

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
const signal = AbortSignal.timeout(120_000);
const env = {
  ...process.env,
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  XDG_CACHE_HOME: join(scratch, "cache"),
  PLAYWRIGHT_BROWSERS_PATH: join(scratch, "browsers"),
};

async function run(args: readonly string[], cwd: string): Promise<CaseResult> {
  const child = Bun.spawn([...args], { cwd, env, signal, stdout: "pipe", stderr: "pipe" });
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

async function inspectArchive() {
  const paths = (await command(["tar", "-tzf", archive], scratch)).split("\n").sort();
  const chunks = /^package\/dist\/(?:command|config|comments)-[a-z0-9]+\.js$/;
  const fixed = ["package/package.json", "package/dist/command.js", "package/dist/config.schema.json",
    "package/dist/THIRD-PARTY-NOTICES.txt"].sort();
  deepEqual(paths.filter((path) => !chunks.test(path)), fixed, "archive exposes only the bin, schema, notices, and JS chunks");
  const lazy = paths.filter((path) => /^package\/dist\/(?:config|comments)-/.test(path));
  equal(lazy.length, 2, "the config decoder and comments each ship as a lazy chunk");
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

async function checkPublicImports(lazyChunks: readonly string[]) {
  const schema = await command([process.execPath, "-e",
    'import schema from "@avi2dg/mantis/config.schema.json"; console.log(JSON.stringify(schema))'], consumer);
  const document: unknown = JSON.parse(schema);
  ok(typeof document === "object" && document !== null && "$schema" in document && "additionalProperties" in document);
  equal(document.$schema, "https://json-schema.org/draft/2020-12/schema");
  equal(document.additionalProperties, false);
  const decoder = lazyChunks.find((path) => path.startsWith("dist/config-"));
  ok(decoder);
  console.log(`Installed config decoder chunk: ${Bun.file(join(installed, decoder)).size} bytes`);

  for (const path of lazyChunks) await rename(join(installed, path), join(installed, `${path}.held`));
  try {
    const actual = await run([bin, "--help"], consumer);
    assertCase("help does not read Git, decode config, or load the gate", actual, {
      exit: 0,
      stdout: "mantis: usage: mantis check <gate> | mantis lint | mantis --help\n"
        + "Scope options: [--scope change|tree] [--base <git-ref>]\nGates: comments\n",
      stderr: "",
    });
  } finally {
    for (const path of lazyChunks) await rename(join(installed, `${path}.held`), join(installed, path));
  }
}

async function fixtureRepo(): Promise<FixtureRepo> {
  const project = await mkdtemp(join(consumer, "project-"));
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
    async check(name, args, expected) {
      assertCase(name, await run([bin, ...args], project), expected);
    },
  };
}

try {
  await packCore(archive, signal);
  const lazyChunks = await inspectArchive();
  await install();
  await checkPublicImports(lazyChunks);
  for (const fixture of [commentsFixture, snapshotFixture, changesFixture, configFixture, historyFixture]) {
    await fixture(await fixtureRepo());
  }
} finally {
  await rm(scratch, { recursive: true, force: true });
}
