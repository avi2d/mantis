#!/usr/bin/env bun
import { parseInvocation } from "./arguments";
import { renderRun } from "./report";

const help = `Usage: mantis check comments [--scope tree|change] [--base <ref>]

Run at the repository root. Without a base, check committed files at HEAD.
With --base, compare HEAD with the unique merge base. Local edits are ignored.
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
  const { checkGitComments } = await import("../git/comments");
  const { stdout, stderr, exitCode } = renderRun(checkGitComments(process.cwd(), invocation.scope));
  if (stdout) console.log(stdout);
  if (stderr) console.error(stderr);
  return exitCode;
}

process.exitCode = await main(process.argv.slice(2));
