import { expect, test } from "bun:test";
import { matchComments } from "../src/changes";
import { parseComments } from "../src/source";

function parsed(text: string) {
  const comments = parseComments("typescript", text);
  if (!comments) throw new Error("Invalid TypeScript fixture.");
  return { text, comments };
}

function lines(before: string, after: string) {
  const proposed = parsed(after);
  const matches = matchComments(parsed(before), proposed);
  if (!matches) throw new Error("Comment comparison timed out.");
  return proposed.comments.filter(comment => !matches.has(comment)).map(comment => comment.line);
}

test("changing a number does not introduce the neighboring comment again", () => {
  expect(lines("const n = 1; // note", "const n = 2; // note")).toEqual([]);
});

test("inserting an identical comment does not move the finding to the old copy", () => {
  const code = "const n = 1;";
  const note = "// note";
  const both = [note, code, note].join("\n");
  expect(lines(code + "\n" + note, both)).toEqual([1]);
  expect(lines(note + "\n" + code, both)).toEqual([3]);
});

test("removing template delimiters exposes a comment even when its line is unchanged", () => {
  expect(lines("const s = `\n// note\n`;", "const s = 1;\n// note\n;")).toEqual([2]);
});

test("deleting text inside a block counts, shifting the whole block down does not", () => {
  const block = "/* first\nsecond */";
  expect(lines(block, "/* first */")).toEqual([1]);
  expect(lines(block, "\n" + block)).toEqual([]);
});

test("moving one commented call cannot hide a second copy", () => {
  const call = "// note\nrun();\n";
  const rest = "a();\nb();\nc();\n";
  expect(lines(call + rest, rest + call + call)).toEqual([6]);
});
