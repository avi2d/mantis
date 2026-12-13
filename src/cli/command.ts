#!/usr/bin/env bun
import { parseInvocation } from "./arguments";
import { renderRun } from "./report";

const help = `Usage: mantis check comments [--scope tree|change] [--base <ref>]
       mantis check copy [--scope tree|change] [--base <ref>]
       mantis check css-size [--scope tree|change] [--base <ref>]
       mantis check repetition [--scope tree|change] [--base <ref>]
       mantis check config

Run at the repository root. All checks ignore local edits.
Use --base to compare HEAD with the merge base instead of checking the full tree.

comments    Check JavaScript and TypeScript comments.
copy        Check sentence length in selected Markdown and HTML files.
css-size    Count physical lines in selected CSS files.
repetition  Check repeated lines with jscpd 5.4 and the committed .jscpd.json.
config      Validate mantis.core.json at HEAD without running the listed checks.

Exit codes: 0 passed or skipped, 1 findings, 2 could not finish.`;

async function execute(directory: string, invocation: Exclude<ReturnType<typeof parseInvocation>, { kind: "help" | "invalid" }>) {
  switch (invocation.kind) {
    case "config": return (await import("../git/config")).checkGitConfig(directory);
    case "comments": return (await import("../git/comments")).checkGitComments(directory, invocation.scope);
    case "repetition": return (await import("../git/repetition")).checkGitRepetition(directory, invocation.scope);
    case "copy":
    case "css-size": return (await import("../git/budget")).checkGitBudget(directory, invocation.scope, invocation.kind);
  }
}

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
  const run = await execute(process.cwd(), invocation);
  const { stdout, stderr, exitCode } = renderRun(run);
  if (stdout) console.log(stdout);
  if (stderr) console.error(stderr);
  return exitCode;
}

process.exitCode = await main(process.argv.slice(2));
