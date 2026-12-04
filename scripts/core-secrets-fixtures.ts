import { chmod, mkdir } from "node:fs/promises";
import { delimiter, join } from "node:path";
import { ok } from "node:assert/strict";
import type { FixtureRepo } from "./core-pack-fixtures";

type FixtureEnv = Readonly<Record<string, string>>;
type RepoFactory = (env?: FixtureEnv | ((root: string) => FixtureEnv)) => Promise<FixtureRepo>;
const secrets = ["check", "secrets"] as const;
const fakeToken = "ghp_" + new Bun.CryptoHasher("sha256").update("mantis synthetic detector fixture").digest("hex").slice(0, 36);
const report = (path: string, commit?: string) => ({
  exit: 1,
  stdout: `mantis: secrets [github-pat] ${path}:1: Remove the secret${commit ? ` from commit ${commit}` : ""} and rotate it if it was exposed.\n`,
  stderr: "",
});
const noNetwork = { HTTPS_PROXY: "http://127.0.0.1:1", NO_PROXY: "" };

async function treeAndPatches(cache: string, repoFor: RepoFactory): Promise<FixtureRepo> {
  const tree = await repoFor({ XDG_CACHE_HOME: cache });
  await tree.commit({ "tracked.txt": fakeToken + "\n" });
  await tree.write("tracked.txt", "clean checkout\n");
  await tree.write("untracked.txt", fakeToken + "\n");
  await tree.check("cold scanner does not miss a tracked secret hidden by working edits or print the match", secrets, report("tracked.txt"));

  const warm = await repoFor({ XDG_CACHE_HOME: cache, ...noNetwork });
  const { check, git, commit, write } = warm;
  await commit({ "source.txt": "clean\n" });
  const base = await git("rev-parse", "HEAD");
  await write("dirty.txt", fakeToken + "\n");
  await git("add", "dirty.txt");
  await check("cached scanner does not read the staged or untracked tree or need a download", secrets, {
    exit: 0, stdout: "mantis: secrets (tree): checked 1 tracked HEAD file only; no checkout edits, untracked files, history, or messages scanned\n",
    stderr: "",
  });
  await git("reset", "-q", "HEAD");
  await commit({ "source.txt": fakeToken + "\n" });
  const patch = await git("rev-parse", "HEAD");
  await check("does not ignore a secret added by a patch", [...secrets, "--base", base], report("source.txt", patch));
  await commit({ "source.txt": "clean\n" });
  await check("does not skip a range with an added then removed secret and no net changes",
    [...secrets, "--base", base], report("source.txt", patch));

  const beforeMessage = await git("rev-parse", "HEAD");
  await git("commit", "--allow-empty", "-qm", fakeToken);
  const message = await git("rev-parse", "HEAD");
  await check("does not ignore a secret in an empty commit message", [...secrets, "--base", beforeMessage],
    report("commit message", message));
  await check("tree scope does not inspect commit messages or removed secrets", secrets, {
    exit: 0, stdout: "mantis: secrets (tree): checked 1 tracked HEAD file only; no checkout edits, untracked files, history, or messages scanned\n",
    stderr: "",
  });

  return warm;
}

async function mergeResolutions({ git, check, commit, write }: FixtureRepo): Promise<void> {
  const message = await git("rev-parse", "HEAD");
  await git("checkout", "-qb", "other");
  await commit({ "source.txt": "right\n" });
  const other = await git("rev-parse", "HEAD");
  await git("checkout", "-qB", "first", message);
  await commit({ "source.txt": "left\n" });
  const first = await git("rev-parse", "HEAD");
  await write("source.txt", fakeToken + "\n");
  const blob = await git("hash-object", "-w", "source.txt");
  await git("update-index", "--cacheinfo", `100644,${blob},source.txt`);
  const mergeTree = await git("write-tree");
  const merge = await git("commit-tree", mergeTree, "-p", first, "-p", other, "-m", "Resolve both sides");
  await git("update-ref", "HEAD", merge);
  await check("does not miss a secret introduced only by conflict resolution", [...secrets, "--base", message],
    report("source.txt", merge));

  const octopus = await git("commit-tree", mergeTree, "-p", first, "-p", other, "-p", merge, "-m", "Three parents");
  await git("update-ref", "HEAD", octopus);
  await check("refuses rather than silently omitting an octopus merge resolution", [...secrets, "--base", merge], {
    exit: 2, stdout: "", stderr: "mantis: secrets (change): Cannot scan the resolution of a merge with more than two parents.\n",
  });

}

async function scannerFailure(scratch: string, cache: string, repoFor: RepoFactory): Promise<void> {
  const realGit = Bun.which("git");
  ok(realGit);
  const wrapperDir = join(scratch, "secrets-git-failure");
  await mkdir(wrapperDir);
  const wrapper = join(wrapperDir, "git");
  await Bun.write(wrapper, `#!${process.execPath}
const args = process.argv.slice(2);
if (args.includes("--remerge-diff")) {
  console.error(${JSON.stringify("synthetic scanner diagnostic: " + fakeToken)});
  process.exit(37);
}
const git = Bun.spawnSync([${JSON.stringify(realGit)}, ...args], { stdout: "inherit", stderr: "inherit", stdin: "inherit" });
process.exitCode = git.exitCode;
`);
  await chmod(wrapper, 0o700);
  const broken = await repoFor({ XDG_CACHE_HOME: cache, PATH: `${wrapperDir}${delimiter}${process.env.PATH ?? ""}`, ...noNetwork });
  await broken.commit({ "source.txt": "before\n" });
  const brokenBase = await broken.git("rev-parse", "HEAD");
  await broken.commit({ "source.txt": "after\n" });
  await broken.check("does not call a failed Git scan clean or print its diagnostic", [...secrets, "--base", brokenBase], {
    exit: 2, stdout: "", stderr: "mantis: secrets (change): Gitleaks could not finish the scan.\n",
  });
}

export async function secretsFixture(scratch: string, repoFor: RepoFactory): Promise<void> {
  const cache = join(scratch, "secrets-cache");
  const repo = await treeAndPatches(cache, repoFor);
  await mergeResolutions(repo);
  await scannerFailure(scratch, cache, repoFor);
  const cacheInRepo = await repoFor((root) => ({ XDG_CACHE_HOME: root }));
  await cacheInRepo.commit({ "source.txt": "clean\n" });
  await cacheInRepo.check("does not refuse a scanner cache inside a repository rooted at the cache's parent", secrets, {
    exit: 0, stdout: "mantis: secrets (tree): checked 1 tracked HEAD file only; no checkout edits, untracked files, history, or messages scanned\n",
    stderr: "",
  });
}
