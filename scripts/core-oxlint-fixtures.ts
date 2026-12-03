import { deepEqual, equal, match } from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { Schema } from "effect";
import type { CaseResult } from "./core-pack-fixtures";

const diagnostics = Schema.decodeUnknownSync(Schema.Struct({
  diagnostics: Schema.Array(Schema.Struct({ code: Schema.String, filename: Schema.String })),
}));

type Run = (args: readonly string[], cwd: string) => Promise<CaseResult>;

async function runVisible(run: Run, cwd: string, name: string, args: readonly string[]): Promise<CaseResult> {
  const result = await run(args, cwd);
  console.log(`${name}: exit=${result.exit}\nstdout: ${result.stdout}\nstderr: ${result.stderr}`);
  return result;
}

export async function oxlintFixture(scratch: string, archive: string, run: Run) {
  const cwd = join(scratch, "oxlint-consumer");
  await mkdir(cwd);
  await Bun.write(join(cwd, "package.json"), '{"private":true,"type":"module"}\n');
  const install = await run(["npm", "install", "--no-audit", "--no-fund", "--cache", join(scratch, "peer-npm"),
    archive, "oxlint@1.95.0"], cwd);
  equal(install.exit, 0, install.stderr);
  const pkg = await run(["npm", "pkg", "get", "dependencies"], cwd);
  equal(pkg.exit, 0, pkg.stderr);
  const deps: unknown = JSON.parse(pkg.stdout);
  deepEqual(Object.keys(Schema.decodeUnknownSync(Schema.Record(Schema.String, Schema.String))(deps)).sort(),
    ["@avi2dg/mantis", "oxlint"]);

  const source = "export function nested(a, b) { if (a) { if (b) return 1; } return 0; }\n";
  await Bun.write(join(cwd, "selected.js"), source);
  await Bun.write(join(cwd, "outside.js"), source);
  const config = async (max: number) => {
    await Bun.write(join(cwd, "oxlint.config.mjs"), `import { defineConfig } from "@avi2dg/mantis/oxlint";
export default defineConfig({
  overrides: [{ files: ["selected.js"], rules: { "readability/cognitive-complexity": ["error", { max: ${max} }] } }]
});\n`);
  };
  const lint = (name: string) => runVisible(run, cwd, name,
    [join(cwd, "node_modules/.bin/oxlint"), "--config", "oxlint.config.mjs", "--format", "json", "selected.js", "outside.js"]);

  await config(2);
  const finding = await lint("Oxlint does not miss the nested branch or flag the same branch outside the override");
  equal(finding.exit, 1, finding.stderr);
  const report: unknown = JSON.parse(finding.stdout);
  const [diagnostic, ...others] = diagnostics(report).diagnostics;
  equal(others.length, 0);
  equal(diagnostic?.filename, "selected.js");
  match(diagnostic?.code ?? "", /readability.*cognitive-complexity/);

  await config(3);
  const pass = await lint("Oxlint uses the changed native limit and accepts a score at that limit");
  equal(pass.exit, 0, pass.stderr);
  const clean: unknown = JSON.parse(pass.stdout);
  deepEqual(diagnostics(clean).diagnostics, []);
}
