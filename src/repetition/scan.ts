import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { inside, type Policy, policyFile, readReport, ScanError } from "./jscpd";

function installedRunner() {
  try {
    return Bun.resolveSync("jscpd/run-jscpd.js", import.meta.dir);
  } catch {
    throw new ScanError("Install jscpd 5.4 in the same project as Core.");
  }
}

const diagnostic = /^(?:Error: --(?:format|kind): |Error: path does not exist: |Reporter 'json' error: |jscpd: (?:no prebuilt binary for this platform: |Platform package |binary not found: ))/u;

function reason(stderr: Uint8Array) {
  for (const line of new TextDecoder().decode(stderr).split(/\r?\n/u)) {
    if (line.length > 512 || /[\p{C}\p{Zl}\p{Zp}]/u.test(line)) continue;
    if (diagnostic.test(line)) return line.replace(/^Error: /u, "");
  }
  return "Check " + policyFile + " and the installed jscpd binary.";
}

function materialize(tree: string, files: ReadonlyMap<string, Uint8Array>) {
  const directories = new Set<string>();
  for (const [path, content] of files) {
    if (!inside(path)) throw new ScanError("Cannot copy a committed path for jscpd.");
    const destination = join(tree, path);
    const parent = dirname(destination);
    if (!directories.has(parent)) {
      mkdirSync(parent, { recursive: true });
      directories.add(parent);
    }
    writeFileSync(destination, content, { flag: "wx" });
  }
}

export function createScanner({ settings }: Policy) {
  const runner = installedRunner();
  const config = JSON.stringify(settings);
  return (files: ReadonlyMap<string, Uint8Array>, revision: "HEAD" | "merge base") => {
    const problem = "jscpd could not scan " + revision + ". ";
    let scratch: string | undefined;
    try {
      scratch = mkdtempSync(join(tmpdir(), "mantis-repetition-"));
      const tree = join(scratch, "tree");
      const output = join(scratch, "report");
      const path = join(scratch, policyFile);
      writeFileSync(path, config);
      materialize(tree, files);
      const result = Bun.spawnSync([
        process.execPath, runner, "--config", path, "--reporters", "json", "--output", output,
        "--no-gitignore", "--silent", "--no-tips", "--no-colors", ".",
      ], { cwd: tree, stdout: "ignore", stderr: "pipe", timeout: 120_000 });
      if (!result.success) throw new ScanError(problem + reason(result.stderr));
      const source = readFileSync(join(output, "jscpd-report.json"), "utf8");
      const report: unknown = JSON.parse(source);
      return readReport(report, files);
    } catch (error) {
      if (error instanceof ScanError) throw error;
      throw new ScanError(problem + "Could not prepare the files or read the duplicate report.");
    } finally {
      if (scratch) rmSync(scratch, { recursive: true, force: true });
    }
  };
}
