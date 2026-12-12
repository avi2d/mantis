import { deepEqual, equal, ok, rejects } from "node:assert/strict";
import { lstat, mkdir, rename } from "node:fs/promises";
import { join } from "node:path";
import { Schema } from "effect";
import type { CaseResult } from "./core-pack-fixtures";

const exportedSymbol = Schema.Struct({ name: Schema.String, line: Schema.Int });
const report = Schema.decodeUnknownSync(Schema.Struct({
  issues: Schema.Array(Schema.Struct({
    file: Schema.String,
    exports: Schema.Array(exportedSymbol),
    types: Schema.Array(exportedSymbol),
  })),
}));

type Run = (args: readonly string[], cwd: string) => Promise<CaseResult>;

async function writeConfig(cwd: string, entry: readonly string[]) {
  await Bun.write(join(cwd, "knip.config.ts"), `import { unusedSymbols } from "@avi2dg/mantis/knip";

export default {
  ...unusedSymbols,
  entry: ${JSON.stringify(entry)},
  project: ["*.ts"],
};\n`);
}

async function checkPolicy(cwd: string, lint: (name: string) => Promise<CaseResult>) {
  await Bun.write(join(cwd, "tests/unit/entry.test.ts"), "export const testEntry = 1;\n");
  await Bun.write(join(cwd, "dependency-cruiser.config.ts"), "export default {};\n");
  await Bun.write(join(cwd, "knip.config.ts"), `import { defineConfig } from "@avi2dg/mantis/knip";
export default defineConfig({ presets: ["typescript", "bun-test"], entry: ["index.ts"] });
`);
  const policy = await lint("Knip does not lose orphan files, project entries or test and config roots when composing presets");
  equal(policy.exit, 1, policy.stderr);
  deepEqual(report(JSON.parse(policy.stdout)).issues.toSorted((a, b) => a.file.localeCompare(b.file)), [
    { file: "library.ts", exports: [{ name: "unused", line: 2 }], types: [{ name: "Unused", line: 4 }] },
    { file: "orphan.ts", exports: [], types: [] },
  ]);
}

export async function knipFixture(scratch: string, archive: string, run: Run): Promise<void> {
  const cwd = join(scratch, "knip-consumer");
  await mkdir(cwd);
  await Bun.write(join(cwd, "package.json"), '{"private":true,"type":"module"}\n');
  const install = await run(["npm", "install", "--no-audit", "--no-fund", "--cache", join(scratch, "peer-npm"),
    archive, "knip@6.48.0"], cwd);
  equal(install.exit, 0, install.stderr);
  const manifest = await run(["npm", "pkg", "get", "dependencies"], cwd);
  equal(manifest.exit, 0, manifest.stderr);
  const dependencies = Schema.decodeUnknownSync(Schema.Record(Schema.String, Schema.String))(JSON.parse(manifest.stdout));
  deepEqual(Object.keys(dependencies).sort(), ["@avi2dg/mantis", "knip"], "no other tool is a direct dependency");
  for (const peer of ["oxlint", "stylelint"]) {
    await rejects(lstat(join(cwd, "node_modules", peer)), { code: "ENOENT" }, `installing the Knip preset does not install ${peer}`);
  }

  await Promise.all([Bun.write(join(cwd, "index.ts"), `import { used, type Used } from "./library";
const value: Used = used;
console.log(value);
`), Bun.write(join(cwd, "library.ts"), `export const used = 1;
export const unused = 2;
export type Used = number;
export type Unused = string;
`), Bun.write(join(cwd, "orphan.ts"), "export const orphan = 3;\n")]);

  async function lint(name: string) {
    const result = await run([join(cwd, "node_modules/.bin/knip"), "--reporter", "json"], cwd);
    console.log(`${name}: exit=${result.exit}\nstdout: ${result.stdout}\nstderr: ${result.stderr}`);
    return result;
  }

  await writeConfig(cwd, ["index.ts"]);
  const finding = await lint("Knip does not miss an unused symbol or report a used symbol or orphan file");
  equal(finding.exit, 1, finding.stderr);
  deepEqual(report(JSON.parse(finding.stdout)).issues, [{
    file: "library.ts",
    exports: [{ name: "unused", line: 2 }],
    types: [{ name: "Unused", line: 4 }],
  }]);

  await writeConfig(cwd, ["index.ts", "library.ts"]);
  const pass = await lint("Knip does not flag unused symbols after only the native config makes their file an entry");
  equal(pass.exit, 0, pass.stderr);
  deepEqual(report(JSON.parse(pass.stdout)).issues, []);

  await checkPolicy(cwd, lint);

  const preset = join(cwd, "node_modules/@avi2dg/mantis/dist/knip.js");
  await rename(preset, `${preset}.held`);
  try {
    const missing = await lint("Knip refuses instead of loading the preset from outside the installed package");
    equal(missing.exit, 2);
    ok(missing.stderr.includes(preset), missing.stderr);
  } finally {
    await rename(`${preset}.held`, preset);
  }
}
