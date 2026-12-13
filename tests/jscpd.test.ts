import { expect, test } from "bun:test";
import { readPolicy, readReport, ScanError } from "../src/repetition/jscpd";

test("unsupported scan options cannot disappear during JSON decoding", () => {
  for (const key of ["skip-local", "gitignore", "no-gitignore", "constructor", "__proto__"]) {
    expect(() => readPolicy(JSON.stringify({ [key]: true }))).toThrow(ScanError);
  }
});

test("paths cannot leave the repository and native output settings cannot redirect reports", () => {
  for (const path of [["../src"], ["/src"], ["a/../../b"], ["C:/code"], ["a\\b"], [""], "src"]) {
    expect(() => readPolicy(JSON.stringify({ path }))).toThrow(ScanError);
  }
  const policy = readPolicy(JSON.stringify({
    path: ["src/", "./src"], threshold: 0, output: "elsewhere", reporters: ["html"], "min-lines": 3,
  }));
  expect([...policy.roots]).toEqual(["src"]);
  expect(policy.settings).toEqual({ "min-lines": 3 });
});

test("a report cannot invent a file or reverse the ends of a repeated range", () => {
  const files = new Map([["a.ts", "id"], ["b.ts", "id"]]);
  const counts = { sources: 2 };
  const statistics = { total: counts, formats: { typescript: counts } };
  const firstFile = { name: "a.ts", start: 1, end: 6 };
  const secondFile = { ...firstFile, name: "b.ts" };
  const report = { statistics, duplicates: [{ firstFile, secondFile }] };
  expect(readReport(report, files).matches).toEqual([
    [{ path: "a.ts", start: 1, end: 6 }, { path: "b.ts", start: 1, end: 6 }],
  ]);
  for (const invalid of [{ name: "../a.ts" }, { name: "missing.ts" }, { start: 0 }, { start: 7 }, { end: 2.5 }]) {
    const duplicates = [{ firstFile, secondFile: { ...secondFile, ...invalid } }];
    expect(() => readReport({ statistics, duplicates }, files)).toThrow(ScanError);
  }
});
