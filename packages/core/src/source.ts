import type { CommandResult } from "@avi2dg/mantis-shared";
import { chmodSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, renameSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import { Schema } from "effect";

const decode = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Struct({
  version: Schema.String.check(Schema.isPattern(/^[a-zA-Z0-9][a-zA-Z0-9.+-]*$/u)),
})));

function version(path: string): string {
  try {
    return decode(readFileSync(path, "utf8")).version;
  } catch {
    throw new Error(`Cannot read a package version from ${path}.`);
  }
}

function inspect(path: string) {
  return lstatSync(path, { throwIfNoEntry: false });
}

function directory(path: string) {
  mkdirSync(path, { recursive: true });
  if (!lstatSync(path).isDirectory()) throw new Error(`Expected a directory at ${path}.`);
}

function git(cwd: string, ...args: string[]) {
  const result = Bun.spawnSync(["git", ...args], { cwd, stderr: "pipe", env: { ...process.env, GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0" } });
  if (!result.success) throw new Error(`Git ${args[0]} failed in ${cwd}.`);
  return result.stdout.toString().trim();
}

function freeze(path: string): void {
  const entry = lstatSync(path);
  if (entry.isSymbolicLink()) return;
  if (entry.mode & 0o022) throw new Error(`Group or other users can write to ${path}.`);
  if (entry.mode & 0o200) {
    if (entry.isFile() && entry.nlink > 1) throw new Error(`Cannot freeze a hard link at ${path}.`);
    chmodSync(path, entry.mode & 0o555);
    if (lstatSync(path).mode & 0o222) throw new Error(`Cannot make ${path} read-only.`);
  }
  if (entry.isDirectory()) {
    for (const name of readdirSync(path)) freeze(join(path, name));
  }
}

function thaw(path: string): void {
  if (!lstatSync(path).isDirectory()) return;
  chmodSync(path, 0o700);
  for (const name of readdirSync(path)) thaw(join(path, name));
}

function target(name: string, remote: string, template: string, manifest: string) {
  const url = new URL(remote);
  if (!["https:", "file:"].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error("Use an HTTPS or file repository URL without credentials, query, or fragment.");
  }
  if (!manifest.split("/").every((part) => /^[\w@-][\w.@-]*$/u.test(part))) throw new Error("Expected a relative manifest path.");
  const installed = version(join("node_modules", name, "package.json"));
  const tag = template.replace("{version}", installed);
  if (tag === template || !/^[\w@][\w@.+/-]*$/u.test(tag)) throw new Error("Use a tag template containing {version}.");
  git(".", "check-ref-format", `refs/tags/${tag}`);
  const xdg = process.env.XDG_CACHE_HOME;
  const root = xdg && isAbsolute(xdg) ? xdg : join(homedir(), ".cache");
  const key = new Bun.CryptoHasher("sha256").update(url.href).update("\0").update(tag).digest("hex");
  const cache = join(root, "mantis", "sources", key);
  directory(cache);
  const checkout = join(cache, "checkout");
  const entry = inspect(checkout);
  if (entry && !entry.isDirectory()) throw new Error(`Expected a directory at ${checkout}.`);
  return { remote: url.href, tag, manifest, installed, cache, checkout, tree: join(checkout, "tree"), record: join(cache, "commit") };
}

type Target = ReturnType<typeof target>;

function verify(tree: string, spec: Target): string {
  if (!lstatSync(tree).isDirectory() || !lstatSync(join(tree, ".git")).isDirectory()) throw new Error(`Invalid checkout at ${tree}.`);
  freeze(tree);
  const head = git(tree, "rev-parse", "HEAD");
  if (git(tree, "rev-parse", `refs/tags/${spec.tag}^{commit}`) !== head) throw new Error(`Wrong tag in ${tree}.`);
  if (git(tree, "status", "--porcelain", "--ignored", "--untracked-files=all")) throw new Error(`Modified source tree at ${tree}.`);
  let path = tree;
  for (const part of spec.manifest.split("/")) {
    path = join(path, part);
    if (lstatSync(path).isSymbolicLink()) throw new Error(`Manifest path follows a link at ${path}.`);
  }
  if (version(path) !== spec.installed) throw new Error(`${spec.tag} does not contain version ${spec.installed}.`);
  return head;
}

function confirmRecord(spec: Target, head: string) {
  if (!inspect(spec.record)?.isFile() || readFileSync(spec.record, "utf8") !== head) {
    throw new Error(`Missing or different commit for ${spec.tag} in ${spec.cache}.`);
  }
}

function publish(spec: Target, stage: string) {
  const checkout = join(stage, "checkout");
  directory(checkout);
  const tree = join(checkout, "tree");
  git(stage, "clone", "--no-local", "--depth=1", "--branch", spec.tag, "--", spec.remote, tree);
  const head = verify(tree, spec);
  const record = join(stage, "commit");
  writeFileSync(record, head, { mode: 0o444 });
  try {
    linkSync(record, spec.record);
  } catch (error) {
    if (!inspect(spec.record)) throw error;
  }
  confirmRecord(spec, head);
  try {
    renameSync(checkout, spec.checkout);
  } catch (error) {
    if (!inspect(spec.tree)) throw error;
  }
}

function prepare(spec: Target): boolean {
  if (!inspect(spec.tree)) {
    let refs;
    try {
      refs = git(".", "ls-remote", "--refs", "--", spec.remote, `refs/tags/${spec.tag}`);
    } catch {
      return false;
    }
    if (!refs) throw new Error(`No tag named ${spec.tag}.`);
    const stage = mkdtempSync(join(spec.cache, "stage-"));
    try {
      publish(spec, stage);
    } finally {
      thaw(stage);
      rmSync(stage, { recursive: true });
    }
  }
  confirmRecord(spec, verify(spec.tree, spec));
  return true;
}

function drop(path: string) {
  if (inspect(path)?.isSymbolicLink()) unlinkSync(path);
}

function connect(path: string, tree: string) {
  if (inspect(path)?.isSymbolicLink() && readlinkSync(path) !== tree) drop(path);
  try {
    symlinkSync(tree, path);
  } catch (error) {
    if (!inspect(path)?.isSymbolicLink() || readlinkSync(path) !== tree) throw error;
  }
}

export function linkSource(args: readonly string[]): CommandResult {
  const [name, remote, template, manifest = "package.json"] = args;
  if (args.length < 3 || args.length > 4 || !/^[a-z0-9][a-z0-9._-]*$/u.test(name)) {
    throw new Error("Use mantis source <package> <repository> <tag-template> [manifest].");
  }
  let prefix;
  try {
    prefix = git(".", "rev-parse", "--show-prefix");
  } catch {
    return { kind: "skipped", report: "mantis: no Git checkout. Use node_modules instead." };
  }
  if (prefix) throw new Error("Run mantis source at the repository root.");
  directory("repos");
  const path = join("repos", name);
  const existing = inspect(path);
  if (existing && !existing.isSymbolicLink()) throw new Error(`Refusing to replace ${path}.`);
  try {
    const spec = target(name, remote, template, manifest);
    if (!prepare(spec)) {
      drop(path);
      return { kind: "skipped", report: `mantis: cannot reach the source for ${name}. Use node_modules instead.` };
    }
    connect(path, spec.tree);
    return { kind: "skipped", report: `mantis: verified ${path} at ${spec.tag}.` };
  } catch (error) {
    drop(path);
    throw error;
  }
}
