import { deepEqual, equal, match, rejects } from "node:assert/strict";
import { lstat, mkdir, rename } from "node:fs/promises";
import { join } from "node:path";
import type { CaseResult } from "./core-pack-fixtures";

type Run = (args: readonly string[], cwd: string, env?: Readonly<Record<string, string>>) => Promise<CaseResult>;

async function checkPolicy(cwd: string, config: string, cruise: (name: string, expectedExit: 0 | 1 | 2) => Promise<string>) {
  await Bun.write(join(cwd, config), `import { defineConfig } from "@avi2dg/mantis/dependency-cruiser/config";
export default defineConfig({ presets: ["typescript"], builtInModules: ["runtime"] });
`);
  await Bun.write(join(cwd, "src/a.js"), 'import "runtime";\nimport "./b.js";\n');
  await cruise("the TypeScript preset does not reject declared runtime modules", 0);
  await Bun.write(join(cwd, "src/b.js"), 'import "./missing.js";\n');
  match(await cruise("the TypeScript preset does not accept a missing import", 1), /error not-to-unresolvable:/u);
  await Bun.write(join(cwd, "src/b.js"), 'import "./a.js";\n');
  match(await cruise("the TypeScript preset does not drop the cycle rule", 1), /error no-circular:/u);
  await Bun.write(join(cwd, "src/a.js"), 'export const a = 1;\n');
  await Bun.write(join(cwd, "src/b.js"), 'export const b = 2;\n');
  match(await cruise("the TypeScript preset does not miss orphan modules", 2), /error no-orphans:/u);
}

export async function dependencyCruiserFixture(scratch: string, archive: string, run: Run): Promise<void> {
  const cwd = join(scratch, "dependency-cruiser-consumer");
  const modules = join(cwd, "node_modules");
  const core = join(modules, "@avi2dg/mantis");
  const tool = join(modules, "dependency-cruiser");
  const cache = join(scratch, "dependency-cruiser-npm");
  const config = ".dependency-cruiser.mjs";
  await mkdir(join(cwd, "src"), { recursive: true });
  await Bun.write(join(cwd, "package.json"), '{"private":true}\n');

  async function command(args: readonly string[]): Promise<string> {
    const { exit, stdout, stderr } = await run(args, cwd);
    equal(exit, 0, `${args[0]} ${args[1]}\n${stdout}\n${stderr}`);
    return stdout.trim();
  }

  await command(["npm", "install", "--ignore-scripts", "--no-audit", "--no-fund", "--cache", cache, archive, "dependency-cruiser@18.9.0"]);
  const installed = await command(["npm", "ls", "--depth=0", "--parseable", "--cache", cache]);
  deepEqual(installed.split("\n").sort(), [cwd, core, tool].sort(), "the consumer has only Core and dependency-cruiser as direct dependencies");
  await rejects(lstat(join(modules, "knip")), { code: "ENOENT" },
    "installing the dependency-cruiser preset does not install knip");
  await rejects(lstat(join(modules, "oxlint")), { code: "ENOENT" },
    "installing the dependency-cruiser preset does not install oxlint");
  await rejects(lstat(join(modules, "stylelint")), { code: "ENOENT" },
    "installing the dependency-cruiser preset does not install stylelint");

  async function writeConfig(exportedConfig: string) {
    await Bun.write(join(cwd, config),
      `import preset from "@avi2dg/mantis/dependency-cruiser" with { type: "json" };\nexport default ${exportedConfig};\n`);
  }

  async function cruise(name: string, expectedExit: 0 | 1 | 2): Promise<string> {
    const result = await run([join(modules, ".bin/depcruise"), "--config", config, "--output-type", "err", "src"],
      cwd, { NODE_PATH: "", NO_COLOR: "1" });
    console.log(`${name}: exit=${result.exit}\nstdout: ${result.stdout}\nstderr: ${result.stderr}`);
    equal(result.exit, expectedExit, name);
    return result.stdout + result.stderr;
  }

  async function checkGraph() {
    await writeConfig("preset");
    await Bun.write(join(cwd, "src/a.js"), 'import "./b.js";\n');
    await Bun.write(join(cwd, "src/b.js"), "export const value = 1;\n");
    const acyclic = await cruise("dependency-cruiser does not mistake a one-way import for a cycle", 0);
    match(acyclic, /no dependency violations found \(2 modules, 1 dependencies cruised\)/u);

    await Bun.write(join(cwd, "src/b.js"), 'import "./a.js";\n');
    const cyclic = await cruise("dependency-cruiser does not miss the return edge of a cycle", 1);
    match(cyclic, /error no-circular: src\/a\.js →\s+src\/b\.js →\s+src\/a\.js/u);
    match(cyclic, /1 dependency violations \(1 errors, 0 warnings\)/u);

    await writeConfig('{ ...preset, options: { ...preset.options, exclude: { path: "^src/b[.]js$" } } }');
    const excluded = await cruise("dependency-cruiser does not keep cruising the module excluded by native options", 0);
    match(excluded, /no dependency violations found \(1 modules, 0 dependencies cruised\)/u);
  }

  async function checkInstalledPackageCycle() {
    const cyclicPackage = join(modules, "cycle-fixture");
    await mkdir(cyclicPackage, { recursive: true });
    await Bun.write(join(cyclicPackage, "package.json"), '{"name":"cycle-fixture","version":"1.0.0","main":"index.js"}\n');
    await Bun.write(join(cyclicPackage, "index.js"), 'require("./other.js");\nmodule.exports = 1;\n');
    await Bun.write(join(cyclicPackage, "other.js"), 'require("./index.js");\n');
    await writeConfig("preset");
    await Bun.write(join(cwd, "src/a.js"), 'import "cycle-fixture";\n');
    await Bun.write(join(cwd, "src/b.js"), "export const value = 1;\n");
    const external = await cruise("dependency-cruiser does not report a cycle inside an installed package", 0);
    match(external, /no dependency violations found \(3 modules, 1 dependencies cruised\)/u);
  }

  async function checkMissingPreset() {
    await writeConfig("preset");
    const preset = join(core, "dist/dependency-cruiser.json");
    await rename(preset, `${preset}.held`);
    const missing = await cruise("dependency-cruiser does not fall back to an unpacked preset", 1);
    match(missing, /Cannot find module .*node_modules\/@avi2dg\/mantis\/dist\/dependency-cruiser\.json/u);
    await rename(tool, `${tool}.held`);
  }

  async function checkCoreWithoutTool() {
    await command(["git", "init", "-q"]);
    await command(["git", "add", "--", "src", config]);
    await command(["git", "-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false",
      "-c", "user.name=Pack fixture", "-c", "user.email=pack@example.invalid", "commit", "-qm", "Add fixture"]);
    const comments = await command([join(modules, ".bin/mantis"), "check", "comments"]);
    console.log(`Core comments does not load the missing native tool or preset: ${comments}`);
    equal(comments, "mantis: comments (tree): checked 3 files; no findings");
  }

  await checkGraph();
  await checkInstalledPackageCycle();
  await checkPolicy(cwd, config, cruise);
  await checkMissingPreset();
  await checkCoreWithoutTool();
}
