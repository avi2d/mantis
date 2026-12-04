import { deepEqual, equal, match, rejects } from "node:assert/strict";
import { lstat, mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { Schema } from "effect";
import type { CaseResult } from "./core-pack-fixtures";

const decodeReport = Schema.decodeUnknownSync(Schema.Array(Schema.Struct({
  source: Schema.String,
  warnings: Schema.Array(Schema.Struct({ line: Schema.Int, rule: Schema.String, severity: Schema.String })),
})));

type Run = (args: readonly string[], cwd: string) => Promise<CaseResult>;

async function installStylelint(cwd: string, archive: string, cache: string, run: Run) {
  await mkdir(cwd);
  await Bun.write(join(cwd, "package.json"), '{"private":true}\n');
  const install = await run(["npm", "install", "--no-audit", "--no-fund", "--cache", cache,
    archive, "stylelint@17.16.0"], cwd);
  equal(install.exit, 0, install.stderr);
  const graph = await run(["npm", "ls", "--depth=0", "--parseable"], cwd);
  equal(graph.exit, 0, graph.stderr);
  deepEqual(graph.stdout.trim().split("\n").sort(),
    [cwd, join(cwd, "node_modules/@avi2dg/mantis"), join(cwd, "node_modules/stylelint")],
    "installing the Stylelint preset does not pull in other Core peers");
  await rejects(lstat(join(cwd, "node_modules/oxlint")), { code: "ENOENT" },
    "installing the Stylelint preset does not install oxlint");
  await rejects(lstat(join(cwd, "node_modules/knip")), { code: "ENOENT" },
    "installing the Stylelint preset does not install knip");
}

export async function stylelintFixture(scratch: string, archive: string, run: Run): Promise<void> {
  const cwd = join(scratch, "stylelint-consumer");
  const config = join(cwd, ".stylelintrc.json");
  const extendsPreset = ["@avi2dg/mantis/stylelint"];
  await installStylelint(cwd, archive, join(scratch, "peer-npm"), run);

  const lint = async (name: string, ...files: string[]) => {
    const result = await run([join(cwd, "node_modules/.bin/stylelint"), "--formatter", "json", ...files], cwd);
    console.log(`${name}: exit=${result.exit} stdout=${JSON.stringify(result.stdout)} stderr=${JSON.stringify(result.stderr)}`);
    return result;
  };

  await Bun.write(config, JSON.stringify({ extends: extendsPreset }));
  await Bun.write(join(cwd, "clean.css"), ".card { color: #fff; }\n");
  await Bun.write(join(cwd, "hex.css"), ".card { color: #xyz; }\n");
  await Bun.write(join(cwd, "duplicate.css"), ".card { color: #fff; }\n.card { background: #000; }\n");

  const clean = await lint("Stylelint does not flag a valid hex color or a single selector", "clean.css");
  equal(clean.exit, 0, clean.stderr);
  deepEqual(decodeReport(JSON.parse(clean.stderr)), [{ source: join(cwd, "clean.css"), warnings: [] }]);

  const finding = await lint("Stylelint does not miss an invalid hex color or a repeated selector", "hex.css", "duplicate.css");
  equal(finding.exit, 2, finding.stderr);
  deepEqual(decodeReport(JSON.parse(finding.stderr)), [
    { source: join(cwd, "hex.css"), warnings: [{ line: 1, rule: "color-no-invalid-hex", severity: "error" }] },
    { source: join(cwd, "duplicate.css"), warnings: [{ line: 2, rule: "no-duplicate-selectors", severity: "error" }] },
  ]);

  await Bun.write(config, JSON.stringify({ extends: extendsPreset, rules: { "color-no-invalid-hex": null } }));
  const disabled = await lint("Stylelint uses the native null override instead of keeping the preset rule on", "hex.css");
  equal(disabled.exit, 0, disabled.stderr);
  deepEqual(decodeReport(JSON.parse(disabled.stderr)), [{ source: join(cwd, "hex.css"), warnings: [] }]);

  await rm(join(cwd, "node_modules/@avi2dg/mantis/src/stylelint.json"));
  const missing = await lint("Stylelint refuses a missing packed preset instead of resolving a workspace copy", "clean.css");
  equal(missing.exit, 78, missing.stderr);
  match(missing.stderr, /Could not find "@avi2dg\/mantis\/stylelint"/u);
}
