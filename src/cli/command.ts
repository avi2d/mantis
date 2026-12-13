#!/usr/bin/env bun
import { parseInvocation } from "./arguments";
import { renderRun } from "./report";

const help = `Usage: mantis check comments [--scope tree|change] [--base <ref>]
       mantis check config

Run at the repository root. Both commands ignore local edits.
comments  Check files at HEAD or changes since the merge base with --base.
config    Validate mantis.core.json at HEAD without running the listed checks.
Exit codes: 0 passed or skipped, 1 findings, 2 could not finish.`;

async function main(args: readonly string[]) {
  const invocation = parseInvocation(args);
  if (invocation.kind === "help") {
    console.log(help);
    return 0;
  }
  if (invocation.kind === "invalid") {
    console.error("mantis: " + invocation.reason);
    return 2;
  }
  const directory = process.cwd();
  const run = invocation.kind === "config"
    ? (await import("../git/config")).checkGitConfig(directory)
    : (await import("../git/comments")).checkGitComments(directory, invocation.scope);
  const { stdout, stderr, exitCode } = renderRun(run);
  if (stdout) console.log(stdout);
  if (stderr) console.error(stderr);
  return exitCode;
}

process.exitCode = await main(process.argv.slice(2));
