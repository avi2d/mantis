#!/usr/bin/env bun
import { ScannerError } from "../scanners/pinned";
import { GitInputError } from "../git/objects";
import { committedTrees, type Scope, type Trees } from "../git/snapshot";
import type { Run } from "../result";
import { parseInvocation, type ScopedCheck } from "./arguments";
import { renderRun } from "./report";

const help = `Usage: mantis check comments [--scope tree|change] [--base <ref>]
       mantis check adr-index [--scope tree|change] [--base <ref>]
       mantis check docs [--scope tree|change] [--base <ref>]
       mantis check copy [--scope tree|change] [--base <ref>]
       mantis check css-size [--scope tree|change] [--base <ref>]
       mantis check repetition [--scope tree|change] [--base <ref>]
       mantis check suppressions [--scope tree|change] [--base <ref>]
       mantis check advisories [--scope tree|change] [--base <ref>]
       mantis check secrets [--scope tree|change] [--base <ref>]
       mantis check config

Run at the repository root. All checks ignore local edits.
Use --base to compare HEAD with the merge base instead of checking the full tree.

adr-index   Check the records listed in the declared index.
docs        Check local Markdown links and assigned document templates.
comments    Check JavaScript and TypeScript comments.
copy        Check sentence length in selected Markdown and HTML files.
css-size    Count physical lines in selected CSS files.
repetition  Check repeated lines with jscpd 5.4 and the committed .jscpd.json.
suppressions  Check native Oxlint and Stylelint suppression counts.
advisories    Check bun.lock against the OSV advisory database.
secrets       Scan committed files or patches and commit messages with Gitleaks.
config      Validate mantis.core.json at HEAD without running the listed checks.

Exit codes: 0 passed or skipped, 1 findings, 2 could not finish.`;

async function execute(directory: string, check: ScopedCheck, scope: Scope, shared?: Trees): Promise<Run> {
  const trees = () => shared ?? committedTrees(directory, scope);
  try {
    switch (check) {
      case "adr-index": return (await import("../git/docs")).checkAdrIndex(directory, trees());
      case "docs": return (await import("../git/docs")).checkDocs(directory, trees());
      case "suppressions": return await (await import("../git/suppressions")).checkSuppressions(directory, trees());
      case "advisories": return await (await import("../git/advisories")).checkAdvisories(directory, trees());
      case "secrets": return await (await import("../git/secrets")).checkSecrets(directory, trees());
      case "comments": return (await import("../git/comments")).checkGitComments(directory, scope);
      case "repetition": return (await import("../git/repetition")).checkGitRepetition(directory, scope);
      case "copy":
      case "css-size": return (await import("../git/budget")).checkGitBudget(directory, scope, check);
    }
  } catch (error) {
    if (!(error instanceof GitInputError || error instanceof ScannerError)) throw error;
    return [{ check, status: "refused", reason: error.message }];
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
  const directory = process.cwd();
  const run = invocation.kind === "config"
    ? (await import("../git/config")).checkGitConfig(directory)
    : await execute(directory, invocation.kind, invocation.scope);
  const { stdout, stderr, exitCode } = renderRun(run);
  if (stdout) console.log(stdout);
  if (stderr) console.error(stderr);
  return exitCode;
}

process.exitCode = await main(process.argv.slice(2));
