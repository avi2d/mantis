import { equal, rejects } from "node:assert/strict";
import { chmod, lstat, mkdir, readFile, realpath, rename, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { CaseResult } from "./core-pack-fixtures";

export async function sourceFixture(
  scratch: string,
  bin: string,
  run: (args: readonly string[], cwd: string, env: Record<string, string>) => Promise<CaseResult>,
): Promise<void> {
  const root = join(scratch, "reader");
  const remote = join(scratch, "remote");
  const link = join(root, "repos/lib");
  const manifest = join(root, "node_modules/lib/package.json");
  const env = { XDG_CACHE_HOME: join(scratch, "sources") };
  const git = async (cwd: string, ...args: string[]) => {
    const result = await run(["git", "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", ...args], cwd, env);
    equal(result.exit, 0, result.stderr);
    return result.stdout.trim();
  };
  const source = async (name: string, expected: number) => {
    const result = await run([bin, "source", "lib", pathToFileURL(remote).href, "lib@{version}", "pkg/package.json"], root, env);
    equal(result.exit, expected, name + ": " + result.stderr);
    console.log(name);
  };
  const version = '{"version":"1.0.0"}';
  async function setup() {
    await mkdir(join(root, "node_modules/lib"), { recursive: true });
    await mkdir(join(remote, "pkg"), { recursive: true });
    await git(root, "init", "-q");
    await git(remote, "init", "-q");
    await writeFile(manifest, version);
    await writeFile(join(remote, "pkg/package.json"), version);
    await writeFile(join(remote, ".gitignore"), "ignored\n");
    await symlink(manifest, join(remote, "outside"));
    await git(remote, "add", ".");
    await git(remote, "commit", "-qm", "Library");
    await git(remote, "tag", "-a", "lib@1.0.0", "-m", "Release");
    return git(remote, "rev-parse", "HEAD");
  }
  const offline = join(scratch, "offline");
  const clear = async (path: string) => {
    const result = await run(["chmod", "-R", "u+w", path], root, env);
    equal(result.exit, 0, result.stderr);
    await rm(path, { recursive: true });
  };
  async function verifyCache(head: string) {
    await Promise.all([source("first reader links the tagged commit", 0), source("concurrent reader sees no partial clone", 0)]);
    const tree = await realpath(link);
    equal(await git(tree, "rev-parse", "HEAD"), head);
    equal(await readFile(join(link, "pkg/package.json"), "utf8"), version);
    equal((await lstat(manifest)).mode & 0o200, 0o200, "freeze skips symlink targets");
    await rename(remote, offline);
    await chmod(tree, 0o775);
    await source("group write access fails instead of being repaired", 2);
    await rejects(lstat(link), { code: "ENOENT" });
    await chmod(tree, 0o755);
    await source("offline reuse restores read-only permissions", 0);
    equal((await lstat(tree)).mode & 0o222, 0);
    equal(await realpath(link), tree);
    await rm(link);
    await mkdir(link);
    await source("a reader directory is never overwritten", 2);
    equal((await lstat(link)).isDirectory(), true);
    await rm(link, { recursive: true });
    await source("a warm checkout restores a missing link", 0);
    await chmod(tree, 0o755);
    await writeFile(join(tree, "ignored"), "dirty");
    await source("ignored writes invalidate the link", 2);
    await rejects(lstat(link), { code: "ENOENT" });
    await clear(tree);
  }
  async function verifyFetch() {
    await source("an unreachable first fetch leaves no dangling link", 0);
    await rejects(lstat(link), { code: "ENOENT" });
    await rename(offline, remote);
    await git(remote, "commit", "--allow-empty", "-qm", "Replacement");
    await git(remote, "tag", "-f", "lib@1.0.0");
    await source("clearing the tree does not authorize a moved tag", 2);
    await rejects(lstat(link), { code: "ENOENT" });
    await writeFile(manifest, '{"version":"2.0.0"}');
    await source("a reachable repository without the tag fails", 2);
    await git(remote, "tag", "lib@2.0.0");
    await source("a mismatched source manifest fails", 2);
    await rejects(lstat(link), { code: "ENOENT" });
  }
  await mkdir(env.XDG_CACHE_HOME);
  try {
    await verifyCache(await setup());
    await verifyFetch();
  } finally {
    await clear(env.XDG_CACHE_HOME);
  }
}
