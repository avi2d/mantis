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

test("a configured tracker prefix cannot turn every uppercase word into a ticket", () => {
  const text = "// TEMP-8\n// TEAM-7";
  expect(inspectComments({ path, text }, { ...policy, trackerKeyPrefixes: ["TEAM"] })).toMatchObject({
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
