import type { CheckResult, Finding } from "../result";
import { physicalLines } from "./css";
import type { Budget } from "./settings";

type Issue = Omit<Finding, "location"> & { readonly line: number };

function cssIssues(text: string, limit: number): Issue[] {
  const lines = physicalLines(text);
  return lines <= limit ? [] : [{
    rule: "line-limit",
    line: limit + 1,
    problem: `This file has ${lines} lines.`,
    fix: `Reduce it to at most ${limit}.`,
  }];
}

function inspector(check: Budget["check"], measure: (text: string) => Issue[]) {
  const measured = new Map<string, Issue[]>();
  return (path: string, text: string): CheckResult => {
    let issues = measured.get(text);
    if (!issues) {
      issues = measure(text);
      measured.set(text, issues);
    }
    const [first, ...rest] = issues.map(({ line, ...issue }) => ({ ...issue, location: { path, line } }));
    return first ? { check, status: "failed", findings: [first, ...rest] } : { check, status: "passed" };
  };
}

export async function createBudgetCheck(policy: Budget) {
  if (policy.check === "css-size") {
    const css = inspector(policy.check, text => cssIssues(text, policy.maxLines));
    return { description: "CSS", forPath: (path: string) => /\.css$/i.test(path) ? css : undefined };
  }
  const { copyIssues } = await import("./copy");
  const markdown = inspector(policy.check, text => copyIssues(text, "markdown", policy.maxSentenceWords));
  const html = inspector(policy.check, text => copyIssues(text, "html", policy.maxSentenceWords));
  return {
    description: "HTML or Markdown",
    forPath(path: string) {
      if (/\.md$/i.test(path)) return markdown;
      return /\.html?$/i.test(path) ? html : undefined;
    },
  };
}
