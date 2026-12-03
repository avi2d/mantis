import { equal, ok } from "node:assert/strict";
import { realpathSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";

const root = realpathSync(Bun.fileURLToPath(new URL("../", import.meta.url)));
const temp = realpathSync(tmpdir());
if (temp === root || temp.startsWith(root + sep)) {
  console.error("Browser pack check needs a TMPDIR outside the workspace.");
  process.exit(1);
}

export const scratch = await mkdtemp(join(temp, "mantis-browser-"));
export const consumer = join(scratch, "consumer");
export const project = join(consumer, "project");
export const bin = join(consumer, "node_modules/.bin/mantis-browser");
export const browsers = join(scratch, "browsers");
const env = {
  ...process.env,
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  PLAYWRIGHT_BROWSERS_PATH: browsers,
};
export const stop = new AbortController();

function interrupt(code: number) {
  if (stop.signal.aborted) return;
  process.exitCode = code;
  stop.abort();
}

process.on("SIGHUP", () => interrupt(129));
process.on("SIGINT", () => interrupt(130));
process.on("SIGTERM", () => interrupt(143));

export type RunResult = { readonly exit: number; readonly stdout: string; readonly stderr: string; readonly elapsed: number };

export async function run(
  args: readonly string[], cwd: string, envOverrides: Readonly<Record<string, string | undefined>> = {},
): Promise<RunResult> {
  stop.signal.throwIfAborted();
  const started = performance.now();
  const child = Bun.spawn([...args], { cwd, env: { ...env, ...envOverrides }, signal: stop.signal, stdout: "pipe", stderr: "pipe" });
  const [exit, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  return { exit, stdout, stderr, elapsed: Math.round(performance.now() - started) };
}

export async function command(args: readonly string[], cwd: string): Promise<string> {
  const { exit, stdout, stderr } = await run(args, cwd);
  equal(exit, 0, `${args[0]} ${args[1]}\n${stdout}\n${stderr}`);
  return stdout.trim();
}

export async function browserCase(
  name: string, args: readonly string[], exit: 0 | 1 | 2, stream: "stdout" | "stderr", expected: string | readonly string[],
  envOverrides: Readonly<Record<string, string | undefined>> = {},
): Promise<RunResult> {
  const result = await run([bin, "check", ...args], project, envOverrides);
  equal(result.exit, exit, `${name}\n${result.stdout}\n${result.stderr}`);
  const report = result[stream];
  ok(report.startsWith("mantis-browser:"), `${name}: missing command prefix\n${report}`);
  for (const line of typeof expected === "string" ? [expected] : expected) {
    ok(report.includes(line), `${name}: missing ${JSON.stringify(line)}\n${report}`);
  }
  equal(result[stream === "stdout" ? "stderr" : "stdout"], "", `${name}: unexpected output stream`);
  console.log(`PASS packed Mantis: ${name} (exit ${result.exit}, ${stream}, ${result.elapsed} ms)\n${report.trimEnd()}`);
  return result;
}

export function git(...args: string[]): Promise<string> {
  return command([
    "git", "-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false",
    "-c", "user.name=Pack fixture", "-c", "user.email=pack@example.invalid", ...args,
  ], project);
}

export function fixturePage(body: string): string {
  return `<!doctype html><html lang="en"><head><title>Fixture</title><link rel="stylesheet" href="/style.css"></head><body><main><h1>Fixture</h1>${body}</main></body></html>`;
}
