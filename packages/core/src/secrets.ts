import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, sep } from "node:path";
import { Result, Schema } from "effect";
import type { Finding, GateResult } from "./gate-result";
import { pinnedScanner } from "./pinned-scanner";
import { regularFile, type Snapshot } from "./snapshot";

const version = "8.30.1";
function build(platform: string, sha256: string, memberSha256: string) {
  return { name: `gitleaks_${version}_${platform}.tar.gz`, sha256, member: { name: "gitleaks", sha256: memberSha256 } };
}
const scanner = {
  name: "Gitleaks",
  release: `https://github.com/gitleaks/gitleaks/releases/download/v${version}`,
  builds: {
    "darwin-arm64": build("darwin_arm64", "b40ab0ae55c505963e365f271a8d3846efbc170aa17f2607f13df610a9aeb6a5",
      "ba52fb1bfabbcde42f032afad3d6e0b19dff8ed105229a16e7caa338bbc0e84f"),
    "darwin-x64": build("darwin_x64", "dfe101a4db2255fc85120ac7f3d25e4342c3c20cf749f2c20a18081af1952709",
      "cee01fea7173f1b779dff188e1c26ecbcb4027d394acc573b23aaf0be260e291"),
    "linux-arm64": build("linux_arm64", "e4a487ee7ccd7d3a7f7ec08657610aa3606637dab924210b3aee62570fb4b080",
      "00e91bbe655bd7c47753e8cfe61cb76ea1a5d7e7702fe161ee40102b46b3823b"),
    "linux-x64": build("linux_x64", "551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb",
      "88f91962aa2f93ac6ab281d553b9e125f5197bbbce38f9f2437f7299c32e5509"),
  },
};

const Leak = Schema.Struct({
  RuleID: Schema.String.check(Schema.isPattern(/^[a-z0-9][a-z0-9-]*$/)),
  File: Schema.NonEmptyString,
  StartLine: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
  Commit: Schema.String.check(Schema.isPattern(/^(?:[a-f\d]{40}|[a-f\d]{64})?$/)),
  Secret: Schema.NonEmptyString,
  Match: Schema.NonEmptyString,
});
const decodeReport = Schema.decodeUnknownResult(Schema.fromJsonString(Schema.Array(Leak)));
type Leak = typeof Leak.Type;
type Location = { readonly path: string; readonly commit?: string };

const scanFailure = "Gitleaks could not finish the scan.";

function scan(binary: string, scratch: string, source: readonly string[], env: Record<string, string>): readonly Leak[] {
  try {
    const result = Bun.spawnSync([
      binary, ...source, "--config", join(scratch, "gitleaks.toml"), "--gitleaks-ignore-path", scratch,
      "--ignore-gitleaks-allow", "--no-banner", "--no-color", "--log-level", "error",
      "--exit-code", "10", "--report-format", "json", "--report-path", "-",
    ], { cwd: scratch, env, stdin: "ignore", stdout: "pipe", stderr: "pipe", timeout: 90_000 });
    if ((result.exitCode !== 0 && result.exitCode !== 10) || result.stderr.length > 0) throw new Error(scanFailure);
    const decoded = decodeReport(result.stdout.toString());
    if (Result.isFailure(decoded) || (decoded.success.length === 0) !== (result.exitCode === 0)) {
      throw new Error(scanFailure);
    }
    return decoded.success;
  } catch {
    throw new Error(scanFailure);
  }
}

function findings(scanned: readonly { readonly leak: Leak; readonly location: Location }[]): readonly Finding[] {
  const secretText = [...new Set(scanned.flatMap(({ leak }) => [leak.Secret, leak.Match]))]
    .sort((a, b) => b.length - a.length);
  const unique = new Map<string, Finding>();
  for (const { leak, location } of scanned) {
    const { commit } = location;
    const path = secretText.reduce((text, secret) => text.replaceAll(secret, "[redacted]"), location.path);
    const finding = {
      path, line: leak.StartLine, rule: leak.RuleID,
      fix: `Remove the secret${commit ? ` from commit ${commit}` : ""} and rotate it if it was exposed.`,
    };
    unique.set(JSON.stringify([path, leak.StartLine, leak.RuleID, commit]), finding);
  }
  return [...unique.values()];
}

function scannedTreePath(source: string, file: string): string {
  const path = relative(source, isAbsolute(file) ? file : join(source, file));
  if (!path || path === ".." || path.startsWith(`..${sep}`) || isAbsolute(path)) throw new Error(scanFailure);
  return path;
}

async function treeScan(snapshot: Snapshot, binary: string, scratch: string, env: Record<string, string>): Promise<GateResult> {
  const source = join(scratch, "files");
  await mkdir(source);
  const files = new Map([...snapshot.entries].filter(([, entry]) => regularFile(entry) || entry.mode === "120000"));
  const paths = new Map<string, string>();
  for (const [path, bytes] of snapshot.readBytes(files)) {
    if (path.split("/").some((part) => !part || part === "." || part === "..")) throw new Error(scanFailure);
    // Gitleaks reads control files at its source root, not inside these numbered directories.
    const name = join(String(paths.size), path);
    const destination = join(source, name);
    await mkdir(dirname(destination), { recursive: true });
    await Bun.write(destination, bytes);
    paths.set(name, path);
  }
  const scanned = scan(binary, scratch, ["dir", source], env).map((leak) => {
    const path = paths.get(scannedTreePath(source, leak.File));
    if (path === undefined || leak.Commit) throw new Error(scanFailure);
    return { leak, location: { path } };
  });
  return scanned.length ? { kind: "finding", findings: findings(scanned) } : {
    kind: "pass", detail: `checked ${files.size} tracked HEAD ${files.size === 1 ? "file" : "files"} only; no checkout edits, untracked files, history, or messages scanned`,
  };
}

function mergeFindingPath(repo: string, env: Record<string, string>, leak: Leak): string {
  if (!leak.File.startsWith("b/")) return leak.File;
  const exists = (path: string) => Bun.spawnSync(
    ["git", "-C", repo, "cat-file", "-e", `${leak.Commit}:${path}`],
    { env, stdout: "pipe", stderr: "pipe" },
  ).success;
  // Conflict headers can leave Git's b/ prefix on a Gitleaks report path.
  const withoutPrefix = leak.File.slice(2);
  const candidates = [leak.File, withoutPrefix].filter(exists);
  if (candidates.length !== 1) throw new Error(scanFailure);
  return candidates[0];
}

async function historyScan(
  history: ReturnType<Extract<Snapshot["scope"], { readonly kind: "change" }>["history"]>,
  binary: string, scratch: string, env: Record<string, string>,
): Promise<GateResult> {
  const repo = join(scratch, "history.git");
  const init = Bun.spawnSync(["git", "init", "--quiet", "--bare", "--template=",
    `--object-format=${history.objectFormat}`, repo], { env, stdout: "pipe", stderr: "pipe" });
  if (!init.success) throw new Error(scanFailure);
  // An alternate keeps remerge objects and scanner config out of the source repository.
  const gitEnv = { ...env, GIT_ALTERNATE_OBJECT_DIRECTORIES: JSON.stringify(history.objects) };
  const options = [
    "--full-history", "--root", "--remerge-diff", "--text", "--no-ext-diff", "--no-textconv", "--find-renames", "-l0",
    "--no-color", "--no-show-signature", "--no-decorate", "--src-prefix=a/", "--dst-prefix=b/",
    history.range, "--",
  ].join(" ");
  const patches = scan(binary, scratch, ["git", repo, "--log-opts", options], gitEnv).map((leak) => {
    if (!history.messages.has(leak.Commit)) throw new Error(scanFailure);
    const path = history.merges.has(leak.Commit) ? mergeFindingPath(repo, gitEnv, leak) : leak.File;
    return { leak, location: { path, commit: leak.Commit } };
  });

  const messages = join(scratch, "messages");
  await mkdir(messages);
  for (const [commit, source] of history.messages) await Bun.write(join(messages, commit), source);
  const messageLeaks = scan(binary, scratch, ["dir", messages], env).map((leak) => {
    const commit = scannedTreePath(messages, leak.File);
    if (!history.messages.has(commit) || leak.Commit) throw new Error(scanFailure);
    return { leak, location: { path: "commit message", commit } };
  });
  const scanned = [...patches, ...messageLeaks];
  return scanned.length ? { kind: "finding", findings: findings(scanned) } : {
    kind: "pass", detail: `checked patches and messages for ${history.messages.size} commits; no secrets found`,
  };
}

export async function checkSecrets(snapshot: Snapshot): Promise<GateResult> {
  const history = snapshot.scope.kind === "change" ? snapshot.scope.history() : undefined;
  if (history?.messages.size === 0) return { kind: "skip", detail: "no commits in the range" };
  const binary = await pinnedScanner(scanner);
  const scratch = await mkdtemp(join(tmpdir(), "mantis-secrets-")).catch(() => {
    throw new Error("Could not create private scratch space for Gitleaks.");
  });
  const env = {
    PATH: process.env.PATH ?? "/usr/bin:/bin",
    HOME: scratch,
    XDG_CONFIG_HOME: scratch,
    GIT_CONFIG_NOSYSTEM: "1",
  };
  try {
    await Bun.write(join(scratch, "gitleaks.toml"), "[extend]\nuseDefault = true\n");
    return history === undefined ? await treeScan(snapshot, binary, scratch, env)
      : await historyScan(history, binary, scratch, env);
  } catch {
    throw new Error(scanFailure);
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}
