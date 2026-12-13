import * as babel from "@babel/parser";
import { expect, spyOn, test } from "bun:test";
import { createCommentCheck } from "../src/comments/check";

function start(config: unknown = {}) {
  const run = createCommentCheck(config);
  if (run.status !== "ready") throw new Error(run.reason);
  return run.inspect;
}

test("32 files with three distinct sources do not trigger 32 parses or lose results", () => {
  const files = Array.from({ length: 32 }, (_, index) => ({
    path: `file-${index}.ts`,
    text: index === 0 ? "" : `export const value = ${index % 2};\n`,
  }));
  using parse = spyOn(babel, "parse");
  const results = files.map(start());
  expect(results.map(result => result.status)).toEqual(files.map(() => "passed"));
  expect(parse).toHaveBeenCalledTimes(3);
});

test("shared syntax cannot transfer a finding, an exclusion or a previous comparison to another path", () => {
  using parse = spyOn(babel, "parse");
  const check = start({ comments: { generatedFiles: ["generated.ts"] } });
  const text = "// APP-8\n// @ts-ignore";
  const original = { path: "old.ts", text: "// @ts-ignore" };
  expect(check({ path: "generated.ts", text }).status).toBe("skipped");
  expect(check({ path: "copy.ts", text: original.text, original }).status).toBe("skipped");
  expect(check({ deleted: original.path }).status).toBe("skipped");
  expect(parse).not.toHaveBeenCalled();
  expect(check(original).status).toBe("failed");
  expect(check({ path: "edit.ts", text, original }).status).toBe("passed");
  for (const path of ["a.ts", "b.mts"]) {
    expect(check({ path, text }).findings?.[0].location).toEqual({ path, line: 2 });
  }
  expect(parse).toHaveBeenCalledTimes(2);
  const next = start({ comments: { trackerKeyPrefixes: ["APP"] } });
  const result = next({ path: "edit.ts", text, original });
  expect(result.findings?.map(finding => finding.rule)).toEqual(["record-pointer"]);
  expect(parse).toHaveBeenCalledTimes(4);
});

test("a cached parse refusal neither masks valid TSX nor reports the wrong source", () => {
  using parse = spyOn(babel, "parse");
  const check = start();
  const text = "const view = <span />;";
  for (const path of ["first.ts", "second.ts"]) {
    const result = check({ path, text });
    expect(result.status).toBe("refused");
    expect(result.reason).toContain(path);
  }
  expect(check({ path: "view.tsx", text }).status).toBe("passed");
  expect(parse).toHaveBeenCalledTimes(2);
});
