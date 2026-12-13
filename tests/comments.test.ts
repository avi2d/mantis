import { expect, test } from "bun:test";
import { inspectComments } from "../src/comments";

const path = "src/city.ts";
const policy = { rules: ["suppression", "doc-block", "record-pointer"] } as const;
const block = "/" + "** Existing */";
const directive = "/" + "/ @ts-" + "ignore";
const pointer = "// " + "ADR" + "-42";

test("changing a city leaves old comments alone but reports a new one at its actual line", () => {
  const original = { path, text: block + "\nexport const city = 'Москва';\n" };
  const text = original.text.replace("Москва", "Казань");
  expect(inspectComments({ path, text, original }, policy)).toEqual({ status: "checked", path, findings: [] });
  for (const [extra, rule] of [
    [directive, "suppression"], [block, "doc-block"], [pointer, "record-pointer"],
  ] as const) {
    expect(inspectComments({ path, text: text + extra, original }, policy)).toEqual({
      status: "checked", path, findings: [{ line: 3, rule, fix: expect.any(String) }],
    });
  }
});

test("choosing only suppressions does not enroll documentation or ticket rules", () => {
  const text = [block, pointer, directive].join("\n");
  expect(inspectComments({ path, text }, { rules: ["suppression"] })).toEqual({
    status: "checked", path, findings: [{ rule: "suppression", line: 3, fix: expect.any(String) }],
  });
});

test("numbered tickets and issue paths cannot hide among numbered steps and colours", () => {
  const text = ["// step #2 runs first", "// #000 on #fff", "// Ticket #23", "// ticket 12", "// issues/42"].join("\n");
  expect(inspectComments({ path, text }, policy)).toMatchObject({
    status: "checked", findings: [3, 4, 5].map(line => ({ line, rule: "record-pointer" })),
  });
});

test("a configured tracker prefix cannot turn every uppercase word into a ticket", () => {
  const text = "// TEMP-8\n// TEAM-7";
  expect(inspectComments({ path, text }, { ...policy, trackerKeyPrefixes: ["TEAM"] })).toMatchObject({
    status: "checked", findings: [{ line: 2, rule: "record-pointer" }],
  });
});

test("a dot in a tracker prefix does not match an unrelated letter", () => {
  const text = "// AXB-1\n// A.B-2";
  expect(inspectComments({ path, text }, { ...policy, trackerKeyPrefixes: ["A.B"] })).toMatchObject({
    status: "checked", findings: [{ line: 2, rule: "record-pointer" }],
  });
});

test("an exemption does not follow a generated file into another directory", () => {
  const original = { path: "generated/ui.d.ts", text: block };
  const options = { ...policy, generatedFiles: new Set([original.path]) };
  expect(inspectComments(original, options)).toEqual({ status: "skipped", path: original.path, reason: "generated" });
  expect(inspectComments({ ...original, path: "src/ui.d.ts", original }, options)).toMatchObject({
    status: "checked", path: "src/ui.d.ts", findings: [{ line: 1, rule: "doc-block" }],
  });
});

test("an invalid proposal cannot pass and an invalid original cannot hide a new violation", () => {
  const original = { path, text: "const n = ;" };
  expect(inspectComments(original, policy)).toEqual({ status: "unreadable", path, source: "proposed" });
  expect(inspectComments({ path, original, text: directive }, policy)).toEqual({
    status: "unreadable", path, source: "original",
  });
  expect(inspectComments({ path, original, text: "const n = 2;" }, policy)).toEqual({
    status: "checked", path, findings: [],
  });
});

test("a license tag only exempts a header, not a doc block after code", () => {
  const license = "/" + "** @license MIT */";
  const text = [license, "const n = 1;", license].join("\n");
  expect(inspectComments({ path, text }, policy)).toMatchObject({
    status: "checked", findings: [{ line: 3, rule: "doc-block" }],
  });
});

test("strings, JSX text, and a license header do not produce comment findings", () => {
  const text = ["/" + "** SPDX-License-Identifier: MIT */", "const s = " + JSON.stringify(pointer) + ";",
    "const ui = <div>" + directive + "</div>;"].join("\n");
  expect(inspectComments({ path: "ui.tsx", text }, policy)).toEqual({
    status: "checked", path: "ui.tsx", findings: [],
  });
});

test("converting line endings does not reintroduce a block or shift a new finding", () => {
  const comment = "/" + "**\n * Existing\n */";
  const original = { path, text: comment + "\nconst n = 1;" };
  for (const end of ["\r\n", "\r"]) {
    const text = [comment, "const n = 2;", pointer].join("\n").replaceAll("\n", end);
    expect(inspectComments({ path, text, original }, policy)).toEqual({
      status: "checked", path, findings: [{ line: 5, rule: "record-pointer", fix: expect.any(String) }],
    });
  }
});

test("reordering a function with its existing block does not introduce a new doc block", () => {
  const fn = block + "\nexport function old() { return 1; }\n";
  const rest = "export const a = 1;\nexport const b = 2;\nexport const c = 3;\n";
  const original = { path, text: fn + rest };
  const moved = rest + fn;
  expect(inspectComments({ path, original, text: moved }, policy)).toEqual({ status: "checked", path, findings: [] });
  for (const text of [moved.replace("Existing", "New"), rest + fn.replace("old", "copy")]) {
    expect(inspectComments({ path, original, text }, policy)).toEqual({
      status: "checked", path, findings: [{ line: 4, rule: "doc-block", fix: expect.any(String) }],
    });
  }
});

test("moving a suppression up or down cannot silence a different statement", () => {
  const lines = ["a();", "b();", "c();", "d();"];
  const at = (index: number) => lines.toSpliced(index, 0, directive).join("\n");
  for (const from of lines.keys()) {
    const original = { path, text: at(from) };
    for (const to of lines.keys()) {
      if (from === to) continue;
      expect(inspectComments({ path, text: at(to), original }, policy)).toEqual({
        status: "checked", path, findings: [{ line: to + 1, rule: "suppression", fix: expect.any(String) }],
      });
    }
  }
});

test("deleting the suppressed line cannot hide a type error on the following line", () => {
  const first = "const first: number = true;";
  const second = "const second: number = false;";
  for (const marker of [directive, "// @ts-" + "expect-error"]) {
    for (const gap of ["", "\n// reason\n"]) {
      const prefix = "function run() {\n" + marker + "\n" + gap;
      const original = { path, text: prefix + first + "\n" + second + "\n}" };
      const text = prefix + second + "\n}";
      expect(inspectComments({ path, text, original }, policy)).toEqual({
        status: "checked", path, findings: [{ line: 2, rule: "suppression", fix: expect.any(String) }],
      });
    }
  }
});

test("inserting a new target under a line directive or replacing its inline code counts as a suppression", () => {
  const disable = "// eslint-" + "disable-";
  const next = disable + "next-line\n";
  const inline = " " + disable + "line";
  for (const [before, text] of [
    [next + "a();", next + "b();\na();"],
    ["a();" + inline, "b();" + inline],
    [directive + "\na();", directive + "\nb();"],
  ] as const) {
    expect(inspectComments({ path, text, original: { path, text: before } }, policy)).toMatchObject({
      status: "checked", findings: [{ line: 1, rule: "suppression" }],
    });
  }
});

test("moving an intact suppressed declaration or editing below a file directive does not add a suppression", () => {
  const unit = directive + "\nconst first: number = true;\n";
  const rest = "a();\nb();\nc();\n";
  const file = "// @ts-" + "nocheck\n";
  for (const [before, text] of [
    [unit + rest, rest + unit],
    [unit + rest, unit.replaceAll("\n", "\r\n") + "other();\n"],
    [file + rest, file + "other();\n"],
  ] as const) {
    expect(inspectComments({ path, text, original: { path, text: before } }, policy)).toEqual({
      status: "checked", path, findings: [],
    });
  }
});

test("retargeting a suppression does not report the same ticket again", () => {
  const marker = directive + " Issue #1\n";
  const original = { path, text: marker + "a();\nb();" };
  const text = marker + "b();";
  expect(inspectComments({ path, text, original }, policy)).toMatchObject({
    status: "checked", findings: [{ line: 1, rule: "suppression" }],
  });
});

test("an unfinished code or comment comparison cannot pass as a clean edit", () => {
  for (const [oldLine, newLine] of [["a();", "b();"], ["// a", "// b"]] as const) {
    const rewrite = (line: string) => block + "\n" + (line + "\n").repeat(3000);
    const original = { path, text: rewrite(oldLine) };
    expect(inspectComments({ path, text: rewrite(newLine), original }, policy)).toEqual({
      status: "timeout", path,
    });
  }
});
