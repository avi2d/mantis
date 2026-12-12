import { deepEqual, equal, match, rejects } from "node:assert/strict";
import { lstat, mkdir, rename } from "node:fs/promises";
import { join } from "node:path";
import { Schema } from "effect";
import type { CaseResult } from "./core-pack-fixtures";

const diagnostics = Schema.decodeUnknownSync(Schema.Struct({
  diagnostics: Schema.Array(Schema.Struct({ code: Schema.String, filename: Schema.String, message: Schema.String })),
}));
const readDiagnostics = (stdout: string) => diagnostics(JSON.parse(stdout)).diagnostics;

type Run = (args: readonly string[], cwd: string) => Promise<CaseResult>;

async function runVisible(run: Run, cwd: string, name: string, args: readonly string[]): Promise<CaseResult> {
  const result = await run(args, cwd);
  console.log(`${name}: exit=${result.exit}\nstdout: ${result.stdout}\nstderr: ${result.stderr}`);
  return result;
}

async function installOxlint(cwd: string, archive: string, cache: string, run: Run) {
  await mkdir(cwd);
  await Bun.write(join(cwd, "package.json"), '{"private":true,"type":"module"}\n');
  const install = await run(["npm", "install", "--no-audit", "--no-fund", "--cache", cache,
    archive, "oxlint@1.95.0"], cwd);
  equal(install.exit, 0, install.stderr);
  const pkg = await run(["npm", "pkg", "get", "dependencies"], cwd);
  equal(pkg.exit, 0, pkg.stderr);
  const deps: unknown = JSON.parse(pkg.stdout);
  deepEqual(Object.keys(Schema.decodeUnknownSync(Schema.Record(Schema.String, Schema.String))(deps)).sort(),
    ["@avi2dg/mantis", "oxlint"]);
  await rejects(lstat(join(cwd, "node_modules/stylelint")), { code: "ENOENT" },
    "installing the Oxlint preset does not install stylelint");
  await rejects(lstat(join(cwd, "node_modules/knip")), { code: "ENOENT" },
    "installing the Oxlint preset does not install knip");
}

function lintSelected(cwd: string, run: Run, name: string) {
  return runVisible(run, cwd, name,
    [join(cwd, "node_modules/.bin/oxlint"), "--config", "oxlint.config.mjs", "--format", "json", "selected.js", "outside.js"]);
}

async function checkReadability(cwd: string, run: Run) {
  const source = "export class Runner { run(a, b) { if (a) { if (b) return this.run(b, a); } return 0; } }\n";
  await Bun.write(join(cwd, "selected.js"), source);
  await Bun.write(join(cwd, "outside.js"), source);
  const config = async (max: number) => {
    await Bun.write(join(cwd, "oxlint.config.mjs"), `import { defineConfig } from "@avi2dg/mantis/oxlint";
export default defineConfig({
  overrides: [{ files: ["selected.js"], rules: { "readability/cognitive-complexity": ["error", { max: ${max} }] } }]
});\n`);
  };
  await config(3);
  const finding = await lintSelected(cwd, run, "Oxlint does not miss the nested branch, drop method recursion, or flag the same code outside the override");
  equal(finding.exit, 1, finding.stderr);
  const report = readDiagnostics(finding.stdout);
  equal(report.length, 1);
  const [diagnostic] = report;
  equal(diagnostic.filename, "selected.js");
  equal(diagnostic.code, "readability(cognitive-complexity)");
  equal(diagnostic.message, "Function `run` has a cognitive complexity of 4. Maximum allowed is 3.");

  await config(4);
  const pass = await lintSelected(cwd, run, "Oxlint uses the changed native limit and accepts a score at that limit");
  equal(pass.exit, 0, pass.stderr);
  deepEqual(readDiagnostics(pass.stdout), []);
}

async function checkPluginLoading(cwd: string, run: Run) {
  const plugin = join(cwd, "node_modules/@avi2dg/mantis/dist/oxlint-plugins/readability.js");
  await rename(plugin, `${plugin}.held`);
  const missing = await lintSelected(cwd, run, "Oxlint refuses instead of loading readability from outside the installed package");
  equal(missing.exit, 1);
  match(missing.stdout + missing.stderr, /readability\.js/u);

  await Bun.write(join(cwd, "oxlint.config.mjs"), `import { defineConfig } from "@avi2dg/mantis/oxlint";
export default defineConfig({});\n`);
  const unselected = await lintSelected(cwd, run, "Oxlint does not load the missing readability plugin without a selected rule");
  equal(unselected.exit, 0, unselected.stderr);
  deepEqual(readDiagnostics(unselected.stdout), []);
  await rename(`${plugin}.held`, plugin);
}

async function checkPolicies(cwd: string, run: Run) {
  const sources = {
    "source.ts": "export const input: any = 1;\n",
    "service.ts": 'export function fail(): never { throw new Error("failed"); }\n',
    "host.ts": 'export function fail(): never { throw new Error("failed"); }\n',
    "entry.test.ts": 'import { test } from "bun:test";\ntest("empty", () => {});\n',
  };
  for (const [file, text] of Object.entries(sources)) await Bun.write(join(cwd, file), text);
  const check = async (name: string, presets: readonly string[], expected: readonly string[]) => {
    await Bun.write(join(cwd, "oxlint.config.mjs"), `import { defineConfig } from "@avi2dg/mantis/oxlint";
export default defineConfig({
  presets: ${JSON.stringify(presets)},
  options: { typeAware: false },
  effect: { excludeFiles: ["host.ts"] },
});
`);
    const args = [join(cwd, "node_modules/.bin/oxlint"), "--config", "oxlint.config.mjs", "--format", "json", ...Object.keys(sources)];
    const result = await runVisible(run, cwd, name, args);
    equal(result.exit, 1, result.stderr);
    deepEqual(readDiagnostics(result.stdout).map(({ filename, code }) => `${filename}:${code}`).sort(), expected);
  };
  const typed = "source.ts:typescript(no-explicit-any)";
  await check("TypeScript alone does not impose Effect or Bun test rules", ["typescript"], [typed]);
  await check("combined presets do not lose typed rules or apply Effect to excluded hosts",
    ["typescript", "effect", "bun-test"], ["entry.test.ts:bun-test(require-assertion)", "service.ts:effect-channel(no-throw)", typed]);
}

export async function oxlintFixture(scratch: string, archive: string, run: Run): Promise<void> {
  const cwd = join(scratch, "oxlint-consumer");
  await installOxlint(cwd, archive, join(scratch, "peer-npm"), run);
  await checkReadability(cwd, run);
  await checkPluginLoading(cwd, run);
  await checkRuleFamilies(cwd, run);
  await checkPolicies(cwd, run);
}

const ruleCases = [
  {
    file: "component.astro",
    rule: "readability/thin-astro",
    bad: "---\nconst title = String(Astro.props.title);\n---\n<h1>{title}</h1>\n",
    good: "---\nconst { title } = Astro.props;\n---\n<h1>{title}</h1>\n",
  },
  {
    file: "throw.ts",
    rule: "effect-channel/no-throw",
    bad: 'export function run() { throw new Error("not found"); }\n',
    good: 'import { Effect } from "effect";\nexport function run() { return Effect.fail("not found"); }\n',
  },
  {
    file: "catch.ts",
    rule: "effect-channel/no-try-catch",
    bad: "export function decode(input: string) { try { return JSON.parse(input); } catch { return null; } }\n",
    good: 'import { Effect } from "effect";\nexport function decode(input: string) { return Effect.try(() => JSON.parse(input)); }\n',
  },
  {
    file: "escape.ts",
    rule: "effect-channel/no-error-channel-escape",
    bad: 'import { Effect as Fx } from "effect";\nconst { ignore: discard } = Fx;\nexport const result = discard(Fx.fail("not found"));\n',
    good: 'import { Effect as Fx } from "effect";\nexport const result = Fx.result(Fx.fail("not found"));\n',
  },
  {
    file: "tests/array.ts",
    rule: "data-shape/readonly-collection-param",
    bad: "export function count(items: string[]) { return items.length; }\n",
    good: "export function count(items: readonly string[]) { return items.length; }\n",
  },
  {
    file: "twin.ts",
    rule: "data-shape/schema-twin",
    bad: 'import { Schema } from "effect";\nexport const Item = Schema.Struct({ name: Schema.String, count: Schema.Number });\nexport type Item = { name: string; count: number };\n',
    good: 'import { Schema } from "effect";\nexport const Item = Schema.Struct({ name: Schema.String, count: Schema.Number });\nexport type Item = typeof Item.Type;\n',
  },
  {
    file: "reduce.ts",
    rule: "data-shape/no-reduce-accumulator-copy",
    bad: "export const doubled = [1, 2].reduce((items, n) => [...items, n * 2], []);\n",
    good: "export const doubled = [1, 2].map((n) => n * 2);\n",
  },
  {
    file: "typed-reduce.ts",
    rule: "data-shape/no-reduce-accumulator-copy",
    bad: 'export const names = ["a"].reduce((items: string[] = [], name) => items.concat(name), [] as string[]);\n',
    good: 'export const names = ["a"].reduce((items: string[] = [], name) => { items.push(name); return items; }, [] as string[]);\n',
  },
  {
    file: "assign.ts",
    rule: "data-shape/no-reduce-accumulator-copy",
    bad: "export const lookup = [1, 2].reduce((items, n) => Object.assign({}, items, { [n]: true }), {});\n",
    good: "export const lookup = [1, 2].reduce((items, n) => Object.assign(items, { [n]: true }), {});\n",
  },
  {
    file: "shell.ts",
    rule: "data-shape/no-shell-in-strings",
    bad: ["export const script = `", "#!/bin/sh", "set -eu", "if [ -f build.log ]; then", "  tail -n 5 build.log", "fi",
      'for file in "$@"; do', '  echo "$file"', "done", "`;\n"].join("\n"),
    good: 'export const script = "example.sh";\n',
  },
  {
    file: "math.test.ts",
    rule: "bun-test/require-assertion",
    bad: 'import { test } from "bun:test";\ntest("addition", () => { Math.abs(-1); });\n',
    good: 'import { test, expect } from "bun:test";\nconst check = () => expect(Math.abs(-1)).toBe(1);\ntest("absolute value", check);\n',
  },
] as const;

const quietCases = [
  {
    file: "short-shell.ts",
    rule: "data-shape/no-shell-in-strings",
    source: ["export const script = `", "if [ -f build.log ]; then", "  tail -n 5 build.log", "fi",
      'for file in "$@"; do', "done", "`;\n"].join("\n"),
  },
  {
    file: "query.ts",
    rule: "data-shape/no-shell-in-strings",
    source: ["export const query = `", "SELECT first_name || ' ' || last_name AS name,", "  street || ', ' || city AS address,",
      "  city || ' ' || zip AS place,", "  'Dr. ' || last_name AS title,", "  email || '' AS contact", "FROM people`;\n"].join("\n"),
  },
  {
    file: "codegen.ts",
    rule: "data-shape/no-shell-in-strings",
    source: 'export const generated = "if (a && b) return x;\\nready = ok || fallback;\\nlabel = `${name}`;\\npath = `${root}/${file}`;\\nvalue = jQuery$(selector)";\n',
  },
  {
    file: "operators.ts",
    rule: "data-shape/no-shell-in-strings",
    source: 'export const operators = ["&&", "||", "&&", "||", "&&"];\n',
  },
] as const;

async function checkRuleFamilies(cwd: string, run: Run) {
  const overrides = [...ruleCases, ...quietCases].map(({ file, rule }) => ({ files: [file], rules: { [rule]: "error" } }));
  await Bun.write(join(cwd, "oxlint.config.mjs"), `import { defineConfig } from "@avi2dg/mantis/oxlint";
export default defineConfig({ overrides: ${JSON.stringify(overrides)} });\n`);
  const args = [join(cwd, "node_modules/.bin/oxlint"), "--config", "oxlint.config.mjs", "--format", "json",
    ...[...ruleCases, ...quietCases].map(({ file }) => file)];

  for (const { file, source } of quietCases) await Bun.write(join(cwd, file), source);
  for (const { file, bad } of ruleCases) await Bun.write(join(cwd, file), bad);
  const rejected = await runVisible(run, cwd, "Oxlint reports every selected rule instead of silently skipping a rule family or tests/, and leaves SQL, generated code, and short shell alone", args);
  equal(rejected.exit, 1, rejected.stderr);
  deepEqual(
    readDiagnostics(rejected.stdout).map(({ filename, code }) => `${filename}:${code}`).sort(),
    ruleCases.map(({ file, rule }) => `${file}:${rule.replace("/", "(")})`).sort(),
  );

  for (const { file, good } of ruleCases) await Bun.write(join(cwd, file), good);
  const passed = await runVisible(run, cwd, "Oxlint accepts imports, typed errors, readonly collections, derived types, and asserted tests", args);
  equal(passed.exit, 0, passed.stderr);
  deepEqual(readDiagnostics(passed.stdout), []);
}
