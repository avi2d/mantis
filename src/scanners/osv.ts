import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readOsvReport } from "../advisories/report";
import type { Advisory } from "../advisories/settings";
import { coreCache, pinnedScanner, ScannerError } from "./pinned";

const lockfile = "bun.lock";
const scanner = {
  name: "OSV-Scanner",
  release: "https://github.com/google/osv-scanner/releases/download/v2.7.1",
  builds: {
    "darwin-arm64": { name: "osv-scanner_darwin_arm64", sha256: "b22c02877a811c8f78956e8643efa554932b7378f590d13f8e97d4e9448a29f3" },
    "darwin-x64": { name: "osv-scanner_darwin_amd64", sha256: "b8420d5485ba792626315f1bf9a5a2046e971d38eea75bf9090c38852dbc3b1b" },
    "linux-arm64": { name: "osv-scanner_linux_arm64", sha256: "983d22fbad9724514e3fcc6acc83b5fa64c5ffa6b0d9f510028f22c1b223ff81" },
    "linux-x64": { name: "osv-scanner_linux_amd64", sha256: "fb7dab19a8bd9bbe5c3189f09d4b7ee1820c9553a23bac202648a56efd2f6ee8" },
  },
};
const scanFailure = "OSV-Scanner could not scan bun.lock. Check the lockfile and OSV database access.";

async function stageLock(bytes: Uint8Array, scratch: string, revision: "head" | "base"): Promise<string> {
  try {
    const directory = join(scratch, revision);
    await mkdir(directory);
    const path = join(directory, lockfile);
    await Bun.write(path, bytes);
    return path;
  } catch {
    throw new ScannerError(`Could not stage bun.lock at ${revision === "head" ? "HEAD" : "the merge base"}.`);
  }
}

function offlineDatabase() {
  const configured = process.env.OSV_SCANNER_LOCAL_DB_CACHE_DIRECTORY;
  if (configured) return { flags: [], env: process.env };
  const env = { ...process.env, OSV_SCANNER_LOCAL_DB_CACHE_DIRECTORY: coreCache("osv-database") };
  return { flags: ["--download-offline-databases"], env };
}

function runOsv(args: readonly string[], env: Readonly<Record<string, string | undefined>>, scratch: string) {
  try {
    return Bun.spawnSync([...args], { cwd: scratch, env, stdout: "pipe", stderr: "pipe", stdin: "ignore", timeout: 300_000 });
  } catch {
    throw new ScannerError(scanFailure);
  }
}

function scan(binary: string, scratch: string, path: string): readonly Advisory[] {
  const { flags, env } = offlineDatabase();
  const args = [binary, "scan", "source", "--offline", ...flags, "--no-resolve", "--all-packages", "--verbosity", "error",
    "--config", join(scratch, "osv-scanner.toml"), "--format", "json", "-L", path];
  const { exitCode, stderr, stdout } = runOsv(args, env, scratch);
  if (exitCode === 128 && stdout.length === 0 && stderr.toString().trim() === "No package sources found, --help for usage information.") {
    return [];
  }
  if ((exitCode !== 0 && exitCode !== 1) || stderr.length !== 0) throw new ScannerError(scanFailure);
  const advisories = readOsvReport(stdout.toString(), path);
  if ((advisories.length > 0) !== (exitCode === 1)) throw new ScannerError(scanFailure);
  return advisories;
}

export async function scanLockfiles(head: Uint8Array, base: Uint8Array | undefined) {
  const binary = await pinnedScanner(scanner);
  const scratch = await realpath(tmpdir()).then((root) => mkdtemp(join(root, "mantis-advisories-"))).catch(() => {
    throw new ScannerError("Could not create private scratch space for OSV-Scanner.");
  });
  try {
    try {
      await Bun.write(join(scratch, "osv-scanner.toml"), "");
    } catch {
      throw new ScannerError("Could not write private scanner settings.");
    }
    const after = scan(binary, scratch, await stageLock(head, scratch, "head"));
    const before = base === undefined ? [] : base === head ? after
      : scan(binary, scratch, await stageLock(base, scratch, "base"));
    return { after, before };
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}
