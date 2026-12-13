import { afterAll, beforeAll, expect, test } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { repository } from "./repository";

const consumer = mkdtempSync(join(tmpdir(), "mantis-install-"));
const bin = join(consumer, "node_modules/.bin/mantis");

afterAll(() => rmSync(consumer, { recursive: true, force: true }));

beforeAll(() => {
  const archive = join(consumer, "mantis.tgz");
  execFileSync(process.execPath, ["pm", "pack", "--filename", archive], { cwd: join(import.meta.dir, "..") });
  writeFileSync(join(consumer, "package.json"), JSON.stringify({
    private: true, dependencies: { "@avi2dg/mantis": "file:./mantis.tgz" },
  }));
  execFileSync(process.execPath, ["install", "--ignore-scripts"], { cwd: consumer });
}, 60000);

function invoke(cwd: string, ...args: string[]) {
  const { status, stdout, stderr, error } = spawnSync(bin, args, { cwd, encoding: "utf8" });
  if (error) throw error;
  return { status, stdout, stderr };
}

test("installed help needs no checkout and an empty selection cannot report success", () => {
  const help = invoke(consumer, "--help");
  expect(help.status).toBe(0);
  expect(help.stdout).toContain("mantis check comments");
  expect(help.stderr).toBe("");
  for (const args of [[], ["check"], ["check", "comments", "--scope=change"]]) {
    const result = invoke(consumer, ...args);
    expect(result.status).toBe(2);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain("mantis");
  }
});

test("a missing optional scanner cannot block comments or pass repetition", () => {
  using repo = repository();
  repo.write(".jscpd.json", "{}");
  repo.write("source.ts", "const value = 1;");
  repo.commit();
  expect(invoke(repo.root, "check", "comments").status).toBe(0);
  const result = invoke(repo.root, "check", "repetition");
  expect(result.status).toBe(2);
  expect(result.stdout).toBe("");
  expect(result.stderr).toContain("Install jscpd");
});

test("config checks the committed policy, not staged fixes or only the settings comments use", () => {
  using repo = repository();
  const path = "mantis.core.json";
  const config = () => invoke(repo.root, "check", "config");
  repo.write("source.ts", "const value = 1;");
  repo.commit();
  const absent = config();
  expect(absent.status).toBe(0);
  expect(absent.stdout).toContain("skipped:");
  repo.write(path, '{"cssSize":{"inputs":["styles.css"],"maxLines":0}}');
  repo.commit();
  repo.write(path, '{"lint":{"profile":"standards"}}');
  repo.git("add", path);
  const invalid = config();
  expect(invalid.status).toBe(1);
  expect(invalid.stdout).toContain("[invalid-setting] mantis.core.json:");
  expect(invalid.stdout).toContain("cssSize.maxLines");
  expect(invalid.stdout).toContain("positive integer");
  expect(invalid.stderr).toBe("");
  expect(invoke(repo.root, "check", "comments").status).toBe(0);
  repo.commit();
  expect(config()).toEqual({ status: 0, stdout: "config: passed\n", stderr: "" });
  expect(invoke(repo.root, "check", "config", "--base", "HEAD").status).toBe(2);
});

test("config explains duplicate and unknown keys without echoing invalid values", () => {
  using repo = repository();
  for (const [lint, fix] of [
    [{ gates: ["comments", "comments"] }, "only once"],
    [{ gate: "private-value" }, "unknown key"],
    [{ profile: "private-value" }, "standards"],
  ] as const) {
    repo.write("mantis.core.json", JSON.stringify({ lint }));
    repo.commit();
    const result = invoke(repo.root, "check", "config");
    expect(result.status).toBe(1);
    expect(result.stdout).toContain(fix);
    expect(result.stdout).not.toContain("private-value");
  }
});

test("broken JSON is a config finding, but unreadable bytes cannot count as a completed check", () => {
  using repo = repository();
  const path = "mantis.core.json";
  repo.write(path, "{");
  repo.commit();
  const syntax = invoke(repo.root, "check", "config");
  expect(syntax.status).toBe(1);
  expect(syntax.stdout).toContain("[invalid-json] mantis.core.json:");
  expect(syntax.stderr).toBe("");
  expect(invoke(repo.root, "check", "comments").status).toBe(2);
  repo.write(path, new Uint8Array([255]));
  repo.commit();
  const unreadable = invoke(repo.root, "check", "config");
  expect(unreadable.status).toBe(2);
  expect(unreadable.stdout).toBe("");
  expect(unreadable.stderr).toContain(path);
});

test("the installed command distinguishes a skipped change, a clean tree and a new violation", () => {
  using repo = repository();
  repo.write("file.ts", "const value = 1;\n");
  const base = repo.commit();
  const clean = invoke(repo.root, "check", "comments", "--scope=tree");
  expect(clean).toEqual({ status: 0, stdout: "comments: passed\n", stderr: "" });
  const unchanged = invoke(repo.root, "check", "comments", "--base", base);
  expect(unchanged.status).toBe(0);
  expect(unchanged.stdout).toContain("skipped:");
  repo.write("file.ts", "const value = 1;\n// @ts-ignore\n");
  repo.commit();
  const changed = invoke(repo.root, "check", "comments", "--scope", "change", "--base=" + base);
  expect(changed.status).toBe(1);
  expect(changed.stdout).toContain("[suppression] file.ts:2:");
  expect(changed.stdout).toContain("Fix what the tool reports");
  expect(changed.stderr).toBe("");
});

test("an installed check preserves findings on stdout when another source refuses on stderr", () => {
  using repo = repository();
  repo.write("bad.ts", "const x = ;");
  repo.write("file\nother.ts", "/** note */");
  repo.commit();
  const result = invoke(repo.root, "check", "comments");
  expect(result.status).toBe(2);
  expect(result.stdout.trimEnd().split("\n")).toHaveLength(1);
  expect(result.stdout).toContain("[doc-block] file\\u{a}other.ts:1:");
  expect(result.stderr).toContain("refused:");
  expect(result.stderr).toContain("bad.ts");
});
