import { expect, test } from "bun:test";
import { renderRun } from "../src/cli/report";
import type { CheckResult, Run } from "../src/result";

const passed = { check: "comments", status: "passed" } satisfies CheckResult;
const skipped = { check: "docs", status: "skipped", reason: "No Markdown files." } satisfies CheckResult;
const refused = { check: "css-size", status: "refused", reason: "Declare the CSS inputs." } satisfies CheckResult;
const failed = {
  check: "docs",
  status: "failed",
  findings: [{
    rule: "broken-link",
    problem: "Missing target.",
    fix: "Restore the guide.",
    location: { path: "guide.md", line: 1 },
  }],
} satisfies CheckResult;

test("exit 0 does not present a skipped check as a pass", () => {
  const { exitCode, stdout, stderr } = renderRun([passed, skipped]);
  expect(exitCode).toBe(0);
  expect(stdout).toContain("comments: passed");
  expect(stdout).toContain("docs: skipped");
  expect(stdout).toContain(skipped.reason);
  expect(stderr).toBe("");
});

test("repeated passes for one check do not bury a skip or count it as a pass", () => {
  const { stdout } = renderRun([passed, skipped, passed]);
  expect(stdout.split("\n")).toEqual(["comments: passed (2 files)", "docs: skipped: No Markdown files."]);
});

test("one clean file cannot announce that a check with a finding or refusal passed", () => {
  const clean = { check: "docs", status: "passed" } satisfies CheckResult;
  for (const other of [failed, { ...refused, check: "docs" }]) {
    const { stdout } = renderRun([clean, other]);
    expect(stdout).not.toContain("docs: passed");
    expect(stdout).toContain("docs: 1 file passed");
  }
});

test("a later pass does not clear a finding or drop its corrective action", () => {
  const { exitCode, stdout, stderr } = renderRun([failed, passed]);
  expect(exitCode).toBe(1);
  expect(stdout).toContain("docs");
  expect(stdout).toContain("broken-link");
  expect(stdout).toContain("guide.md:1");
  expect(stdout).toContain("Missing target.");
  expect(stdout).toContain("Restore the guide.");
  expect(stderr).toBe("");
});

test("a refusal takes precedence without hiding earlier or later results", () => {
  const orders = [
    [refused, failed, passed],
    [passed, failed, refused],
  ] satisfies Run[];
  for (const run of orders) {
    const { exitCode, stdout, stderr } = renderRun(run);
    expect(exitCode).toBe(2);
    expect(stdout).toContain("comments: passed");
    expect(stdout).toContain("guide.md:1");
    expect(stderr).toContain("css-size");
    expect(stderr).toContain(refused.reason);
    expect(stdout).not.toContain(refused.reason);
    expect(stderr).not.toContain("guide.md");
  }
});

test("a check with two findings does not discard the one without a file", () => {
  const { exitCode, stdout } = renderRun([{
    check: "links",
    status: "failed",
    findings: [
      failed.findings[0],
      { rule: "missing-route", problem: "Missing route.", fix: "Add the route." },
    ],
  }]);
  expect(exitCode).toBe(1);
  expect(stdout).toContain("guide.md:1");
  expect(stdout).toContain("missing-route");
  expect(stdout).toContain("Add the route.");
  expect(stdout).not.toContain("undefined");
});

test("invisible format characters cannot hide differences between filenames on either stream", () => {
  const path = "résumé\u00ad\u200b\u2060\u202e\u{e0001}.ts";
  const visible = "résumé\\u{ad}\\u{200b}\\u{2060}\\u{202e}\\u{e0001}.ts";
  const { stdout, stderr } = renderRun([
    { ...failed, findings: [{ ...failed.findings[0], location: { path } }] },
    { ...refused, reason: path },
  ]);
  expect(stdout).toContain(visible);
  expect(stderr).toContain(visible);
});

test("a filename or refusal reason cannot insert a second terminal record", () => {
  const { stdout, stderr } = renderRun([
    {
      ...failed,
      findings: [{ ...failed.findings[0], location: { path: "file\nother.md" } }],
    },
    { ...refused, reason: "Bad input\rRetry\u001b[0m\u2028Later" },
  ]);
  expect(stdout).not.toContain("\n");
  expect(stdout).toContain("file");
  expect(stdout).toContain("other.md");
  expect(stderr).not.toContain("\r");
  expect(stderr).not.toContain("\u001b");
  expect(stderr).not.toContain("\u2028");
  expect(stderr).toContain("Later");
});
