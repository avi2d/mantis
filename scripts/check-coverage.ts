import { execFileSync } from "node:child_process";
import { relative } from "node:path";

function files(command: string, ...args: string[]) {
  return execFileSync(command, args, { encoding: "utf8", env: { ...process.env, PWD: process.cwd() } }).trimEnd().split("\n");
}

const tracked = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" }).split("\0");
const sources = tracked.filter((path) => /\.[cm]?tsx?$/.test(path));
const linted = new Set(files("oxlint", "--debug=files"));
const program = new Set(files("tsc", "--listFilesOnly").map((path) => relative(process.cwd(), path)));

function requireCoverage(tool: string, included: ReadonlySet<string>) {
  const missing = sources.filter((path) => !included.has(path));
  if (missing.length) throw new Error(`${tool} skips tracked sources:\n${missing.join("\n")}`);
}

requireCoverage("Oxlint", linted);
requireCoverage("TypeScript", program);
console.log(`Oxlint and TypeScript cover ${sources.length} tracked sources.`);
