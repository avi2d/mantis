import { expect, test } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

function checkChange(before: string, after: string) {
  const cwd = mkdtempSync(join(tmpdir(), "mantis-comments-"));
  function git(...args: string[]) {
    execFileSync("git", [
      "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid",
      "-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false", ...args,
    ], { cwd });
  }
  try {
    git("init", "-q");
    const file = join(cwd, "source.ts");
    for (const text of [before, after]) {
      writeFileSync(file, text);
      git("add", "source.ts");
      git("commit", "-qm", "fixture");
    }
    writeFileSync(file, "");
    return spawnSync(process.execPath, [
      join(import.meta.dir, "../packages/core/src/command.ts"), "check", "comments", "--base", "HEAD^",
    ], { cwd, encoding: "utf8" });
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

const directive = "// @ts-ignore\n";
const assignment = "const count: number = true;\n";

test("removing template delimiters cannot hide a new suppression on an unchanged line", () => {
  const result = checkChange("const note = `\n" + directive + "`;\n" + assignment, "const note = '';\n" + directive + assignment);
  expect(result.stdout).toContain("comments [suppression] source.ts:2:");
  expect(result.status).toBe(1);
});

test("deleting the original target cannot silently suppress a different type error", () => {
  const result = checkChange(directive + "const valid = 1;\n" + assignment, directive + assignment);
  expect(result.stdout).toContain("comments [suppression] source.ts:1:");
  expect(result.status).toBe(1);
});

test("moving a function with its existing comment does not introduce a second violation", () => {
  const unit = "// Issue #1\nfunction increment(n: number) { return n + 1; }\n";
  const other = "const a = 1;\nconst b = 2;\n";
  const result = checkChange(unit + other, other + unit);
  expect(result.status).toBe(0);
  expect(result.stdout).toContain("no findings");
});
