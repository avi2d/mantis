import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export function repository() {
  const root = mkdtempSync(join(tmpdir(), "mantis-comments-"));
  function git(...args: string[]) {
    return execFileSync("git", [
      "-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false",
      "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", ...args,
    ], { cwd: root, encoding: "utf8" }).trim();
  }
  function write(path: string, text: string | Uint8Array) {
    writeFileSync(join(root, path), text);
  }
  function commit() {
    git("add", "-A");
    git("commit", "-qm", "Fixture");
    return git("rev-parse", "HEAD");
  }
  git("init", "-q");
  return { root, git, write, commit, [Symbol.dispose]: () => rmSync(root, { recursive: true, force: true }) };
}
