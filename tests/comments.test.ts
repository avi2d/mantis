import { expect, test } from "bun:test";
import { checkComments } from "../src/comments/check";

function rules(text: string, path = "source.ts") {
  const result = checkComments({ path, text });
  if (result.status !== "failed") throw new Error(`Expected findings, got ${result.status}.`);
  return result.findings.map(({ rule, location }) => [rule, location?.path, location?.line]);
}

test("a string and JSX text do not hide the suppression in a template expression", () => {
  const text = [
    'const label = "// @ts-ignore";',
    'const view = <span title="/** text */">// @ts-ignore</span>;',
    'const value = `// @ts-ignore ${1 /* prettier-ignore */}`;',
    "/** Records: ADR-7 */",
  ].join("\r\n");
  expect(rules(text, "ui/view.tsx")).toEqual([
    ["suppression", "ui/view.tsx", 3],
    ["doc-block", "ui/view.tsx", 4],
    ["record-pointer", "ui/view.tsx", 4],
  ]);
});

test("no supported directive family can suppress its own finding", () => {
  for (const directive of [
    "@ts-ignore", "@ts-expect-error", "@ts-nocheck", "eslint-disable-next-line",
    "oxlint-disable", "stylelint-disable", "biome-ignore", "prettier-ignore", "jscpd:ignore-start",
  ]) {
    expect(rules("// " + directive)).toEqual([["suppression", "source.ts", 1]]);
  }
});

test("a license header cannot hide a suppression or exempt a later doc block", () => {
  const text = [
    "#!/usr/bin/env node",
    "/** SPDX-License-Identifier: MIT */",
    "/** Copyright 2026",
    " * @ts-ignore",
    " */",
    "export const x = 1;",
    "/** Copyright 2026 */",
  ].join("\n");
  expect(rules(text, "bin.mjs")).toEqual([
    ["suppression", "bin.mjs", 3],
    ["doc-block", "bin.mjs", 7],
  ]);
});

test("record references do not require a tracker prefix, but colors and steps are not records", () => {
  for (const reference of [
    "ADR-3", "ADR 3", "docs/adr/3.md", "owner/repo#12", "issue #12", "PR #12", "fixes #12",
    "closes #12", "https://github.com/owner/repo/issues/12", "https://github.com/owner/repo/pull/12",
  ]) {
    expect(rules("// " + reference)).toEqual([["record-pointer", "source.ts", 1]]);
  }
  const text = "// #000 on #fff, step #2, adr 3 of the ladder, TASK-12";
  expect(checkComments({ path: "source.ts", text }).status).toBe("passed");
});

test("an unsupported file is not a pass and an empty source is not a skip", () => {
  expect(checkComments({ path: "readme.md", text: "not code" }).status).toBe("skipped");
  for (const ext of ["ts", "tsx", "mts", "cts", "js", "jsx", "mjs", "cjs"]) {
    expect(checkComments({ path: "empty." + ext, text: "" }).status).toBe("passed");
  }
});

test("invalid source cannot pass or leak a parser diagnostic", () => {
  const result = checkComments({ path: "bad.ts", text: "const privateToken = ;" });
  expect(result.status).toBe("refused");
  expect(JSON.stringify(result)).not.toContain("privateToken");
});
