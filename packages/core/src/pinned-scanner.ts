import { chmod, lstat, mkdir, mkdtemp, rename, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join, relative, resolve, sep } from "node:path";

type Asset = { readonly name: string; readonly sha256: string };
type Build = Asset & { readonly member?: Asset };
type Scanner = {
  readonly name: string;
  readonly release: string;
  readonly builds: Readonly<Partial<Record<string, Build>>>;
};

function sha256(bytes: Uint8Array): string {
  return new Bun.CryptoHasher("sha256").update(bytes).digest("hex");
}

async function verified(path: string, asset: Asset): Promise<boolean> {
  const file = await lstat(path).catch(() => undefined);
  return file?.isFile() === true && sha256(await Bun.file(path).bytes()) === asset.sha256;
}

function cacheDirectory(name: string, sha: string): string {
  const candidate = process.env.XDG_CACHE_HOME;
  const root = candidate && isAbsolute(candidate) ? candidate : join(homedir(), ".cache");
  const cache = resolve(root, "mantis-core", name, sha);
  const fromRepo = relative(process.cwd(), cache);
  if (fromRepo === "" || (!fromRepo.startsWith(`..${sep}`) && fromRepo !== ".." && !isAbsolute(fromRepo))) {
    throw new Error("Set XDG_CACHE_HOME to a directory outside the checkout.");
  }

  return cache;
}

export async function pinnedScanner({ name, release, builds }: Scanner): Promise<string> {
  const platform = `${process.platform}-${process.arch}`;
  const build = builds[platform];
  if (!build) throw new Error(`No pinned ${name} build is available for ${platform}.`);
  const cache = cacheDirectory(name, build.sha256);
  const executable = build.member ?? build;
  const binary = join(cache, executable.name);
  try {
    if (await verified(binary, executable)) return binary;
    await mkdir(cache, { recursive: true, mode: 0o700 });
    const temporary = await mkdtemp(join(cache, "fetch-"));
    try {
      const response = await fetch(`${release}/${build.name}`, { signal: AbortSignal.timeout(60_000) });
      if (!response.ok) throw new Error("Download failed.");
      const bytes = await response.bytes();
      if (sha256(bytes) !== build.sha256) throw new Error("Download checksum mismatch.");
      const download = join(temporary, build.name);
      await Bun.write(download, bytes);
      const ready = join(temporary, executable.name);
      if (build.member !== undefined) {
        const extracted = Bun.spawnSync(["tar", "-xzf", download, "-C", temporary, build.member.name], {
          stdout: "pipe", stderr: "pipe", timeout: 15_000,
        });
        if (!extracted.success || !(await verified(ready, build.member))) throw new Error("Invalid scanner archive.");
      }
      await chmod(ready, 0o500);
      await rename(ready, binary);
    } finally {
      await rm(temporary, { recursive: true, force: true });
    }
    return binary;
  } catch {
    throw new Error(`Could not obtain verified ${name}. Check the network and scanner cache.`);
  }
}
