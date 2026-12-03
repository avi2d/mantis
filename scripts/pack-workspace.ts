import { cp, mkdir, mkdtemp, readdir, rename, rm } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";

const packages = Bun.fileURLToPath(new URL("../packages/", import.meta.url));

async function run(args: readonly string[], cwd: string, signal: AbortSignal) {
  signal.throwIfAborted();
  const child = Bun.spawn([...args], { cwd, signal, stdout: "inherit", stderr: "inherit" });
  const exit = await child.exited;
  signal.throwIfAborted();
  if (exit !== 0) throw new Error(`${args.join(" ")} exited with ${exit}`);
}

export async function packWorkspacePackage(name: "browser" | "core", archive: string, signal: AbortSignal): Promise<void> {
  const output = resolve(archive);
  const staging = await mkdtemp(join(dirname(output), `${name}-package-`));
  try {
    for (const packageName of [name, "shared"]) {
      const source = join(packages, packageName);
      const destination = join(staging, "packages", packageName);
      await mkdir(destination, { recursive: true });
      await cp(join(source, "src"), join(destination, "src"), { recursive: true });
      await cp(join(source, "package.json"), join(destination, "package.json"));
      if (packageName === "browser") {
        for (const license of ["LICENSE", "THIRD-PARTY-LICENSES"]) {
          await cp(join(source, license), join(destination, license));
        }
      }
    }
    await Bun.write(join(staging, "package.json"), JSON.stringify({ private: true, workspaces: ["packages/*"] }));
    await run([process.execPath, "install", "--ignore-scripts"], staging, signal);
    const workspace = join(staging, "packages", name);
    if (name === "browser") {
      await run(["npm", "pack", "--pack-destination", staging], workspace, signal);
      const archives = (await readdir(staging)).filter((file) => file.endsWith(".tgz"));
      const tarball = archives.pop();
      if (tarball === undefined || archives.length > 0) throw new Error("npm pack did not write exactly one tarball");
      await rename(join(staging, tarball), output);
    } else {
      await run([process.execPath, "pm", "pack", "--filename", output], workspace, signal);
    }
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}
