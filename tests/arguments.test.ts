import { expect, test } from "bun:test";
import { parseInvocation } from "../src/cli/arguments";

test("empty or unknown selections cannot launch a tree check", () => {
  for (const args of [[], ["check"], ["lint", "other"], ["check", "other"], ["--help", "check"]]) {
    expect(parseInvocation(args).kind).toBe("invalid");
  }
});

test("a missing or conflicting revision cannot silently change scope", () => {
  for (const flags of [
    ["--scope=change"], ["--scope", "tree", "--base", "HEAD"], ["--base="], ["--base"],
    ["--scope=other"], ["--base", "--scope"], ["--unexpected"], ["main"],
    ["--base=a", "--base", "b"], ["--scope", "tree", "--scope=tree"],
  ]) {
    expect(parseInvocation(["check", "comments", ...flags]).kind).toBe("invalid");
    expect(parseInvocation(["lint", ...flags]).kind).toBe("invalid");
  }
});

test("implicit and explicit change scope keep the exact base reference", () => {
  const base = "topic/review~2";
  for (const flags of [["--base", base], ["--base=" + base, "--scope=change"]]) {
    expect(parseInvocation(["check", "comments", ...flags])).toEqual({
      kind: "comments", scope: { kind: "change", base },
    });
  }
});
