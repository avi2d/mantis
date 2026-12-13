import { expect, test } from "bun:test";
import { renderRun } from "../src/cli/report";
import { checkRepetition, type Scan } from "../src/repetition/check";
import type { LineRange, Match } from "../src/result";

function lines(path: string, start = 1, end = 6): LineRange {
  return { path, start, end };
}

function scan(...matches: Match[]): Scan {
  const sources = new Set(matches.flatMap(pair => pair.map(range => range.path))).size;
  return { coverage: { sources, formats: ["typescript"] }, matches };
}

const a = lines("a.ts");
const b = lines("b.ts");
const c = lines("c.ts");
const base = scan([a, b]);

test("overlapping ranges and a repeated pair do not inflate the union of lines in one file", () => {
  const result = checkRepetition(scan([a, lines("a.ts", 4, 9)], [a, b], [a, c]));
  expect(result.findings?.[0].problem).toContain("0 to 9.");
  expect(result.findings?.[0].location?.matches).toHaveLength(3);
  expect(result.findings).toHaveLength(3);
});

test("growth in an unchanged file is not cancelled by a decrease elsewhere", () => {
  const head = scan([a, c], [lines("a.ts", 8, 10), lines("c.ts", 8, 10)]);
  const result = checkRepetition(head, { base, renamedFrom: new Map() });
  expect(result.findings?.map(item => item.location?.path)).toEqual(["a.ts", "c.ts"]);
  expect(result.findings?.[0].problem).toContain("6 to 9.");
  expect(result.findings?.[1]?.problem).toContain("0 to 9.");
});

test("a rename does not turn inherited repetitions into new ones", () => {
  const head = scan([a, c]);
  const result = checkRepetition(head, { base, renamedFrom: new Map([["c.ts", "b.ts"]]) });
  expect(result.status).toBe("passed");
  expect(checkRepetition(head).status).toBe("failed");
});

test("reusing a report does not turn an empty HEAD scan into a pass", () => {
  const empty = scan();
  expect(checkRepetition(empty, { base: empty, renamedFrom: new Map() }).status).toBe("refused");
  const result = checkRepetition(base, { base, renamedFrom: new Map() });
  expect(result.status).toBe("passed");
  expect(renderRun([result]).stdout).toContain("HEAD: 2 files (typescript). Merge base: 2 files (typescript).");
});

test("the terminal does not put line 100 before 20 or drop the other side of a match", () => {
  const head = scan([lines("a.ts", 100, 106), lines("c.ts", 1, 7)], [b, lines("a.ts", 20, 25)]);
  const { stdout } = renderRun([checkRepetition(head)]);
  expect(stdout).toContain("a.ts:20: Repeated lines rose from 0 to 13.");
  expect(stdout).toContain("a.ts:20-25 matches b.ts:1-6; a.ts:100-106 matches c.ts:1-7");
  expect(stdout).toContain("b.ts:1-6 matches a.ts:20-25");
});
