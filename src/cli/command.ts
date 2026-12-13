#!/usr/bin/env bun
import { ScannerError } from "../scanners/pinned";
import { GitInputError } from "../git/objects";
import { committedTrees, type Scope, type Trees } from "../git/snapshot";
import type { Run } from "../result";
import { gates, type Gate } from "../gates";
import { parseInvocation } from "./arguments";
import { renderRun } from "./report";

const descriptions = {
  "adr-index": "Check the records listed in the declared index.",
  advisories: "Check bun.lock against the OSV advisory database.",
  comments: "Check JavaScript and TypeScript comments.",
  copy: "Check sentence length in selected Markdown and HTML files.",
  "css-size": "Count physical lines in selected CSS files.",
  docs: "Check local Markdown links and assigned document templates.",
  repetition: "Check repeated lines with jscpd 5.4 and the committed .jscpd.json.",
  secrets: "Scan committed files or patches and commit messages with Gitleaks.",
  suppressions: "Check native Oxlint and Stylelint suppression counts.",
} satisfies Record<Gate, string>;

const help = `Usage: mantis check comments [--scope tree|change] [--base <ref>]
       mantis check <gate> [--scope tree|change] [--base <ref>]
       mantis lint [--scope tree|change] [--base <ref>]
       mantis check config
       mantis check pr-description [body.md]

For pr-description, supply a Markdown file or a pull_request event in GITHUB_EVENT_PATH.
Run all other checks at the repository root. They ignore local edits.
Use --base to compare HEAD with the merge base instead of checking the full tree.
Use lint to run the profile and gates selected in mantis.core.json.
Use check config to validate the settings without running any gates.
For check secrets, add --private-pack to read extra rules as JSON from standard input.

${gates.map(name => name.padEnd(14) + descriptions[name]).join("\n")}

Exit codes: 0 passed or skipped, 1 findings, 2 could not finish.`;

async function execute(directory: string, check: Gate | "private-secrets", scope: Scope | Trees): Promise<Run> {
  const trees = () => "head" in scope ? scope : committedTrees(directory, scope);
  try {
    switch (check) {
      case "adr-index": return (await import("../git/docs")).checkAdrIndex(directory, trees());
      case "docs": return (await import("../git/docs")).checkDocs(directory, trees());
      case "suppressions": return await (await import("../git/suppressions")).checkSuppressions(directory, trees());
      case "advisories": return await (await import("../git/advisories")).checkAdvisories(directory, trees());
      case "private-secrets":
      case "secrets": {
        const { checkSecrets } = await import("../git/secrets");
        if (check === "secrets") return await checkSecrets(directory, trees());
        if (process.stdin.isTTY) throw new ScannerError("Pipe a private pack to standard input.");
        const input = await Bun.stdin.text().catch(() => { throw new ScannerError("Cannot read the private pack."); });
        return await checkSecrets(directory, trees(), input);
      }
      case "comments": return (await import("../git/comments")).checkGitComments(directory, scope);
      case "repetition": return (await import("../git/repetition")).checkGitRepetition(directory, scope);
      case "copy":
      case "css-size": return (await import("../git/budget")).checkGitBudget(directory, scope, check);
    }
  } catch (error) {
    if (!(error instanceof GitInputError || error instanceof ScannerError)) throw error;
    return [{ check: check === "private-secrets" ? "secrets" : check, status: "refused", reason: error.message }];
  }
}

async function lintRun(directory: string, scope: Scope): Promise<Run> {
  const check = "lint";
  try {
    const trees = committedTrees(directory, scope);
    const { policyAt } = await import("../git/policy");
    const { lint } = await import("../config");
    const policy = policyAt(directory, trees.head, { lint }).lint;
    const selected = new Set(policy?.gates);
    if (policy?.profile === "standards") {
      selected.add("comments");
      selected.add("docs");
    }
    const results = [];
    for (const name of gates) {
      if (!selected.has(name)) continue;
      for (const result of await execute(directory, name, trees)) results.push(result);
    }
    const [first, ...rest] = results;
    return first ? [first, ...rest] : [{
      check, status: "refused", reason: "No lint gates enrolled. Run mantis check <gate> or set lint.gates or lint.profile in mantis.core.json.",
    }];
  } catch (error) {
    if (!(error instanceof GitInputError)) throw error;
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
  let run: Run;
  switch (invocation.kind) {
    case "pr-description":
      run = await (await import("./pr-description")).checkPrDescription(invocation.bodyPath, process.env.GITHUB_EVENT_PATH);
      break;
    case "config":
      run = (await import("../git/config")).checkGitConfig(directory);
      break;
    case "lint":
      run = await lintRun(directory, invocation.scope);
      break;
    default:
      run = await execute(directory, invocation.kind, invocation.scope);
  }
  const { stdout, stderr, exitCode } = renderRun(run);
  if (stdout) console.log(stdout);
  if (stderr) console.error(stderr);
  return exitCode;
}

process.exitCode = await main(process.argv.slice(2));
