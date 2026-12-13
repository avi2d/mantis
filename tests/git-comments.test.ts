import * as babel from "@babel/parser";
import { expect, spyOn, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkGitComments } from "../src/git/comments";

function repository() {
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

const config = "mantis.core.json";
const directive = "// @ts-ignore\n";

test("tree checks do not read staged settings or dirty sources or modify the index", () => {
  using repo = repository();
  repo.write("source.ts", "// APP-8\n");
  repo.write(config, JSON.stringify({ comments: { trackerKeyPrefixes: ["APP"] }, cssSize: false }));
  repo.commit();
  repo.write(config, "{");
  repo.git("add", config);
  repo.write("source.ts", "");
  repo.write("other.ts", directive);
  const dirty = repo.git("status", "--porcelain");
  const results = checkGitComments(repo.root);
  expect(results).toHaveLength(1);
  expect(results[0].findings?.[0].rule).toBe("record-pointer");
  expect(repo.git("status", "--porcelain")).toBe(dirty);
});

test("one unreadable blob cannot hide a finding or turn excluded binary data into a refusal", () => {
  using repo = repository();
  const path = 'unusual\t"\\\nλ.ts';
  repo.write(path, directive);
  repo.write("invalid.ts", new Uint8Array([255]));
  repo.write("generated.ts", new Uint8Array([254]));
  repo.write(config, JSON.stringify({ comments: { generatedFiles: ["generated.ts"] } }));
  symlinkSync("invalid.ts", join(repo.root, "link.ts"));
  repo.commit();
  const results = checkGitComments(repo.root);
  expect(results.map(result => result.status)).toEqual(["refused", "failed"]);
  expect(results[1]?.findings?.[0].location).toEqual({ path, line: 1 });
});

test("a tree with no sources cannot pass or hide an invalid comment policy", () => {
  using repo = repository();
  repo.write("readme.md", "");
  repo.commit();
  expect(checkGitComments(repo.root)[0].status).toBe("skipped");
  for (const value of ["{", '{"comments":{"trackerKeyPrefixes":[1]}}']) {
    repo.write(config, value);
    repo.commit();
    expect(checkGitComments(repo.root)[0].status).toBe("refused");
  }
});

test("checking duplicate blobs does not spawn Git or parse once per file", () => {
  using repo = repository();
  for (let i = 0; i < 32; i++) repo.write(`copy-${i}.ts`, directive);
  repo.commit();
  using spawn = spyOn(Bun, "spawnSync");
  using parse = spyOn(babel, "parse");
  const results = checkGitComments(repo.root);
  expect(results).toHaveLength(32);
  expect(new Set(results.map(result => result.findings?.[0].location?.path)).size).toBe(32);
  expect(spawn.mock.calls.length).toBeLessThanOrEqual(16);
  expect(parse).toHaveBeenCalledTimes(1);
});
