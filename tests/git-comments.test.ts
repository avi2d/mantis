import * as babel from "@babel/parser";
import { expect, spyOn, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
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

test("neither scope treats a directory at the settings path as absent configuration", () => {
  using repo = repository();
  repo.write("source.ts", "const value = 1;");
  const base = repo.commit();
  mkdirSync(join(repo.root, config));
  repo.write(config + "/other.txt", "not a config file");
  repo.commit();
  expect(checkGitComments(repo.root)[0].status).toBe("refused");
  expect(checkGitComments(repo.root, { kind: "change", base })[0].status).toBe("refused");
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

test("change scope does not report old comments after a rename or read dirty evidence", () => {
  using repo = repository();
  const path = "new\tλ.ts";
  const old = directive + "console.log('unchanged');\n".repeat(4);
  repo.write("old.ts", old);
  repo.write("unrelated.ts", directive);
  const base = repo.commit();
  repo.git("mv", "old.ts", path);
  repo.commit();
  const scope = { kind: "change", base } as const;
  expect(checkGitComments(repo.root, scope)[0].status).toBe("skipped");
  repo.write(path, old + directive);
  repo.git("rm", "unrelated.ts");
  repo.commit();
  repo.write(path, "");
  repo.git("add", path);
  repo.write(config, "{");
  const results = checkGitComments(repo.root, scope);
  expect(results).toHaveLength(1);
  expect(results[0].findings).toHaveLength(1);
  expect(results[0].findings?.[0].location).toEqual({ path, line: 6 });
});

test("a rename out of a generated path cannot inherit the original exclusion", () => {
  using repo = repository();
  repo.write(config, JSON.stringify({ comments: { generatedFiles: ["generated.ts"] } }));
  repo.write("generated.ts", directive);
  const base = repo.commit();
  repo.git("mv", "generated.ts", "authored.ts");
  repo.commit();
  const [result] = checkGitComments(repo.root, { kind: "change", base });
  expect(result.findings?.[0].location).toEqual({ path: "authored.ts", line: 1 });
});

test("change scope refuses an unresolved or unrelated base instead of reporting a clean tree", () => {
  using repo = repository();
  repo.write("file.ts", "");
  repo.commit();
  const other = repo.git("commit-tree", "HEAD^{tree}", "-m", "Unrelated");
  for (const base of ["not-a-ref", other]) {
    expect(checkGitComments(repo.root, { kind: "change", base })[0].status).toBe("refused");
  }
});

test("a branch with an advanced base compares against the merge base, not its tip", () => {
  using repo = repository();
  repo.write("source.ts", directive);
  const common = repo.commit();
  repo.write("source.ts", "");
  const base = repo.commit();
  repo.git("checkout", "-q", "--detach", common);
  repo.write("source.ts", directive + "const x = 1;\n");
  repo.commit();
  expect(checkGitComments(repo.root, { kind: "change", base })[0].status).toBe("passed");
});
