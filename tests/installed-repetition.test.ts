import { afterAll, beforeAll, expect, test } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { repository } from "./repository";

const consumer = mkdtempSync(join(tmpdir(), "mantis-repetition-install-"));
const peer = join(consumer, "node_modules/jscpd");
const calls = join(peer, "calls");
const bin = join(consumer, "node_modules/.bin/mantis");

afterAll(() => rmSync(consumer, { recursive: true, force: true }));

beforeAll(() => {
  const archive = join(consumer, "mantis.tgz");
  execFileSync(process.execPath, ["pm", "pack", "--filename", archive], { cwd: join(import.meta.dir, "..") });
  writeFileSync(join(consumer, "package.json"), '{"private":true}');
  execFileSync("npm", ["install", "--no-audit", "--no-fund", "--ignore-scripts", archive, "jscpd@5.4.3"], {
    cwd: consumer,
  });
  const runner = join(peer, "run-jscpd.js");
  renameSync(runner, join(peer, "native.js"));
  writeFileSync(runner, `require("node:fs").appendFileSync(__dirname + "/calls", "x"); require("./native.js");`);
}, 60000);

const policy = { path: ["src"], format: ["typescript"], minLines: 3, minTokens: 12, threshold: 0 };
const fragment = `export function total(values: number[]) {
  const present = values.filter(Number.isFinite);
  const sum = present.reduce((left, right) => left + right, 0);
  const rounded = Math.round(sum * 100) / 100;
  return { sum, rounded, size: present.length };
}
`;

function fixture() {
  const repo = repository();
  mkdirSync(join(repo.root, "src"));
  repo.write(".jscpd.json", JSON.stringify(policy));
  repo.write("src/a.ts", fragment);
  const first = repo.commit();
  function scan(base?: string) {
    writeFileSync(calls, "");
    const flags = base ? ["--base", base] : [];
    const { error, status, stdout, stderr } = spawnSync(bin, ["check", "repetition", ...flags], {
      cwd: repo.root, encoding: "utf8",
    });
    if (error) throw error;
    return { status, stdout, stderr, calls: readFileSync(calls, "utf8") };
  }
  return { ...repo, first, scan };
}

test("identical selected paths and bytes do not run jscpd twice or count an untracked copy", () => {
  using repo = fixture();
  repo.write("README.md", "unrelated");
  repo.commit();
  repo.write("src/untracked.ts", fragment);
  for (const base of ["HEAD", repo.first]) {
    const result = repo.scan(base);
    expect(result.status).toBe(0);
    expect(result.calls).toBe("x");
    expect(result.stdout).toContain("HEAD: 1 file (typescript). Merge base: 1 file (typescript).");
  }
});

test("adding a copy reports both sides, but neither a rename nor deletion creates growth", () => {
  using repo = fixture();
  repo.write("src/b.ts", fragment);
  const copied = repo.commit();
  const added = repo.scan(repo.first);
  expect(added.status).toBe(1);
  expect(added.calls).toBe("xx");
  expect(added.stdout).toContain("src/a.ts:1-6 matches src/b.ts:1-6");
  expect(added.stdout).toContain("src/b.ts:1-6 matches src/a.ts:1-6");
  const tree = repo.scan();
  expect(tree.status).toBe(1);
  expect(tree.calls).toBe("x");
  repo.git("mv", "src/b.ts", "src/c.ts");
  const renamed = repo.commit();
  const moved = repo.scan(copied);
  expect(moved.status).toBe(0);
  expect(moved.calls).toBe("xx");
  repo.git("rm", "src/c.ts");
  repo.commit();
  const removed = repo.scan(renamed);
  expect(removed.status).toBe(0);
  expect(removed.calls).toBe("xx");
});

test("equal file counts do not hide changed bytes at the same path", () => {
  using repo = fixture();
  repo.write("src/b.ts", "export const x = 1;");
  const base = repo.commit();
  repo.write("src/b.ts", fragment);
  repo.commit();
  const result = repo.scan(base);
  expect(result.calls).toBe("xx");
  expect(result.status).toBe(1);
  expect(result.stdout).toContain("Repeated lines rose from 0 to 6.");
});

test("a policy-only change cannot reuse a previous run or pass an empty scan", () => {
  using repo = fixture();
  expect(repo.scan(repo.first).status).toBe(0);
  repo.write(".jscpd.json", JSON.stringify({ ...policy, minLines: 20 }));
  repo.commit();
  repo.write(".jscpd.json", JSON.stringify(policy));
  const result = repo.scan(repo.first);
  expect(result.calls).toBe("x");
  expect(result.status).toBe(2);
  expect(result.stderr).toContain("no files at HEAD");
  expect(result.stdout).toBe("");
});
