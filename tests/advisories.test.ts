import { expect, test } from "bun:test";
import { advisoryFindings, readOsvReport } from "../src/advisories/report";

const id = "GHSA-whgm-jr23-g3j9";
const name = "ansi-html";
const lockfile = "/fixture/bun.lock";
const report = JSON.stringify({ results: [{
  source: { path: lockfile, type: "lockfile" },
  packages: ["0.0.6", "0.0.7"].map(version => ({
    package: { name, version, ecosystem: "npm" }, vulnerabilities: [{ id }],
  })),
}] });
const ack = { package: name, id, expiresOn: "2030-01-15", reason: "The affected operation is not used." };
const observed = readOsvReport(report, lockfile);

test("two affected versions cannot duplicate an advisory or expire it a day early", () => {
  const tree = { kind: "tree" } as const;
  const policy = { before: [], after: [ack] };
  expect(advisoryFindings(observed, tree, policy, "2030-01-15")).toEqual([]);
  expect(advisoryFindings(observed, tree, policy, "2030-01-16").map(finding => finding.rule))
    .toEqual(["expired-acknowledgement"]);
});

test("removing an acknowledgement cannot hide an inherited advisory", () => {
  const change = { kind: "change", previous: observed } as const;
  const findings = advisoryFindings(observed, change, { before: [ack], after: [] }, "2030-01-14");
  expect(findings.map(finding => finding.rule)).toEqual(["advisory"]);
});

test("an empty report or another lockfile cannot prove the selected lockfile clean", () => {
  expect(() => readOsvReport('{"results":[]}', lockfile)).toThrow();
  expect(() => readOsvReport(report, "/other/bun.lock")).toThrow();
});
