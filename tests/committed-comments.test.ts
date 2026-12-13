import { expect, test } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("a local repair cannot hide any of the three violations in the commit", () => {
  const cwd = mkdtempSync(join(tmpdir(), "mantis-commit-"));
  function git(...args: string[]) {
    execFileSync("git", [
      "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid",
      "-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false", ...args,
    ], { cwd });
  }
  function check() {
    return spawnSync(process.execPath, [join(import.meta.dir, "../scripts/check-comments.ts")], { cwd, encoding: "utf8" });
  }
  try {
    git("init", "-q");
    const file = join(cwd, "my file.ts");
    writeFileSync(file, ["/" + "** Notes */", "// " + "ADR" + "-42", "// @ts-" + "ignore"].join("\n"));
    git("add", "my file.ts");
    git("commit", "-qm", "fixture");
    writeFileSync(file, "const n = 1;");
    const result = check();
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('"my file.ts":1 [doc-block]');
    expect(result.stderr).toContain('"my file.ts":2 [record-pointer]');
    expect(result.stderr).toContain('"my file.ts":3 [suppression]');
    git("commit", "-qam", "repair");
    expect(check().status).toBe(0);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
