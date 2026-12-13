import { afterAll, beforeAll, expect, test } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as v from "valibot";
import { peerDependencies } from "../package.json";

const scratch = mkdtempSync(join(tmpdir(), "mantis-presets-"));
const archive = join(scratch, "core.tgz");
const timeout = 120_000;

afterAll(() => rmSync(scratch, { recursive: true, force: true }));
beforeAll(() => {
  execFileSync(process.execPath, ["pm", "pack", "--filename", archive], { cwd: join(import.meta.dir, "..") });
}, timeout);

function consumer(peer: Exclude<keyof typeof peerDependencies, "jscpd">) {
  const cwd = join(scratch, peer);
  mkdirSync(cwd);
  function write(path: string, text: string) {
    writeFileSync(join(cwd, path), text);
  }
  write("package.json", '{"private":true,"type":"module"}');
  const version = peerDependencies[peer].replace(/^~/, "");
  execFileSync("npm", ["install", "--no-audit", "--no-fund", "--ignore-scripts", "--cache", join(scratch, "npm-cache"), archive, peer + "@" + version], { cwd });
  for (const other of Object.keys(peerDependencies)) {
    if (peer !== other) expect(existsSync(join(cwd, "node_modules", other))).toBe(false);
  }
  const bin = join(cwd, "node_modules/.bin", peer === "dependency-cruiser" ? "depcruise" : peer);
  function execute(args: readonly string[], expected: 0 | 1 | 2) {
    const { error, status, stdout, stderr } = spawnSync(bin, args, { cwd, encoding: "utf8" });
    if (error) throw error;
    expect(status, stderr).toBe(expected);
    return peer === "stylelint" ? stderr : stdout;
  }
  function run(args: readonly string[], expected: 0 | 1 | 2): unknown {
    return v.parse(v.pipe(v.string(), v.parseJson()), execute(args, expected));
  }
  return { write, run, execute };
}

test("Oxlint counts recursion without applying the override to a second identical file", () => {
  const { write, run } = consumer("oxlint");
  const source = "export class Runner { run(a, b) { if (a) { if (b) return this.run(b, a); } return 0; } }";
  write("selected.js", source);
  write("outside.js", source);
  function lint(max: number, status: 0 | 1) {
    write("oxlint.config.mjs", `import { defineConfig } from "@avi2dg/mantis/oxlint";
export default defineConfig({
  overrides: [{ files: ["selected.js"], rules: { "readability/cognitive-complexity": ["error", { max: ${max} }] } }]
});`);
    return run(["--config", "oxlint.config.mjs", "--format", "json", "selected.js", "outside.js"], status);
  }
  expect(lint(3, 1)).toMatchObject({
    diagnostics: [{ filename: "selected.js", code: "readability(cognitive-complexity)" }],
  });
  expect(lint(4, 0)).toMatchObject({ diagnostics: [] });
}, timeout);

test("Stylelint rejects an invalid hex color without rejecting a three-digit color", () => {
  const { write, run } = consumer("stylelint");
  write(".stylelintrc.json", JSON.stringify({ extends: ["@avi2dg/mantis/stylelint"] }));
  const args = ["--formatter", "json", "color.css"];
  write("color.css", "p { color: #fee; }");
  expect(run(args, 0)).toMatchObject([{ warnings: [] }]);
  write("color.css", "p { color: #xyz; }");
  expect(run(args, 2)).toMatchObject([{ warnings: [{ rule: "color-no-invalid-hex", line: 1 }] }]);
}, timeout);

test("Knip distinguishes a used export from an unused one in the same file", () => {
  const { write, run } = consumer("knip");
  write("knip.config.ts", `import { defineConfig } from "@avi2dg/mantis/knip";
export default defineConfig({ presets: ["typescript"], entry: ["index.ts"], project: ["*.ts"] });`);
  write("index.ts", 'import { used } from "./library";\nconsole.log(used);');
  const args = ["--reporter", "json"];
  write("library.ts", "export const used = 1;");
  expect(run(args, 0)).toMatchObject({ issues: [] });
  write("library.ts", "export const used = 1;\nexport const unused = 2;");
  expect(run(args, 1)).toMatchObject({ issues: [{ file: "library.ts", exports: [{ name: "unused", line: 2 }] }] });
}, timeout);

test("dependency-cruiser rejects a return edge but not a one-way import", () => {
  const { write, run, execute } = consumer("dependency-cruiser");
  write("policy.mjs", `import { defineConfig } from "@avi2dg/mantis/dependency-cruiser/config";
export default defineConfig({ presets: ["typescript"] });`);
  write("a.js", 'import "./b.js";');
  write("b.js", "export const value = 1;");
  const args = ["--config", "policy.mjs", "a.js"];
  function cruise(errors: 0 | 1) {
    execute([...args, "--output-type", "err"], errors);
    return run([...args, "--output-type", "json"], 0);
  }
  expect(cruise(0)).toMatchObject({ summary: { error: 0, violations: [] } });
  write("b.js", 'import "./a.js";');
  expect(cruise(1)).toMatchObject({ summary: { error: 1, violations: [{ rule: { name: "no-circular" } }] } });
}, timeout);
