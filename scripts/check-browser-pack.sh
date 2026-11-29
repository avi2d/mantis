#!/bin/sh
set -eu

root=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd -P)
temp=$(CDPATH='' cd -- "${TMPDIR:-/tmp}" && pwd -P)
case "$temp/" in
  "$root/"*) echo "Browser pack check needs a TMPDIR outside the workspace." >&2; exit 1 ;;
esac

scratch=$(mktemp -d "$temp/mantis-browser.XXXXXX")
trap 'rm -rf -- "$scratch"' EXIT
trap 'exit 1' HUP INT TERM

archive="$scratch/browser.tgz"
sh "$root/scripts/pack-browser.sh" "$archive"
mkdir "$scratch/consumer"
printf '%s\n' '{"name":"mantis-browser-pack-consumer","private":true}' > "$scratch/consumer/package.json"
cat > "$scratch/consumer/import.ts" <<'TS'
import "@avi2dg/mantis-browser";
import { equal, ok } from "node:assert/strict";
import { mkdirSync, realpathSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";

const entry = realpathSync(fileURLToPath(import.meta.resolve("@avi2dg/mantis-browser")));
const installed = fileURLToPath(new URL("./node_modules/@avi2dg/mantis-browser/", import.meta.url));
if (!entry.startsWith(installed)) throw new Error("Browser resolved outside the consumer's installed package");
console.log("Imported @avi2dg/mantis-browser from its tarball in an outside-workspace consumer.");

const project = fileURLToPath(new URL("./project/", import.meta.url));
const bin = fileURLToPath(new URL("./node_modules/.bin/mantis-browser", import.meta.url));
mkdirSync(project);
const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };

function browserCase(name: string, args: readonly string[], exit: 0 | 1 | 2, stream: "stdout" | "stderr", text: string) {
  const result = Bun.spawnSync([bin, ...args], { cwd: project, env, stdout: "pipe", stderr: "pipe" });
  const stdout = result.stdout.toString();
  const stderr = result.stderr.toString();
  equal(result.exitCode, exit, `${name}\n${stdout}\n${stderr}`);
  const report = stream === "stdout" ? stdout : stderr;
  ok(report.startsWith("mantis-browser:"), `${name}: missing command prefix\n${report}`);
  ok(report.includes(text), `${name}: missing ${JSON.stringify(text)}\n${report}`);
  equal(stream === "stdout" ? stderr : stdout, "", `${name}: unexpected output stream`);
  console.log(`PASS packed Mantis: ${name} (exit ${exit}, ${stream})\n${report.trimEnd()}`);
}

const config = fileURLToPath(new URL("./project/mantis.browser.json", import.meta.url));
const plan = { site: "site", routes: ["/"] };
browserCase("missing plan refuses instead of skipping", [], 2, "stderr", "missing browser plan");
browserCase("unknown flag refuses instead of running", ["--help"], 2, "stderr", "usage:");
browserCase("zero shard refuses instead of skipping", ["--shard=0/2"], 2, "stderr", "usage:");
mkdirSync(`${project}/site`);
await Bun.write(`${project}/site/index.html`, "<!doctype html><title>Fixture</title><body>Fixture</body>");
await Bun.write(config, JSON.stringify({ ...plan, routes: ["/missing/"] }));
browserCase("empty shard does not hide a missing route", ["--shard=2/2"], 1, "stdout", "routes without pages: /missing/");
await Bun.write(config, JSON.stringify(plan));
browserCase("empty shard does not claim a checked page", ["--shard=2/2"], 0, "stdout", "no page was checked");
await Bun.write(config, JSON.stringify({ ...plan, hooks: "./hooks.ts" }));
await Bun.write(`${project}/hooks.ts`, "export default [];\n");
browserCase("unsupported hook refuses instead of skipping", ["--shard=2/2"], 2, "stderr", "browser hook scripts are not supported: ./hooks.ts");
rmSync(config);

function git(...args: string[]) {
  const result = Bun.spawnSync([
    "git", "-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false",
    "-c", "user.name=Pack fixture", "-c", "user.email=pack@example.invalid", ...args,
  ], { cwd: project, env, stdout: "pipe", stderr: "pipe" });
  equal(result.exitCode, 0, result.stderr.toString());
  return result.stdout.toString().trim();
}

git("-c", "init.templateDir=", "init", "--quiet", "--initial-branch=main");
await Bun.write(`${project}/README.md`, "# Fixture\n");
git("add", "README.md");
git("commit", "--quiet", "-m", "docs: create fixture");
const base = git("rev-parse", "HEAD");
await Bun.write(`${project}/README.md`, "# Fixture\n\nDocumentation change.\n");
git("add", "README.md");
git("commit", "--quiet", "-m", "docs: change fixture");
browserCase("docs-only change does not require a plan", [`--base=${base}`], 0, "stdout", "only repository documentation changed; no page was checked");
TS

(
  cd "$scratch/consumer"
  bun add "$archive"
  bun --no-install import.ts
)
