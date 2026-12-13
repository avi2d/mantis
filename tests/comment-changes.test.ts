import { expect, expectTypeOf, test } from "bun:test";
import { checkComments } from "../src/comments/check";

test("an edit cannot also claim the file was deleted", () => {
  type Evidence = Parameters<typeof checkComments>[0];
  expectTypeOf<{ deleted: string; path: string; text: string }>().not.toExtend<Evidence>();
});

const path = "src/file.ts";
const directive = "// @ts-ignore";
const block = "/**\n * details\n */";

function edit(before: string, text: string) {
  return checkComments({ path, text, original: { path, text: before } });
}

test("deleting a line inside a block counts, deleting a line before it does not", () => {
  const before = "const x = 1;\n" + block;
  expect(edit(before, "const x = 1;\n/**\n */").findings?.[0].location).toEqual({ path, line: 2 });
  expect(edit(before, block).status).toBe("passed");
});

test("changing adjacent code does not reintroduce an unchanged inline comment", () => {
  expect(edit("const x = 1; " + directive, "const x = 2; " + directive).status).toBe("passed");
});

test("unwrapping a template cannot turn unchanged string text into a new suppression unnoticed", () => {
  const before = "const text = `\n" + directive + "\n`;\n";
  const result = edit(before, "const text = 1;\n" + directive + "\n;\n");
  expect(result.findings?.[0].location).toEqual({ path, line: 2 });
  expect(result.findings?.[0].rule).toBe("suppression");
});

test("a license block below inserted code no longer qualifies as a header", () => {
  const license = "/** Copyright 2026 */";
  const result = edit(license, "const x = 2;\n" + license);
  expect(result.findings?.[0].rule).toBe("doc-block");
  expect(result.findings?.[0].location).toEqual({ path, line: 2 });
});

test("a duplicate suppression reports the inserted copy on either side of unchanged code", () => {
  const code = "const x = 1;";
  const both = [directive, code, directive].join("\n");
  for (const [before, line] of [[code + "\n" + directive, 1], [directive + "\n" + code, 3]] as const) {
    const result = edit(before, both);
    expect(result.findings).toHaveLength(1);
    expect(result.findings?.[0].location).toEqual({ path, line });
  }
});

test("a rename keeps old violations out but reports a modified comment at its destination", () => {
  const original = { path: "old.ts", text: directive + "\n" + block };
  expect(checkComments({ path, text: original.text, original }).status).toBe("skipped");
  const text = original.text.replace("details", "new details");
  const result = checkComments({ path, text, original });
  expect(result.findings).toHaveLength(1);
  expect(result.findings?.[0].location).toEqual({ path, line: 2 });
});

test("renaming into or out of a generated path changes which source needs checking", () => {
  const generated = { path: "types/generated.ts", text: directive };
  const authored = { path, text: directive };
  const config = { comments: { generatedFiles: [generated.path] } };
  expect(checkComments({ ...generated, original: authored }, config).status).toBe("skipped");
  expect(checkComments({ ...authored, original: generated }, config).status).toBe("failed");
  expect(checkComments({ ...authored, original: { path: "file.txt", text: directive } }).status).toBe("failed");
});

test("a repair cannot pass an unverified claim that a suppression was already a comment", () => {
  const result = edit("let x = ;\n" + directive, "let x = 1;\n" + directive);
  expect(result.status).toBe("refused");
});

test("a deletion is not an edit to empty text and a clean repair needs no parse of the broken original", () => {
  expect(checkComments({ deleted: path }).status).toBe("skipped");
  expect(edit(directive, "").status).toBe("passed");
  expect(edit("const x = ;", "const x = 1;").status).toBe("passed");
  expect(edit("const x = 1;", "const x = ;").status).toBe("refused");
});
