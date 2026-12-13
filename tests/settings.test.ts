import { expect, test } from "bun:test";
import { checkComments } from "../src/comments/check";
import { checkConfig } from "../src/config";

const source = { path: "source.ts", text: "// APP-8" };
const comments = { trackerKeyPrefixes: ["APP"] };
const cssSize = { inputs: ["styles/**/*.css"], maxLines: 50 };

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
