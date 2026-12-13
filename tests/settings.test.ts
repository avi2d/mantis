import { expect, test } from "bun:test";
import { checkComments } from "../src/comments/check";
import { checkConfig } from "../src/config";

const source = { path: "source.ts", text: "// APP-8" };
const comments = { trackerKeyPrefixes: ["APP"] };
const cssSize = { inputs: ["styles/**/*.css"], maxLines: 50 };

test("acknowledgements cannot repeat a package and advisory pair or expire on a nonexistent day", () => {
  const entry = { package: "@org/tool", id: "GHSA-test-0001", expiresOn: "2028-02-29", reason: "No production use." };
  const differentPackage = { ...entry, package: "other" };
  expect(checkConfig({ advisories: { acknowledgements: [entry, differentPackage] } }).status).toBe("passed");
  for (const acknowledgements of [
    [entry, { ...entry, reason: "Another use." }],
    [{ ...entry, expiresOn: "2030-02-29" }],
    [{ ...entry, reason: "   " }],
    [{ ...entry, package: "wrong/name" }],
    [{ ...entry, id: "bad id" }],
  ]) {
    expect(checkConfig({ advisories: { acknowledgements } }).status).toBe("failed");
  }
});

test("document assignments cannot repeat a path or name an unknown template", () => {
  const section = { path: "notes.md", template: "reference" };
  const adrIndex = { directory: "docs/adr", index: "docs/index.md" };
  expect(checkConfig({ adrIndex, docs: { templates: [section] } }).status).toBe("passed");
  for (const templates of [[section, { ...section, template: "adr" }], [{ ...section, template: "note" }]]) {
    expect(checkConfig({ docs: { templates } }).status).toBe("failed");
  }
  expect(checkConfig({ adrIndex: { ...adrIndex, directory: "../docs" } }).status).toBe("failed");
});

test("copy budgets cannot select an empty input or use a fractional limit", () => {
  const copy = { inputs: ["docs/**/*.md"], maxSentenceWords: 16 };
  expect(checkConfig({ copy }).status).toBe("passed");
  for (const invalid of [{ inputs: [] }, { inputs: ["!draft.md"] }, { maxSentenceWords: 0.5 }]) {
    expect(checkConfig({ copy: { ...copy, ...invalid } }).status).toBe("failed");
  }
});

test("full validation does not reject the lint policies of Harness, Dotfiles or Orc", () => {
  const profile = "standards";
  for (const config of [
    { lint: { profile } },
    {
      comments: { generatedFiles: ["herdr-app/types/gpui-kit.d.ts"] },
      lint: { profile, gates: ["suppressions", "repetition", "advisories"] },
    },
    { lint: { gates: ["comments", "css-size", "repetition", "suppressions"] }, cssSize: { inputs: ["**/*.css"], maxLines: 400 } },
  ]) {
    expect(checkConfig(config).status).toBe("passed");
  }
});

test("unknown or duplicate lint gates fail full validation without blocking a standalone comment check", () => {
  for (const lint of [
    [], { profile: "other" }, { gate: "comments" }, { gates: ["unknown"] }, { gates: ["docs", "docs"] },
  ]) {
    expect(checkConfig({ lint }).status).toBe("failed");
    expect(checkComments(source, { lint, comments }).status).toBe("failed");
  }
});

test("invalid CSS settings do not mask a comment violation or pass full validation", () => {
  expect(checkConfig({ comments, cssSize }).status).toBe("passed");
  for (const invalid of [{ ...cssSize, maxLines: 0 }, { ...cssSize, inputs: [] }, null]) {
    const config = { comments, cssSize: invalid };
    expect(checkComments(source, config).status).toBe("failed");
    expect(checkConfig(config).status).toBe("failed");
  }
  expect(checkConfig({ comments, cssSze: cssSize }).status).toBe("failed");
});

test("malformed comment settings cannot pass, even on a generated file", () => {
  for (const config of [
    null, [], "{}", { comments: [] }, { comments: null },
    { comments: { generatedFile: [source.path] } },
    { comments: { generatedFiles: ["../source.ts"] } },
    { comments: { generatedFiles: [source.path], trackerKeyPrefixes: ["*"] } },
  ]) {
    expect(checkComments(source, config).status).toBe("refused");
    expect(checkConfig(config).status).toBe("failed");
  }
});

test("a configured tracker prefix neither matches a suffix nor requires an uppercase key", () => {
  expect(checkComments(source).status).toBe("passed");
  const config = { comments: { trackerKeyPrefixes: ["PP", "team_A-2"] } };
  expect(checkComments(source, config).status).toBe("passed");
  const result = checkComments({ ...source, text: "// team_A-2-9" }, config);
  expect(result.status).toBe("failed");
  expect(result.findings?.[0].rule).toBe("record-pointer");
});

test("only the exact generated path skips parsing, not an authored namesake", () => {
  const path = "types/generated.d.ts";
  const config = { comments: { generatedFiles: [path] } };
  const text = 'interface Bounds extends import("kit").Point {}';
  expect(checkComments({ path, text }, config).status).toBe("skipped");
  expect(checkComments({ path, text }).status).toBe("refused");
  expect(checkComments({ path: "other/generated.d.ts", text }, config).status).toBe("refused");
});
