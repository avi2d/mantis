import { expect, test } from "bun:test";
import { readOsvReport } from "../packages/core/src/advisory-report";

const path = "/fixture/bun.lock";
const git = { name: "https://github.com/avi2d/mantis", ecosystem: "GIT", commit: "7c22254" };
const id = "GHSA-whgm-jr23-g3j9";

function report(packages: readonly unknown[]) {
  return JSON.stringify({ results: [{ source: { path, type: "lockfile" }, packages }] });
}

test("a pinned Git dependency cannot hide an npm advisory in the same lockfile", () => {
  const input = report([
    { package: git },
    { package: { name: "ansi-html", ecosystem: "npm" }, vulnerabilities: [{ id }] },
  ]);
  expect(readOsvReport(input, path)).toEqual([{ package: "ansi-html", id }]);
});

test("a Git finding cannot pass as a clean npm scan", () => {
  const input = report([{ package: git, vulnerabilities: [{ id }] }]);
  expect(() => readOsvReport(input, path)).toThrow();
});
