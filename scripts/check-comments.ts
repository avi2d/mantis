import { execFileSync } from "node:child_process";
import { inspectComments } from "../src/comments";
import { language } from "../src/source";

const utf8 = new TextDecoder("utf-8", { fatal: true });
function git(...args: string[]) {
  return utf8.decode(execFileSync("git", args));
}

const revision = git("rev-parse", "HEAD").trim();
const paths = git("ls-tree", "-r", "-z", "--name-only", revision).split("\0").filter(language);
if (!paths.length) throw new Error("No committed JavaScript or TypeScript files found.");

for (const path of paths) {
  const text = git("show", revision + ":" + path);
  const report = inspectComments({ path, text }, { rules: ["suppression", "doc-block", "record-pointer"] });
  if (report.status !== "checked") {
    console.error(`Cannot check ${JSON.stringify(path)}. Check the file syntax and extension.`);
    process.exitCode = 2;
    continue;
  }
  for (const { line, rule, fix } of report.findings) {
    console.error(`${JSON.stringify(path)}:${line} [${rule}] ${fix}`);
    if (process.exitCode !== 2) process.exitCode = 1;
  }
}
