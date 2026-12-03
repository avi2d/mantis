import { cp, mkdir, mkdtemp, rm } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";

const packages = Bun.fileURLToPath(new URL("../packages/", import.meta.url));

async function runBun(args: readonly string[], cwd: string, signal: AbortSignal) {
  signal.throwIfAborted();
  const child = Bun.spawn([process.execPath, ...args], { cwd, signal, stdout: "inherit", stderr: "inherit" });
  const exit = await child.exited;
  signal.throwIfAborted();
  if (exit !== 0) throw new Error(`bun ${args.join(" ")} exited with ${exit}`);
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
    }
    await Bun.write(join(staging, "package.json"), JSON.stringify({ private: true, workspaces: ["packages/*"] }));
    await runBun(["install", "--ignore-scripts"], staging, signal);
    await runBun(["pm", "pack", "--filename", output], join(staging, "packages", name), signal);
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}
